// Minimal MPEG-2 transport stream writer for JPEG XS as VSF TR-07 carries it (tests only, #233):
// PAT, PMT with stream_type 0x32 and the JPEG XS video descriptor (extension descriptor 0x3F,
// extension tag 0x14), one PES per frame on private_stream_1 (0xBD) starting with the JPEG XS
// elementary stream header box `jxes`.
//
// Layout as ffmpeg 9.0's mpegts demuxer reads it (libavformat/mpegts.c: ISO_types, parse_mpeg2_
// extension_descriptor, the `jxes` check in new_pes_packet) – the descriptor and box fields follow
// that code; ISO/IEC 13818-1 Amd. and TR-07 themselves were not opened.

const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) { let c = i << 24; for (let k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1; t[i] = c >>> 0; }
  return t;
})();
/** CRC-32/MPEG-2 of PSI sections. */
export function crc32mpeg(b: Buffer): number {
  let c = 0xffffffff;
  for (const x of b) c = ((c << 8) ^ crcTable[((c >>> 24) ^ x) & 0xff]) >>> 0;
  return c >>> 0;
}

function section(tableId: number, ext: number, body: Buffer): Buffer {
  const head = Buffer.from([tableId, 0, 0, ext >> 8, ext & 0xff, 0xc1, 0, 0]);
  const len = head.length - 3 + body.length + 4;
  head[1] = 0xb0 | ((len >> 8) & 0x0f); head[2] = len & 0xff;
  const s = Buffer.concat([head, body]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32mpeg(s));
  return Buffer.concat([s, crc]);
}

const cc = new Map<number, number>();
/** Splits a payload into 188-byte TS packets (stuffing in the adaptation field of the last one). */
function packets(pid: number, payload: Buffer, psi: boolean): Buffer[] {
  const out: Buffer[] = [];
  let data = psi ? Buffer.concat([Buffer.from([0]), payload]) : payload; // pointer_field
  let first = true;
  while (data.length) {
    const p = Buffer.alloc(188, 0xff);
    const n = cc.get(pid) ?? 0; cc.set(pid, (n + 1) & 15);
    p[0] = 0x47; p[1] = (first ? 0x40 : 0) | ((pid >> 8) & 0x1f); p[2] = pid & 0xff;
    const room = 184;
    if (data.length >= room) {
      p[3] = 0x10 | n; data.copy(p, 4, 0, room); data = data.subarray(room);
    } else if (psi) {
      p[3] = 0x10 | n; data.copy(p, 4); data = Buffer.alloc(0); // PSI: rest stays 0xFF
    } else {
      const stuff = room - data.length; // adaptation field: length byte + flags + stuffing
      p[3] = 0x30 | n; p[4] = stuff - 1;
      if (stuff > 1) { p[5] = 0; p.fill(0xff, 6, 4 + stuff); }
      data.copy(p, 4 + stuff); data = Buffer.alloc(0);
    }
    first = false;
    out.push(p);
  }
  return out;
}

const pts5 = (pts: number) => {
  const b = Buffer.alloc(5);
  b[0] = 0x21 | (Math.floor(pts / 2 ** 30) & 7) << 1; b[1] = (pts >> 22) & 0xff; b[2] = (((pts >> 15) & 0x7f) << 1) | 1; b[3] = (pts >> 7) & 0xff; b[4] = ((pts & 0x7f) << 1) | 1;
  return b;
};

export type Tr07 = { width: number; height: number; fps: number; codestreams: Buffer[] };

/** TS file with the codestreams as consecutive frames (PID 0x100, PMT on 0x1000). */
export function tr07Stream({ width, height, fps, codestreams }: Tr07): Buffer {
  cc.clear();
  const pat = section(0x00, 1, Buffer.from([0x00, 0x01, 0xf0, 0x00])); // program 1 → PMT PID 0x1000
  // JPEG XS video descriptor: version 0, size, brat, frat (progressive, den code 1, num fps), schar, Ppih, Plev,
  // max_buffer_size, buffer_model_type, primaries/transfer/matrix (1 = BT.709), full range flag, still/reserved
  const d = Buffer.alloc(30);
  let o = 0;
  d[o++] = 0x14; d[o++] = 0; d.writeUInt16BE(width, o); o += 2; d.writeUInt16BE(height, o); o += 2;
  d.writeUInt32BE(0, o); o += 4; d.writeUInt32BE(((1 << 24) | fps) >>> 0, o); o += 4;
  d.writeUInt16BE(0, o); o += 2; d.writeUInt16BE(0, o); o += 2; d.writeUInt16BE(0, o); o += 2;
  d.writeUInt32BE(0, o); o += 4; d[o++] = 0; d[o++] = 1; d[o++] = 1; d[o++] = 1; d[o++] = 0; d[o++] = 0;
  const desc = Buffer.concat([Buffer.from([0x3f, d.length]), d]);
  const es = Buffer.concat([Buffer.from([0x32, 0xe1, 0x00, 0xf0 | (desc.length >> 8), desc.length & 0xff]), desc]);
  const pmt = section(0x02, 1, Buffer.concat([Buffer.from([0xe1, 0x00, 0xf0, 0x00]), es])); // PCR PID 0x100
  const out: Buffer[] = [...packets(0, pat, true), ...packets(0x1000, pmt, true)];
  codestreams.forEach((cs, i) => {
    // jxes box: size, 'jxes', brat, frat, schar, Ppih, Plev, colour primaries, transfer, matrix, full range, tcod
    const box = Buffer.alloc(30);
    box.writeUInt32BE(30, 0); box.write('jxes', 4, 'ascii'); box.writeUInt32BE(((1 << 24) | fps) >>> 0, 12);
    box[22] = 1; box[23] = 1; box[24] = 1;
    const body = Buffer.concat([box, cs]);
    const pesHead = Buffer.concat([Buffer.from([0, 0, 1, 0xbd, 0, 0, 0x80, 0x80, 5]), pts5(90000 + Math.round((i * 90000) / fps))]);
    const len = pesHead.length - 6 + body.length;
    if (len > 0xffff) throw new Error('frame too large for one PES of private_stream_1');
    pesHead.writeUInt16BE(len, 4);
    out.push(...packets(0x100, Buffer.concat([pesHead, body]), false));
  });
  return Buffer.concat(out);
}
