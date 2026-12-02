// lz-wincap – Windows screen capture helper for the lz-scopes bridge (#204).
//
//   lz-wincap --list                 one JSON line: {"ok":true,"outputs":[{"index":0,"name":"\\\\.\\DISPLAY1",…}]}
//   lz-wincap --capture <index> [--width N] [--fps N]
//                                    helper protocol on stdout (docs/frame-protocol.md)
//   lz-wincap --selftest             checks the scRGB → PQ conversion and the box reduction, one JSON line
//
// Written from Microsoft's documentation only (DXGI Desktop Duplication, IDXGIOutput5::DuplicateOutput1,
// IDXGIOutput6::GetDesc1, DXGI_COLOR_SPACE_TYPE, BT.2100 PQ). No third-party capture code.
//
// What Windows composes for an HDR display is scRGB: linear, Rec.709 primaries, 1.0 = 80 cd/m²,
// half-float (DXGI_FORMAT_R16G16B16A16_FLOAT). The helper converts it – after averaging in linear
// light when it reduces the picture – to PQ (SMPTE ST 2084, 10 000 cd/m² = 1.0) in 16-bit R′G′B′
// (`rgb48le`) and reports transfer "smpte2084", primaries "bt709", range "pc". SDR displays arrive
// as 8-bit BGRA with transfer "iec61966-2-1" (sRGB). Rec.709 primaries stay: negative scRGB
// components (colours outside the Rec.709 gamut) are clipped at 0 by PQ.
//
// The conversion code is plain C++ and runs (selftest) on every platform; the capture itself is Windows only.

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <thread>
#include <vector>

#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <fcntl.h>
#include <io.h>
#include <windows.h>
#include <d3d11.h>
#include <dxgi1_6.h>
#endif

// ---------------------------------------------------------------- output

static void writeRecord(const char tag[4], const void* data, uint32_t len) {
  uint8_t head[8];
  std::memcpy(head, tag, 4);
  head[4] = len & 0xff; head[5] = (len >> 8) & 0xff; head[6] = (len >> 16) & 0xff; head[7] = (len >> 24) & 0xff;
  if (fwrite(head, 1, 8, stdout) != 8 || (len && fwrite(data, 1, len, stdout) != len)) std::exit(0); // bridge gone
  fflush(stdout);
}
static void writeText(const char tag[4], const std::string& s) { writeRecord(tag, s.data(), (uint32_t)s.size()); }
[[maybe_unused]] static std::string jsonEscape(const std::string& s) {
  std::string o;
  for (char c : s) {
    if (c == '"' || c == '\\') { o += '\\'; o += c; }
    else if ((unsigned char)c < 0x20) { char b[8]; snprintf(b, sizeof b, "\\u%04x", c); o += b; }
    else o += c;
  }
  return o;
}

// ---------------------------------------------------------------- conversion (platform independent)

/** IEEE 754 binary16 → float (DXGI_FORMAT_R16G16B16A16_FLOAT samples). */
static float halfToFloat(uint16_t h) {
  const uint32_t sign = (h >> 15) & 1, exp = (h >> 10) & 0x1f, man = h & 0x3ff;
  float v;
  if (exp == 0) v = std::ldexp((float)man, -24);                       // zero and subnormals
  else if (exp == 31) v = man ? NAN : INFINITY;
  else v = std::ldexp((float)(man | 0x400), (int)exp - 25);
  return sign ? -v : v;
}

/** scRGB level (1.0 = 80 cd/m²) → PQ code 0…1 (BT.2100 inverse EOTF, 1.0 = 10 000 cd/m²). */
static float scrgbToPq(float v) {
  if (!(v > 0.0f)) return 0.0f;                                         // negatives and NaN
  const float y = std::min(v * 80.0f / 10000.0f, 1.0f);
  const float m1 = 0.1593017578125f, m2 = 78.84375f, c1 = 0.8359375f, c2 = 18.8515625f, c3 = 18.6875f;
  const float yp = std::pow(y, m1);
  return std::pow((c1 + c2 * yp) / (1.0f + c3 * yp), m2);
}

static uint16_t toU16(float x) { return (uint16_t)(std::min(std::max(x, 0.0f), 1.0f) * 65535.0f + 0.5f); }

/** Whole reduction factor so the result stays ≥ maxWidth; 1 = keep. */
static int reduceFactor(int w, int maxWidth) { return maxWidth > 0 && w >= 2 * maxWidth ? w / maxWidth : 1; }

/**
 * scRGB half-float RGBA (row pitch in bytes) → PQ rgb48le, averaging k×k pixels in linear light first.
 * Output size is (w/k)×(h/k).
 */
static void scrgbToPq48(const uint8_t* src, size_t pitch, int w, int h, int k, std::vector<uint8_t>& out, int& ow, int& oh) {
  ow = w / k; oh = h / k;
  out.resize((size_t)ow * oh * 6);
  uint16_t* o = reinterpret_cast<uint16_t*>(out.data());
  const float inv = 1.0f / (float)(k * k);
  for (int y = 0; y < oh; y++) {
    for (int x = 0; x < ow; x++) {
      float acc[3] = { 0, 0, 0 };
      for (int dy = 0; dy < k; dy++) {
        const uint16_t* row = reinterpret_cast<const uint16_t*>(src + (size_t)(y * k + dy) * pitch) + (size_t)x * k * 4;
        for (int dx = 0; dx < k; dx++) for (int c = 0; c < 3; c++) {
          const float f = halfToFloat(row[dx * 4 + c]);
          acc[c] += std::isfinite(f) ? f : 0.0f;
        }
      }
      uint16_t* p = o + ((size_t)y * ow + x) * 3;
      for (int c = 0; c < 3; c++) p[c] = toU16(scrgbToPq(acc[c] * inv));
    }
  }
}

/** DXGI_FORMAT_R10G10B10A2_UNORM (HDR10 PQ already) → rgb48le, 10-bit codes replicated into 16 bit; k×k mean on the codes. */
static void rgb10a2To48(const uint8_t* src, size_t pitch, int w, int h, int k, std::vector<uint8_t>& out, int& ow, int& oh) {
  ow = w / k; oh = h / k;
  out.resize((size_t)ow * oh * 6);
  uint16_t* o = reinterpret_cast<uint16_t*>(out.data());
  const uint32_t n = (uint32_t)k * k;
  for (int y = 0; y < oh; y++) for (int x = 0; x < ow; x++) {
    uint32_t acc[3] = { 0, 0, 0 };
    for (int dy = 0; dy < k; dy++) {
      const uint32_t* row = reinterpret_cast<const uint32_t*>(src + (size_t)(y * k + dy) * pitch) + (size_t)x * k;
      for (int dx = 0; dx < k; dx++) { const uint32_t v = row[dx]; acc[0] += v & 0x3ff; acc[1] += (v >> 10) & 0x3ff; acc[2] += (v >> 20) & 0x3ff; }
    }
    uint16_t* p = o + ((size_t)y * ow + x) * 3;
    for (int c = 0; c < 3; c++) { const uint32_t code = (acc[c] + n / 2) / n; p[c] = (uint16_t)((code << 6) | (code >> 4)); }
  }
}

/** BGRA8 → tight BGRA rows, k×k box mean (codes averaged as is, like any 8-bit scaler). */
static void bgraReduce(const uint8_t* src, size_t pitch, int w, int h, int k, std::vector<uint8_t>& out, int& ow, int& oh) {
  ow = w / k; oh = h / k;
  out.resize((size_t)ow * oh * 4);
  const uint32_t n = (uint32_t)k * k;
  for (int y = 0; y < oh; y++) for (int x = 0; x < ow; x++) {
    uint32_t acc[3] = { 0, 0, 0 };
    for (int dy = 0; dy < k; dy++) {
      const uint8_t* row = src + (size_t)(y * k + dy) * pitch + (size_t)x * k * 4;
      for (int dx = 0; dx < k; dx++) { acc[0] += row[dx * 4]; acc[1] += row[dx * 4 + 1]; acc[2] += row[dx * 4 + 2]; }
    }
    uint8_t* p = out.data() + ((size_t)y * ow + x) * 4;
    p[0] = (uint8_t)((acc[0] + n / 2) / n); p[1] = (uint8_t)((acc[1] + n / 2) / n); p[2] = (uint8_t)((acc[2] + n / 2) / n); p[3] = 255;
  }
}

static int selftest() {
  bool ok = true;
  auto close_ = [](double a, double b, double tol) { return std::fabs(a - b) <= tol; };
  // half precision: 1.0, -2.0, 65504 (largest), 2^-24 (smallest subnormal), 0.5
  ok = ok && halfToFloat(0x3C00) == 1.0f && halfToFloat(0xC000) == -2.0f && halfToFloat(0x7BFF) == 65504.0f && halfToFloat(0x0001) == std::ldexp(1.0f, -24) && halfToFloat(0x3800) == 0.5f && halfToFloat(0) == 0.0f;
  // PQ: 0 → 0, 10 000 cd/m² (scRGB 125) → 1, 100 cd/m² (scRGB 1.25) → 0.508, 203 cd/m² → 0.581 (BT.2408 reference white)
  ok = ok && scrgbToPq(0.0f) == 0.0f && scrgbToPq(-1.0f) == 0.0f && close_(scrgbToPq(125.0f), 1.0, 1e-4) && close_(scrgbToPq(300.0f), 1.0, 1e-4)
    && close_(scrgbToPq(1.25f), 0.5081, 1e-3) && close_(scrgbToPq(203.0f / 80.0f), 0.5807, 1e-3);
  // 2×2 block of scRGB: three 0.0 and one 4.0 → linear mean 1.0 (80 cd/m²), not the mean of the PQ codes
  std::vector<uint16_t> px(2 * 2 * 4, 0);
  px[0] = 0x4400; px[1] = 0x4400; px[2] = 0x4400;                       // 4.0
  std::vector<uint8_t> out; int ow = 0, oh = 0;
  scrgbToPq48(reinterpret_cast<const uint8_t*>(px.data()), 2 * 4 * 2, 2, 2, 2, out, ow, oh);
  const uint16_t* r = reinterpret_cast<const uint16_t*>(out.data());
  const double want = scrgbToPq(1.0f) * 65535.0;
  ok = ok && ow == 1 && oh == 1 && out.size() == 6 && close_(r[0], want, 1.0) && close_(r[1], want, 1.0) && close_(r[2], want, 1.0);
  // no reduction keeps the size and maps every component on its own: (1, 0, 65504) and (-2, 1, 1)
  std::vector<uint16_t> two = { 0x3C00, 0x0000, 0x7BFF, 0x3C00, 0xC000, 0x3C00, 0x3C00, 0x3C00 };
  scrgbToPq48(reinterpret_cast<const uint8_t*>(two.data()), 16, 2, 1, 1, out, ow, oh);
  r = reinterpret_cast<const uint16_t*>(out.data());
  ok = ok && ow == 2 && oh == 1 && close_(r[0], want, 1.0) && r[1] == 0 && r[2] == 65535 && r[3] == 0 && close_(r[4], want, 1.0) && close_(r[5], want, 1.0);
  // R10G10B10A2: R = 1023, G = 0, B = 512 → 65535, 0, (512 << 6 | 512 >> 4)
  uint32_t v = 1023u | (0u << 10) | (512u << 20);
  rgb10a2To48(reinterpret_cast<const uint8_t*>(&v), 4, 1, 1, 1, out, ow, oh);
  r = reinterpret_cast<const uint16_t*>(out.data());
  ok = ok && r[0] == 65535 && r[1] == 0 && r[2] == (uint16_t)((512 << 6) | (512 >> 4));
  // BGRA8 2×2, k = 2: (10,20,30) and (30,40,50) in both rows → (20,30,40)
  const uint8_t bg2[16] = { 10, 20, 30, 255, 30, 40, 50, 255, 10, 20, 30, 255, 30, 40, 50, 255 };
  bgraReduce(bg2, 8, 2, 2, 2, out, ow, oh);
  ok = ok && ow == 1 && oh == 1 && out[0] == 20 && out[1] == 30 && out[2] == 40 && out[3] == 255;
  ok = ok && reduceFactor(3840, 960) == 4 && reduceFactor(1920, 960) == 2 && reduceFactor(1280, 960) == 1 && reduceFactor(3840, 0) == 1;
  printf("{\"ok\":%s}\n", ok ? "true" : "false");
  return ok ? 0 : 1;
}

// ---------------------------------------------------------------- Windows: outputs and duplication

#ifdef _WIN32

template <typename T> static void release(T*& p) { if (p) { p->Release(); p = nullptr; } }
static std::string narrow(const wchar_t* w) {
  if (!w || !*w) return "";
  const int n = WideCharToMultiByte(CP_UTF8, 0, w, -1, nullptr, 0, nullptr, nullptr);
  std::string s((size_t)(n > 0 ? n - 1 : 0), '\0');
  if (n > 1) WideCharToMultiByte(CP_UTF8, 0, w, -1, &s[0], n, nullptr, nullptr);
  return s;
}

struct OutputInfo {
  int index = 0;
  std::string name, adapter;
  int width = 0, height = 0, x = 0, y = 0;
  bool hdr = false, primary = false;
  std::string colorSpace;
  float maxNits = 0, minNits = 0, fullFrameNits = 0;
  int bitsPerColor = 0;
  UINT adapterIndex = 0, outputIndex = 0;
};

static const char* colorSpaceName(DXGI_COLOR_SPACE_TYPE c) {
  switch (c) {
    case DXGI_COLOR_SPACE_RGB_FULL_G22_NONE_P709: return "sdr-srgb";
    case DXGI_COLOR_SPACE_RGB_FULL_G10_NONE_P709: return "scrgb";
    case DXGI_COLOR_SPACE_RGB_FULL_G2084_NONE_P2020: return "hdr10";
    default: return "other";
  }
}

/** All attached outputs over all adapters, with the colour space Windows composes them in. */
static std::vector<OutputInfo> enumerateOutputs() {
  std::vector<OutputInfo> list;
  IDXGIFactory1* f = nullptr;
  if (FAILED(CreateDXGIFactory1(__uuidof(IDXGIFactory1), (void**)&f))) return list;
  int index = 0;
  for (UINT a = 0;; a++) {
    IDXGIAdapter1* ad = nullptr;
    if (f->EnumAdapters1(a, &ad) == DXGI_ERROR_NOT_FOUND) break;
    DXGI_ADAPTER_DESC1 ad1 = {};
    ad->GetDesc1(&ad1);
    if (ad1.Flags & DXGI_ADAPTER_FLAG_SOFTWARE) { release(ad); continue; }
    for (UINT o = 0;; o++) {
      IDXGIOutput* out = nullptr;
      if (ad->EnumOutputs(o, &out) == DXGI_ERROR_NOT_FOUND) break;
      OutputInfo i;
      i.index = index++; i.adapterIndex = a; i.outputIndex = o; i.adapter = narrow(ad1.Description);
      IDXGIOutput6* o6 = nullptr;
      if (SUCCEEDED(out->QueryInterface(__uuidof(IDXGIOutput6), (void**)&o6))) {
        DXGI_OUTPUT_DESC1 d = {};
        if (SUCCEEDED(o6->GetDesc1(&d))) {
          i.name = narrow(d.DeviceName);
          i.x = d.DesktopCoordinates.left; i.y = d.DesktopCoordinates.top;
          i.width = d.DesktopCoordinates.right - d.DesktopCoordinates.left; i.height = d.DesktopCoordinates.bottom - d.DesktopCoordinates.top;
          i.hdr = d.ColorSpace == DXGI_COLOR_SPACE_RGB_FULL_G2084_NONE_P2020 || d.ColorSpace == DXGI_COLOR_SPACE_RGB_FULL_G10_NONE_P709;
          i.colorSpace = colorSpaceName(d.ColorSpace);
          i.maxNits = d.MaxLuminance; i.minNits = d.MinLuminance; i.fullFrameNits = d.MaxFullFrameLuminance; i.bitsPerColor = (int)d.BitsPerColor;
        }
        release(o6);
      } else {
        DXGI_OUTPUT_DESC d = {};
        if (SUCCEEDED(out->GetDesc(&d))) {
          i.name = narrow(d.DeviceName);
          i.x = d.DesktopCoordinates.left; i.y = d.DesktopCoordinates.top;
          i.width = d.DesktopCoordinates.right - d.DesktopCoordinates.left; i.height = d.DesktopCoordinates.bottom - d.DesktopCoordinates.top;
          i.colorSpace = "sdr-srgb";
        }
      }
      i.primary = i.x == 0 && i.y == 0;
      list.push_back(i);
      release(out);
    }
    release(ad);
  }
  release(f);
  return list;
}

static int listOutputs() {
  const std::vector<OutputInfo> outs = enumerateOutputs();
  std::string s = "{\"ok\":true,\"outputs\":[";
  for (size_t k = 0; k < outs.size(); k++) {
    const OutputInfo& i = outs[k];
    char b[260];
    snprintf(b, sizeof b, ",\"width\":%d,\"height\":%d,\"x\":%d,\"y\":%d,\"hdr\":%s,\"primary\":%s,\"maxNits\":%.0f,\"minNits\":%.4f,\"fullFrameNits\":%.0f,\"bits\":%d}",
      i.width, i.height, i.x, i.y, i.hdr ? "true" : "false", i.primary ? "true" : "false", i.maxNits, i.minNits, i.fullFrameNits, i.bitsPerColor);
    if (k) s += ",";
    s += "{\"index\":" + std::to_string(i.index) + ",\"name\":\"" + jsonEscape(i.name) + "\",\"adapter\":\"" + jsonEscape(i.adapter) + "\",\"colorSpace\":\"" + i.colorSpace + "\"" + b;
  }
  s += "]}";
  printf("%s\n", s.c_str());
  return 0;
}

/** One duplication session of an output; reopened after DXGI_ERROR_ACCESS_LOST (mode change, HDR switch, UAC, lock screen). */
struct Duplication {
  ID3D11Device* dev = nullptr;
  ID3D11DeviceContext* ctx = nullptr;
  IDXGIOutputDuplication* dup = nullptr;
  ID3D11Texture2D* staging = nullptr;
  DXGI_FORMAT format = DXGI_FORMAT_UNKNOWN;
  int width = 0, height = 0;
  OutputInfo info;
  ~Duplication() { close(); }
  void close() { release(staging); release(dup); release(ctx); release(dev); }
};

/** Opens the duplication; HDR outputs ask for FP16 scRGB (then 10-bit), SDR outputs for 8-bit BGRA. Returns an error text or "". */
static std::string openDuplication(int index, Duplication& d) {
  d.close();
  const std::vector<OutputInfo> outs = enumerateOutputs();
  if (index < 0 || index >= (int)outs.size()) return "no such output";
  d.info = outs[index];
  IDXGIFactory1* f = nullptr;
  if (FAILED(CreateDXGIFactory1(__uuidof(IDXGIFactory1), (void**)&f))) return "DXGI not available";
  IDXGIAdapter1* ad = nullptr;
  IDXGIOutput* out = nullptr;
  std::string err;
  if (FAILED(f->EnumAdapters1(d.info.adapterIndex, &ad)) || FAILED(ad->EnumOutputs(d.info.outputIndex, &out))) err = "output is gone";
  release(f);
  if (err.empty()) {
    const D3D_FEATURE_LEVEL levels[] = { D3D_FEATURE_LEVEL_11_1, D3D_FEATURE_LEVEL_11_0 };
    D3D_FEATURE_LEVEL got;
    if (FAILED(D3D11CreateDevice(ad, D3D_DRIVER_TYPE_UNKNOWN, nullptr, 0, levels, 2, D3D11_SDK_VERSION, &d.dev, &got, &d.ctx))) err = "Direct3D 11 device cannot be created";
  }
  if (err.empty()) {
    IDXGIOutput5* o5 = nullptr;
    HRESULT hr = out->QueryInterface(__uuidof(IDXGIOutput5), (void**)&o5);
    if (SUCCEEDED(hr)) {
      // DuplicateOutput1 takes the first format of the list the system can deliver without converting the content
      const DXGI_FORMAT hdr[] = { DXGI_FORMAT_R16G16B16A16_FLOAT, DXGI_FORMAT_R10G10B10A2_UNORM };
      const DXGI_FORMAT sdr[] = { DXGI_FORMAT_B8G8R8A8_UNORM };
      hr = d.info.hdr ? o5->DuplicateOutput1(d.dev, 0, 2, hdr, &d.dup) : o5->DuplicateOutput1(d.dev, 0, 1, sdr, &d.dup);
      release(o5);
    } else {
      IDXGIOutput1* o1 = nullptr;                                    // Windows 8.1 and older: 8 bit only
      hr = out->QueryInterface(__uuidof(IDXGIOutput1), (void**)&o1);
      if (SUCCEEDED(hr)) { hr = o1->DuplicateOutput(d.dev, &d.dup); release(o1); }
    }
    if (FAILED(hr)) {
      if (hr == DXGI_ERROR_NOT_CURRENTLY_AVAILABLE) err = "too many desktop duplications are open on this system";
      else if (hr == E_ACCESSDENIED) err = "no access to the desktop (secure desktop, lock screen or UAC prompt)";
      else if (hr == DXGI_ERROR_UNSUPPORTED) err = "this graphics adapter cannot duplicate the output";
      else { char b[64]; snprintf(b, sizeof b, "desktop duplication failed (0x%08lx)", (unsigned long)hr); err = b; }
    }
  }
  if (err.empty()) {
    DXGI_OUTDUPL_DESC dd = {};
    d.dup->GetDesc(&dd);
    d.format = dd.ModeDesc.Format;
    d.width = (int)dd.ModeDesc.Width; d.height = (int)dd.ModeDesc.Height;
    D3D11_TEXTURE2D_DESC td = {};
    td.Width = dd.ModeDesc.Width; td.Height = dd.ModeDesc.Height; td.MipLevels = 1; td.ArraySize = 1; td.Format = dd.ModeDesc.Format;
    td.SampleDesc.Count = 1; td.Usage = D3D11_USAGE_STAGING; td.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
    if (FAILED(d.dev->CreateTexture2D(&td, nullptr, &d.staging))) err = "staging texture cannot be created";
  }
  release(out); release(ad);
  if (!err.empty()) d.close();
  return err;
}

static std::string describe(const Duplication& d, int w, int h, int fps, const char* pixel, const char* transfer, const char* primaries) {
  char b[900];
  snprintf(b, sizeof b, "{\"width\":%d,\"height\":%d,\"sourceWidth\":%d,\"sourceHeight\":%d,\"fpsNum\":%d,\"fpsDen\":1,\"pixel\":\"%s\",\"range\":\"pc\",\"transfer\":\"%s\",\"primaries\":\"%s\",\"matrix\":\"rgb\","
    "\"interlaced\":false,\"colorSpace\":\"%s\",\"maxNits\":%.0f,\"minNits\":%.4f,\"name\":\"%s\"}",
    w, h, d.width, d.height, fps, pixel, transfer, primaries, d.info.colorSpace.c_str(), d.info.maxNits, d.info.minNits, jsonEscape(d.info.name).c_str());
  return b;
}

static void fatal(const std::string& why) {
  writeText("ERR ", "{\"code\":\"wincap.open\",\"message\":\"" + jsonEscape(why) + "\",\"params\":{\"why\":\"" + jsonEscape(why) + "\"}}");
}

static int capture(int index, int maxWidth, int fps) {
  fps = std::min(std::max(fps, 1), 120);
  SetProcessDPIAware();                                              // desktop coordinates in physical pixels
  Duplication d;
  const std::string err = openDuplication(index, d);
  if (!err.empty()) { fatal(err); return 2; }
  const auto interval = std::chrono::microseconds(1000000 / fps);
  auto next = std::chrono::steady_clock::now();
  std::vector<uint8_t> pic;
  std::string lastInfo;
  bool dirty = false, have = false;
  auto lastSend = std::chrono::steady_clock::now();
  int64_t sent = 0, lastCount = 0, changes = 0;
  auto lastStats = std::chrono::steady_clock::now();
  for (;;) {
    // wait for the next change, at most until the next picture time
    const auto now = std::chrono::steady_clock::now();
    const int waitMs = (int)std::max<int64_t>(0, std::chrono::duration_cast<std::chrono::milliseconds>(next - now).count());
    DXGI_OUTDUPL_FRAME_INFO fi = {};
    IDXGIResource* res = nullptr;
    const HRESULT hr = d.dup->AcquireNextFrame((UINT)waitMs, &fi, &res);
    if (hr == S_OK) {
      if (fi.LastPresentTime.QuadPart != 0 && res) {                 // 0 = only the pointer moved
        ID3D11Texture2D* tex = nullptr;
        if (SUCCEEDED(res->QueryInterface(__uuidof(ID3D11Texture2D), (void**)&tex))) { d.ctx->CopyResource(d.staging, tex); release(tex); dirty = true; changes++; }
      }
      release(res);
      d.dup->ReleaseFrame();
    } else if (hr == DXGI_ERROR_ACCESS_LOST) {
      writeText("STAT", "{\"code\":\"wincap.reopen\",\"message\":\"display mode changed – reopening the capture\"}");
      std::string e;
      for (int k = 0; k < 50; k++) { e = openDuplication(index, d); if (e.empty()) break; Sleep(200); }
      if (!e.empty()) { fatal(e); return 3; }
      dirty = false; have = false;
      continue;
    } else if (hr != DXGI_ERROR_WAIT_TIMEOUT) {
      char b[160]; snprintf(b, sizeof b, "{\"code\":\"wincap.lost\",\"message\":\"desktop duplication stopped (0x%08lx)\"}", (unsigned long)hr);
      writeText("ERR ", b); return 3;
    }
    const auto t = std::chrono::steady_clock::now();
    if (t < next) continue;
    next = (t - next > interval * 3) ? t + interval : next + interval;
    // a changed picture is converted; an unchanged one is repeated once a second so the scopes stay alive
    if (dirty) {
      D3D11_MAPPED_SUBRESOURCE m = {};
      if (FAILED(d.ctx->Map(d.staging, 0, D3D11_MAP_READ, 0, &m))) continue;
      const int k = reduceFactor(d.width, maxWidth);
      int ow = 0, oh = 0;
      const char *pixel, *transfer, *primaries;
      const uint8_t* src = (const uint8_t*)m.pData;
      if (d.format == DXGI_FORMAT_R16G16B16A16_FLOAT) { scrgbToPq48(src, m.RowPitch, d.width, d.height, k, pic, ow, oh); pixel = "rgb48le"; transfer = "smpte2084"; primaries = "bt709"; }
      else if (d.format == DXGI_FORMAT_R10G10B10A2_UNORM) { rgb10a2To48(src, m.RowPitch, d.width, d.height, k, pic, ow, oh); pixel = "rgb48le"; transfer = "smpte2084"; primaries = "bt2020"; }
      else { bgraReduce(src, m.RowPitch, d.width, d.height, k, pic, ow, oh); pixel = "bgra"; transfer = "iec61966-2-1"; primaries = "bt709"; }
      d.ctx->Unmap(d.staging, 0);
      const std::string info = describe(d, ow, oh, fps, pixel, transfer, primaries);
      if (info != lastInfo) { writeText("INFO", info); lastInfo = info; }
      dirty = false; have = true;
    } else if (!have || t - lastSend < std::chrono::seconds(1)) {
      continue;
    }
    writeRecord("FRAM", pic.data(), (uint32_t)pic.size());
    lastSend = t; sent++;
    if (t - lastStats >= std::chrono::seconds(1)) {
      const double secs = std::chrono::duration<double>(t - lastStats).count();
      char b[240];
      snprintf(b, sizeof b, "{\"code\":\"wincap.stats\",\"message\":\"capture counters\",\"params\":{\"fps\":%.1f,\"changes\":%lld}}", (sent - lastCount) / secs, (long long)changes);
      lastCount = sent; changes = 0; lastStats = t;
      writeText("STAT", b);
    }
  }
}

#else  // not Windows

static int listOutputs() {
  printf("{\"ok\":false,\"code\":\"wincap.windowsOnly\",\"error\":\"HDR screen capture through DXGI works on Windows only\",\"outputs\":[]}\n");
  return 0;
}
static int capture(int, int, int) {
  writeText("ERR ", "{\"code\":\"wincap.windowsOnly\",\"message\":\"HDR screen capture through DXGI works on Windows only\"}");
  return 2;
}

#endif

int main(int argc, char** argv) {
#ifdef _WIN32
  _setmode(_fileno(stdout), _O_BINARY);
#endif
  if (argc >= 2 && std::strcmp(argv[1], "--list") == 0) return listOutputs();
  if (argc >= 3 && std::strcmp(argv[1], "--capture") == 0) {
    int width = 0, fps = 30;
    for (int i = 3; i + 1 < argc; i++) {
      if (std::strcmp(argv[i], "--width") == 0) width = std::atoi(argv[i + 1]);
      if (std::strcmp(argv[i], "--fps") == 0) fps = std::atoi(argv[i + 1]);
    }
    return capture(std::atoi(argv[2]), width < 0 ? 0 : width, fps);
  }
  if (argc >= 2 && std::strcmp(argv[1], "--selftest") == 0) return selftest();
  fprintf(stderr, "usage: lz-wincap --list | --capture <output index> [--width N] [--fps N] | --selftest\n");
  return 1;
}
