// Test signal generator for ST 2110-20 (video), ST 2110-30 (PCM audio), ST 2110-40 (ancillary
// data: ATC time code from PTP time) and ST 2022-6 (SDI over IP), optionally twice for ST 2022-7.
// Counterpart of the receive paths (receiver.mjs) so they can be checked without a third-party
// device (loopback test, ci:local).
//
// Sources (docs/research/st2110-netz.md):
// - ST 2110-10:2022 §7.3/§7.6: RTP clock offset 0 at the SMPTE epoch; video time stamp = RTP clock
//   at the alignment point N·TFRAME, truncated. ST 2110-20 §6.1.3: 90 kHz.
// - ST 2110-21:2022 §6.3: gapped read schedule TPRj = TVD + j·TRS; a type N sender has every packet
//   out before its TPRj; we send packet j at TPRj − TRS/2.
// - ST 2110-30 / AES67: L24 big-endian, 48 kHz RTP clock, 1 ms (Level A, ≤ 8 ch) or 125 µs (Level C,
//   up to 64 ch) packet time. Level −18 dBFS = EBU R 68 alignment level.
// - RFC 8331 §2 (opened): ANC payload header and per-packet fields, parity of Data_Count and the
//   checksum rule. ST 12-2 ATC (DID 60h/SDID 60h, 16 UDW, nibble in b7–b4) [Wissen; the decoder
//   src/vanc.ts reads the same layout and is the unit test's counterpart].
// - ST 2059-1 §9: time address from PTP time minus the leap seconds (here without a local offset).
//
// Software pacing: Node sends from one thread with timers; the packets of a frame leave in short
// bursts per loop turn, not on the exact grid. At high rates (1080p50: ≈ 216 000 packets/s) a
// single Node process does not keep up; the generator then reports late packets. The loopback
// test uses small pictures.

import dgram from 'node:dgram';
import { randomBytes } from 'node:crypto';
import { rtpHeader, packetizeFrame, packRow422, packSamples, pgroupOf, STD_UDP } from './video.mjs';
import { model } from './timing.mjs';
import { sdiGeometry, buildSdiFrame, packWords, hbrmtHeader, HBRMT_PAYLOAD } from './sdi.mjs';
import { writeSdp } from './sdp.mjs';
import { createClock } from './clock.mjs';
import { taiMinusUtc } from '../leap.mjs';
import { blitsValue, glitsGate } from '../idents.mjs';
import { AV_FLASH_S, avCodeBits, avCodeCells, avTone } from '../avcode.mjs';

/** Formats offered (ST 2110-20 fmtp values). `small` is for tests only. */
export const VIDEO_FORMATS = {
  '1080p50': { width: 1920, height: 1080, rate: { num: 50, den: 1 }, interlace: false },
  '1080p25': { width: 1920, height: 1080, rate: { num: 25, den: 1 }, interlace: false },
  '1080p59.94': { width: 1920, height: 1080, rate: { num: 60000, den: 1001 }, interlace: false },
  '1080i50': { width: 1920, height: 1080, rate: { num: 25, den: 1 }, interlace: true },
  '1080i59.94': { width: 1920, height: 1080, rate: { num: 30000, den: 1001 }, interlace: true },
  '720p50': { width: 1280, height: 720, rate: { num: 50, den: 1 }, interlace: false },
  '2160p50': { width: 3840, height: 2160, rate: { num: 50, den: 1 }, interlace: false },
  '2160p25': { width: 3840, height: 2160, rate: { num: 25, den: 1 }, interlace: false },
  '2160p59.94': { width: 3840, height: 2160, rate: { num: 60000, den: 1001 }, interlace: false },
  small: { width: 192, height: 108, rate: { num: 25, den: 1 }, interlace: false },
};

const KR_KB = { bt709: [0.2126, 0.0722], bt2020: [0.2627, 0.0593], bt601: [0.299, 0.114] };

/**
 * EBU 100/0/75/0 colour bars on the top three quarters, a luma ramp 0–100 % below; 10-bit narrow
 * range Y′CbCr 4:2:2 (BT.709/BT.2020 matrices, BT.2100-3 Table 9 quantisation: Y 64 + 876·Y′,
 * C 512 + 896·C). Returns row(i) → Uint16Array of Cb Y0 Cr Y1 … (2 per pixel).
 */
export function barsPicture(width, height, matrix = 'bt709') {
  const [kr, kb] = KR_KB[matrix] ?? KR_KB.bt709;
  const kg = 1 - kr - kb;
  const code = (r, g, b) => {
    const y = kr * r + kg * g + kb * b;
    return [Math.round(64 + 876 * y), Math.round(512 + 896 * ((b - y) / (2 * (1 - kb)))), Math.round(512 + 896 * ((r - y) / (2 * (1 - kr))))];
  };
  const bars = [[1, 1, 1], [0.75, 0.75, 0], [0, 0.75, 0.75], [0, 0.75, 0], [0.75, 0, 0.75], [0.75, 0, 0], [0, 0, 0.75], [0, 0, 0]].map((c) => code(...c));
  const top = new Uint16Array(width * 2), ramp = new Uint16Array(width * 2);
  for (let x = 0; x < width; x += 2) {
    const [y0, cb, cr] = bars[Math.min(7, Math.floor((x * 8) / width))];
    const [y1] = bars[Math.min(7, Math.floor(((x + 1) * 8) / width))];
    top.set([cb, y0, cr, y1], x * 2);
    const r = (v) => Math.round(64 + (876 * v) / Math.max(1, width - 1));
    ramp.set([512, r(x), 512, r(x + 1)], x * 2);
  }
  const split = Math.floor((height * 3) / 4);
  return (i) => (i < split ? top : ramp);
}

/** The bars of barsPicture() as normalised R′G′B′ (same bar edges). */
const BARS_RGB = [[1, 1, 1], [0.75, 0.75, 0], [0, 0.75, 0.75], [0, 0.75, 0], [0.75, 0, 0.75], [0.75, 0, 0], [0, 0, 0.75], [0, 0, 0]];

/**
 * Bars and ramp (as barsPicture) for 4:4:4 Y′CbCr (C′B, Y′, C′R per pixel) or RGB (R, G, B), narrow
 * range codes at `depth` bit (BT.2100-3 Table 9: 64 + 876·E′ at 10 bit, scaled by 2^(depth−10)).
 * Returns row(i) → Uint16Array of 3 samples per pixel.
 */
export function barsPicture444(width, height, { matrix = 'bt709', sampling = 'RGB', depth = 10 } = {}) {
  const [kr, kb] = KR_KB[matrix] ?? KR_KB.bt709;
  const kg = 1 - kr - kb, sc = 2 ** (depth - 10);
  const q = (v) => Math.round(v * sc);
  const px = (r, g, b) => {
    if (sampling === 'RGB') return [q(64 + 876 * r), q(64 + 876 * g), q(64 + 876 * b)];
    const y = kr * r + kg * g + kb * b;
    return [q(512 + 896 * ((b - y) / (2 * (1 - kb)))), q(64 + 876 * y), q(512 + 896 * ((r - y) / (2 * (1 - kr))))];
  };
  const top = new Uint16Array(width * 3), ramp = new Uint16Array(width * 3);
  for (let x = 0; x < width; x++) {
    top.set(px(...BARS_RGB[Math.min(7, Math.floor((x * 8) / width))]), x * 3);
    const v = x / Math.max(1, width - 1);
    ramp.set(px(v, v, v), x * 3);
  }
  const split = Math.floor((height * 3) / 4);
  return (i) => (i < split ? top : ramp);
}

/** Alignment point of frame/period n (s relative to epochSec) and the RTP time stamp at it. */
export function alignment(n, rate, epochSec, clockHz = 90000) {
  const N = BigInt(n), num = BigInt(rate.num), den = BigInt(rate.den);
  const at = Number(N * den - BigInt(epochSec) * num) / rate.num;
  const ts = Number(((N * den * BigInt(clockHz)) / num) % 4294967296n);
  return { at, ts };
}
export const frameAt = (t, rate, epochSec) => Number(((BigInt(epochSec) * BigInt(rate.num)) + BigInt(Math.floor(t * rate.num))) / BigInt(rate.den));

// ---- flows: each yields a schedule of { at, buf } per period n

/** UTC second (Unix) and the phase in it for a time `at` s after the PTP epoch second `epochSec`. */
export function utcSecond(epochSec, at) {
  const tai = epochSec + at, utc = tai - taiMinusUtc(tai * 1000 - 37000);
  return { sec: Math.floor(utc), phase: utc - Math.floor(utc) };
}

/**
 * A/V marker picture (#236, server/avcode.mjs): white for the flash, else black with the second
 * counter as a row of cells. Same row(i) form as barsPicture (Cb Y0 Cr Y1 …, 10-bit narrow range).
 */
export function avPicture(width, height, value) {
  const row = (y) => { const r = new Uint16Array(width * 2); for (let x = 0; x < width; x += 2) r.set([512, y, 512, y], x * 2); return r; };
  const black = row(64), white = row(940);
  if (value === 'flash') return () => white;
  const cells = avCodeCells(width, height, value), code = row(64);
  for (const c of cells) if (c.on) for (let x = c.x; x < Math.min(width, c.x + c.w); x++) code[x * 2 + 1] = 940;
  const y0 = cells[0].y, y1 = cells[0].y + cells[0].h;
  return (i) => (i >= y0 && i < y1 ? code : black);
}

/**
 * ST 2110-20 video flow (static picture: payloads built once, headers per packet). `sampling`
 * YCbCr-4:2:2 (default), YCbCr-4:4:4 or RGB; `depth` 8, 10 or 12; `packing` 'row' (one SRD per
 * packet) or 'block' (packets filled across row ends, up to 3 SRDs, as UHD senders do). `signal:
 * 'avsync'` sends the A/V marker instead of bars (#236, 4:2:2 only): a white frame at every whole UTC
 * second, then the second counter; the payloads are built once per second.
 */
export function videoFlow({ format = 'small', depth = 10, matrix = 'bt709', sampling = 'YCbCr-4:2:2', packing = 'row', pt = 96, tp = '2110TPN', maxUdp = STD_UDP, signal = 'bars' } = {}) {
  const f = VIDEO_FORMATS[format];
  if (!f) throw new Error(`unknown format ${format}`);
  const pgroup = pgroupOf(sampling, depth);
  if (!pgroup) throw new Error('sampling YCbCr-4:2:2, YCbCr-4:4:4 or RGB; depth 8, 10 or 12');
  const fmt = { ...f, pgroup, maxUdp, mode: packing === 'block' ? 'block' : 'row' };
  const is422 = sampling === 'YCbCr-4:2:2';
  const pic = is422 ? barsPicture(f.width, f.height, matrix) : barsPicture444(f.width, f.height, { matrix, sampling, depth });
  // rows padded to whole pgroups (4:4:4/RGB 10 bit: 4 pixels per pgroup)
  const padded = Math.ceil(f.width / pgroup.pixels) * pgroup.pixels;
  const rows = new Map();
  const rowBytes = (k) => {
    if (is422) return packRow422(k, depth);
    const full = new Uint16Array(padded * 3); full.set(k);
    return packSamples(full, depth);
  };
  const payloads = packetizeFrame(fmt, (r) => { const k = pic(r); if (!rows.has(k)) rows.set(k, rowBytes(k)); return rows.get(k); });
  const basePayloads = payloads;
  const m = model({ rate: f.rate, height: f.height, interlace: f.interlace, tp, npackets: payloads.length });
  const flow = {
    kind: 'video', format, width: f.width, height: f.height, rate: f.rate, interlace: f.interlace, sampling, depth, pt, tp, packing: fmt.mode,
    colorimetry: matrix === 'bt2020' ? 'BT2020' : 'BT709', tcs: 'SDR', npackets: payloads.length, model: m,
    picture: pic, signal,
  };
  // A/V marker: payloads per picture kind, the counter picture rebuilt when the second changes
  const av = new Map();
  const avPayloads = (key) => {
    if (!av.has(key)) {
      if (av.size > 2) for (const k of av.keys()) if (k !== 'flash') { av.delete(k); break; }
      const p = avPicture(f.width, f.height, key), cache = new Map();
      av.set(key, packetizeFrame(fmt, (r) => { const k = p(r); if (!cache.has(k)) cache.set(k, packRow422(k, depth)); return cache.get(k); }));
    }
    return av.get(key);
  };
  flow.period = (n, epochSec) => {
    const a = alignment(n, f.rate, epochSec);
    let payloads = basePayloads;
    if (signal === 'avsync') { const u = utcSecond(epochSec, a.at); payloads = avPayloads(u.phase < AV_FLASH_S ? 'flash' : u.sec % 65536); }
    const tsField2 = f.interlace ? alignment(2 * n + 1, { num: f.rate.num * 2, den: f.rate.den }, epochSec).ts : a.ts;
    const tvd = a.at + m.troffset;
    return payloads.map((p, j) => ({ at: tvd + m.tpr(j) - m.trs / 2, marker: p.marker, ts: p.field ? tsField2 : a.ts, payload: p.payload }));
  };
  flow.periodLength = f.rate.den / f.rate.num;
  return flow;
}

/**
 * ST 2110-30 audio: L24, `channels`, packet time 1 ms or 125 µs. `signal`:
 * - 'tone': sine `freq` Hz at `levelDb` dBFS on every channel;
 * - 'glits': GLITS on every channel pair (1 kHz, L/R interruptions, server/idents.mjs);
 * - 'blits': EBU BLITS in 5.1 order L R C LFE Ls Rs on the first six channels (channel-order 51,
 *   further channels silent), `levelDb` is the −18 dBFS reference.
 * - 'avsync': the A/V beep at every whole UTC second plus the second counter (#236).
 * The time of every sample counts from the SMPTE epoch, so all generators of a plant are in phase.
 */
export function audioFlow({ channels = 2, freq = 1000, levelDb = -18, signal = 'tone', ptimeMs = channels > 8 ? 0.125 : 1, pt = 97 } = {}) {
  if (!(channels >= 1 && channels <= 64)) throw new Error('channels 1–64');
  if (!AUDIO_SIGNALS.includes(signal)) throw new Error(`signal: ${AUDIO_SIGNALS.join(', ')}`);
  const spp = Math.round(48 * ptimeMs);
  if (channels * spp * 3 > STD_UDP - 12) throw new Error('packet too large for the standard UDP limit: use 125 µs');
  const amp = 10 ** (levelDb / 20) * 8388607;
  const rate = { num: 48000, den: spp };
  // one cycle of the signal in samples: the tone repeats every second, GLITS every 4 s, BLITS every 13.4 s
  const cycle = BigInt(signal === 'blits' ? 643200 : signal === 'glits' ? 192000 : 48000);
  const flow = { kind: 'audio', channels, freq, levelDb, signal, ptimeMs, pt, rate, samplesPerPacket: spp, channelOrder: signal === 'blits' && channels === 6 ? '51' : null };
  let bits = { v: -1, b: [] };
  flow.period = (n, epochSec) => {
    const { at, ts } = alignment(n, rate, epochSec, 48000);
    const b = Buffer.alloc(channels * spp * 3);
    if (signal === 'avsync') {
      // whole UTC seconds: the 48 kHz sample index since the epoch counts whole TAI seconds too
      for (let s = 0; s < spp; s++) {
        const u = utcSecond(epochSec, at + s / 48000), k = Math.round(u.phase * 48000) % 48000, val = u.sec % 65536;
        if (bits.v !== val) bits = { v: val, b: avCodeBits(val) };
        const v = Math.round(amp * avTone(val, k, 48000, bits.b));
        for (let c = 0; c < channels; c++) b.writeIntBE(v, (s * channels + c) * 3, 3);
      }
      return [{ at, marker: false, ts, payload: b }];
    }
    // sample index since the epoch modulo one cycle keeps the phase continuous
    const first = (BigInt(n) * BigInt(spp)) % cycle;
    for (let s = 0; s < spp; s++) {
      const i = Number((first + BigInt(s)) % cycle), tc = i / 48000;
      if (signal === 'tone') {
        const v = Math.round(amp * Math.sin((2 * Math.PI * freq * (i % 48000)) / 48000));
        for (let c = 0; c < channels; c++) b.writeIntBE(v, (s * channels + c) * 3, 3);
      } else if (signal === 'glits') {
        const v = amp * Math.sin((2 * Math.PI * 1000 * (i % 48000)) / 48000);
        for (let c = 0; c < channels; c++) b.writeIntBE(Math.round(v * glitsGate(c & 1, tc)), (s * channels + c) * 3, 3);
      } else {
        for (let c = 0; c < channels; c++) b.writeIntBE(c < 6 ? Math.round(amp * blitsValue(c, tc)) : 0, (s * channels + c) * 3, 3);
      }
    }
    return [{ at, marker: false, ts, payload: b }];
  };
  flow.periodLength = spp / 48000;
  return flow;
}
export const AUDIO_SIGNALS = ['tone', 'glits', 'blits', 'avsync'];

const parity10 = (v8) => { let p = 0; for (let i = 0; i < 8; i++) p ^= (v8 >> i) & 1; return (v8 & 0xff) | (p << 8) | ((p ^ 1) << 9); };

/**
 * Drop-frame counting of ST 12-1 for 30000/1001 (and the frame pairs of 60000/1001): frame numbers
 * 00 and 01 are skipped at the start of every minute except minutes 00, 10, 20, 30, 40, 50.
 * `count` frames (or pairs) since 00:00:00;00 → the nominal 30-per-second count that the
 * time address shows. [Wissen] SMPTE ST 12-1 is not free; the rule is the well-known one.
 */
export function dropFrameCount(count) {
  const per10 = 17982, perMin = 1798; // frames in 10 minutes / in a dropped minute
  const d = Math.floor(count / per10), m = count % per10;
  return count + 18 * d + (m > 1 ? 2 * Math.floor((m - 2) / perMin) : 0);
}

/**
 * ST 12-1 time address (64 bits, LSB first in nibbles) for a frame count within the day.
 * Above 30 frames/s the address counts frame pairs and flags the second frame of a pair
 * (bit 59 at 50 fps, bit 27 at 60 fps – the LTC polarity position, docs/research/clock-ptp.md).
 * `df` (29.97/59.94 only): drop-frame counting, flag in bit 10 (frame tens, b2).
 */
export function timeAddress(frameOfDay, fps, df = false) {
  const pairs = fps > 30;
  let f = pairs ? Math.floor(frameOfDay / 2) : frameOfDay;
  const flag = pairs ? frameOfDay & 1 : 0;
  const per = pairs ? fps / 2 : fps;
  if (df) f = dropFrameCount(f);
  const ff = f % per, total = Math.floor(f / per);
  const ss = total % 60, mm = Math.floor(total / 60) % 60, hh = Math.floor(total / 3600) % 24;
  const nib = new Array(16).fill(0);
  nib[0] = ff % 10; nib[2] = Math.floor(ff / 10);
  nib[4] = ss % 10; nib[6] = Math.floor(ss / 10);
  nib[8] = mm % 10; nib[10] = Math.floor(mm / 10);
  nib[12] = hh % 10; nib[14] = Math.floor(hh / 10);
  if (df) nib[2] |= 4;
  if (flag) { if (fps === 50 || fps === 25) nib[14] |= 8; else nib[6] |= 8; }
  return nib;
}

/** ST 12-2 ATC user data words: nibble in b7–b4, DBB bit in b3 (DBB1 = payload type in UDW1–8). */
export function atcUdw(nibbles, dbb1 = 0x00, dbb2 = 0x00) {
  return nibbles.map((n, i) => parity10(((n & 15) << 4) | ((((i < 8 ? dbb1 >> i : dbb2 >> (i - 8)) & 1)) << 3)));
}

/** RFC 8331 payload (after the RTP header) for ANC packets [{ line, offset, did, sdid, udw: [10-bit] }]. */
export function rfc8331Payload(packets, extSeq = 0, field = 0) {
  const bits = [];
  const put = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >> i) & 1); };
  for (const p of packets) {
    put(0, 1); put(p.line ?? 10, 11); put(p.offset ?? 0, 12); put(0, 1); put(0, 7);
    const did = parity10(p.did), sdid = parity10(p.sdid), dc = parity10(p.udw.length);
    put(did, 10); put(sdid, 10); put(dc, 10);
    let sum = (did & 0x1ff) + (sdid & 0x1ff) + (dc & 0x1ff);
    for (const w of p.udw) { put(w, 10); sum += w & 0x1ff; }
    const cs = sum & 0x1ff;
    put(cs | ((((cs >> 8) & 1) ^ 1) << 9), 10);
    while (bits.length % 32) bits.push(0); // word_align
  }
  const body = Buffer.alloc(bits.length / 8);
  for (let i = 0; i < bits.length; i++) if (bits[i]) body[i >> 3] |= 0x80 >> (i & 7);
  const head = Buffer.alloc(8);
  head.writeUInt16BE(extSeq & 0xffff, 0); head.writeUInt16BE(body.length, 2);
  head[4] = packets.length; head[5] = (field & 3) << 6;
  return Buffer.concat([head, body]);
}

/**
 * ST 2110-40 flow: one ATC (LTC payload type) per frame, time of day from PTP time − leap seconds.
 * 30000/1001 and 60000/1001 count drop frame (frames since midnight UTC at the true rate, then the
 * ST 12-1 skip rule; the address restarts at midnight, as a daily jam would set it).
 */
export function ancFlow({ rate = { num: 25, den: 1 }, pt = 100 } = {}) {
  const df = rate.den === 1001 && (rate.num === 30000 || rate.num === 60000);
  if (rate.den !== 1 && !df) throw new Error('ATC generator: integer rates or 30000/1001, 60000/1001');
  const nominal = df ? rate.num / 1000 : rate.num;
  const flow = { kind: 'anc', rate, pt, dropFrame: df };
  flow.period = (n, epochSec) => {
    const { at, ts } = alignment(n, rate, epochSec);
    const utcMs = (epochSec + at) * 1000 - 37000;
    const utc = epochSec + at - taiMinusUtc(utcMs);
    const day = ((utc % 86400) + 86400) % 86400;
    const perDay = Math.floor((86400 * rate.num) / rate.den);
    const fod = Math.floor((day * rate.num) / rate.den + 1e-6) % perDay;
    const udw = atcUdw(timeAddress(fod, nominal, df), 0x00);
    return [{ at: at + 0.001, marker: true, ts, payload: rfc8331Payload([{ line: 10, did: 0x60, sdid: 0x60, udw }]) }];
  };
  flow.periodLength = rate.den / rate.num;
  return flow;
}

/** ST 2022-6 flow (10-bit 4:2:2 HD/3G), bars from barsPicture; RTP clock 27 MHz (ST 2022-8). */
export function sdiFlow({ frame = 0x21, frate = 0x12, pt = 98 } = {}) {
  const g = sdiGeometry(frame, frate, 0x01);
  if (!g) throw new Error('unsupported 2022-6 format');
  const pic = barsPicture(g.width, g.height);
  const bytes = packWords(buildSdiFrame(g, pic));
  const rate = { num: g.rate[0], den: g.rate[1] };
  const chunks = [];
  for (let o = 0; o < bytes.length; o += HBRMT_PAYLOAD) {
    const c = Buffer.alloc(HBRMT_PAYLOAD);
    bytes.copy(c, 0, o, Math.min(bytes.length, o + HBRMT_PAYLOAD));
    chunks.push(c);
  }
  const flow = { kind: 'sdi', frame, frate, rate, pt, geometry: g, datagrams: chunks.length, width: g.width, height: g.height, picture: pic };
  flow.period = (n, epochSec) => {
    const { at, ts } = alignment(n, rate, epochSec, 27000000);
    const T = rate.den / rate.num, step = T / chunks.length;
    return chunks.map((c, j) => ({ at: at + j * step, marker: j === chunks.length - 1, ts, payload: Buffer.concat([hbrmtHeader({ frCount: n & 255, frame, frate }), c]) }));
  };
  flow.periodLength = 1 / (rate.num / rate.den);
  return flow;
}

/**
 * Sends flows in real time. `legs`: [{ host, port, iface? }] (two legs = ST 2022-7, same packets on
 * both). One Sender per flow; status() counts packets and late sends.
 *
 * Pacing (#237): `pacing: 'timer'` (default) sends every packet whose slot has come when the event
 * loop turns (timer while the next slot is more than 2 ms away, otherwise setImmediate).
 * `pacing: 'spin'` waits for each slot in a busy loop (at most `spinMs` per turn). Measured on an
 * M1 Pro (docs/research/st2110-netz.md) the busy loop is worse: libuv hands the datagrams to the
 * kernel when the loop turns, so they leave in bursts after the spin. It stays for comparison.
 */
export class Sender {
  constructor(flow, { legs, ttl = 32, clock = createClock(), socket = null, ssrc = randomBytes(4).readUInt32BE(0), pacing = 'timer', spinMs = 2 } = {}) {
    if (!legs?.length || legs.length > 2) throw new Error('one or two destinations');
    Object.assign(this, { flow, legs, ttl, clock, ssrc, pacing, spinMs });
    this.socket = socket ?? dgram.createSocket({ type: 'udp4', reuseAddr: true });
    this.seq = 0; this.sent = 0; this.late = 0; this.errors = 0; this.running = false; this.queue = []; this.qi = 0; this.n = null;
    /** how far behind its slot each packet left: sum and maximum (s) */
    this.lagSum = 0; this.lagMax = 0;
  }
  async start() {
    this.running = true;
    await new Promise((ok) => this.socket.bind(0, ok));
    try { this.socket.setMulticastTTL(this.ttl); } catch { /* unicast */ }
    if (this.legs[0].iface) try { this.socket.setMulticastInterface(this.legs[0].iface); } catch { /* */ }
    try { this.socket.setSendBufferSize(8 * 1024 * 1024); } catch { /* */ }
    this.socket.on('error', () => { this.errors++; });
    // start with the next whole period
    this.n = frameAt(this.clock.now(), this.flow.rate, this.clock.epochSec) + 1;
    this.loop();
    return this;
  }
  stop() { this.running = false; clearTimeout(this.timer); try { this.socket.close(); } catch { /* */ } }
  fill() {
    if (this.qi > 4096) { this.queue = this.queue.slice(this.qi); this.qi = 0; }
    while (this.queue.length - this.qi < 2 * (this.flow.npackets ?? this.flow.datagrams ?? 1)) {
      for (const p of this.flow.period(this.n, this.clock.epochSec)) this.queue.push(p);
      this.n++;
    }
  }
  send(p, now) {
    const lag = now - p.at;
    if (lag > 0.001) this.late++;
    this.lagSum += lag; if (lag > this.lagMax) this.lagMax = lag;
    const pkt = Buffer.concat([rtpHeader({ marker: p.marker, pt: this.flow.pt, seq: this.seq, ts: p.ts, ssrc: this.ssrc }), p.payload]);
    // Extended Sequence Number (2110-20 / RFC 8331): high 16 bits of the 32-bit counter
    if (this.flow.kind === 'video' || this.flow.kind === 'anc') pkt.writeUInt16BE((this.seq >>> 16) & 0xffff, 12);
    this.seq = (this.seq + 1) >>> 0;
    for (const leg of this.legs) this.socket.send(pkt, leg.port, leg.host, (e) => { if (e) this.errors++; });
    this.sent++;
  }
  loop() {
    if (!this.running) return;
    this.fill();
    const t0 = this.clock.now(), budget = this.spinMs / 1000;
    let now = t0;
    for (;;) {
      // everything that is due
      while (this.qi < this.queue.length && this.queue[this.qi].at <= now) { this.send(this.queue[this.qi++], now); now = this.clock.now(); }
      if (this.qi >= this.queue.length) this.fill();
      const next = this.queue[this.qi].at;
      // fine pacing: wait for the next slot in a busy loop while it is close and the budget lasts
      if (this.pacing === 'spin' && next - now < budget && now - t0 < budget) {
        while ((now = this.clock.now()) < next);
        continue;
      }
      break;
    }
    const wait = (this.queue[this.qi].at - now) * 1000;
    if (wait > 2) this.timer = setTimeout(() => this.loop(), wait - 1.5);
    else setImmediate(() => this.loop());
  }
  sdp(origin = '0.0.0.0') {
    return writeSdp({ origin, legs: this.legs.map((l) => ({ group: l.host, port: l.port, source: l.source ?? null })), flow: this.flow });
  }
  status() {
    return {
      kind: this.flow.kind, sent: this.sent, late: this.late, errors: this.errors, legs: this.legs.map((l) => `${l.host}:${l.port}`), pacing: this.pacing,
      lagUs: this.sent ? { mean: Math.round((this.lagSum / this.sent) * 1e7) / 10, max: Math.round(this.lagMax * 1e7) / 10 } : null,
    };
  }
}
