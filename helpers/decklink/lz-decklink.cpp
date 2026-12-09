// lz-decklink – Blackmagic DeckLink / UltraStudio capture helper for the lz-scopes bridge.
//
//   lz-decklink --list                       one JSON line: {"ok":true,"devices":[…]} or {"ok":false,"error":"…"}
//   lz-decklink --reference <index>          one JSON line: genlock/reference status (#72), see reference()
//   lz-decklink --capture <index> [--bits 8|10] [--input sdi|hdmi|optical|component|composite|svideo] [--audio 0|2|8|16|32|64]
//                                            --audio n: embedded sound, up to n channels (AUDI records, see sendAudio)
//                                            helper protocol on stdout (docs/frame-protocol.md):
//                                            INFO / FRAM / STAT / ERR records
//
// Pixel formats: YCbCr input → v210 (10 bit) or UYVY (8 bit) unchanged; RGB 4:4:4 input →
// bmdFormat10BitRGB ('r210', SMPTE levels 64–940) converted here to full-range rgb48le.
// Input format detection (bmdVideoInputEnableFormatDetection) re-enables the input on
// every change and sends a new INFO record.
//
// Built against the DeckLink SDK headers (Desktop Video SDK, free download from Blackmagic
// Design after registration – not part of this repository). See README.md next to this file.
//
// STATUS: run on macOS 26 with an UltraStudio Recorder 3G (Thunderbolt, Desktop Video 16.5):
// list, capture v210 1080p25 over SDI, RP 188 timecode, VANC. Windows and Linux branches are
// compiled in CI and not run with hardware (#116).

#ifdef _WIN32
#include <windows.h>
#endif
#include "DeckLinkAPI.h"

#include <atomic>
#include <chrono>
#include <condition_variable>
#include <deque>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif

// ---------------------------------------------------------------- output (helper protocol)

static std::mutex g_out;

static void rawWrite(const char tag[4], const void* data, uint32_t len) {
  std::lock_guard<std::mutex> lock(g_out);
  uint8_t head[8];
  std::memcpy(head, tag, 4);
  head[4] = len & 0xff; head[5] = (len >> 8) & 0xff; head[6] = (len >> 16) & 0xff; head[7] = (len >> 24) & 0xff;
  if (fwrite(head, 1, 8, stdout) != 8 || (len && fwrite(data, 1, len, stdout) != len)) std::exit(0); // bridge closed the pipe
  fflush(stdout);
}

// During capture, records go through a writer thread: the driver hands out at most 12 buffers and
// delivers them in order, so a callback blocked on a full pipe (bridge busy for a moment) would
// build a queue of old pictures in the driver – up to 12 frames of extra latency that never drains
// at 1×. Here the newest picture wins: an unwritten FRAM is replaced by the next one (counted in
// g_skipped); sound, INFO, TIME, VANC are never dropped. Analysis of Desktop Video 16.5, #116.
struct Record { char tag[4]; std::vector<uint8_t> data; IDeckLinkVideoInputFrame* frame = nullptr; const void* ptr = nullptr; uint32_t len = 0; };
static std::mutex g_qLock;
static std::condition_variable g_qCv;
static std::deque<Record> g_queue;
static std::atomic<bool> g_async{false};
static std::atomic<uint32_t> g_skipped{0};

static void enqueue(Record&& r) {
  std::lock_guard<std::mutex> lock(g_qLock);
  if (std::memcmp(r.tag, "FRAM", 4) == 0)
    for (auto it = g_queue.begin(); it != g_queue.end(); ++it)
      if (std::memcmp(it->tag, "FRAM", 4) == 0) { if (it->frame) it->frame->Release(); g_queue.erase(it); g_skipped++; break; }
  g_queue.push_back(std::move(r));
  g_qCv.notify_one();
}

static void writerLoop() {
  for (;;) {
    Record r;
    {
      std::unique_lock<std::mutex> lock(g_qLock);
      g_qCv.wait(lock, [] { return !g_queue.empty(); });
      r = std::move(g_queue.front());
      g_queue.pop_front();
    }
    if (r.frame) { rawWrite(r.tag, r.ptr, r.len); r.frame->Release(); }
    else rawWrite(r.tag, r.data.data(), (uint32_t)r.data.size());
  }
}

static void writeRecord(const char tag[4], const void* data, uint32_t len) {
  if (!g_async) return rawWrite(tag, data, len);
  Record r;
  std::memcpy(r.tag, tag, 4);
  r.data.assign(static_cast<const uint8_t*>(data), static_cast<const uint8_t*>(data) + len);
  enqueue(std::move(r));
}
/** FRAM straight from the driver's buffer, without a copy: the frame stays referenced until written. */
static void writeFrame(IDeckLinkVideoInputFrame* frame, const void* data, uint32_t len) {
  if (!g_async) return rawWrite("FRAM", data, len);
  frame->AddRef();
  Record r;
  std::memcpy(r.tag, "FRAM", 4);
  r.frame = frame; r.ptr = data; r.len = len;
  enqueue(std::move(r));
}
static void writeText(const char tag[4], const std::string& s) { writeRecord(tag, s.data(), (uint32_t)s.size()); }

static std::string jsonEscape(const std::string& s) {
  std::string o;
  for (char c : s) {
    if (c == '"' || c == '\\') { o += '\\'; o += c; }
    else if ((unsigned char)c < 0x20) { char b[8]; snprintf(b, sizeof b, "\\u%04x", c); o += b; }
    else o += c;
  }
  return o;
}

// ---------------------------------------------------------------- platform strings

#if defined(__APPLE__)
typedef bool DLBool;
typedef CFStringRef DLString;
static std::string toStd(DLString s) {
  if (!s) return "";
  char buf[512];
  std::string out = CFStringGetCString(s, buf, sizeof buf, kCFStringEncodingUTF8) ? buf : "";
  CFRelease(s);
  return out;
}
#elif defined(_WIN32)
typedef BOOL DLBool;
typedef BSTR DLString;
static std::string toStd(DLString s) {
  if (!s) return "";
  int n = WideCharToMultiByte(CP_UTF8, 0, s, -1, nullptr, 0, nullptr, nullptr);
  std::string out(n > 0 ? n - 1 : 0, '\0');
  if (n > 1) WideCharToMultiByte(CP_UTF8, 0, s, -1, &out[0], n, nullptr, nullptr);
  SysFreeString(s);
  return out;
}
#else
typedef bool DLBool;
typedef const char* DLString;
static std::string toStd(DLString s) {
  if (!s) return "";
  std::string out(s);
  free((void*)s);
  return out;
}
#endif

static IDeckLinkIterator* createIterator() {
#ifdef _WIN32
  IDeckLinkIterator* it = nullptr;
  if (FAILED(CoInitializeEx(nullptr, COINIT_MULTITHREADED))) return nullptr;
  if (FAILED(CoCreateInstance(CLSID_CDeckLinkIterator, nullptr, CLSCTX_ALL, IID_IDeckLinkIterator, (void**)&it))) return nullptr;
  return it;
#else
  return CreateDeckLinkIteratorInstance(); // DeckLinkAPIDispatch.cpp: nullptr without Desktop Video
#endif
}

static std::vector<IDeckLink*> allDevices() {
  std::vector<IDeckLink*> list;
  IDeckLinkIterator* it = createIterator();
  if (!it) return list;
  IDeckLink* d = nullptr;
  while (it->Next(&d) == S_OK) list.push_back(d);
  it->Release();
  return list;
}

// ---------------------------------------------------------------- input connectors

struct Connector { const char* name; int64_t bit; };
static const Connector CONNECTORS[] = {
  { "sdi", bmdVideoConnectionSDI }, { "hdmi", bmdVideoConnectionHDMI }, { "optical", bmdVideoConnectionOpticalSDI },
  { "component", bmdVideoConnectionComponent }, { "composite", bmdVideoConnectionComposite }, { "svideo", bmdVideoConnectionSVideo },
};

/** JSON array of the device's video input connectors, e.g. ["sdi","hdmi"]. */
static std::string inputsJson(IDeckLinkProfileAttributes* attr) {
  int64_t conns = 0;
  std::string out = "[";
  if (attr && attr->GetInt(BMDDeckLinkVideoInputConnections, &conns) == S_OK)
    for (const Connector& c : CONNECTORS) if (conns & c.bit) { if (out.size() > 1) out += ","; out += std::string("\"") + c.name + "\""; }
  return out + "]";
}

/** Current input connector from the driver configuration (set in Desktop Video Setup), "" if unknown. */
static std::string currentInput(IDeckLink* d) {
  IDeckLinkConfiguration* cfg = nullptr;
  std::string out;
  if (d->QueryInterface(IID_IDeckLinkConfiguration, (void**)&cfg) == S_OK) {
    int64_t v = 0;
    if (cfg->GetInt(bmdDeckLinkConfigVideoInputConnection, &v) == S_OK)
      for (const Connector& c : CONNECTORS) if (v == c.bit) out = c.name;
    cfg->Release();
  }
  return out;
}

// ---------------------------------------------------------------- --list

static int listDevices() {
  IDeckLinkIterator* it = createIterator();
  if (!it) {
    printf("{\"ok\":false,\"code\":\"decklink.noDriver\",\"error\":\"Blackmagic Desktop Video is not installed (DeckLink driver missing)\"}\n");
    return 0;
  }
  it->Release();
  std::string out = "{\"ok\":true,\"devices\":[";
  int index = 0;
  for (IDeckLink* d : allDevices()) {
    DLString name = nullptr;
    d->GetDisplayName(&name);
    bool detect = false, canInput = false;
    std::string inputs = "[]";
    IDeckLinkProfileAttributes* attr = nullptr;
    if (d->QueryInterface(IID_IDeckLinkProfileAttributes, (void**)&attr) == S_OK) {
      DLBool f = false;
      if (attr->GetFlag(BMDDeckLinkSupportsInputFormatDetection, &f) == S_OK) detect = f;
      int64_t io = 0;
      if (attr->GetInt(BMDDeckLinkVideoIOSupport, &io) == S_OK) canInput = (io & bmdDeviceSupportsCapture) != 0;
      inputs = inputsJson(attr);
      attr->Release();
    }
    const std::string cur = currentInput(d);
    if (index) out += ",";
    out += "{\"index\":" + std::to_string(index) + ",\"name\":\"" + jsonEscape(toStd(name)) + "\",\"formatDetection\":" + (detect ? "true" : "false") + ",\"capture\":" + (canInput ? "true" : "false")
      + ",\"inputs\":" + inputs + (cur.empty() ? "" : ",\"input\":\"" + cur + "\"") + "}";
    d->Release();
    index++;
  }
  out += "]}";
  printf("%s\n", out.c_str());
  return 0;
}

// ---------------------------------------------------------------- capture

class Capture : public IDeckLinkInputCallback {
 public:
  Capture(IDeckLinkInput* in, bool tenBit, int audioChannels) : input_(in), tenBit_(tenBit), audioChannels_(audioChannels) {}

  // IUnknown (the object lives for the whole process)
  HRESULT STDMETHODCALLTYPE QueryInterface(REFIID, LPVOID* ppv) override { *ppv = nullptr; return E_NOINTERFACE; }
  ULONG STDMETHODCALLTYPE AddRef() override { return ++refs_; }
  ULONG STDMETHODCALLTYPE Release() override { return --refs_; }

  HRESULT STDMETHODCALLTYPE VideoInputFormatChanged(BMDVideoInputFormatChangedEvents, IDeckLinkDisplayMode* mode, BMDDetectedVideoInputFormatFlags flags) override {
    const bool rgb = (flags & bmdDetectedVideoInputRGB444) != 0;
    const BMDPixelFormat pf = rgb ? bmdFormat10BitRGB : (tenBit_ ? bmdFormat10BitYUV : bmdFormat8BitYUV);
    // 1080p25 and 1080PsF25 are the same picture on the wire; with format detection the driver
    // flips between them on every frame (UltraStudio Recorder 3G, Desktop Video 16.5). Re-enabling
    // the input each time restarted the bridge's ffmpeg per frame – keep the current mode instead.
    if (sameProgressive(mode, pf)) return S_OK;
    // Same display mode and pixel format: nothing to re-enable. The SDK restarts capture only "if
    // the video mode or pixel format has changed". With 8 bit on a 10-bit wire (1080i50, #220) the
    // driver keeps reporting the detected depth/colorspace; re-enabling the input on every report
    // restarted the bridge's ffmpeg and starved the page.
    if (sameMode(mode, pf)) return S_OK;
    input_->PauseStreams();
    input_->EnableVideoInput(mode->GetDisplayMode(), pf, bmdVideoInputEnableFormatDetection);
    input_->FlushStreams();
    setMode(mode, pf);
    input_->StartStreams();
    return S_OK;
  }

  HRESULT STDMETHODCALLTYPE VideoInputFrameArrived(IDeckLinkVideoInputFrame* frame, IDeckLinkAudioInputPacket* audio) override {
    // sound first: it also arrives for frames the bridge may skip, and must have no gaps
    if (audio && audioChannels_ && !(frame && (frame->GetFlags() & bmdFrameHasNoInputSource))) sendAudio(audio);
    if (!frame) return S_OK;
    if (frame->GetFlags() & bmdFrameHasNoInputSource) {
      auto now = std::chrono::steady_clock::now();
      if (now - lastNoSignal_ > std::chrono::seconds(1)) { writeText("STAT", "{\"code\":\"decklink.noSignal\",\"message\":\"no input signal\"}"); lastNoSignal_ = now; }
      return S_OK;
    }
    const long w = frame->GetWidth(), h = frame->GetHeight(), row = frame->GetRowBytes();
    void* bytes = nullptr;
    if (frame->GetBytes(&bytes) != S_OK || !bytes) return S_OK;
    sendInfoIfChanged(frame);
    // stream time of the picture on the same clock as the sound (1/48000 s): A/V offset in the browser,
    // and the time stamp of this frame's ancillary packets (ANCF/VBIL, #235)
    BMDTimeValue ft = 0, fd = 0;
    const bool timed = frame->GetStreamTime(&ft, &fd, 48000) == S_OK;
    sendVanc(frame, timed ? (int64_t)ft : INT64_MIN);
    sendVbi(frame, timed ? (int64_t)ft : 0);
    if (timed) { const int64_t v = (int64_t)ft; writeRecord("FPTS", &v, 8); }
    const uint8_t* src = static_cast<const uint8_t*>(bytes);
    if (pixel_ == bmdFormat10BitRGB) {
      // r210: big-endian 2:10:10:10, SMPTE levels 64–940 → full-range 16 bit (clipped)
      buf_.resize((size_t)w * h * 6);
      uint16_t* dst = reinterpret_cast<uint16_t*>(buf_.data());
      for (long y = 0; y < h; y++) {
        const uint8_t* p = src + y * row;
        for (long x = 0; x < w; x++, p += 4) {
          const uint32_t v = (uint32_t)p[0] << 24 | (uint32_t)p[1] << 16 | (uint32_t)p[2] << 8 | p[3];
          const uint32_t c[3] = { (v >> 20) & 0x3ff, (v >> 10) & 0x3ff, v & 0x3ff };
          for (int k = 0; k < 3; k++) {
            long s = ((long)c[k] - 64) * 65535 / 876;
            *dst++ = (uint16_t)(s < 0 ? 0 : s > 65535 ? 65535 : s);
          }
        }
      }
      writeRecord("FRAM", buf_.data(), (uint32_t)buf_.size());
      return S_OK;
    }
    // v210 rows are 128-byte blocks per 48 px, UYVY rows 2 bytes per px – DeckLink uses exactly
    // these strides, so rows are copied unless the driver pads them further
    const long tight = pixel_ == bmdFormat10BitYUV ? ((w + 47) / 48) * 128 : w * 2;
    if (row == tight) { writeFrame(frame, src, (uint32_t)(row * h)); return S_OK; }
    buf_.resize((size_t)tight * h);
    for (long y = 0; y < h; y++) std::memcpy(buf_.data() + y * tight, src + y * row, tight);
    writeRecord("FRAM", buf_.data(), (uint32_t)buf_.size());
    return S_OK;
  }

  /** p ↔ PsF only: same size, rate and pixel format, neither mode interlaced. */
  bool sameProgressive(IDeckLinkDisplayMode* mode, BMDPixelFormat pf) {
    std::lock_guard<std::mutex> lock(modeLock_);
    BMDTimeValue duration = 0; BMDTimeScale scale = 0;
    mode->GetFrameRate(&duration, &scale);
    const BMDFieldDominance f = mode->GetFieldDominance();
    const bool inter = f == bmdLowerFieldFirst || f == bmdUpperFieldFirst;
    return pf == pixel_ && !inter && !interlaced_ && mode->GetWidth() == width_ && mode->GetHeight() == height_
      && (long long)scale == fpsNum_ && (long long)duration == fpsDen_;
  }

  /** The input already runs in exactly this display mode and pixel format. */
  bool sameMode(IDeckLinkDisplayMode* mode, BMDPixelFormat pf) {
    std::lock_guard<std::mutex> lock(modeLock_);
    return modeSet_ && pf == pixel_ && mode->GetDisplayMode() == displayMode_;
  }

  void setMode(IDeckLinkDisplayMode* mode, BMDPixelFormat pf) {
    std::lock_guard<std::mutex> lock(modeLock_);
    displayMode_ = mode->GetDisplayMode(); modeSet_ = true;
    width_ = mode->GetWidth(); height_ = mode->GetHeight();
    BMDTimeValue duration = 0; BMDTimeScale scale = 0;
    mode->GetFrameRate(&duration, &scale);
    DLString name = nullptr;
    mode->GetName(&name);
    modeName_ = toStd(name);
    fpsNum_ = (long long)scale; fpsDen_ = (long long)duration;
    const BMDDisplayModeFlags f = mode->GetFlags();
    modeMatrix_ = (f & bmdDisplayModeColorspaceRec2020) ? "bt2020nc" : (f & bmdDisplayModeColorspaceRec601) ? "smpte170m" : (f & bmdDisplayModeColorspaceRec709) ? "bt709" : "unknown";
    interlaced_ = mode->GetFieldDominance() == bmdLowerFieldFirst || mode->GetFieldDominance() == bmdUpperFieldFirst;
    lowerFirst_ = mode->GetFieldDominance() == bmdLowerFieldFirst;
    pixel_ = pf;
    lastInfo_.clear();
  }

 private:
  /** Packets the browser decodes frame by frame (#235): CDP, 608, ATC, SCTE 104, ST 2031, OP-47. */
  static bool perFrame(unsigned did, unsigned sdid) {
    return (did == 0x61 && (sdid == 1 || sdid == 2)) || (did == 0x60 && sdid == 0x60) || (did == 0x41 && (sdid == 7 || sdid == 8)) || (did == 0x43 && sdid == 2);
  }

  // VANC (#160): every ancillary packet of the frame as JSON, at most 4 times a second or when the
  // set of packets changes. data = user data words, lower 8 bits (bmdAncillaryPacketFormatUInt8).
  // Checked with an UltraStudio Recorder 3G over SDI (#116).
  // ANCF (#235): the caption/time code/signalling packets of EVERY frame with its stream time, for
  // the 608/708 decoders, SCTE 104 reassembly and the ancillary sync. Not yet run with a card.
  void sendVanc(IDeckLinkVideoInputFrame* frame, int64_t pts) {
    IDeckLinkVideoFrameAncillaryPackets* anc = nullptr;
    if (frame->QueryInterface(IID_IDeckLinkVideoFrameAncillaryPackets, (void**)&anc) != S_OK || !anc) return;
    IDeckLinkAncillaryPacketIterator* it = nullptr;
    std::string list, sig, each;
    if (anc->GetPacketIterator(&it) == S_OK && it) {
      IDeckLinkAncillaryPacket* pk = nullptr;
      int n = 0;
      while (n < 64 && it->Next(&pk) == S_OK && pk) {
        const void* data = nullptr; uint32_t size = 0;
        std::string hex;
        if (pk->GetBytes(bmdAncillaryPacketFormatUInt8, &data, &size) == S_OK && data) {
          const uint8_t* b = static_cast<const uint8_t*>(data);
          char x[3];
          for (uint32_t i = 0; i < size && i < 255; i++) { snprintf(x, sizeof x, "%02x", b[i]); hex += x; }
        }
        char head[96];
        snprintf(head, sizeof head, "{\"did\":%u,\"sdid\":%u,\"line\":%u,\"stream\":%u,\"data\":\"",
          (unsigned)pk->GetDID(), (unsigned)pk->GetSDID(), (unsigned)pk->GetLineNumber(), (unsigned)pk->GetDataStreamIndex());
        list += (n ? "," : "") + std::string(head) + hex + "\"}";
        if (perFrame(pk->GetDID(), pk->GetSDID())) each += (each.empty() ? "" : ",") + std::string(head) + hex + "\"}";
        sig += std::to_string(pk->GetDID()) + "/" + std::to_string(pk->GetSDID()) + "/" + std::to_string(pk->GetLineNumber()) + ";";
        pk->Release(); pk = nullptr; n++;
      }
      it->Release();
    }
    anc->Release();
    if (!each.empty()) writeText("ANCF", std::string("{\"pts\":") + (pts == INT64_MIN ? std::string("null") : std::to_string(pts)) + ",\"packets\":[" + each + "]}");
    const auto now = std::chrono::steady_clock::now();
    if (sig == lastVancSig_ && now - lastVanc_ < std::chrono::milliseconds(250)) return;
    lastVancSig_ = sig; lastVanc_ = now;
    writeText("VANC", "{\"packets\":[" + list + "]}");
  }

  // VBIL (#235): raw VBI lines of SD signals (625: 6–22 and 318–335, 525: 10–21 and 272–284) as
  // 8-bit luma for teletext OP-42 – slicing happens in the browser (src/vbi.ts). The lines come from
  // IDeckLinkVideoFrameAncillary (QueryInterface on the frame, DeckLinkAPI.h: "Pixels/rowbytes is
  // same as display mode"). Not yet run with a card: whether the driver hands out VBI lines on
  // capture and how it numbers them (frame line numbers assumed) is open (#116).
  void sendVbi(IDeckLinkVideoInputFrame* frame, int64_t pts) {
    long w, h;
    { std::lock_guard<std::mutex> lock(modeLock_); w = width_; h = height_; }
    if (h != 576 && h != 486) return;
    IDeckLinkVideoFrameAncillary* anc = nullptr;
    if (frame->QueryInterface(IID_IDeckLinkVideoFrameAncillary, (void**)&anc) != S_OK || !anc) return;
    const BMDPixelFormat pf = anc->GetPixelFormat();
    std::vector<uint8_t> out(8);
    std::memcpy(out.data(), &pts, 8);
    std::vector<uint8_t> y((size_t)w);
    auto line = [&](uint32_t n) {
      void* buf = nullptr;
      if (anc->GetBufferForVerticalBlankingLine(n, &buf) != S_OK || !buf) return;
      if (pf == bmdFormat8BitYUV) {
        const uint8_t* p = static_cast<const uint8_t*>(buf);
        for (long x = 0; x < w; x++) y[(size_t)x] = p[x * 2 + 1]; // UYVY: luma on odd bytes
      } else if (pf == bmdFormat10BitYUV) {
        // v210: 6 px in 4 LE words – Cb Y0 Cr | Y1 Cb Y2 | Cr Y3 Cb | Y4 Cr Y5; top 8 of the 10 bits
        const uint8_t* p = static_cast<const uint8_t*>(buf);
        for (long x = 0; x < w; x++) {
          const long blk = x / 6, k = x % 6;
          static const int word[6] = { 0, 1, 1, 2, 3, 3 }, shift[6] = { 10, 0, 20, 10, 0, 20 };
          const uint8_t* q = p + blk * 16 + word[k] * 4;
          const uint32_t v = (uint32_t)q[0] | (uint32_t)q[1] << 8 | (uint32_t)q[2] << 16 | (uint32_t)q[3] << 24;
          y[(size_t)x] = (uint8_t)(((v >> shift[k]) & 0x3ff) >> 2);
        }
      } else return;
      const uint16_t head[2] = { (uint16_t)n, (uint16_t)w };
      const uint8_t* hb = reinterpret_cast<const uint8_t*>(head);
      out.insert(out.end(), hb, hb + 4); // little endian on every platform the helper is built for
      out.insert(out.end(), y.begin(), y.end());
    };
    if (h == 576) { for (uint32_t n = 6; n <= 22; n++) line(n); for (uint32_t n = 318; n <= 335; n++) line(n); }
    else { for (uint32_t n = 10; n <= 21; n++) line(n); for (uint32_t n = 272; n <= 284; n++) line(n); }
    anc->Release();
    if (out.size() > 8) writeRecord("VBIL", out.data(), (uint32_t)out.size());
  }

  /** AUDI: int64 LE time of the first sample (1/48000 s, packet time), then s32le interleaved samples. */
  void sendAudio(IDeckLinkAudioInputPacket* audio) {
    void* data = nullptr;
    const long n = audio->GetSampleFrameCount();
    BMDTimeValue t = 0;
    if (n <= 0 || audio->GetBytes(&data) != S_OK || !data || audio->GetPacketTime(&t, 48000) != S_OK) return;
    const size_t bytes = (size_t)n * audioChannels_ * 4;
    abuf_.resize(8 + bytes);
    const int64_t first = (int64_t)t;
    std::memcpy(abuf_.data(), &first, 8);
    std::memcpy(abuf_.data() + 8, data, bytes);
    writeRecord("AUDI", abuf_.data(), (uint32_t)abuf_.size());
  }

  void sendInfoIfChanged(IDeckLinkVideoInputFrame* frame) {
    std::string matrix, transfer = "unknown", primaries = "unknown", tc;
    {
      std::lock_guard<std::mutex> lock(modeLock_);
      matrix = modeMatrix_;
    }
    // HDR and colorspace from the frame's metadata (CEA-861.3 EOTF: 0 SDR, 2 PQ, 3 HLG)
    IDeckLinkVideoFrameMetadataExtensions* meta = nullptr;
    if (frame->QueryInterface(IID_IDeckLinkVideoFrameMetadataExtensions, (void**)&meta) == S_OK) {
      int64_t v = 0;
      if (meta->GetInt(bmdDeckLinkFrameMetadataColorspace, &v) == S_OK) {
        if (v == bmdColorspaceRec2020) { matrix = "bt2020nc"; primaries = "bt2020"; }
        else if (v == bmdColorspaceRec709) { matrix = "bt709"; primaries = "bt709"; }
        else if (v == bmdColorspaceRec601) { matrix = "smpte170m"; }
      }
      if ((frame->GetFlags() & bmdFrameContainsHDRMetadata) && meta->GetInt(bmdDeckLinkFrameMetadataHDRElectroOpticalTransferFunc, &v) == S_OK) {
        transfer = v == 2 ? "smpte2084" : v == 3 ? "arib-std-b67" : v == 0 ? "bt709" : "unknown";
      }
      meta->Release();
    }
    IDeckLinkTimecode* t = nullptr;
    if (frame->GetTimecode(bmdTimecodeRP188Any, &t) == S_OK && t) {
      uint8_t hh = 0, mm = 0, ss = 0, ff = 0;
      if (t->GetComponents(&hh, &mm, &ss, &ff) == S_OK) { char b[16]; snprintf(b, sizeof b, "%02u:%02u:%02u:%02u", hh, mm, ss, ff); tc = b; }
      // every frame: TIME record with the RP 188 timecode (the bridge forwards it as {type:'tc'})
      if (!tc.empty()) writeText("TIME", "{\"tc\":\"" + tc + "\",\"df\":" + ((t->GetFlags() & bmdTimecodeIsDropFrame) ? "true" : "false") + "}");
      t->Release();
    }
    const char* pixel = pixel_ == bmdFormat10BitRGB ? "rgb48le" : pixel_ == bmdFormat10BitYUV ? "v210" : "uyvy422";
    std::string info = "{\"width\":" + std::to_string(frame->GetWidth()) + ",\"height\":" + std::to_string(frame->GetHeight())
      + ",\"fpsNum\":" + std::to_string(fpsNum_) + ",\"fpsDen\":" + std::to_string(fpsDen_)
      + ",\"pixel\":\"" + pixel + "\",\"matrix\":\"" + matrix + "\",\"range\":\"" + (pixel_ == bmdFormat10BitRGB ? "pc" : "tv")
      + "\",\"transfer\":\"" + transfer + "\",\"primaries\":\"" + primaries + "\",\"interlaced\":" + (interlaced_ ? "true" : "false")
      // field order of an interlaced mode (#219): which field comes first in time
      + (interlaced_ ? std::string(",\"fieldOrder\":\"") + (lowerFirst_ ? "bff" : "tff") + "\"" : std::string())
      + ",\"name\":\"" + jsonEscape(modeName_) + "\""
      + (audioChannels_ ? ",\"audio\":{\"sampleRate\":48000,\"channels\":" + std::to_string(audioChannels_) + ",\"format\":\"s32le\"}" : "");
    // the timecode changes every frame; only format changes trigger a new INFO
    if (info == lastInfo_) return;
    lastInfo_ = info;
    writeText("INFO", info + (tc.empty() ? "" : ",\"timecode\":\"" + tc + "\"") + "}");
  }

  IDeckLinkInput* input_;
  bool tenBit_;
  int audioChannels_;
  std::vector<uint8_t> abuf_;
  std::atomic<ULONG> refs_{1};
  std::mutex modeLock_;
  std::string modeName_, modeMatrix_ = "unknown", lastInfo_;
  long long fpsNum_ = 25, fpsDen_ = 1;
  long width_ = 0, height_ = 0;
  bool interlaced_ = false;
  bool lowerFirst_ = false;
  bool modeSet_ = false;
  BMDDisplayMode displayMode_{};  // enum on Windows (MIDL): `= 0` does not compile with MSVC
  BMDPixelFormat pixel_ = bmdFormat10BitYUV;
  std::vector<uint8_t> buf_;
  std::chrono::steady_clock::time_point lastNoSignal_{}, lastVanc_{};
  std::string lastVancSig_ = "-";
};

// ERR as JSON {code, message, params?}: the UI translates the code (server/messages.mjs); texts contain no quotes
static int fatal(const char* code, const std::string& msg, const std::string& params = "") {
  writeText("ERR ", std::string("{\"code\":\"") + code + "\",\"message\":\"" + msg + "\"" + (params.empty() ? "" : ",\"params\":" + params) + "}");
  return 2;
}

// ---------------------------------------------------------------- --reference (#72)

/** {"name","width","height","fpsNum","fpsDen","field"} of a display mode, "null" if unknown. */
static std::string modeJson(IDeckLink* d, int64_t mode) {
  if (!mode) return "null";
  IDeckLinkInput* in = nullptr;
  IDeckLinkOutput* out = nullptr;
  IDeckLinkDisplayModeIterator* it = nullptr;
  if (d->QueryInterface(IID_IDeckLinkInput, (void**)&in) == S_OK) in->GetDisplayModeIterator(&it);
  else if (d->QueryInterface(IID_IDeckLinkOutput, (void**)&out) == S_OK) out->GetDisplayModeIterator(&it);
  std::string json = "null";
  if (it) {
    IDeckLinkDisplayMode* m = nullptr;
    while (it->Next(&m) == S_OK) {
      if ((int64_t)m->GetDisplayMode() == mode && json == "null") {
        BMDTimeValue duration = 0; BMDTimeScale scale = 0;
        m->GetFrameRate(&duration, &scale);
        DLString name = nullptr;
        m->GetName(&name);
        const BMDFieldDominance f = m->GetFieldDominance();
        json = "{\"name\":\"" + jsonEscape(toStd(name)) + "\",\"width\":" + std::to_string(m->GetWidth()) + ",\"height\":" + std::to_string(m->GetHeight())
          + ",\"fpsNum\":" + std::to_string((long long)scale) + ",\"fpsDen\":" + std::to_string((long long)duration)
          + ",\"field\":\"" + (f == bmdProgressiveSegmentedFrame ? "psf" : f == bmdProgressiveFrame ? "progressive" : "interlaced") + "\"}";
      }
      m->Release();
    }
    it->Release();
  }
  if (in) in->Release();
  if (out) out->Release();
  return json;
}

/**
 * Reference (genlock) input status. Everything comes from the SDK: attributes
 * BMDDeckLinkHasReferenceInput / ...SupportsFullFrameReferenceInputTimingOffset, status
 * bmdDeckLinkStatusReferenceSignalLocked / ...Mode / ...Flags (mode and flags only on devices
 * with reference format detection), configuration bmdDeckLinkConfigReferenceInputTimingOffset
 * (pixels; +/-511, or +/- half the frame's total pixels with the full-frame attribute) and
 * IDeckLinkOutput::GetReferenceStatus. The SDK reports no phase between input and reference.
 */
static int reference(int index) {
  IDeckLinkIterator* probe = createIterator();
  if (!probe) { printf("{\"ok\":false,\"code\":\"decklink.noDriver\",\"error\":\"Blackmagic Desktop Video is not installed (DeckLink driver missing)\"}\n"); return 0; }
  probe->Release();
  std::vector<IDeckLink*> list = allDevices();
  if (index < 0 || index >= (int)list.size()) { printf("{\"ok\":false,\"code\":\"decklink.noDevice\",\"error\":\"DeckLink device %d not present\",\"params\":{\"index\":%d}}\n", index, index); return 0; }
  IDeckLink* d = list[index];
  DLString dn = nullptr;
  d->GetDisplayName(&dn);
  std::string out = "{\"ok\":true,\"index\":" + std::to_string(index) + ",\"name\":\"" + jsonEscape(toStd(dn)) + "\"";
  DLBool has = false, full = false;
  IDeckLinkProfileAttributes* attr = nullptr;
  if (d->QueryInterface(IID_IDeckLinkProfileAttributes, (void**)&attr) == S_OK) {
    attr->GetFlag(BMDDeckLinkHasReferenceInput, &has);
    attr->GetFlag(BMDDeckLinkSupportsFullFrameReferenceInputTimingOffset, &full);
    attr->Release();
  }
  out += std::string(",\"hasReference\":") + (has ? "true" : "false") + ",\"fullFrameOffset\":" + (full ? "true" : "false");
  IDeckLinkStatus* st = nullptr;
  if (d->QueryInterface(IID_IDeckLinkStatus, (void**)&st) == S_OK) {
    DLBool locked = false, inLocked = false;
    int64_t mode = 0, flags = 0, inMode = 0;
    const bool lockedOk = st->GetFlag(bmdDeckLinkStatusReferenceSignalLocked, &locked) == S_OK;
    const bool modeOk = st->GetInt(bmdDeckLinkStatusReferenceSignalMode, &mode) == S_OK;
    const bool flagsOk = st->GetInt(bmdDeckLinkStatusReferenceSignalFlags, &flags) == S_OK;
    const bool inOk = st->GetFlag(bmdDeckLinkStatusVideoInputSignalLocked, &inLocked) == S_OK;
    const bool inModeOk = st->GetInt(bmdDeckLinkStatusCurrentVideoInputMode, &inMode) == S_OK;
    out += std::string(",\"referenceLocked\":") + (lockedOk ? (locked ? "true" : "false") : "null");
    out += ",\"referenceMode\":" + (modeOk ? modeJson(d, mode) : std::string("null"));
    out += std::string(",\"referencePsF\":") + (flagsOk ? ((flags & bmdDeckLinkVideoStatusPsF) ? "true" : "false") : "null");
    out += std::string(",\"inputLocked\":") + (inOk ? (inLocked ? "true" : "false") : "null");
    out += ",\"inputMode\":" + (inModeOk ? modeJson(d, inMode) : std::string("null"));
    st->Release();
  }
  IDeckLinkConfiguration* cfg = nullptr;
  if (d->QueryInterface(IID_IDeckLinkConfiguration, (void**)&cfg) == S_OK) {
    int64_t off = 0;
    if (cfg->GetInt(bmdDeckLinkConfigReferenceInputTimingOffset, &off) == S_OK) out += ",\"timingOffsetPixels\":" + std::to_string((long long)off);
    cfg->Release();
  }
  IDeckLinkOutput* o = nullptr;
  if (d->QueryInterface(IID_IDeckLinkOutput, (void**)&o) == S_OK) {
    BMDReferenceStatus rs = static_cast<BMDReferenceStatus>(0); // MIDL makes it an enum on Windows
    if (o->GetReferenceStatus(&rs) == S_OK)
      out += std::string(",\"outputReference\":{\"locked\":") + ((rs & bmdReferenceLocked) ? "true" : "false") + ",\"notSupported\":" + ((rs & bmdReferenceNotSupportedByHardware) ? "true" : "false") + "}";
    o->Release();
  }
  out += "}";
  printf("%s\n", out.c_str());
  for (IDeckLink* x : list) x->Release();
  return 0;
}

static int capture(int index, bool tenBit, const std::string& input, int wantAudio) {
  std::vector<IDeckLink*> list = allDevices();
  if (list.empty()) return fatal("decklink.noDevices", "No DeckLink devices found (Desktop Video installed? Device connected?)");
  if (index < 0 || index >= (int)list.size()) return fatal("decklink.noDevice", "DeckLink device " + std::to_string(index) + " not present", "{\"index\":" + std::to_string(index) + "}");
  IDeckLink* d = list[index];
  IDeckLinkInput* in = nullptr;
  if (d->QueryInterface(IID_IDeckLinkInput, (void**)&in) != S_OK) return fatal("decklink.noInput", "Device cannot capture");
  // input connector (SDI/HDMI …) for this process only; without --input the one set in Desktop Video Setup
  if (!input.empty()) {
    int64_t bit = 0;
    for (const Connector& c : CONNECTORS) if (input == c.name) bit = c.bit;
    IDeckLinkConfiguration* cfg = nullptr;
    if (!bit || d->QueryInterface(IID_IDeckLinkConfiguration, (void**)&cfg) != S_OK || cfg->SetInt(bmdDeckLinkConfigVideoInputConnection, bit) != S_OK) {
      if (cfg) cfg->Release();
      return fatal("decklink.inputConnector", "Input " + input + " not available on this device", "{\"input\":\"" + input + "\"}");
    }
    cfg->Release();
  }
  DLBool detect = false;
  IDeckLinkProfileAttributes* attr = nullptr;
  if (d->QueryInterface(IID_IDeckLinkProfileAttributes, (void**)&attr) == S_OK) { attr->GetFlag(BMDDeckLinkSupportsInputFormatDetection, &detect); attr->Release(); }

  // start in the mode the driver last detected on this input (status 'dvim'/'dvff'; the
  // "current input mode" status is only the stored setting), else 1080i50 or the first mode.
  // Format detection still corrects it; starting right saves the restart after the first frames.
  int64_t detected = 0, detectedFlags = 0;
  IDeckLinkStatus* status = nullptr;
  if (detect && d->QueryInterface(IID_IDeckLinkStatus, (void**)&status) == S_OK) {
    if (status->GetInt(bmdDeckLinkStatusDetectedVideoInputMode, &detected) != S_OK) detected = 0;
    if (status->GetInt(bmdDeckLinkStatusDetectedVideoInputFormatFlags, &detectedFlags) != S_OK) detectedFlags = 0;
    status->Release();
  }
  IDeckLinkDisplayModeIterator* modes = nullptr;
  IDeckLinkDisplayMode* start = nullptr;
  if (in->GetDisplayModeIterator(&modes) == S_OK) {
    IDeckLinkDisplayMode* m = nullptr;
    int rank = -1; // 2 = detected, 1 = 1080i50, 0 = first
    while (modes->Next(&m) == S_OK) {
      const int r = detected && (int64_t)m->GetDisplayMode() == detected ? 2 : m->GetDisplayMode() == bmdModeHD1080i50 ? 1 : 0;
      if (r > rank) { if (start) start->Release(); start = m; rank = r; } else m->Release();
    }
    modes->Release();
  }
  if (!start) return fatal("decklink.noModes", "Device reports no video modes");
  const bool rgbStart = detected && (detectedFlags & bmdDetectedVideoInputRGB444) && start->GetDisplayMode() == (BMDDisplayMode)detected;
  const BMDPixelFormat pf = rgbStart ? bmdFormat10BitRGB : tenBit ? bmdFormat10BitYUV : bmdFormat8BitYUV;
  // embedded sound: 48 kHz, 32 bit, the largest of 64/32/16/8/2 channels the device reports
  // (BMDDeckLinkMaximumAudioChannels) and accepts (#234). The SDK 12.0 headers do not restrict the
  // count; which cards give 32 or 64 (12G/quad-link SDI) is not checked on hardware – a count the
  // driver refuses falls back to the next smaller one.
  int64_t maxCh = 2;
  if (d->QueryInterface(IID_IDeckLinkProfileAttributes, (void**)&attr) == S_OK) { attr->GetInt(BMDDeckLinkMaximumAudioChannels, &maxCh); attr->Release(); }
  int channels = 0;
  for (int c : { 64, 32, 16, 8, 2 }) {
    if (c > wantAudio || c > maxCh) continue;
    if (in->EnableAudioInput(bmdAudioSampleRate48kHz, bmdAudioSampleType32bitInteger, c) == S_OK) { channels = c; break; }
  }
  if (wantAudio && !channels) writeText("STAT", "{\"code\":\"decklink.noAudio\",\"message\":\"Sound input cannot be opened - picture only\"}");
  Capture cb(in, tenBit, channels);
  in->SetCallback(&cb);
  if (in->EnableVideoInput(start->GetDisplayMode(), pf, detect ? bmdVideoInputEnableFormatDetection : bmdVideoInputFlagDefault) != S_OK)
    return fatal("decklink.inputBusy", "Video input cannot be opened (in use by other software?)");
  cb.setMode(start, pf);
  start->Release();
  if (!detect) writeText("STAT", "{\"code\":\"decklink.noDetect\",\"message\":\"Device without format detection – mode fixed to 1080i50\"}");
  g_async = true;
  std::thread(writerLoop).detach();
  if (in->StartStreams() != S_OK) { g_async = false; return fatal("decklink.startFailed", "Capture cannot be started"); }
  // runs until the bridge closes stdout (the writer exits) or kills the process; once a second
  // it reports pictures the bridge did not take in time
  for (;;) {
    std::this_thread::sleep_for(std::chrono::seconds(1));
    const uint32_t n = g_skipped.exchange(0);
    if (n) writeText("STAT", "{\"code\":\"decklink.skipped\",\"message\":\"" + std::to_string(n) + " pictures skipped - bridge busy\",\"params\":{\"n\":" + std::to_string(n) + "}}");
  }
}

int main(int argc, char** argv) {
#ifdef _WIN32
  _setmode(_fileno(stdout), _O_BINARY);
#endif
  if (argc >= 2 && std::strcmp(argv[1], "--list") == 0) return listDevices();
  if (argc >= 3 && std::strcmp(argv[1], "--reference") == 0) return reference(std::atoi(argv[2]));
  if (argc >= 3 && std::strcmp(argv[1], "--capture") == 0) {
    bool tenBit = true;
    std::string input;
    int audio = 0;
    for (int i = 3; i + 1 < argc; i++) {
      if (std::strcmp(argv[i], "--bits") == 0) tenBit = std::strcmp(argv[i + 1], "8") != 0;
      if (std::strcmp(argv[i], "--input") == 0) input = argv[i + 1];
      if (std::strcmp(argv[i], "--audio") == 0) audio = std::atoi(argv[i + 1]);
    }
    return capture(std::atoi(argv[2]), tenBit, input, audio);
  }
  fprintf(stderr, "usage: lz-decklink --list | --reference <index> | --capture <index> [--bits 8|10] [--input sdi|hdmi|…] [--audio 0|2|8|16|32|64]\n");
  return 1;
}
