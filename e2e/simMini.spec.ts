import { expect, test } from '@playwright/test';
import { join } from 'node:path';
import { build } from 'vite';
import { ROOT } from './app';

test('3D laptop plays one offline shading round and resumes the same cameras', async ({ browser }) => {
  test.setTimeout(300_000);
  // Serve the genuine standalone file entirely in memory. No bridge or server.
  const bundle = await build({ root: ROOT, configFile: join(ROOT, 'vite.simulator.config.ts'), build: { write: false }, logLevel: 'error' });
  if (Array.isArray(bundle) || !('output' in bundle)) throw new Error('Expected the standalone build');
  const html = bundle.output.find(o => o.fileName === 'shading-simulator.html');
  if (html?.type !== 'asset') throw new Error('Missing standalone simulator');
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'de-DE' });
  const url = 'https://simulator.invalid/shading-simulator.html?view=3d&probe', requests: string[] = [];
  await ctx.route('**/*', route => {
    if (route.request().url() === url) return route.fulfill({ contentType: 'text/html', body: String(html.source) });
    requests.push(route.request().url());
    return route.abort();
  });
  const page = await ctx.newPage();
  try {
    await page.goto(url);
    await page.locator('[data-mission="free"]').click({ timeout: 150_000 });
    await page.locator('.places button').filter({ hasText: 'LZ Scopes' }).click();
    await page.waitForFunction(() => !(window as any).game.player.travelling);
    const laptop = page.frameLocator('iframe.lap-app');
    const read = () => page.evaluate(() => {
      const g = (window as any).game;
      return { playing: g.laptop.miniPlaying, t: g.s.studio.t, camera: JSON.stringify([g.player.station, g.s.hand, g.s.ccu, g.s.router, g.s.mixer]) };
    });
    // Real pointer coordinates in the perspective-transformed laptop frame.
    async function click(selector: string, fraction = 0.5) {
      const element = laptop.locator(selector);
      await expect(element).toBeVisible();
      const p = await element.evaluate((el, f) => {
        const r = el.getBoundingClientRect();
        return [r.left + r.width * f, r.top + r.height / 2];
      }, fraction);
      const [x, y] = await page.evaluate(([x, y]) => {
        const frame = document.querySelector('iframe.lap-app')!;
        const point = new DOMPoint(x, y).matrixTransform(new DOMMatrix(getComputedStyle(frame).transform));
        return [point.x / point.w, point.y / point.w];
      }, p);
      await page.mouse.click(x, y);
    }
    const launch = async () => {
      await click('[data-menu="help"]');
      await click('[data-cmd="simulator"]');
      await expect(laptop.locator('#sim-mini')).toHaveAttribute('data-complete', 'false');
      await expect.poll(async () => (await read()).playing).toBe(true);
    };
    const before = await read();
    await launch();
    const paused = await read();
    for (const [key, target, min] of [['iris', 160, 128], ['whiteR', 86, 64], ['whiteB', 166, 64]] as const) {
      const selector = '[data-mini="' + key + '"]';
      await click(selector, (target - min) / (192 - min));
      const control = laptop.locator(selector);
      await expect(control).toBeFocused();
      const diff = target - Number(await control.inputValue());
      expect(Math.abs(diff)).toBeLessThan(6);
      for (let i = 0; i < Math.abs(diff); i++) await page.keyboard.press(diff < 0 ? 'ArrowLeft' : 'ArrowRight');
    }
    await expect(laptop.locator('#sim-mini')).toHaveAttribute('data-complete', 'true');
    expect(await read()).toEqual(paused);
    await click('[data-mini-back]');
    await expect.poll(async () => (await read()).t).toBeGreaterThan(paused.t);
    expect((await read()).camera).toBe(before.camera);
    await launch();
    await page.keyboard.press('Escape');
    await expect(laptop.locator('#sim-mini')).toHaveCount(0);
    await expect.poll(async () => (await read()).playing).toBe(false);
    expect((await read()).camera).toBe(before.camera);
    expect(ctx.pages()).toHaveLength(1);
    expect(page.frames()).toHaveLength(2);
    expect(requests).toEqual([]);
  } finally { await ctx.close(); }
});
