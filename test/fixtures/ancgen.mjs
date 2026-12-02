// Generators for SDI ancillary test data (#235), shared by the unit tests and the simulated
// helper (fake-decklink-live.mjs, LZS_FAKE_ANC). Built from the layouts cited in src/anc.ts,
// src/cea608.ts, src/cea708.ts, src/teletext.ts and src/vbi.ts – the counterpart of the decoders,
// not captured from a real signal (#116).

export const hex = (b) => Array.from(b, (v) => v.toString(16).padStart(2, '0')).join('');
const be16 = (v) => [(v >> 8) & 255, v & 255];
const be32 = (v) => [(v >>> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255];

// ---------------------------------------------------------------- CEA-608

/** Byte with odd parity in b7. */
export function odd(c) { let n = 0; for (let i = 0; i < 7; i++) n += (c >> i) & 1; return n % 2 ? c & 0x7f : c | 0x80; }
const ctl = (c1, c2, channel) => { const ch2 = channel === 2 || channel === 4 ? 0x08 : 0; return [odd(c1 | ch2), odd(c2)]; };
/** Misc. control command (RCL 20h … EOC 2Fh) for channel 1–4, sent twice as decoders expect. */
export function cmd608(code, channel = 1) {
  const first = channel > 2 ? 0x15 : 0x14;
  const p = ctl(first, code, channel);
  return [p, p];
}
/** PAC for row 1–15 (indent 0, white), sent twice. */
export function pac608(row, channel = 1) {
  const table = { 1: [0x11, 0], 2: [0x11, 1], 3: [0x12, 0], 4: [0x12, 1], 5: [0x15, 0], 6: [0x15, 1], 7: [0x16, 0], 8: [0x16, 1], 9: [0x17, 0], 10: [0x17, 1], 11: [0x10, 0], 12: [0x13, 0], 13: [0x13, 1], 14: [0x14, 0], 15: [0x14, 1] };
  const [c1, hi] = table[row];
  const p = ctl(c1, 0x40 | (hi ? 0x20 : 0), channel);
  return [p, p];
}
/** Text as character pairs (padded with 00h). */
export function text608(s) {
  const out = [];
  for (let i = 0; i < s.length; i += 2) out.push([odd(s.charCodeAt(i)), i + 1 < s.length ? odd(s.charCodeAt(i + 1)) : odd(0)]);
  return out;
}
/** Pop-on caption up to (not including) EOC: RCL, ENM, PAC, text. */
export const popon608 = (s, { channel = 1, row = 15 } = {}) => [...cmd608(0x20, channel), ...cmd608(0x2e, channel), ...pac608(row, channel), ...text608(s)];
export const EOC = 0x2f, EDM = 0x2c, RU2 = 0x25, CR = 0x2d;

// ---------------------------------------------------------------- CEA-708

/** DF<id>: define window, rows × cols, anchor V/H, visible. */
export const df708 = (id, { rows = 1, cols = 32, anchorV = 70, anchorH = 0, visible = false, anchorPoint = 0 } = {}) =>
  [0x98 + id, (visible ? 0x20 : 0) | 0x18, anchorV & 0x7f, anchorH, (anchorPoint << 4) | ((rows - 1) & 15), (cols - 1) & 0x3f, 0x09];
export const text708 = (s) => Array.from(s, (c) => c.charCodeAt(0));
export const DSW = (map) => [0x89, map], HDW = (map) => [0x8a, map], CLW = (map) => [0x88, map];

/** A caption channel packet for one service block → cc_data triplets [type, b1, b2] (type 3 first). */
export function dtvcc708(service, block, seq = 0) {
  const body = [(service << 5) | block.length, ...block];
  let size = body.length + 1;
  if (size % 2) { body.push(0); size++; }
  const p = [((seq & 3) << 6) | (size / 2), ...body];
  const out = [];
  for (let i = 0; i < p.length; i += 2) out.push([i === 0 ? 3 : 2, p[i], p[i + 1]]);
  return out;
}

// ---------------------------------------------------------------- CDP (ST 334-2)

/** CEA-708 CDP with 608 pairs (field 1/2), DTVCC triplets, sequence counter, optional time code. */
export function cdp({ f1 = [], f2 = [], dtvcc = [], seq = 0, rate = 3, count = 0, tc = null } = {}) {
  const cc = [...f1.map(([a, b]) => [0xfc, a, b]), ...f2.map(([a, b]) => [0xfd, a, b]), ...dtvcc.map(([t, a, b]) => [0xfc | t, a, b])];
  while (cc.length < count) cc.push([0xfa, 0, 0]); // invalid DTVCC filler, as encoders pad
  const tcs = tc ? [0x71, 0xc0 | ((Math.floor(tc.h / 10) << 4) | (tc.h % 10)), 0x80 | ((Math.floor(tc.m / 10) << 4) | (tc.m % 10)), 0x80 | ((Math.floor(tc.s / 10) << 4) | (tc.s % 10)), (Math.floor(tc.f / 10) << 4) | (tc.f % 10)] : [];
  const b = [0x96, 0x69, 0, (rate << 4) | 0x0f, (tc ? 0x80 : 0) | 0x40 | 0x02 | 0x01, ...be16(seq), ...tcs, 0x72, 0xe0 | cc.length, ...cc.flat(), 0x74, ...be16(seq)];
  b[2] = b.length + 1;
  const s = b.reduce((a, v) => a + v, 0);
  return [...b, (256 - (s & 255)) & 255];
}

// ---------------------------------------------------------------- ST 12-2 ATC

/** 16 UDW of an LTC-type ATC packet. */
export function atc({ h, m, s, f }, df = false) {
  const bits = new Array(64).fill(0);
  const put = (v, at, n) => { for (let i = 0; i < n; i++) bits[at + i] = (v >> i) & 1; };
  put(f % 10, 0, 4); put(Math.floor(f / 10), 8, 2); bits[10] = df ? 1 : 0;
  put(s % 10, 16, 4); put(Math.floor(s / 10), 24, 3);
  put(m % 10, 32, 4); put(Math.floor(m / 10), 40, 3);
  put(h % 10, 48, 4); put(Math.floor(h / 10), 56, 2);
  const out = [];
  for (let i = 0; i < 16; i++) { let nib = 0; for (let k = 0; k < 4; k++) nib |= bits[i * 4 + k] << k; out.push(nib << 4); }
  return out; // DBB1 = 0 → LTC
}

// ---------------------------------------------------------------- SCTE 104 / ST 2010

/** multiple_operation_message with one splice_request (start normal), VITC time stamp. */
export function scte104Splice({ eventId = 4711, preRollMs = 4000, breakTenths = 300, messageNumber = 1, pad = 0 } = {}) {
  const op = [1, ...be32(eventId), ...be16(3), ...be16(preRollMs), ...be16(breakTenths), 1, 2, 1];
  const extra = pad ? [[0x0102, []], ...Array.from({ length: pad }, () => [0x010c, new Array(20).fill(0x55)])] : [];
  const ops = [[0x0101, op], ...extra];
  const m = [...be16(0xffff), 0, 0, 0, 5, messageNumber & 255, ...be16(0), 0, 2, 10, 11, 12, 13, ops.length, ...ops.flatMap(([id, d]) => [...be16(id), ...be16(d.length), ...d])];
  m[2] = m.length >> 8; m[3] = m.length & 255;
  return m;
}
/** Split a message into ST 2010 packets of at most `max` UDW (descriptor byte included). */
export function st2010(message, max = 255) {
  const room = max - 1, out = [];
  for (let i = 0; i < message.length; i += room) {
    const first = i === 0, last = i + room >= message.length;
    out.push([0x08 | (first ? 0 : 4) | (last ? 0 : 2), ...message.slice(i, i + room)]);
  }
  return out;
}

// ---------------------------------------------------------------- teletext

function hamming84(n) {
  const b = (i) => (n >> i) & 1, d1 = b(0), d2 = b(1), d3 = b(2), d4 = b(3);
  const p1 = 1 ^ d1 ^ d3 ^ d4, p2 = 1 ^ d1 ^ d2 ^ d4, p3 = 1 ^ d1 ^ d2 ^ d3, p4 = 1 ^ p1 ^ d1 ^ p2 ^ d2 ^ p3 ^ d3 ^ d4;
  return p1 | d1 << 1 | p2 << 2 | d2 << 3 | p3 << 4 | d3 << 5 | p4 << 6 | d4 << 7;
}
export const text40 = (s) => Array.from(s.padEnd(40, ' ').slice(0, 40), (ch) => { const c = ch.charCodeAt(0); let n = 0; for (let i = 0; i < 7; i++) n += (c >> i) & 1; return n % 2 ? c : c | 0x80; });
export const ttPacket = (mag, row, data) => [hamming84((mag & 7) | ((row & 1) << 3)), hamming84(row >> 1), ...data];
/** Row 0 of page `page` (hex, e.g. 0x01 for x01) in magazine `mag`. */
export function ttHeader(mag, page, { subtitle = true, erase = true } = {}, text = 'LZ TEXT') {
  const n = [page & 15, (page >> 4) & 15, 0, erase ? 8 : 0, 0, subtitle ? 8 : 0, 0, 0];
  return ttPacket(mag, 0, [...n.map(hamming84), ...text40(text).slice(0, 32)]);
}
/** OP-47 SDP (RDD 8) with up to 5 teletext packets on lines `lines`. */
export function op47(packets, { seq = 0, lines = [21, 22, 23, 24, 25] } = {}) {
  const desc = [0, 0, 0, 0, 0];
  const body = [];
  packets.forEach((p, i) => { desc[i] = 0x80 | lines[i]; body.push(0x55, 0x55, 0x27, ...p); });
  const b = [0x51, 0x15, 0, 0x02, ...desc, ...body, 0x74, ...be16(seq)];
  b[2] = b.length + 1;
  const s = b.reduce((a, v) => a + v, 0);
  return [...b, (256 - (s & 255)) & 255];
}

/**
 * One 625-line VBI line (720 luma samples, 8 bit) carrying a teletext packet (42 bytes) after the
 * clock run-in and framing code, NRZ LSB first at 6.9375 Mbit/s, black 16, data high `hi`.
 */
export function ttWaveform(bytes42, { start = 16, hi = 160, lo = 16 } = {}) {
  const spb = 13.5 / 6.9375, y = new Uint8Array(720).fill(lo);
  const bits = [];
  for (const v of [0x55, 0x55, 0x27, ...bytes42]) for (let b = 0; b < 8; b++) bits.push((v >> b) & 1);
  for (let i = 0; i < 720; i++) {
    const k = (i - start) / spb;
    if (k < 0 || k >= bits.length) continue;
    // soften the edges a little (raised slope over ~0.3 bit) like a band-limited signal
    const j = Math.floor(k), f = k - j, cur = bits[j], prev = j > 0 ? bits[j - 1] : 0;
    const v = f < 0.3 && cur !== prev ? prev + (cur - prev) * (f / 0.3) : cur;
    y[i] = Math.round(lo + (hi - lo) * v);
  }
  return y;
}

/** VBIL record payload: int64 pts + lines {line, y: Uint8Array}. */
export function vbil(pts, lines) {
  const parts = [Buffer.alloc(8)];
  parts[0].writeBigInt64LE(BigInt(pts));
  for (const l of lines) { const h = Buffer.alloc(4); h.writeUInt16LE(l.line, 0); h.writeUInt16LE(l.y.length, 2); parts.push(h, Buffer.from(l.y)); }
  return Buffer.concat(parts);
}
