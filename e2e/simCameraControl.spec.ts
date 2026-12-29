import { expect, test } from '@playwright/test';
import { join } from 'node:path';
import { statSync } from 'node:fs';
import { ROOT } from './app';

test('Free practice controls the real camera feed, then hands it back without changing the buses', async ({ browser }) => {
  test.setTimeout(360_000);
  const ctx = await browser.newContext({ viewport: { width: 1024, height: 768 }, locale: 'de-DE' });
  // Serve only the static game and the laptop's assets. No camera, bridge or Internet.
  const base = 'https://camera.invalid/';
  await ctx.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(base).origin || url.pathname.startsWith('/api/')) return route.abort();
    const path = join(ROOT, 'dist', url.pathname);
    if (!statSync(path, { throwIfNoEntry: false })?.isFile()) return route.abort();
    return route.fulfill({ path });
  });
  await ctx.routeWebSocket('**/*', socket => socket.close());
  try {
    const page = await ctx.newPage(), errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(base + 'simulator.html?probe&quality=light');
    await page.locator('[data-mission="free"]').click({ timeout: 150_000 });
    await page.keyboard.press('Escape');
    await page.evaluate(() => (window as any).game.put(1085, 136, Math.PI / 2));
    await expect(page.locator('.act.on')).toContainText('CAM 1 übernehmen');
    const read = () => page.evaluate(() => {
      const g = (window as any).game, cam = g.studio.cams.cam1;
      return {
        owner: g.player.camera, station: g.player.station, timer: g.s.studio.t, mm: cam.lens.mm, focus: cam.lens.focus,
        routes: JSON.stringify([g.s.router, g.s.mixer, g.s.hand]),
      };
    });
    const pixels = () => page.evaluate(async () => {
      const rgba = await (window as any).game.feeds.read('cam1') as Uint8Array;
      const sample: number[] = [];
      for (let y = 90; y < 450; y += 12) for (let x = 120; x < 840; x += 12) sample.push(rgba[(y * 960 + x) * 4 + 1]);
      return sample;
    });
    const before = await read();
    await page.keyboard.press('e');
    await expect(page.locator('[data-camera-return]')).toBeVisible();
    await expect.poll(async () => (await read()).owner).toBe('cam1');
    const start = await read();
    await expect.poll(async () => (await read()).timer).toBeGreaterThan(start.timer + .3);
    const image = await pixels();
    await page.mouse.move(380, 370); await page.mouse.down(); await page.mouse.move(695, 415); await page.mouse.up();
    // Absolute green-channel difference across the centre of the coded frame, above sensor noise.
    await expect.poll(async () => {
      const moved = await pixels();
      return moved.reduce((sum, value, i) => sum + Math.abs(image[i] - value), 0) / moved.length;
    }).toBeGreaterThan(8);
    await page.mouse.wheel(0, -120);
    await expect.poll(async () => (await read()).mm).toBeGreaterThan(start.mm);
    await page.locator('[data-camera-control="focus"]').press('Home');
    await expect.poll(async () => (await read()).focus).toBeCloseTo(80, 1);
    await page.keyboard.press('e');
    await expect(page.locator('[data-camera-return]')).toBeHidden();
    await expect.poll(async () => (await read()).owner).toBeNull();
    await page.keyboard.press('e');
    await expect(page.locator('[data-camera-return]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-camera-return]')).toBeHidden();
    expect(await read()).toMatchObject({ station: null, owner: null, routes: before.routes });
    expect(errors).toEqual([]);
  } finally { await ctx.close(); }
});
