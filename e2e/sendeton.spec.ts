import { expect, test } from '@playwright/test';
import { spawn, execFileSync } from 'node:child_process';
import dgram from 'node:dgram';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type App, expectOk, freePort, launchApp, own, SHIPPED_FFMPEG, singlePanel, until, which } from './app';
import { avCodeCells, avTone } from '../server/avcode.mjs';

// Sendeton (#234, #236) end to end, without hardware:
// 1. two ST 2110-30 flows of one service (12 + 12 channels, generated RTP on the loopback
//    interface) arrive as one 24-channel source; the room meter shows it as 22.2 (BS.2051 System H).
// 2. a stream whose sound is 1.3 s late (picture with the second counter row, sound with the
//    counter after each beep, built here from server/avcode.mjs) – beyond the ±0.5 s a flash/beep
//    pair could be matched without the counter – reads about −1300 ms.

const ffmpeg = which('ffmpeg') ?? SHIPPED_FFMPEG;
let a: App;
test.beforeAll(async () => { a = await launchApp({ lang: 'en' }); });
test.afterAll(async () => { await a?.close(); });

async function openStream(url: string) {
  const { page } = a;
  // the source of an earlier test may still be live: wait for a new one
  const before = new Set((await a.state()).sources.map((x) => x.id));
  await page.locator('#add button', { hasText: /RTSP|Network|Stream/ }).first().click();
  const input = page.locator('#source-list .src').last().locator('input.url');
  await input.fill(url);
  await input.press('Enter');
  return until(async () => {
    const s = await a.state();
    return s.sources.find((x) => x.kind === 'stream' && x.status === 'live' && !before.has(x.id)) ?? false;
  }, 90_000, 'stream live');
}

function rtp(pt: number, seq: number, ts: number, payload: Buffer): Buffer {
  const h = Buffer.alloc(12);
  h[0] = 0x80; h[1] = pt; h.writeUInt16BE(seq & 0xffff, 2); h.writeUInt32BE(ts >>> 0, 4); h.writeUInt32BE(0x2110, 8);
  return Buffer.concat([h, payload]);
}

test('zwei 2110-30-Flows eines Service → 24 Kanäle → Raum-Meter 22.2', async () => {
  const p1 = await freePort(), p2 = await freePort();
  const tx = dgram.createSocket('udp4');
  // flow 1: channel 1 (22.2: M+060) 1 kHz at −18 dBFS; flow 2: its channel 12 (= channel 24, B−045) at −24 dBFS
  const amp1 = 10 ** (-18 / 20), amp2 = 10 ** (-24 / 20);
  const packet = (n: number, flow: 0 | 1) => {
    const b = Buffer.alloc(48 * 12 * 3);
    for (let k = 0; k < 48; k++) {
      const s = Math.sin((2 * Math.PI * 1000 * (n * 48 + k)) / 48000);
      if (flow === 0) b.writeIntBE(Math.round(s * amp1 * 8388607), k * 36, 3);
      else b.writeIntBE(Math.round(s * amp2 * 8388607), k * 36 + 33, 3);
    }
    return b;
  };
  let n = 0;
  // the second flow starts 480 samples later in RTP time, as two senders would
  const timer = setInterval(() => {
    for (let k = 0; k < 5; k++, n++) {
      tx.send(rtp(97, n, n * 48, packet(n, 0)), p1, '127.0.0.1');
      tx.send(rtp(98, n, 480 + n * 48, packet(n + 10, 1)), p2, '127.0.0.1');
    }
  }, 5);
  try {
    const src = await openStream(`st2110:audio=127.0.0.1:${p1}&ch=12&audio=127.0.0.1:${p2}&ch=12`);
    expectOk(await a.control({ cmd: 'source.select', source: src.index }));
    await singlePanel(a, 'audio-room');
    expectOk(await a.control({ cmd: 'source.select', source: src.index, panel: 1 }));
    const label = () => a.page.locator('.panel').first().locator('canvas.overlay').getAttribute('aria-label').then((l) => l ?? '');
    await expect.poll(label, { timeout: 60_000 }).toMatch(/^22\.2;/);
    await expect.poll(label, { timeout: 30_000 }).toMatch(/M\+060 −18\.0 dBFS/);
    await expect.poll(label, { timeout: 30_000 }).toMatch(/B-045 −24\.0 dBFS/);
    await a.page.screenshot({ path: 'test-results/e2e/audio-room.png' }).catch(() => {});
  } finally { clearInterval(timer); tx.close(); }
});

test('A/V-Versatz 1,3 s über den Sekundenzähler', async () => {
  test.skip(!ffmpeg, 'no ffmpeg');
  const dir = mkdtempSync(join(tmpdir(), 'avcode-'));
  const W = 320, H = 180, FPS = 25, SEC = 30, FS = 48000, DELAY = 1.3, BASE = 1000;
  // sound: beep + counter of second i at i + 1.3 s
  const pcm = Buffer.alloc((SEC + 1) * FS * 4);
  for (let s = 0; s < (SEC + 1) * FS; s++) {
    const t = s / FS - DELAY;
    if (t < 0) continue;
    const i = Math.floor(t), k = Math.round((t - i) * FS) % FS;
    const v = Math.round(0.5 * avTone(BASE + i, k, FS) * 32767);
    pcm.writeInt16LE(v, s * 4); pcm.writeInt16LE(v, s * 4 + 2);
  }
  writeFileSync(join(dir, 'a.raw'), pcm);
  const clip = join(dir, 'clip.mkv');
  const enc = spawn(ffmpeg!, ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-r', String(FPS), '-i', 'pipe:0',
    '-f', 's16le', '-ar', String(FS), '-ac', '2', '-i', join(dir, 'a.raw'),
    '-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency', '-pix_fmt', 'yuv420p', '-g', '25', '-c:a', 'pcm_s16le', '-shortest', clip]);
  for (let f = 0; f < SEC * FPS; f++) {
    const t = f / FPS, i = Math.floor(t), frame = Buffer.alloc(W * H * 3);
    if (t - i < 0.08) frame.fill(235);
    else for (const c of avCodeCells(W, H, BASE + i)) if (c.on) for (let y = c.y; y < c.y + c.h; y++) frame.fill(235, (y * W + c.x) * 3, (y * W + c.x + c.w) * 3);
    if (!enc.stdin.write(frame)) await new Promise((r) => enc.stdin.once('drain', r));
  }
  enc.stdin.end();
  await new Promise((r) => enc.on('close', r));
  execFileSync(ffmpeg!, ['-v', 'error', '-i', clip, '-f', 'null', '-']);
  const port = await freePort();
  // UDP (MPEG-TS, sound as SMPTE 302M = PCM): the bridge's probe and its reader each open the port
  const srv = own(spawn(ffmpeg!, ['-loglevel', 'error', '-re', '-i', clip, '-c:v', 'copy', '-c:a', 's302m', '-strict', '-2', '-f', 'mpegts', `udp://127.0.0.1:${port}?pkt_size=1316`], { stdio: 'ignore' }));
  try {
    await new Promise((r) => setTimeout(r, 300));
    const src = await openStream(`udp://127.0.0.1:${port}`);
    expectOk(await a.control({ cmd: 'source.select', source: src.index }));
    await singlePanel(a, 'audio-check');
    expectOk(await a.control({ cmd: 'source.select', source: src.index, panel: 1 }));
    const label = () => a.page.locator('.panel').first().locator('canvas.overlay').getAttribute('aria-label').then((l) => l ?? '');
    await expect.poll(label, { timeout: 90_000 }).toMatch(/A\/V −1[23]\d\d[.,]\d ms/);
    const ms = Number((await label()).match(/A\/V (−?[\d.,]+) ms/)![1].replace('−', '-').replace(',', '.'));
    expect(ms).toBeGreaterThan(-1345);
    expect(ms).toBeLessThan(-1255);
    expect(await label()).toMatch(/Second counter: picture 10\d\d · sound 10\d\d/);
    await a.page.screenshot({ path: 'test-results/e2e/av-counter.png' }).catch(() => {});
  } finally { srv.kill('SIGKILL'); }
});
