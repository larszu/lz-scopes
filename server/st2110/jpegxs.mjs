// JPEG XS over RTP (RFC 9134) for ST 2110-22 / VSF TR-08 (#233): SDP, payload header,
// packetizer (tests, generator) and depacketizer (receiver → codestream → ffmpeg's libsvtjpegxs).
//
// RFC 9134 (IETF, free), opened for this:
// - §4.3 payload header, 32 bits after the RTP header:
//     T (1) transmission mode: 1 = sequential (packets in order), 0 = out of order allowed
//     K (1) packetization mode: 0 = codestream mode, 1 = slice mode
//     L (1) last: 1 = last packet of a packetization unit (codestream, or one slice)
//     I (2) interlace: 0 = progressive, 2 = first field, 3 = second field (1 reserved)
//     F counter (5)  frame counter, modulo 32
//     SEP counter (11) slice and extended packet counter
//     P counter (11) packet counter
//   In codestream mode the P counter counts the packets of the frame and SEP extends it (P wraps
//   at 2048, then SEP + 1). In slice mode SEP counts the slices and P the packets within a slice;
//   the first packetization unit then holds the codestream header (SOC up to the first slice).
// - §4.2 RTP: marker bit on the last packet of a frame (progressive) or field (interlaced);
//   timestamp 90 kHz, the same for every packet of a frame (both fields of an interlaced frame).
// - §6 media type video/jxsv, fmtp `packetmode` (K, required), `transmode` (T, default 1),
//   `profile`, `level`, `sublevel`, `depth`, `width`, `height`, `exactframerate`, `sampling`,
//   `colorimetry`, `interlace`, `segmented`, `TCS`, `RANGE`; ST 2110-22 adds `TP`, `SSN`, `CMAX`.
// ISO/IEC 21122-1 (JPEG XS core) itself was not opened; only its two outer markers are checked
// here: SOC 0xFF10 at the start and EOC 0xFF11 at the end of a codestream [Wissen, also in
// ffmpeg's libavcodec/jpegxs.h].

import { parseSdp2110, parseRate, pictureSections } from './sdp.mjs';

export const JXS_SOC = 0xff10;
export const JXS_EOC = 0xff11;
export const HEADER_BYTES = 4;

/** RFC 9134 payload header → fields. */
export function parseJxsHeader(b) {
  const v = b.readUInt32BE(0);
  return { t: v >>> 31, k: (v >>> 30) & 1, l: (v >>> 29) & 1, i: (v >>> 27) & 3, f: (v >>> 22) & 31, sep: (v >>> 11) & 0x7ff, p: v & 0x7ff };
}

/** Fields → 4-byte RFC 9134 payload header. */
export function jxsHeader({ t = 1, k = 0, l = 0, i = 0, f = 0, sep = 0, p = 0 }) {
  const b = Buffer.alloc(HEADER_BYTES);
  b.writeUInt32BE((((t & 1) << 31) | ((k & 1) << 30) | ((l & 1) << 29) | ((i & 3) << 27) | ((f & 31) << 22) | ((sep & 0x7ff) << 11) | (p & 0x7ff)) >>> 0, 0);
  return b;
}

/** Plausibility of a JPEG XS codestream: SOC at the start, EOC at the end. */
export const isCodestream = (b) => b.length >= 4 && b.readUInt16BE(0) === JXS_SOC && b.readUInt16BE(b.length - 2) === JXS_EOC;

/**
 * Codestream mode packetizer: payloads of at most `maxPayload` bytes (RTP payload incl. the
 * 4-byte header), P counter with SEP as extension, L and marker on the last packet.
 * `field`: 0 progressive, 1 first field, 2 second field.
 */
export function packetizeCodestream(cs, { frame = 0, maxPayload = 1400, field = 0, transmode = 1 } = {}) {
  const chunk = maxPayload - HEADER_BYTES;
  const n = Math.max(1, Math.ceil(cs.length / chunk));
  const out = [];
  for (let j = 0; j < n; j++) {
    const last = j === n - 1;
    const h = jxsHeader({ t: transmode, k: 0, l: last ? 1 : 0, i: field ? field + 1 : 0, f: frame & 31, sep: (j >>> 11) & 0x7ff, p: j & 0x7ff });
    out.push({ payload: Buffer.concat([h, cs.subarray(j * chunk, (j + 1) * chunk)]), marker: last });
  }
  return out;
}

/**
 * Reassembles codestreams from RTP packets (parsed by server/rtp.mjs: { seq, ts, marker, payload }).
 * Sequential mode (T=1) and out-of-order (T=0): packets are ordered by their position
 * (SEP·2048 + P in codestream mode, SEP slice then P in slice mode). A codestream with a gap in
 * the RTP sequence numbers or without SOC/EOC is dropped and counted as broken: a partial
 * codestream gives the decoder nothing reliable to show.
 * `onCodestream(buf, { field, frame, ts, packets })`.
 */
export class JxsDepacketizer {
  constructor(onCodestream, { maxBytes = 64 * 1024 * 1024 } = {}) {
    this.onCodestream = onCodestream; this.maxBytes = maxBytes;
    this.cur = null; this.lastSeq = null;
    this.frames = 0; this.broken = 0; this.packets = 0; this.malformed = 0; this.lost = 0;
    this.mode = null; // 'codestream' | 'slice' from the first packet
  }
  start(ts, h) { this.cur = { ts, i: h.i, f: h.f, parts: [], bytes: 0, gap: false }; }
  push(pkt) {
    this.packets++;
    if (pkt.payload.length < HEADER_BYTES) { this.malformed++; return; }
    const h = parseJxsHeader(pkt.payload);
    if (h.i === 1) { this.malformed++; return; }
    this.mode = h.k ? 'slice' : 'codestream';
    if (this.lastSeq !== null) {
      const d = (pkt.seq - this.lastSeq + 0x10000) & 0xffff;
      if (d !== 1 && d < 0x8000) { this.lost += d - 1; if (this.cur) this.cur.gap = true; }
    }
    this.lastSeq = pkt.seq;
    // a new timestamp or field starts a new codestream; the old one never saw its marker
    if (this.cur && (this.cur.ts !== pkt.ts || this.cur.i !== h.i)) { this.broken++; this.cur = null; }
    if (!this.cur) this.start(pkt.ts, h);
    const c = this.cur;
    const body = pkt.payload.subarray(HEADER_BYTES);
    c.bytes += body.length;
    if (c.bytes > this.maxBytes) { this.broken++; this.cur = null; return; }
    c.parts.push({ key: h.k ? h.sep * 0x800 + h.p : (h.sep << 11) | h.p, body: Buffer.from(body) });
    if (!pkt.marker) return;
    this.cur = null;
    if (c.gap) { this.broken++; return; }
    c.parts.sort((a, b) => a.key - b.key);
    const cs = Buffer.concat(c.parts.map((x) => x.body));
    if (!isCodestream(cs)) { this.broken++; return; }
    this.frames++;
    this.onCodestream(cs, { field: h.i ? h.i - 1 : 0, frame: c.f, ts: c.ts, packets: c.parts.length });
  }
}

const fmtp = (attrs, pt) => {
  const raw = attrs.find((a) => a.startsWith(`fmtp:${pt} `))?.slice(`fmtp:${pt} `.length) ?? '';
  const out = {};
  for (const part of raw.split(';').map((x) => x.trim()).filter(Boolean)) {
    const i = part.indexOf('=');
    if (i < 0) out[part] = true; else out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
};

const COLORIMETRY = { BT601: 'bt601', BT709: 'bt709', BT2020: 'bt2020', BT2100: 'bt2020' };
const PRIMARIES = { BT601: 'bt470bg', BT709: 'bt709', BT2020: 'bt2020', BT2100: 'bt2020' };
const TCS = { SDR: 'bt709', PQ: 'smpte2084', HLG: 'arib-std-b67' };

/**
 * ST 2110-22 JPEG XS sections of an SDP (`a=rtpmap:<pt> jxsv/90000`): the first one and its
 * ST 2022-7 twin. Legs (group, port, source) come from sdp.mjs, the fmtp parameters from here.
 * null when the SDP has no jxsv section.
 */
export function jxsvSections(text) {
  const sdp = parseSdp2110(text);
  const blocks = text.split(/\r?\n(?=m=)/).slice(1).map((b) => b.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith('a=')).map((l) => l.slice(2)));
  const list = [];
  sdp.media.forEach((m, idx) => {
    if (m.kind !== 'other' || m.media !== 'video' || !/^jxsv$/i.test(m.encoding ?? '')) return;
    const f = fmtp(blocks[idx] ?? [], m.pt);
    const col = String(f.colorimetry ?? '');
    const tcs = String(f.TCS ?? 'SDR');
    list.push({
      ...m, kind: 'jxsv', packetmode: Number(f.packetmode ?? 0), transmode: Number(f.transmode ?? 1),
      width: Number(f.width) || 0, height: Number(f.height) || 0, rate: parseRate(f.exactframerate),
      sampling: String(f.sampling ?? ''), depth: Number(f.depth) || 0, interlace: f.interlace === true || f.interlace === '1',
      profile: f.profile ?? null, level: f.level ?? null, sublevel: f.sublevel ?? null, tp: String(f.TP ?? ''),
      colorimetry: col, matrix: COLORIMETRY[col] ?? null, primaries: PRIMARIES[col] ?? null, tcs, transfer: TCS[tcs] ?? 'unknown',
      fullRange: /^FULL/.test(String(f.RANGE ?? '')),
    });
  });
  if (!list.length) return null;
  return { primary: list[0], secondary: sdp.dup ? list[1] ?? null : null };
}

/**
 * The picture flow a network input opens: uncompressed (2110-20, 2022-6, sdp.mjs) first, else
 * ST 2110-22 JPEG XS. { primary, secondary } as pictureSections().
 */
export function pictureFlows(text) {
  const raw = pictureSections(parseSdp2110(text));
  return raw.primary ? raw : (jxsvSections(text) ?? raw);
}

/** SDP for a JPEG XS test flow (tests; the format of RFC 9134 §6 and ST 2110-22). */
export function writeJxsvSdp({ group, port, pt = 112, width, height, rate = { num: 25, den: 1 }, depth = 10, sampling = 'YCbCr-4:2:2', colorimetry = 'BT709', packetmode = 0, origin = '0.0.0.0' }) {
  const r = rate.den === 1 ? String(rate.num) : `${rate.num}/${rate.den}`;
  return [
    'v=0', `o=- 1 1 IN IP4 ${origin}`, 's=LZ Scopes JPEG XS test', 't=0 0',
    `m=video ${port} RTP/AVP ${pt}`, `c=IN IP4 ${group}/32`, `a=rtpmap:${pt} jxsv/90000`,
    `a=fmtp:${pt} packetmode=${packetmode}; transmode=1; sampling=${sampling}; depth=${depth}; width=${width}; height=${height}; exactframerate=${r}; colorimetry=${colorimetry}; TCS=SDR; RANGE=NARROW; SSN=ST2110-22:2019; TP=2110TPN`,
    'a=mediaclk:direct=0', '',
  ].join('\r\n');
}
