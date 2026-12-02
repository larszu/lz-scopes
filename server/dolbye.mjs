// Dolby E decoding in the bridge (#234): `dolbye:<pair>:<bits>` sources. The browser has found a
// Dolby E burst (ST 337 data type 28) in a channel pair of some source and sends the two channels
// of that pair, bit-exact, on this socket as binary messages (s16le for 16-bit mode, s24le for
// 20/24-bit mode, interleaved A B A B …). A second ffmpeg reads them with its `s337m` demuxer and
// decodes the programs with its `dolby_e` decoder (both LGPL, in our build); the decoded channels
// come back as an ordinary sound-only source (frame protocol 2, LZA1).
//
//   ffmpeg -f s337m -i pipe:0 -map 0:a:0 -c:a pcm_f32le -f f32le pipe:1
//
// The channel count is known only when ffmpeg has opened the stream: its banner line
// `Stream #0:0: Audio: dolby_e, 48000 Hz, 8 channels, fltp` (or a layout name) is awaited before
// the info message goes out. ffmpeg's decoder puts the channels out in coded order; which channels
// form which program follows from the program configuration the browser reads from the frame
// header (src/audio/dsp/dolbye.ts).
//
// Why from the browser and not inside the bridge: the pair can come from any source (DeckLink and
// AJA helpers, ST 2110-30/-31, files, devices); the browser already holds its exact samples. On a
// remote bridge that costs 288 kB/s upstream (48 kHz × 2 × 3 bytes).

import { spawn } from 'node:child_process';
import { AudioPacketizer } from './proto2.mjs';
import { bmsg, toMsg } from './messages.mjs';

/** `dolbye:<pair 1–32>:<16|20|24>` → { pair, bits } or null. */
export function parseDolbyEUrl(url) {
  const m = /^dolbye:(\d{1,2}):(16|20|24)$/.exec(url ?? '');
  if (!m || Number(m[1]) < 1 || Number(m[1]) > 32) return null;
  return { pair: Number(m[1]), bits: Number(m[2]) };
}

/** Arguments of the decoding ffmpeg. */
export function dolbyEArgs() {
  return ['-hide_banner', '-loglevel', 'info', '-nostats', '-f', 's337m', '-i', 'pipe:0', '-map', '0:a:0', '-c:a', 'pcm_f32le', '-f', 'f32le', 'pipe:1'];
}

const LAYOUT_CH = { mono: 1, stereo: 2, '2.1': 3, '3.0': 3, quad: 4, '4.0': 4, '5.0': 5, '5.1': 6, '5.1(side)': 6, '6.1': 7, '7.1': 8 };

/** Rate and channel count of the decoded stream from ffmpeg's banner; null until it appears. */
export function parseDolbyEBanner(stderr) {
  const m = /Stream #\d+:\d+.*: Audio: dolby_e[^,]*,\s*(\d+) Hz,\s*([^,\n]+)/.exec(stderr);
  if (!m) return null;
  const desc = m[2].trim();
  const n = /^(\d+) channels/.exec(desc);
  const channels = n ? Number(n[1]) : LAYOUT_CH[desc] ?? null;
  if (!channels) return null;
  return { sampleRate: Number(m[1]), channels, layout: n ? '' : desc };
}

/**
 * One decoding session. `spawnFn` is node's spawn (tests pass a stand-in). `send(text)` and
 * `sendBin(buffer)` go to the browser; `push(buffer)` takes the uploaded pair.
 */
export class DolbyEDecoder {
  constructor({ ffmpeg, pair, bits, send, sendBin, spawnFn = spawn, onEnd = () => {} }) {
    Object.assign(this, { ffmpeg, pair, bits, send, sendBin, onEnd });
    this.stderr = ''; this.info = null; this.packetizer = null; this.inBytes = 0; this.closed = false;
    this.proc = spawnFn(ffmpeg, dolbyEArgs(), { stdio: ['pipe', 'pipe', 'pipe'] });
    this.proc.stdin.on('error', () => {});
    this.proc.stderr.on('data', (d) => this.onStderr(String(d)));
    this.proc.stdout.on('data', (c) => this.packetizer?.push(c));
    this.proc.on('error', (e) => this.fail(toMsg(e)));
    this.proc.on('close', (code) => {
      if (!this.closed && !this.info) this.fail(bmsg('dolbye.noStream', 'No Dolby E stream in this pair (ffmpeg s337m found nothing to decode)'));
      else if (!this.closed && code) this.fail(bmsg('dolbye.ended', `Dolby E decoder ended (${code})`, { code }));
      this.closed = true; this.onEnd();
    });
  }
  onStderr(text) {
    if (this.info) return;
    this.stderr = (this.stderr + text).slice(-8000);
    const a = parseDolbyEBanner(this.stderr);
    if (!a) return;
    this.info = a;
    this.packetizer = new AudioPacketizer(a.sampleRate, a.channels, (b) => this.sendBin(b));
    this.send({
      type: 'info', proto: 2, width: 0, height: 0, sourceWidth: 0, sourceHeight: 0, depth: 8, fps: 0, codec: 'dolby_e',
      audio: { sampleRate: a.sampleRate, channels: a.channels, format: 'f32le', layout: a.layout, codec: 'dolby_e', sourceSampleRate: a.sampleRate, sourceChannels: a.channels },
      dolbyE: { pair: this.pair, bits: this.bits },
    });
  }
  /** Uploaded pair (s16le / s24le, interleaved); dropped when ffmpeg cannot take more (16 MB). */
  push(buf) {
    if (this.closed) return;
    this.inBytes += buf.length;
    if (this.proc.stdin.writableLength > 16 * 1024 * 1024) return;
    this.proc.stdin.write(buf);
  }
  fail(m) { this.send({ type: 'error', ...m }); }
  stop() {
    this.closed = true;
    try { this.proc.stdin.end(); } catch { /* gone */ }
    try { this.proc.kill('SIGKILL'); } catch { /* gone */ }
    this.packetizer?.flush();
  }
}

/** Frame-protocol socket for a dolbye: URL. */
export function startDolbyE(ws, url, { ffmpeg, fail, spawnFn = spawn }) {
  const cfg = parseDolbyEUrl(url);
  if (!cfg) return fail(ws, bmsg('dolbye.badUrl', 'Invalid dolbye: source (dolbye:<pair>:<16|20|24>)'));
  if (!ffmpeg) return fail(ws, bmsg('ffmpeg.missing', 'ffmpeg not found'));
  const open = () => ws.readyState === ws.OPEN;
  const dec = new DolbyEDecoder({
    ffmpeg, ...cfg, spawnFn,
    send: (m) => { if (open()) ws.send(JSON.stringify(m)); },
    sendBin: (b) => { if (open()) ws.send(b, { binary: true }); },
    onEnd: () => { if (open()) ws.close(); },
  });
  ws.on('message', (data, isBinary) => { if (isBinary) dec.push(Buffer.isBuffer(data) ? data : Buffer.from(data)); });
  const stats = setInterval(() => {
    if (open()) ws.send(JSON.stringify({ type: 'stats', sent: 0, dropped: 0, audioSent: dec.packetizer?.packets ?? 0, audioDropped: 0, audioGaps: 0, dolbyE: { inBytes: dec.inBytes } }));
  }, 1000);
  ws.on('close', () => { clearInterval(stats); dec.stop(); });
  return dec;
}
