import { expect, test } from '@playwright/test';
import { join } from 'node:path';
import { build } from 'vite';
import { ROOT } from './app';

test('3D laptop keeps the real scopes offline without a recursive simulator or mini-game', async ({ browser }) => {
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
      return { t: g.s.studio.t, camera: JSON.stringify([g.player.station, g.s.hand, g.s.ccu, g.s.router, g.s.mixer]) };
    });
    // Real pointer coordinates in the perspective-transformed laptop frame.
    async function click(selector: string) {
      const element = laptop.locator(selector);
      await expect(element).toBeVisible();
      const p = await element.evaluate(el => {
        const r = el.getBoundingClientRect();
        return [r.left + r.width / 2, r.top + r.height / 2];
      });
      const [x, y] = await page.evaluate(([x, y]) => {
        const frame = document.querySelector('iframe.lap-app')!;
        const point = new DOMPoint(x, y).matrixTransform(new DOMMatrix(getComputedStyle(frame).transform));
        return [point.x / point.w, point.y / point.w];
      }, p);
      await page.mouse.click(x, y);
    }
    await expect(laptop.locator('#sim-measure [data-measure]')).toHaveCount(4);
    const before = await read();
    const forbidden = laptop.locator('#simulator-btn, #simulator-side, [data-cmd="simulator"], #sim-mini');
    await expect(forbidden).toHaveCount(0);
    await click('[data-menu="help"]');
    await expect(laptop.locator('[data-cmd="settings:keys"]')).toBeVisible();
    await expect(forbidden).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(laptop.locator('[popover]:popover-open')).toHaveCount(0);
    await click('#sim-measure [data-measure="hist"]');
    await expect(laptop.locator('.panel[data-scope="hist"]').first()).toBeVisible();
    await expect(forbidden).toHaveCount(0);
    await expect.poll(async () => (await read()).t).toBeGreaterThan(before.t);
    expect((await read()).camera).toBe(before.camera);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => (window as any).game.player.station === null);
    expect(ctx.pages()).toHaveLength(1);
    expect(page.frames()).toHaveLength(2);
    expect(requests).toEqual([]);
  } finally { await ctx.close(); }
});
