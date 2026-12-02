// JPEG XS (#233): RFC 9134 depacketizer for ST 2110-22 with generated packets, the receiver path
// (SDP → codestreams → helper pixel "jpegxs"), and – with an ffmpeg that has libsvtjpegxs (only the
// optional build LZS_FFMPEG_JPEGXS=1, ffmpeg-build.yml input jpegxs) – decoding the reassembled
// codestream and VSF TR-07 (JPEG XS in MPEG-TS) from a self-made test file. A real codestream needs an
// encoder: it is made here by that ffmpeg from its testsrc2 (no foreign material, nothing committed).
// The standard build has no JPEG XS encoder or decoder, so those parts are skipped there.
import { describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
// @ts-expect-error plain JS module
import { parseJxsHeader, jxsHeader, packetizeCodestream, JxsDepacketizer, jxsvSections, writeJxsvSdp, isCodestream } from '../server/st2110/jpegxs.mjs';
// @ts-expect-error plain JS module
import { Receiver } from '../server/st2110/receiver.mjs';
// @ts-expect-error plain JS module
import { helperFormat } from '../server/helper-input.mjs';
import { shippedFfmpeg } from './shippedFfmpeg';
import { tr07Stream } from './tr07';

type Pkt = { seq: number; ts: number; marker: boolean; payload: Buffer };
const decoders = shippedFfmpeg ? spawnSync(shippedFfmpeg, ['-hide_banner', '-decoders'], { encoding: 'utf8' }).stdout : '';
const hasDecoder = /\blibsvtjpegxs\b/.test(decoders);
if (!hasDecoder && process.env.LZS_JPEGXS_REQUIRED === '1') throw new Error('ffmpeg ohne libsvtjpegxs');
/** One real JPEG XS codestream (256×144, 4:2:2 10 bit) from ffmpeg's encoder, else a stand-in with SOC/EOC. */
const fixture = hasDecoder
  ? execFileSync(shippedFfmpeg!, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=256x144:r=25', '-frames:v', '1', '-pix_fmt', 'yuv422p10le', '-c:v', 'libsvtjpegxs', '-b:v', '20M', '-f', 'rawvideo', 'pipe:1'], { maxBuffer: 16 << 20 })
  : Buffer.concat([Buffer.from([0xff, 0x10]), Buffer.alloc(3000, 4), Buffer.from([0xff, 0x11])]);

/** RTP-like packets (what server/rtp.mjs parseRtp returns) of one or more codestreams. */
function rtp(codestreams: Buffer[], opts: { maxPayload?: number; transmode?: number } = {}, seq0 = 100): Pkt[] {
  const out: Pkt[] = [];
  let seq = seq0;
  codestreams.forEach((cs, f) => {
    for (const p of packetizeCodestream(cs, { frame: f, ...opts })) out.push({ seq: seq++ & 0xffff, ts: 1000 + f * 3600, marker: p.marker, payload: p.payload });
  });
  return out;
}
const fake = (n: number, fill = 7) => Buffer.concat([Buffer.from([0xff, 0x10]), Buffer.alloc(n, fill), Buffer.from([0xff, 0x11])]);

describe('RFC 9134 payload header', () => {
  it('fields round-trip at their bit positions', () => {
    const h = { t: 1, k: 0, l: 1, i: 3, f: 21, sep: 1234, p: 2047 };
    expect(parseJxsHeader(jxsHeader(h))).toEqual(h);
    // T K L I(2) F(5) SEP(11) P(11): 1 0 1 11 10101 ...
    expect(jxsHeader({ t: 1, l: 1, i: 0, f: 0, sep: 0, p: 1 }).toString('hex')).toBe('a0000001');
    expect(jxsHeader({ t: 0, k: 1, f: 31, sep: 0x7ff, p: 0 }).readUInt32BE(0) >>> 0).toBe(((1 << 30) | (31 << 22) | (0x7ff << 11)) >>> 0);
  });
});

describe('JxsDepacketizer', () => {
  it('codestream mode, in order: every frame comes back byte for byte', () => {
    const frames = [fake(5000, 1), fake(17, 2), fixture];
    const got: Buffer[] = [];
    const d = new JxsDepacketizer((cs: Buffer) => got.push(cs));
    for (const p of rtp(frames)) d.push(p);
    expect(got.map((b) => b.toString('hex'))).toEqual(frames.map((b) => b.toString('hex')));
    expect(d).toMatchObject({ frames: 3, broken: 0, lost: 0, mode: 'codestream' });
  });
  it('out-of-order mode (T=0): shuffled packets are put back by SEP/P', () => {
    const frame = fake(30000, 3);
    const pk = rtp([frame], { transmode: 0 });
    const last = pk.pop()!;
    pk.reverse(); pk.push(last); // marker packet still last on the wire
    pk.forEach((p, i) => { p.seq = 500 + i; }); // the wire order defines the RTP sequence
    const got: Buffer[] = [];
    const d = new JxsDepacketizer((cs: Buffer) => got.push(cs));
    for (const p of pk) d.push(p);
    expect(got).toHaveLength(1);
    expect(got[0].equals(frame)).toBe(true);
  });
  it('more than 2048 packets: SEP extends the P counter', () => {
    const frame = fake(2100 * 96, 9);
    const pk = rtp([frame], { maxPayload: 100 });
    expect(pk.length).toBeGreaterThan(2048);
    expect(parseJxsHeader(pk[2048].payload)).toMatchObject({ sep: 1, p: 0 });
    const got: Buffer[] = [];
    const d = new JxsDepacketizer((cs: Buffer) => got.push(cs));
    for (const p of pk) d.push(p);
    expect(got[0]?.equals(frame)).toBe(true);
  });
  it('a lost packet drops that codestream only; the next one is whole again', () => {
    const pk = rtp([fake(6000, 1), fake(6000, 2)]);
    const half = pk.findIndex((p) => p.marker) + 1;
    const got: Buffer[] = [];
    const d = new JxsDepacketizer((cs: Buffer) => got.push(cs));
    pk.filter((_, i) => i !== 2).forEach((p) => d.push(p));
    expect(got).toHaveLength(1);
    expect(got[0][3]).toBe(2);
    expect(d).toMatchObject({ frames: 1, broken: 1, lost: 1 });
    expect(half).toBeGreaterThan(2);
  });
  it('no marker before the next timestamp, or no SOC/EOC: broken, not passed on', () => {
    const d = new JxsDepacketizer(() => { throw new Error('must not emit'); });
    const a = rtp([fake(3000)]);
    a[a.length - 1].marker = false;
    const b = rtp([Buffer.alloc(100, 5)], {}, 200).map((p) => ({ ...p, ts: 99 }));
    [...a, ...b].forEach((p) => d.push(p));
    expect(d.broken).toBe(2);
    expect(isCodestream(fixture)).toBe(true);
  });
  it('interlaced: each field is its own codestream with I = 2 / 3', () => {
    const f1 = packetizeCodestream(fake(100, 1), { field: 1 });
    const f2 = packetizeCodestream(fake(100, 2), { field: 2 });
    expect(parseJxsHeader(f1[0].payload).i).toBe(2);
    expect(parseJxsHeader(f2[0].payload).i).toBe(3);
    const got: { field: number }[] = [];
    const d = new JxsDepacketizer((_: Buffer, m: { field: number }) => got.push(m));
    [...f1, ...f2].forEach((p, i) => d.push({ seq: i, ts: 7, marker: p.marker, payload: p.payload }));
    expect(got.map((m) => m.field)).toEqual([1, 2]);
  });
});

describe('ST 2110-22 SDP and receiver', () => {
  const sdp = writeJxsvSdp({ group: '239.0.0.22', port: 5022, width: 256, height: 144, rate: { num: 50, den: 1 } });
  it('jxsv section with the fmtp parameters of RFC 9134 / ST 2110-22', () => {
    const s = jxsvSections(sdp);
    expect(s.primary).toMatchObject({ kind: 'jxsv', group: '239.0.0.22', port: 5022, pt: 112, width: 256, height: 144, rate: { num: 50, den: 1 }, packetmode: 0, transmode: 1, sampling: 'YCbCr-4:2:2', depth: 10, matrix: 'bt709', transfer: 'bt709', tp: '2110TPN' });
    expect(jxsvSections('v=0\r\nm=video 5004 RTP/AVP 96\r\na=rtpmap:96 raw/90000\r\n')).toBeNull();
  });
  it('the receiver hands whole codestreams to the bridge as helper pixel "jpegxs"', () => {
    const frames: Buffer[] = [];
    let info: { pixel: string; width: number; name: string } | null = null;
    const rx = new Receiver(sdp, { onFrame: (b: Buffer) => frames.push(b), onInfo: (i: typeof info) => { info = i; }, rxHelper: null });
    rx.onInfo(rx.info);
    const head = (p: Pkt) => { const h = Buffer.alloc(12); h[0] = 0x80; h[1] = (p.marker ? 0x80 : 0) | 112; h.writeUInt16BE(p.seq, 2); h.writeUInt32BE(p.ts, 4); return Buffer.concat([h, p.payload]); };
    for (const p of rtp([fixture, fixture])) rx.receive(0, head(p), 0);
    expect(info).toMatchObject({ pixel: 'jpegxs', width: 256, name: expect.stringContaining('ST 2110-22 JPEG XS') });
    expect(frames).toHaveLength(2);
    expect(frames[1].equals(fixture)).toBe(true);
    expect(rx.status()).toMatchObject({ kind: 'jxsv', frames: 2, broken: 0 });
    const f = helperFormat(info);
    expect(f.variable).toBe(true);
    expect(f.input.slice(0, 2)).toEqual(['-f', 'jpegxs_pipe']);
  });
});

// ---- decoding with ffmpeg (libsvtjpegxs; optional build only)
const ffprobe = shippedFfmpeg ? join(dirname(shippedFfmpeg), process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe') : null;

/** Decodes JPEG XS from `args` input to yuv422p10le bytes. */
const decode = (input: string[], stdin?: Buffer) => execFileSync(shippedFfmpeg!, ['-hide_banner', '-loglevel', 'error', ...input, '-f', 'rawvideo', '-pix_fmt', 'yuv422p10le', 'pipe:1'], { input: stdin, maxBuffer: 64 << 20 });

describe.skipIf(!hasDecoder)('VSF TR-07: JPEG XS in MPEG-TS (mpegts demuxer)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lzs-jxs-'));
  const ts = join(dir, 'tr07.ts');
  writeFileSync(ts, tr07Stream({ width: 256, height: 144, fps: 25, codestreams: [fixture, fixture, fixture] }));
  it('stream type 0x32 + JPEG XS descriptor: ffprobe sees a jpegxs video stream with size and rate', () => {
    const out = JSON.parse(execFileSync(ffprobe!, ['-v', 'error', '-show_streams', '-of', 'json', ts], { encoding: 'utf8' }));
    expect(out.streams[0]).toMatchObject({ codec_type: 'video', codec_name: 'jpegxs', width: 256, height: 144 });
    expect(out.streams[0].r_frame_rate).toBe('25/1');
  });
  it.skipIf(!hasDecoder)('decodes every frame, identical to the plain codestream', () => {
    const fromTs = decode(['-i', ts]);
    const plain = decode(['-f', 'jpegxs_pipe', '-i', 'pipe:0'], fixture);
    expect(plain.length).toBe(256 * 144 * 2 * 2);
    expect(fromTs.length).toBe(3 * plain.length);
    expect(fromTs.subarray(0, plain.length).equals(plain)).toBe(true);
  });
});

describe.skipIf(!hasDecoder)('ST 2110-22 end to end: packets → codestream → libsvtjpegxs', () => {
  it('the depacketized codestream decodes to the same picture as the original', () => {
    const got: Buffer[] = [];
    const d = new JxsDepacketizer((cs: Buffer) => got.push(cs));
    for (const p of rtp([fixture], { maxPayload: 1200 })) d.push(p);
    const a = decode(['-f', 'jpegxs_pipe', '-i', 'pipe:0'], got[0]);
    const b = decode(['-f', 'jpegxs_pipe', '-i', 'pipe:0'], fixture);
    expect(a.equals(b)).toBe(true);
    // testsrc2 has a mid-grey area: the picture is not empty
    expect(new Set(a.subarray(0, 4096)).size).toBeGreaterThan(4);
  });
});
