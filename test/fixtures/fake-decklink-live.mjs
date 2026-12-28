#!/usr/bin/env node
// Stand-in for lz-decklink with a live signal (e2e, no hardware): --list reports one UltraStudio,
// --capture sends 1080p25 v210 grey with FPTS/TIME and, with --audio n, n channels of a 1 kHz tone
// at −20 dBFS on channel 1 (others silent), like an SDI camera with embedded sound, plus RP 188 timecode
// and the VANC packets an UltraStudio Recorder 3G captured from a camera (decklink-vanc-recorder3g.json,
// 4 times a second). Runs until killed. LZS_FAKE_V210=ramp sends a Y′/chroma ramp instead of grey.
// LZS_FAKE_ANC (#235, simulated helper for the ancillary decoders):
//   captions – a 384×216 picture, every frame an ANCF record (CDP with CEA-608 CC1 pop-on and CEA-708 service 1,
//              ST 12-2 ATC, OP-47 teletext page 801, every 5 s an SCTE 104 splice over two packets);
//              an A/V-sync test signal: a white frame and (with --audio) a 40 ms 1 kHz beep at frame
//              00 of every second; ATC and SCTE 104 on that frame, the captions appear
//              LZS_FAKE_ANC_LATE frames later (default 2 = 80 ms late)
//   sd       – 576i50 instead of 1080p25 with VBIL records: OP-42 teletext (page 888) as waveform
//              in VBI lines 7/8, black lines beside them
const args = process.argv.slice(2);
if (args[0] === '--list') {
  process.stdout.write(`${JSON.stringify({ ok: true, devices: [{ index: 0, name: 'Fake UltraStudio Recorder 3G', formatDetection: true, capture: true, inputs: ['sdi', 'hdmi'], input: 'sdi' }] })}\n`);
  process.exit(0);
}
const ai = args.indexOf('--audio'), ch = ai > 0 ? [16, 8, 2].find((c) => c <= Number(args[ai + 1])) ?? 0 : 0;
import { readFileSync } from 'node:fs';
import { cdp, atc, cmd608, popon608, df708, text708, dtvcc708, CLW, DSW, HDW, EOC, EDM, op47, ttHeader, ttPacket, text40, scte104Splice, st2010, ttWaveform, vbil, hex } from './ancgen.mjs';
const ancMode = process.env.LZS_FAKE_ANC ?? '';
const late = Number(process.env.LZS_FAKE_ANC_LATE ?? 2);
const vanc = JSON.parse(readFileSync(new URL('./decklink-vanc-recorder3g.json', import.meta.url), 'utf8'));
const rec = (tag, body) => {
  const b = Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
  const h = Buffer.alloc(8); h.write(tag.padEnd(4, ' '), 0, 'ascii'); h.writeUInt32LE(b.length, 4);
  process.stdout.write(Buffer.concat([h, b]));
};
const sd = ancMode === 'sd';
const motion = process.env.LZS_FAKE_V210 === '1080i50';
// captions mode: a small picture (the ancillary data is the point; keeps slow CI machines responsive)
const cap = ancMode === 'captions';
const w = sd ? 720 : cap ? 384 : 1920, h = sd ? 576 : cap ? 216 : 1080, row = Math.ceil(w / 48) * 128, frame = Buffer.alloc(row * h);
if (process.env.LZS_FAKE_V210 === 'ramp') {
  // e2e/v210.spec.ts (#258): Y′ 64…940 left to right, Cb rising and Cr falling per chroma pair,
  // so luma and chroma unpacking (word and bit position) both show in the scopes
  const n = w / 2, s = [];
  for (let c = 0; c < n; c++) {
    const Y = (x) => 64 + Math.round((876 * x) / (w - 1));
    s.push(312 + Math.round((400 * c) / (n - 1)), Y(2 * c), 712 - Math.round((400 * c) / (n - 1)), Y(2 * c + 1));
  }
  const line = Buffer.alloc(row);
  for (let k = 0; k * 3 < s.length; k++) line.writeUInt32LE((s[k * 3] | (s[k * 3 + 1] << 10) | ((s[k * 3 + 2] ?? 0) << 20)) >>> 0, k * 4);
  for (let y = 0; y < h; y++) line.copy(frame, y * row);
} else {
  const words = [512 | (502 << 10) | (512 << 20), 502 | (512 << 10) | (502 << 20), 512 | (502 << 10) | (512 << 20), 502 | (512 << 10) | (502 << 20)];
  for (let i = 0; i < frame.length; i += 4) frame.writeUInt32LE(words[(i / 4) % 4] >>> 0, i);
}
// the flash of the A/V-sync test signal: the same picture in white (Y′ 940)
const white = Buffer.alloc(ancMode === 'captions' ? frame.length : 0);
if (white.length) { const wd = [512 | (940 << 10) | (512 << 20), 940 | (512 << 10) | (940 << 20)]; for (let i = 0; i < white.length; i += 4) white.writeUInt32LE(wd[(i / 4) % 2] >>> 0, i); }
rec('INFO', { width: w, height: h, fpsNum: 25000, fpsDen: 1000, pixel: 'v210', matrix: sd ? 'smpte170m' : 'bt709', range: 'tv', transfer: 'unknown', primaries: 'bt709', interlaced: sd || motion, ...(sd || motion ? { fieldOrder: 'tff' } : {}), name: motion ? '1080i50' : sd ? '625i50' : cap ? '1080p25 (small)' : '1080p25', ...(ch ? { audio: { sampleRate: 48000, channels: ch, format: 's32le' } } : {}) });

/** ANCF of frame k (captions mode): what an SDI caption/automation chain would put into the frame. */
let cdpSeq = 0, dtvSeq = 0;
function ancFrame(k) {
  const f = k % 25, sec = Math.floor(k / 25), n = sec % 100;
  const f1 = [], dtvcc = [];
  // 608 CC1: build the next caption in the hidden memory (frames 4–15), show it with EOC `late`
  // frames after the flash, clear the screen at frame 20
  const next = popon608(`LZ SCOPES ${String(n).padStart(2, '0')}`);
  if (f >= 4 && f - 4 < next.length) f1.push(next[f - 4]);
  if (f === late % 25) f1.push(...cmd608(EOC));
  if (f === 20) f1.push(...cmd608(EDM));
  // 708 service 1: window 0 hidden + text at frame 21, DSW on the caption frame, HDW at frame 20
  if (f === 21) dtvcc.push(...dtvcc708(1, [...df708(0, { cols: 32 }), ...CLW(1), ...text708(`LZ 708 ${String(n).padStart(2, '0')}`)], dtvSeq++));
  if (f === late % 25) dtvcc.push(...dtvcc708(1, DSW(1), dtvSeq++));
  if (f === 20) dtvcc.push(...dtvcc708(1, HDW(1), dtvSeq++));
  const tc = { h: 10, m: Math.floor(sec / 60) % 60, s: sec % 60, f };
  const packets = [
    { did: 0x61, sdid: 0x01, line: 9, stream: 0, data: hex(cdp({ f1, dtvcc, seq: cdpSeq++ & 0xffff, count: 10, tc })) },
    { did: 0x60, sdid: 0x60, line: 9, stream: 0, data: hex(atc(tc)) },
  ];
  // teletext page 801 (subtitle) on the caption frame
  if (f === late % 25) packets.push({ did: 0x43, sdid: 0x02, line: 12, stream: 0, data: hex(op47([ttHeader(8, 0x01, { subtitle: true, erase: true }), ttPacket(8, 22, text40(`  LZ TELETEXT ${String(n).padStart(2, '0')}`))], { seq: k & 0xffff })) });
  // SCTE 104 splice request every 5 s on the flash frame, in two ST 2010 packets
  if (f === 0 && sec % 5 === 0) for (const b of st2010(scte104Splice({ eventId: 4711 + sec, messageNumber: sec }), 24)) packets.push({ did: 0x41, sdid: 0x07, line: 13, stream: 0, data: hex(b) });
  return packets;
}
/** VBIL of frame k (sd mode): OP-42 teletext page 888 on lines 7 and 8, black lines 9–10. */
function vbiFrame(k, t) {
  const n = Math.floor(k / 25) % 100;
  const lines = [{ line: 7, y: ttWaveform(ttHeader(8, 0x88, { subtitle: true, erase: true }, 'LZ OP-42')) }, { line: 8, y: ttWaveform(ttPacket(8, 21, text40(`   OP-42 SUBTITLE ${String(n).padStart(2, '0')}`))) }];
  for (const l of [9, 10]) lines.push({ line: l, y: new Uint8Array(720).fill(16) });
  return vbil(t, lines);
}
let k = 0;
// Optional pacing for software-rendered CI. Keep stream timestamps, field motion
// and declared cadence intact. Default playback (including stress tests) is real time.
const interval = Math.max(40, Number(process.env.LZS_FAKE_FRAME_MS) || 40);
let due = Date.now();
const tick = () => {
  const t = k * 1920;
  if (ch) {
    const b = Buffer.alloc(8 + 1920 * ch * 4);
    b.writeBigInt64LE(BigInt(t), 0);
    // captions mode: the beep of the A/V-sync signal, 40 ms at frame 00 of every second, else silence
    const beep = ancMode !== 'captions' || k % 25 === 0;
    if (beep) for (let i = 0; i < 1920; i++) b.writeInt32LE(Math.round(Math.sin((2 * Math.PI * 1000 * (t + i)) / 48000) * 0.1 * 2147483647), 8 + i * ch * 4);
    rec('AUDI', b);
  }
  const f = k % 25, sec = Math.floor(k / 25);
  rec('TIME', { tc: `10:${String(Math.floor(sec / 60) % 60).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}:${String(f).padStart(2, '0')}`, df: false });
  if (k % 6 === 0) rec('VANC', vanc);
  if (ancMode === 'captions') rec('ANCF', { pts: t, packets: ancFrame(k) });
  if (sd) rec('VBIL', vbiFrame(k, t));
  const p = Buffer.alloc(8); p.writeBigInt64LE(BigInt(t)); rec('FPTS', p);
  if (motion) {
    // Genuine temporal fields. Move a white/black edge by one v210 block per field.
    for (let odd = 0; odd < 2; odd++) {
      const blocks = 20 + (2 * k + odd) % 270;
      const line = frame.subarray(odd * row, (odd + 1) * row);
      for (let x = 0; x < w / 6; x++) {
        const Y = x < blocks ? 940 : 64;
        for (let t = 0; t < 4; t++) line.writeUInt32LE(t % 2 ? Y | 512 << 10 | Y << 20 : 512 | Y << 10 | 512 << 20, x * 16 + 4 * t);
      }
      for (let y = 2 + odd; y < h; y += 2) line.copy(frame, y * row);
    }
  }
  rec('FRAM', white.length && k % 25 === 0 ? white : frame);
  k++;
  // Never queue an unbounded train of 5.5 MB frames when the reader stalls.
  // Resume at the live cadence instead of flooding the renderer with catch-up frames.
  const schedule = () => {
    const now = Date.now();
    due = interval === 40 ? Math.max(now, due + interval) : now + interval;
    setTimeout(tick, due - now);
  };
  if (process.stdout.writableNeedDrain) process.stdout.once('drain', schedule);
  else schedule();
};
tick();
process.stdout.on('error', () => process.exit(0));
