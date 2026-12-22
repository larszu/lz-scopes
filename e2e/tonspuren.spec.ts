import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type App, ROOT, addMenu, lastCard, launchApp, until, which } from './app';
import { buildDolbyEHeader } from '../src/audio/dsp/dolbye';

// A master with four mono tracks, Dolby E on 3+4 (#362), opened with "Datei" as a user does. The
// Dolby E is a frame header without sound (nothing may be shipped here): enough for the detector,
// not for the decoder. Decoding was checked by hand with ffmpeg's FATE sample (docs/research/ton-sendeniveau.md).

const shipped = ['darwin-arm64', 'darwin-x64', 'darwin-universal', 'linux-x64', 'linux-arm64', 'win32-x64']
  .map((x) => join(ROOT, 'vendor', 'ffmpeg', x, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg')).find((f) => existsSync(f));
const FFMPEG = shipped ?? which('ffmpeg');
test.skip(!FFMPEG, 'ffmpeg fehlt (npm run ffmpeg:fetch)');

const dir = mkdtempSync(join(tmpdir(), 'lzs-spuren-'));
const clip = join(dir, 'vier-mono.mov');
let a: App;
test.beforeAll(async () => {
  const N = 48000 * 4, pcm = Buffer.alloc(N * 4 * 3); // s24le, four channels
  const put = (i: number, c: number, w: number) => pcm.writeUIntLE(w & 0xffffff, (i * 4 + c) * 3, 3);
  for (let i = 0; i < N; i++) { const v = Math.round(Math.sin(i * 0.05) * 800_000); put(i, 0, v); put(i, 1, v); }
  // ST 337, 20-bit mode, data type 28, one burst per picture at 25 fps
  const words = buildDolbyEHeader({ bits: 20, config: 11, frCode: 3, key: 0x12345 });
  for (let i = 0; i + 2 + words.length < N; i += 1920) {
    put(i, 2, 0x6f872 << 4); put(i, 3, 0x54e1f << 4);
    put(i + 1, 2, ((28 | (1 << 5)) << 4) << 4); put(i + 1, 3, (words.length * 20) << 4);
    for (let k = 0; k < words.length; k += 2) { put(i + 2 + k / 2, 2, words[k] << 4); put(i + 2 + k / 2, 3, (words[k + 1] ?? 0) << 4); }
  }
  const raw = join(dir, 'ton.raw');
  writeFileSync(raw, pcm);
  execFileSync(FFMPEG!, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=25', '-f', 's24le', '-ar', '48000', '-ac', '4', '-i', raw,
    '-filter_complex', '[1:a]asplit=4[a][b][c][d];[a]pan=mono|c0=c0[t1];[b]pan=mono|c0=c1[t2];[c]pan=mono|c0=c2[t3];[d]pan=mono|c0=c3[t4]',
    '-map', '0:v', '-map', '[t1]', '-map', '[t2]', '-map', '[t3]', '-map', '[t4]', '-t', '4', '-c:v', 'prores_ks', '-c:a', 'pcm_s24le', clip]);
  a = await launchApp();
  await a.app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [file] })) as typeof dialog.showOpenDialog; }, clip);
});
test.afterAll(async () => { await a?.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); });

test('Datei mit vier Mono-Spuren: Paare wählbar, Dolby E auf 3+4 bietet von selbst das Dekodieren an', async () => {
  const { page } = a;
  await addMenu(page, 'Datei', true);
  await until(async () => (await a.state()).sources.some((x) => x.kind === 'file' && x.status === 'live'), 60_000, 'Datei wird live');
  const card = await lastCard(page), track = card.getByLabel('Tonspur');
  await expect(track.locator('option')).toHaveText(['Spur 1+2 (2 Kan.)', 'Spur 3+4 (2 Kan.)', 'Alle Spuren (4 Kan.)']);
  await expect(track).toHaveValue('1+2');
  await expect(card.locator('.audio-row')).toContainText('2 Kan.');
  const decode = card.getByRole('button', { name: /^Dolby E .* dekodieren/ });
  await expect(decode).toHaveCount(0);
  await track.selectOption('3+4');
  await expect(decode).toHaveText('Dolby E 1/2 dekodieren (5.1)');
  await track.selectOption('all');
  await expect(card.locator('.audio-row')).toContainText('4 Kan.');
  await expect(decode).toHaveText('Dolby E 3/4 dekodieren (5.1)');
});
