import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type App, ROOT, launchApp, until, which, lastCard, addMenu } from './app';

// Transport of a file through the bridge (#191, server/clip.mjs): the app releases the clip at
// start (LZS_MEDIA_FILE), the source card plays it, holds one picture on Pause and goes exactly
// one frame further on a step – read off the card's own time code, as a user would.

const shipped = ['darwin-arm64', 'darwin-x64', 'darwin-universal', 'linux-x64', 'linux-arm64', 'win32-x64']
  .map((x) => join(ROOT, 'vendor', 'ffmpeg', x, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg')).find((f) => existsSync(f));
const FFMPEG = shipped ?? which('ffmpeg');
test.skip(!FFMPEG, 'ffmpeg fehlt (npm run ffmpeg:fetch)');

const dir = mkdtempSync(join(tmpdir(), 'lzs-clip-'));
const clip = join(dir, 'takt.mov');
let a: App;
test.beforeAll(async () => {
  // 4 s, 25 fps, ProRes 422 HQ 10 bit: all-intra, so a seek lands on exactly one frame
  execFileSync(FFMPEG!, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=25', '-t', '4',
    '-c:v', 'prores_ks', '-profile:v', '3', '-pix_fmt', 'yuv422p10le', clip]);
  a = await launchApp({ env: { LZS_MEDIA_FILE: clip } });
});
test.afterAll(async () => { await a?.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); });

/** frame number of a time code hh:mm:ss:ff at 25 fps */
const frameOf = (tc: string) => {
  const m = /(\d+):(\d+):(\d+):(\d+)/.exec(tc);
  if (!m) throw new Error(`kein Timecode: ${tc}`);
  return ((Number(m[1]) * 60 + Number(m[2])) * 60 + Number(m[3])) * 25 + Number(m[4]);
};

test('Datei über die Bridge: Pause hält ein Bild, Einzelbild geht genau eines weiter', async () => {
  const { page } = a;
  await addMenu(page, 'RTSP / Netz');
  const url = (await lastCard(page)).locator('input.url');
  await url.fill('file:takt.mov');
  await url.press('Enter');
  await until(async () => (await a.state()).sources.some((x) => x.status === 'live'), 60_000, 'Datei wird live');
  const card = (await lastCard(page));
  await expect(card).toContainText('640×360');
  const tc = card.locator('.tc');
  const transport = card.locator('.transport');
  await expect(transport).toBeVisible();
  const play = transport.getByRole('button', { name: 'Start/Stopp (Leertaste, K)' });
  const playhead = card.locator('input.playhead');
  const id = (await playhead.getAttribute('data-src'))!;
  // The card interpolates its time code between bridge reports. Also read the actual decoded
  // raw picture and its sequence, or a running clock with a frozen picture could pass.
  const decoded = () => page.evaluate((sourceId) => {
    const s = (window as unknown as { lzs: { source(id: string): { frameSeq: number; data: Uint8Array | Uint16Array | Uint32Array | null; playing: boolean; status: string } | null } }).lzs.source(sourceId);
    if (!s?.data?.length) throw new Error('decoded clip picture missing');
    let hash = 2166136261;
    for (let i = 0; i < s.data.length; i += 257) hash = Math.imul(hash ^ s.data[i], 16777619) >>> 0;
    return { seq: s.frameSeq, hash, playing: s.playing, status: s.status };
  }, id);
  const frame = async () => frameOf(await tc.textContent() ?? '');

  // It plays by itself, like the browser path. A loop can wrap between observations.
  const first = await decoded(), firstTc = await frame();
  await until(async () => { const p = await decoded(); return p.seq > first.seq && p.hash !== first.hash && await frame() !== firstTc; }, 20_000, 'Abspielkopf und Bild laufen');

  // Seek via the real playhead input, which pauses, to an unambiguous frame away from EOF.
  // The former test paused at an arbitrary moment in a 100-frame loop: at frame 96, for
  // example, its final `> held + 5` was impossible even when playback wrapped correctly.
  const seek = async (target: number) => {
    const before = await decoded();
    await playhead.evaluate((el: HTMLInputElement, value) => { el.value = String(value); el.dispatchEvent(new Event('input', { bubbles: true })); }, target * 10);
    return until(async () => { const p = await decoded(); return !p.playing && p.seq > before.seq && await frame() === target ? p : null; }, 30_000, `seek to frame ${target}`);
  };
  await play.click();
  await seek(25);
  await page.waitForTimeout(1500);
  const held = await frame(), heldPicture = await decoded();
  expect(held).toBe(25);
  await page.waitForTimeout(1000);
  expect(await frame()).toBe(held);
  expect(await decoded()).toEqual(heldPicture);

  // One frame further, then back again. Every step starts ffmpeg anew and seeks – on a loaded
  // runner the process alone takes seconds, so the wait is roomy rather than tight.
  await transport.getByRole('button', { name: 'Frame vor (→)' }).click();
  const forward = await until(async () => { const p = await decoded(); return p.seq > heldPicture.seq && p.hash !== heldPicture.hash && !p.playing && await frame() === held + 1 ? p : null; }, 30_000, 'ein Bild weiter');
  await transport.getByRole('button', { name: 'Frame zurück (←)' }).click();
  const back = await until(async () => { const p = await decoded(); return p.seq > forward.seq && p.hash === heldPicture.hash && !p.playing && await frame() === held ? p : null; }, 30_000, 'ein Bild zurück');
  await page.screenshot({ path: test.info().outputPath('clip-paused.png') });

  // On from a normal interior point: the same six-frame threshold and actual changing pixels.
  await play.click();
  const resumed = await until(async () => { const p = await decoded(); return p.playing && p.status === 'live' && p.seq > back.seq + 5 && p.hash !== back.hash && await frame() > held + 5 ? p : null; }, 20_000, 'spielt weiter');
  await until(async () => { const p = await decoded(); return p.playing && p.seq > resumed.seq && p.hash !== resumed.hash; }, 20_000, 'weiteres echtes Bild');

  // Independently exercise the formerly ambiguous end: resume four frames before EOF. A
  // working default loop returns to the beginning and must deliver new, distinct pictures.
  const tail = await seek(96);
  await play.click();
  const wrapped = await until(async () => { const p = await decoded(), f = await frame(); return p.playing && p.status === 'live' && p.seq > tail.seq + 5 && p.hash !== tail.hash && f < 40 ? p : null; }, 20_000, 'spielt nach Dateiende weiter');
  const afterWrap = await until(async () => { const p = await decoded(); return p.playing && p.seq > wrapped.seq && p.hash !== wrapped.hash ? p : null; }, 20_000, 'weiteres echtes Bild nach Schleife');
  console.log(`clip decoded frame seq: hold ${heldPicture.seq}, step ${forward.seq}, back ${back.seq}, resume ${resumed.seq}, tail ${tail.seq}, wrap ${wrapped.seq}, continued ${afterWrap.seq}`);
});
