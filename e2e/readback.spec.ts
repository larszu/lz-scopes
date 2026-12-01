import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type App, ROOT, SHIPPED_FFMPEG, launchApp, menuClick, until, which } from './app';

// CPU readback of browser-decoded video (#127, src/asyncReadback.ts): the picture goes GPU → GPU →
// pixel pack buffer + fence and arrives without the main thread waiting. Checks that the picture is
// the same as the synchronous drawImage/getImageData path (orientation, colours, size) and, with
// LZS_E2E_PERF=1, measures both paths on 1080p and 4K video (test-results/e2e/readback-perf.txt).

const ffmpeg = which('ffmpeg') ?? SHIPPED_FFMPEG;
let a: App;
test.afterAll(async () => { await a?.close(); });

/** Top half red, bottom half blue, a white box flashing every other frame. */
function clip(dir: string, size: string, name: string) {
  const file = join(dir, name);
  execFileSync(ffmpeg!, ['-y', '-loglevel', 'error', '-f', 'lavfi',
    '-i', `color=c=0x1030d0:s=${size}:r=25:d=4,drawbox=x=0:y=0:w=iw:h=ih/2:color=0xd01010:t=fill,drawbox=x=iw/2-50:y=ih/2-50:w=100:h=100:color=white:t=fill:enable='lt(mod(n\\,2)\\,1)'`,
    '-c:v', 'libvpx', '-b:v', '4M', '-deadline', 'realtime', '-cpu-used', '8', file]);
  return file;
}

type Probe = { f: { w: number; h: number; top: number[]; bottom: number[] } | null };
const readFrame = () => a.page.evaluate(() => {
  type S = { kind: string; cpuFrame: () => { px: ArrayLike<number>; w: number; h: number } | null };
  const w = window as unknown as { lzs: { sources: () => { id: string }[]; source: (id: string) => S | null } };
  const s = w.lzs.sources().map((x) => w.lzs.source(x.id)!).find((x) => x.kind === 'file')!;
  const f = s.cpuFrame();
  if (!f) return { f: null } as Probe;
  const at = (x: number, y: number) => [0, 1, 2].map((c) => f.px[(y * f.w + x) * 4 + c]);
  return { f: { w: f.w, h: f.h, top: at(10, 10), bottom: at(10, f.h - 10) } } as Probe;
});
const setMode = (mode: 'sync' | 'async') => a.page.evaluate((m) => localStorage.setItem('lz-scopes.debug', JSON.stringify({ cpuReadback: m })), mode);

async function openClip(file: string) {
  const chooser = a.page.waitForEvent('filechooser');
  await a.page.locator('#add button', { hasText: 'Datei im Browser' }).click();
  await (await chooser).setFiles(file);
  await until(async () => { const s = (await a.state()).sources.find((x) => x.kind === 'file'); return s?.status === 'live' && s; }, 60_000, 'Video läuft');
}

test('async readback delivers the same picture as drawImage/getImageData', async () => {
  test.skip(!ffmpeg, 'no ffmpeg');
  test.setTimeout(180_000);
  const dir = mkdtempSync(join(tmpdir(), 'readback-'));
  a = await launchApp({ hidden: true });
  const errors: string[] = [];
  a.page.on('pageerror', (e) => errors.push(e.message));
  await openClip(clip(dir, '1920x1080', 'hd.webm'));
  const take = async (mode: 'sync' | 'async') => {
    await setMode(mode);
    // async: the first call reads synchronously, later ones come from the GPU a few ms after the request
    return until(async () => {
      const p = await readFrame();
      return p.f && p.f.w === 960 ? p.f : false;
    }, 20_000, `readback ${mode}`);
  };
  const sync = await take('sync');
  const asy = await take('async');
  // wait until a picture from the GPU path (not the synchronous first one) is there: poll for a few frames
  await a.page.waitForTimeout(500);
  const asy2 = await take('async');
  for (const f of [sync, asy, asy2]) {
    expect(f.w).toBe(960); expect(f.h).toBe(540);
    // top half red, bottom half blue (orientation like getImageData: row 0 = top)
    expect(f.top[0]).toBeGreaterThan(150); expect(f.top[2]).toBeLessThan(80);
    expect(f.bottom[2]).toBeGreaterThan(150); expect(f.bottom[0]).toBeLessThan(80);
  }
  for (let c = 0; c < 3; c++) { expect(Math.abs(asy2.top[c] - sync.top[c])).toBeLessThan(12); expect(Math.abs(asy2.bottom[c] - sync.bottom[c])).toBeLessThan(12); }
  expect(errors).toEqual([]);
});

test('measure: main-thread cost of cpuFrame, sync vs async (LZS_E2E_PERF=1)', async () => {
  test.skip(!ffmpeg || !process.env.LZS_E2E_PERF, 'measurement for the PR, not in CI');
  test.setTimeout(900_000);
  const dir = mkdtempSync(join(tmpdir(), 'readback-'));
  const out: string[] = [];
  for (const [size, name] of [['1920x1080', 'hd.webm'], ['3840x2160', 'uhd.webm']] as const) {
    a = await launchApp({ hidden: true });
    await openClip(clip(dir, size, name));
    for (const mode of ['sync', 'async', 'sync', 'async'] as const) {
      await setMode(mode);
      await a.page.waitForTimeout(500);
      // 8 s in a requestAnimationFrame loop: every frame asks for the CPU picture (a QC check, panels and probes do)
      const r = await a.page.evaluate(() => new Promise<{ calls: number; totalMs: number; maxMs: number; frames: number; p95: number; longMs: number }>((done) => {
        type S = { kind: string; cpuFrame: () => { px: ArrayLike<number> } | null };
        const w = window as unknown as { lzs: { sources: () => { id: string }[]; source: (id: string) => S | null } };
        const s = w.lzs.sources().map((x) => w.lzs.source(x.id)!).find((x) => x.kind === 'file')!;
        let total = 0, max = 0, calls = 0, last: unknown = null, frames = 0, longMs = 0;
        const dts: number[] = [];
        try { new PerformanceObserver((l) => { for (const e of l.getEntries()) longMs += e.duration; }).observe({ type: 'longtask' }); } catch { /* none */ }
        const t0 = performance.now();
        let prev = t0;
        const tick = (now: number) => {
          dts.push(now - prev); prev = now;
          const a0 = performance.now();
          const f = s.cpuFrame();
          const d = performance.now() - a0;
          total += d; max = Math.max(max, d); calls++;
          if (f !== last) { frames++; last = f; }
          if (now - t0 < 8000) requestAnimationFrame(tick);
          else { dts.sort((x, y) => x - y); done({ calls, totalMs: total, maxMs: max, frames, p95: dts[Math.floor(dts.length * 0.95)], longMs }); }
        };
        requestAnimationFrame(tick);
      }));
      out.push(`${size} ${mode.padEnd(5)}  cpuFrame(): ${r.calls} Aufrufe, ${(r.totalMs / r.calls).toFixed(3)} ms je Aufruf, Summe ${r.totalMs.toFixed(0)} ms, Maximum ${r.maxMs.toFixed(1)} ms · ${r.frames} neue Bilder in 8 s · Bildabstand p95 ${r.p95.toFixed(1)} ms · Long Tasks ${r.longMs.toFixed(0)} ms`);
    }
    // the built-in performance test (Hilfe → Leistungstest) once per path; a failure here must not lose the numbers above
    for (const mode of ['sync', 'async'] as const) {
      try {
        await setMode(mode);
        await menuClick(a, 'perfTest');
        await a.page.getByRole('button', { name: 'Test starten' }).click();
        const pre = a.page.locator('pre.perf-report');
        await expect(pre).toHaveCount(1, { timeout: 150_000 });
        out.push(`\n== Leistungstest ${size} ${mode}\n${(await pre.textContent()) ?? ''}\n`);
        await a.page.keyboard.press('Escape');
      } catch (e) { out.push(`\n== Leistungstest ${size} ${mode}: ${(e as Error).message.split('\n')[0]}\n`); }
    }
    mkdirSync(join(ROOT, 'test-results/e2e'), { recursive: true });
    writeFileSync(join(ROOT, 'test-results/e2e/readback-perf.txt'), `${out.join('\n')}\n`);
    await a.close(); a = undefined as unknown as App;
  }
});
