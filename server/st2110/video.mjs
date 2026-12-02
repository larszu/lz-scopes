// ST 2110-20 (uncompressed video over RTP, RFC 4175 based): packetiser for the test signal
// generator and frame assembler for the receiver. Output of the receiver is v210 (the layout the
// DeckLink/AJA helpers deliver, docs/frame-protocol.md), so the bridge path behind it is the same.
//
// SMPTE ST 2110-20:2022 (free, pub.smpte.org), opened for this:
// - §6.1.2 marker bit = last packet of a frame (progressive) or of a field (interlaced);
//   §6.1.3 RTP clock 90 kHz, all packets of a frame/field share the time stamp.
// - §6.1.4 payload header: Extended Sequence Number (16 high bits of the 32-bit sequence), then
//   1–3 Sample Row Data headers: SRD Length (16, octets, multiple of the pgroup), F (1, second
//   field), SRD Row Number (15, starting at 0 per field), C (1, another SRD header follows),
//   SRD Offset (15, pixel position of the first sample).
// - §6.1.5 rows of the second field sit below the like-numbered rows of the first; one packet never
//   spans two fields/frames; fields go out first field first.
// - §6.2.4 Table 2: 4:2:2 pgroups C'B, Y0', C'R, Y1' – 4 octets (8 bit), 5 (10 bit), 6 (12 bit),
//   2 pixels each, samples packed MSB first.
// - §6.2.2/§6.2.3 (4:4:4 Y'CbCr: C'B, Y', C'R per pixel; RGB: R, G, B per pixel), pgroups 3 octets /
//   1 pixel (8 bit), 15 octets / 4 pixels (10 bit), 9 octets / 2 pixels (12 bit). In every case the
//   samples form one MSB-first bit stream, so one packer/unpacker per bit depth serves all of them.
// - §6.1.4 a packet may carry the end of one row and the start of the next (2–3 SRD headers, as
//   Block Packing Mode senders do for UHD); packPlan({ mode: 'block' }) produces that layout.
// - ST 2110-10: Standard UDP Size Limit 1460 octets of UDP payload.
//
// Receiver output (helper protocol, docs/frame-protocol.md): 4:2:2 → v210 (12 bit keeps its upper
// 10 bit); 4:4:4 Y'CbCr → yuv444p16le (planes Y, Cb, Cr, samples shifted to 16 bit, the code values
// keep their meaning); RGB → rgb48le full range (narrow-range RGB is mapped 64…940 → 0…65535 at
// 10 bit; values outside are clipped, rgb48le has no room for them).

/** UDP payload limit (ST 2110-10 Standard UDP Size Limit) minus the 12-byte RTP header. */
export const STD_UDP = 1460;

/** RTP fixed header (RFC 3550 §5.1), no CSRC, no extension. */
export function rtpHeader({ marker = false, pt, seq, ts, ssrc }) {
  const b = Buffer.alloc(12);
  b[0] = 0x80; b[1] = (marker ? 0x80 : 0) | (pt & 0x7f);
  b.writeUInt16BE(seq & 0xffff, 2); b.writeUInt32BE(ts >>> 0, 4); b.writeUInt32BE(ssrc >>> 0, 8);
  return b;
}

/** Octets of one sample row. */
export const rowBytes = (width, pg) => Math.ceil(width / pg.pixels) * pg.bytes;

/** Rows per field: odd heights give the first field one more (§6.1.5). */
export const fieldRows = (height, interlace, field) => (interlace ? (field === 0 ? Math.ceil(height / 2) : Math.floor(height / 2)) : height);

/** ST 2110-20 pgroup (octets, pixels) of a sampling and bit depth; null if not handled here. */
export function pgroupOf(sampling, depth) {
  if (sampling === 'YCbCr-4:2:2') return { 8: { bytes: 4, pixels: 2 }, 10: { bytes: 5, pixels: 2 }, 12: { bytes: 6, pixels: 2 } }[depth] ?? null;
  if (sampling === 'YCbCr-4:4:4' || sampling === 'RGB') return { 8: { bytes: 3, pixels: 1 }, 10: { bytes: 15, pixels: 4 }, 12: { bytes: 9, pixels: 2 } }[depth] ?? null;
  return null;
}

/**
 * Packing plan for one frame. Returns packets [{ field, marker, srd: [{ row, offsetPx, bytes }] }].
 * - mode 'row' (default): equal chunks per row, one SRD per packet (General Packing Mode).
 * - mode 'block': every packet filled to the same size (a multiple of the pgroup) across row ends,
 *   up to 3 SRD headers per packet; a packet never spans two fields (§6.1.5).
 */
export function packPlan({ width, height, interlace = false, pgroup, maxUdp = STD_UDP, mode = 'row' }) {
  const R = rowBytes(width, pgroup);
  const plan = [];
  if (mode === 'block') {
    // room for 3 SRD headers; the payload size stays a multiple of the pgroup
    const maxData = Math.floor((maxUdp - 12 - 2 - 18) / pgroup.bytes) * pgroup.bytes;
    for (const field of interlace ? [0, 1] : [0]) {
      const rows = fieldRows(height, interlace, field);
      let row = 0, at = 0; // byte position inside the row
      while (row < rows) {
        const srd = [];
        let room = maxData;
        while (room > 0 && row < rows && srd.length < 3) {
          const n = Math.min(room, R - at);
          srd.push({ row, offsetPx: (at / pgroup.bytes) * pgroup.pixels, bytes: n });
          room -= n; at += n;
          if (at >= R) { row++; at = 0; }
        }
        plan.push({ field, marker: false, srd });
      }
      plan[plan.length - 1].marker = true;
    }
    return plan;
  }
  const maxData = Math.floor((maxUdp - 12 - 2 - 6) / pgroup.bytes) * pgroup.bytes;
  const groups = R / pgroup.bytes;
  const n = Math.ceil(R / maxData);
  const per = Math.ceil(groups / n);
  for (const field of interlace ? [0, 1] : [0]) {
    const rows = fieldRows(height, interlace, field);
    for (let row = 0; row < rows; row++) {
      for (let g = 0; g < groups; g += per) {
        const cnt = Math.min(per, groups - g);
        plan.push({ field, marker: false, srd: [{ row, offsetPx: g * pgroup.pixels, bytes: cnt * pgroup.bytes }] });
      }
    }
    plan[plan.length - 1].marker = true;
  }
  return plan;
}

/**
 * Payloads for one frame from `rowData(frameRow) → Buffer` (row octets in pgroup form).
 * Returns [{ payload, marker, field }]; the caller prefixes the RTP header and sets the
 * Extended Sequence Number (bytes 0–1 of the payload).
 */
export function packetizeFrame(fmt, rowData) {
  const out = [];
  for (const p of packPlan(fmt)) {
    const data = p.srd.reduce((s, x) => s + x.bytes, 0);
    const b = Buffer.alloc(2 + 6 * p.srd.length + data);
    let o = 2 + 6 * p.srd.length;
    p.srd.forEach((x, i) => {
      const h = 2 + 6 * i;
      b.writeUInt16BE(x.bytes, h);
      b.writeUInt16BE(((p.field & 1) << 15) | (x.row & 0x7fff), h + 2);
      // C = 1: another SRD header follows
      b.writeUInt16BE((i < p.srd.length - 1 ? 0x8000 : 0) | (x.offsetPx & 0x7fff), h + 4);
      const frameRow = fmt.interlace ? x.row * 2 + p.field : x.row;
      const startByte = (x.offsetPx / fmt.pgroup.pixels) * fmt.pgroup.bytes;
      rowData(frameRow).copy(b, o, startByte, startByte + x.bytes);
      o += x.bytes;
    });
    out.push({ payload: b, marker: p.marker, field: p.field });
  }
  return out;
}

/** Samples (each `depth` bits) → MSB-first bit stream (ST 2110-20 pgroups of any sampling). */
export function packSamples(samples, depth) {
  const out = Buffer.alloc(Math.ceil((samples.length * depth) / 8));
  if (depth === 8) { for (let i = 0; i < samples.length; i++) out[i] = samples[i]; return out; }
  let acc = 0, bits = 0, o = 0;
  for (let i = 0; i < samples.length; i++) {
    acc = (acc << depth) | (samples[i] & ((1 << depth) - 1)); bits += depth;
    while (bits >= 8) { bits -= 8; out[o++] = (acc >> bits) & 255; }
    acc &= (1 << bits) - 1;
  }
  if (bits) out[o] = (acc << (8 - bits)) & 255;
  return out;
}

/** 10-bit 4:2:2 component row (Cb Y0 Cr Y1 …, 2 per pixel) → pgroup octets (8/10/12 bit). */
export function packRow422(comp, depth) {
  const n = comp.length;
  if (depth === 10) {
    const b = Buffer.alloc((n / 4) * 5);
    for (let i = 0, o = 0; i < n; i += 4, o += 5) {
      const cb = comp[i], y0 = comp[i + 1], cr = comp[i + 2], y1 = comp[i + 3];
      b[o] = cb >> 2; b[o + 1] = ((cb & 3) << 6) | (y0 >> 4); b[o + 2] = ((y0 & 15) << 4) | (cr >> 6);
      b[o + 3] = ((cr & 63) << 2) | (y1 >> 8); b[o + 4] = y1 & 255;
    }
    return b;
  }
  if (depth === 8) {
    const b = Buffer.alloc(n);
    for (let i = 0; i < n; i++) b[i] = comp[i] >> 2;
    return b;
  }
  if (depth === 12) return packSamples(Uint16Array.from(comp, (v) => v << 2), 12);
  throw new Error(`4:2:2 depth ${depth} not supported by the packer`);
}

/** v210 bytes of one picture (rows padded to 48 px = 128 octets). */
export const v210Bytes = (w, h) => Math.ceil(w / 48) * 128 * h;

/** Output pixel layout of the receiver per sampling (helper protocol names). */
export const pixelOf = (sampling) => (sampling === 'YCbCr-4:2:2' ? 'v210' : sampling === 'RGB' ? 'rgb48le' : 'yuv444p16le');

/** 4:4:4 component order C'B Y' C'R → plane of yuv444p16le (Y, Cb, Cr). */
const PLANE_444 = [1, 0, 2];

/**
 * Builds frames from ST 2110-20 packets into the receiver's output layout (pixelOf()):
 * 4:2:2 8/10/12 bit → v210, 4:4:4 Y'CbCr → yuv444p16le, RGB → rgb48le (`fullRange` false = narrow
 * RGB codes, mapped to full range). `onFrame(buf, { ts, broken, missingBytes })` per complete frame;
 * frames with lost packets are reported with `broken: true` and, by default, not handed on (a scope
 * must not show holes as signal). 12-bit 4:2:2 keeps its upper 10 bits (v210 has no more).
 */
export class VideoAssembler {
  constructor({ width, height, interlace = false, sampling, depth, fullRange = false, deliverBroken = false }, onFrame) {
    const pg = pgroupOf(sampling, depth);
    if (!pg) throw new Error(`ST 2110-20: ${sampling} ${depth} bit not supported (YCbCr-4:2:2, YCbCr-4:4:4 or RGB with 8/10/12 bit)`);
    if (!(width >= 16 && width <= 8192 && height >= 16 && height <= 8192)) throw new Error(`ST 2110-20: invalid size ${width}×${height}`);
    Object.assign(this, { width, height, interlace, sampling, depth, deliverBroken, onFrame });
    this.pg = pg;
    this.pgBytes = pg.bytes;
    this.pixel = pixelOf(sampling);
    this.expectBytes = rowBytes(width, pg) * height;
    if (this.pixel === 'v210') {
      this.rowWords = Math.ceil(width / 48) * 32;
      this.buf = new Uint32Array(this.rowWords * height);
    } else {
      this.out = new Uint16Array(width * height * 3);
      this.buf = this.out;
      // code value → 16 bit: Y'CbCr keeps the code (shift), RGB is scaled to full range
      const max = (1 << depth) - 1, lo = 16 << (depth - 8), span = 219 << (depth - 8);
      this.lut = Uint16Array.from({ length: max + 1 }, (_, v) => {
        if (this.pixel === 'yuv444p16le') return v << (16 - depth);
        const x = fullRange ? v / max : (v - lo) / span;
        return Math.max(0, Math.min(65535, Math.round(x * 65535)));
      });
    }
    this.lastExt = null;
    this.reset();
    /** counters: frames delivered, frames with lost/late packets, packets, bad payload headers, SRD headers */
    this.frames = 0; this.broken = 0; this.packets = 0; this.malformed = 0; this.srdHeaders = 0;
  }
  /** lastExt survives: a frame whose first packets are missing shows up as a sequence gap */
  reset() { this.ts = null; this.frameTs = null; this.got = 0; this.gap = false; this.fieldsDone = 0; }

  /** `pkt` from parseRtp (server/rtp.mjs): { marker, seq, ts, payload }. */
  push(pkt) {
    this.packets++;
    const p = pkt.payload;
    if (p.length < 8) { this.malformed++; return; }
    const ext = ((p.readUInt16BE(0) << 16) | pkt.seq) >>> 0;
    // a new time stamp without the marker of the previous frame: the end got lost
    if (this.ts !== null && pkt.ts !== this.ts && !(this.interlace && this.fieldsDone === 1)) this.finish(true);
    if (this.ts === null || pkt.ts !== this.ts) {
      if (!(this.interlace && this.fieldsDone === 1)) { this.got = 0; this.frameTs = pkt.ts; }
      this.ts = pkt.ts;
    }
    if (this.lastExt !== null && ext !== ((this.lastExt + 1) >>> 0)) this.gap = true;
    this.lastExt = ext;
    // SRD headers
    const hdrs = [];
    let o = 2;
    for (;;) {
      if (o + 6 > p.length) { this.malformed++; this.gap = true; return; }
      const len = p.readUInt16BE(o), fr = p.readUInt16BE(o + 2), co = p.readUInt16BE(o + 4);
      hdrs.push({ len, field: fr >> 15, row: fr & 0x7fff, offset: co & 0x7fff });
      o += 6;
      if (!(co & 0x8000) || hdrs.length === 3) break;
    }
    this.srdHeaders += hdrs.length;
    const { pixels } = this.pg;
    for (const h of hdrs) {
      if (o + h.len > p.length || h.len % this.pgBytes) { this.malformed++; this.gap = true; return; }
      const frameRow = this.interlace ? h.row * 2 + h.field : h.row;
      // the last pgroup of a row may reach past the width (padding up to whole pgroups)
      if (frameRow >= this.height || h.offset + (h.len / this.pgBytes) * pixels > this.width + pixels - 1) { this.malformed++; this.gap = true; return; }
      if (this.pixel === 'v210') this.unpack(p, o, h.len, frameRow, h.offset);
      else this.unpackFull(p, o, h.len, frameRow, h.offset);
      this.got += h.len;
      o += h.len;
    }
    if (pkt.marker) {
      if (this.interlace && hdrs[0].field === 0) { this.fieldsDone = 1; return; }
      this.finish(false);
    }
  }

  /** 4:4:4 / RGB: samples (3 per pixel, MSB-first) → yuv444p16le planes or rgb48le. */
  unpackFull(p, o, len, row, offsetPx) {
    const w = this.width, out = this.out, lut = this.lut, end = o + len, limit = w * 3;
    let k = offsetPx * 3;
    const plane = w * this.height, rowBase = row * w;
    const put = this.pixel === 'rgb48le'
      ? (v) => { if (k < limit) out[rowBase * 3 + k] = lut[v]; k++; }
      : (v) => { if (k < limit) out[PLANE_444[k % 3] * plane + rowBase + ((k / 3) | 0)] = lut[v]; k++; };
    if (this.depth === 8) {
      for (; o < end; o++) put(p[o]);
    } else if (this.depth === 10) {
      for (; o + 5 <= end; o += 5) {
        const b0 = p[o], b1 = p[o + 1], b2 = p[o + 2], b3 = p[o + 3], b4 = p[o + 4];
        put((b0 << 2) | (b1 >> 6)); put(((b1 & 63) << 4) | (b2 >> 4)); put(((b2 & 15) << 6) | (b3 >> 2)); put(((b3 & 3) << 8) | b4);
      }
    } else {
      for (; o + 3 <= end; o += 3) { const b1 = p[o + 1]; put((p[o] << 4) | (b1 >> 4)); put(((b1 & 15) << 8) | p[o + 2]); }
    }
  }

  /** pgroups → v210 words of one row: components Cb Y0 Cr Y1 … in the same order as v210. */
  unpack(p, o, len, row, offsetPx) {
    const w = this.buf, base = row * this.rowWords;
    let k = offsetPx * 2; // component index in the row
    const end = o + len;
    const put = (v) => {
      const wi = base + ((k / 3) | 0), s = (k % 3) * 10;
      w[wi] = (w[wi] & ~(1023 << s)) | (v << s);
      k++;
    };
    if (this.depth === 10) {
      // leading pgroups until the component index sits on a word boundary
      while (o < end && k % 3 !== 0) {
        const b0 = p[o], b1 = p[o + 1], b2 = p[o + 2], b3 = p[o + 3], b4 = p[o + 4];
        put((b0 << 2) | (b1 >> 6)); put(((b1 & 63) << 4) | (b2 >> 4)); put(((b2 & 15) << 6) | (b3 >> 2)); put(((b3 & 3) << 8) | b4);
        o += 5;
      }
      // fast path: 3 pgroups = 12 components = 4 whole v210 words
      let wi = base + k / 3;
      for (; o + 15 <= end; o += 15, wi += 4, k += 12) {
        let b0 = p[o], b1 = p[o + 1], b2 = p[o + 2], b3 = p[o + 3], b4 = p[o + 4];
        const c0 = (b0 << 2) | (b1 >> 6), c1 = ((b1 & 63) << 4) | (b2 >> 4), c2 = ((b2 & 15) << 6) | (b3 >> 2), c3 = ((b3 & 3) << 8) | b4;
        b0 = p[o + 5]; b1 = p[o + 6]; b2 = p[o + 7]; b3 = p[o + 8]; b4 = p[o + 9];
        const c4 = (b0 << 2) | (b1 >> 6), c5 = ((b1 & 63) << 4) | (b2 >> 4), c6 = ((b2 & 15) << 6) | (b3 >> 2), c7 = ((b3 & 3) << 8) | b4;
        b0 = p[o + 10]; b1 = p[o + 11]; b2 = p[o + 12]; b3 = p[o + 13]; b4 = p[o + 14];
        const c8 = (b0 << 2) | (b1 >> 6), c9 = ((b1 & 63) << 4) | (b2 >> 4), c10 = ((b2 & 15) << 6) | (b3 >> 2), c11 = ((b3 & 3) << 8) | b4;
        w[wi] = c0 | (c1 << 10) | (c2 << 20); w[wi + 1] = c3 | (c4 << 10) | (c5 << 20);
        w[wi + 2] = c6 | (c7 << 10) | (c8 << 20); w[wi + 3] = c9 | (c10 << 10) | (c11 << 20);
      }
      for (; o < end; o += 5) {
        const b0 = p[o], b1 = p[o + 1], b2 = p[o + 2], b3 = p[o + 3], b4 = p[o + 4];
        put((b0 << 2) | (b1 >> 6)); put(((b1 & 63) << 4) | (b2 >> 4)); put(((b2 & 15) << 6) | (b3 >> 2)); put(((b3 & 3) << 8) | b4);
      }
    } else if (this.depth === 8) {
      for (; o < end; o++) put(p[o] << 2);
    } else {
      for (; o < end; o += 6) {
        const b0 = p[o], b1 = p[o + 1], b2 = p[o + 2], b3 = p[o + 3], b4 = p[o + 4], b5 = p[o + 5];
        put(((b0 << 4) | (b1 >> 4)) >> 2); put((((b1 & 15) << 8) | b2) >> 2); put(((b3 << 4) | (b4 >> 4)) >> 2); put((((b4 & 15) << 8) | b5) >> 2);
      }
    }
  }

  finish(lostEnd) {
    const missing = this.expectBytes - this.got;
    const broken = lostEnd || this.gap || missing > 0;
    const ts = this.frameTs;
    this.reset();
    if (broken) this.broken++;
    if (broken && !this.deliverBroken) return;
    this.frames++;
    // a copy: the next frame is written into the same buffer while this one may still be in a pipe
    this.onFrame(Buffer.from(new Uint8Array(this.buf.buffer, this.buf.byteOffset, this.buf.byteLength)), { ts, broken, missingBytes: Math.max(0, missing) });
  }
}
