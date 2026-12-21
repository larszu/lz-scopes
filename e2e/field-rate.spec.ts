import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addMenu, launchApp, singlePanel, ROOT, SHIPPED_FFMPEG, until } from './app';

for (const native of [true, false]) test(native
  ? 'Native v210 preview and measurements stay live through a DeckLink recording'
  : '1080i50 → 50p on UltraStudio, including recorded moving fields', async () => {
  test.skip(process.platform === 'win32' || !SHIPPED_FFMPEG, 'Unix helper stand-in with FFmpeg required');
  const dir = mkdtempSync(join(tmpdir(), 'lz-fields-'));
  // CDP copies the entire WebSocket payload. Exercise the same 1080 frames in
  // slow motion by default, with a real-time variant for machines that can keep up.
  const a = await launchApp({ env: { LZS_FAKE_FRAME_MS: process.env.LZS_FAKE_FRAME_MS ?? '120', LZS_FAKE_V210:'1080i50', LZS_DECKLINK_HELPER: join(ROOT, 'test/fixtures/fake-decklink-live.sh'), LZS_RECORD_DEFAULT: dir } });
  try {
    const { page } = a;
    await page.evaluate(() => localStorage.setItem('lz-scopes.record', JSON.stringify({ segmentMin: 1, codec: 'ffv1' })));
    await page.setViewportSize({ width: 1100, height: 800 });
    await page.reload();
    await until(async () => (await a.control({cmd:'state'})).ok, 20000, 'bridge ready');
    await singlePanel(a, 'stats');
    await addMenu(page, 'Blackmagic DeckLink');
    const card = page.locator('#source-list .src').first();
    await expect(card.locator('[data-fmt]')).toHaveText('1080i50', {timeout:20000});
    const choose = card.locator('[data-deint]');
    const recording = card.locator('[data-rec-scan]');
    await expect(recording).toContainText('1080i50');
    if (native) {
      await expect(choose).toHaveValue('0');
      await card.locator('select', { has: page.locator('option[value="yuv"]') }).selectOption('yuv');
      await card.locator('select', { has: page.locator('option[value="960"]') }).selectOption('0');
      await expect.poll(() => page.evaluate(() => {
        const host = (window as any).lzs;
        const s = host.source(host.sources()[0].id);
        return s.data instanceof Uint32Array && s.width === 1920 && s.pack === 'v210';
      }), { timeout: 30000 }).toBe(true);
    } else {
      await choose.selectOption('1');
      await expect(recording).toContainText('1080p25');
      await choose.selectOption('2');
      await expect(recording).toContainText('1080p50');
      const info = await page.evaluate(() => {
        const host = (window as any).lzs;
        return host.source(host.sources()[0].id).info;
      });
      expect(info).toMatchObject({ fps: 50, sourceFps: 25, fields:'tff', perField:true });
    }
    const rec = card.locator('[data-rec]');
    const counters = () => page.evaluate(() => {
      const host = (window as any).lzs;
      const source = host.source(host.sources()[0].id);
      return { pack: source.pack, frames: source.frameSeq, stats: source.statsVersion, generation: source.inputGeneration };
    });
    const before = await counters();
    await rec.click();
    await expect(card.locator('[data-recstat]')).toContainText('FFV1', {timeout:15000});
    await page.waitForTimeout(800);
    const during = await counters();
    await expect.poll(async () => (await counters()).frames, { timeout: 20000 }).toBeGreaterThan(during.frames + 4);
    await expect.poll(async () => (await counters()).stats, { timeout: 20000 }).toBeGreaterThan(during.stats);
    await page.waitForTimeout(900);
    const last = await counters();
    if (native) expect(last.pack).toBe('v210');
    await expect(rec).toHaveAttribute('aria-pressed', 'true', { timeout: 3000 });
    await rec.click();
    await expect(rec).toHaveAttribute('aria-pressed', 'false', { timeout: 15000 });
    await expect.poll(async () => (await counters()).frames).toBeGreaterThan(last.frames + 4);
    const after = await counters();
    expect(after.generation).toBe(before.generation);
    if (native) expect(after.pack).toBe('v210');
    const files = () => readdirSync(dir, {recursive:true,encoding:'utf8'}).map(file=>join(dir,file));
    const meta = await until(() => {
      const f = files().find(x=>x.endsWith('.json'));
      if (!f) return false;
      const j = JSON.parse(readFileSync(f,'utf8'));
      return j.end ? j : false;
    },15000,'recording finalised');
    expect(meta.end.reason).toBe('user');
    if (native) {
      expect(meta.video).toMatchObject({ fps:25, width:1920, height:1080 });
      expect(meta.video.deinterlace).toBeUndefined();
    } else expect(meta.video).toMatchObject({ fps:50, width:1920, height:1080, deinterlace:'bwdif=mode=send_field:parity=tff:deint=all' });
    const file = files().find(x=>x.endsWith('.mkv'))!;
    const probe = SHIPPED_FFMPEG!.replace(/ffmpeg$/, 'ffprobe');
    const stream = JSON.parse(execFileSync(probe,['-v','error','-select_streams','v:0','-show_streams','-of','json',file]).toString()).streams[0];
    expect(stream).toMatchObject({ width:1920,height:1080, r_frame_rate:native ? '25/1' : '50/1' });
    if (native) {
      expect(stream.pix_fmt).toMatch(/10/);
      return;
    }
    // Inspect encoded pixels. Repeating each first field would also report 50 fps.
    const raw = execFileSync(SHIPPED_FFMPEG!, ['-v','error','-i',file,'-vf','crop=1920:2:0:100','-frames:v','16','-pix_fmt','gray','-f','rawvideo','pipe:1']);
    const edge = (i: number) => raw.subarray(1920*i,1920*(i+1)).findIndex(v=>v<128);
    const n = raw.length / 3840;
    expect(n).toBeGreaterThanOrEqual(8);
    let aligned = 0, moving = 0;
    for (let i=1;i<n;i++) {
      if (Math.abs(edge(i*2) - edge(i*2+1)) <= 1) aligned++;
      if (Math.abs(edge(i*2) - edge(i*2-2) - 6) <= 1) moving++;
    }
    expect(aligned).toBeGreaterThan(n * 0.6);
    expect(moving).toBeGreaterThan(n * 0.5);
  } finally { await a.close(); rmSync(dir,{recursive:true,force:true}); }
});
