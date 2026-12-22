import { expect, test, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT, freePort, until } from './app';

// Shading simulator (simulator.html, src/simulator): played in headless Chromium, no Electron – the
// bridge serves the built dist. That the exercises can be solved at all is proven in
// test/simulator.test.ts; here the knobs, the buttons, the saved progress and the phone layout.

const SHOTS = join(ROOT, 'test-results', 'simulator');
let bridge: ChildProcess, base = '', config = '';
test.beforeAll(async () => {
  mkdirSync(SHOTS, { recursive: true });
  config = mkdtempSync(join(tmpdir(), 'lzs-sim-'));
  const port = await freePort();
  bridge = spawn(process.execPath, [join(ROOT, 'server', 'index.mjs'), '--port', String(port), '--config-dir', config], { cwd: ROOT, stdio: 'ignore' });
  base = `http://127.0.0.1:${port}/`;
  await until(async () => { try { return (await fetch(base)).ok; } catch { return false; } }, 30_000, 'Bridge liefert dist aus');
});
test.afterAll(() => { bridge?.kill(); rmSync(config, { recursive: true, force: true }); });

const verdict = (page: Page) => page.locator('.verdict > b');
const act = (page: Page, name: string) => page.locator(`[data-act="${name}"]`).click();

test('Aufgabe 1 mit der Tastatur lösen, Fortschritt bleibt', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'de-DE' });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}simulator.html`);
  await expect(page.locator('h1')).toHaveText('Shading-Simulator');
  await expect(page.locator('.task h2')).toHaveText('Belichtung');
  await act(page, 'check');
  await expect(verdict(page)).toHaveText('0 von 1 im Ziel');
  // I picks the iris, Page Up turns it by 10: 108 → 158
  await page.keyboard.press('i');
  for (let i = 0; i < 5; i++) await page.keyboard.press('PageUp');
  await expect(page.locator('.kn-fader')).toHaveAttribute('aria-valuenow', '158');
  await expect(page.locator('.verdict')).toHaveCount(0); // the old result is gone
  await act(page, 'check');
  await expect(verdict(page)).toHaveText('Geschafft!');
  await expect(page.locator('.levels [data-level="iris"] .stars i.on')).toHaveCount(3);
  await page.screenshot({ path: join(SHOTS, 'desktop.png') });
  await act(page, 'next');
  await expect(page.locator('.task h2')).toHaveText('Schwarzabgleich');
  // back later: stars are kept, the first open exercise comes up
  await page.goto('about:blank');
  await page.goto(`${base}simulator.html`);
  await expect(page.locator('.task h2')).toHaveText('Schwarzabgleich');
  await expect(page.locator('.levels [data-level="iris"] .stars i.on')).toHaveCount(3);
  // English
  await page.locator('.top .seg button', { hasText: 'EN' }).click();
  await expect(page.locator('.task h2')).toHaveText('Black balance');
  expect(errors).toEqual([]);
  await ctx.close();
});

test('Auflösen bringt jede ruhende Aufgabe ins Ziel, ohne Sterne', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE' });
  const page = await ctx.newPage();
  await page.goto(`${base}simulator.html`);
  for (const id of ['iris', 'black', 'white', 'knee', 'match', 'skin', 'full']) {
    await page.locator(`.levels [data-level="${id}"]`).click();
    await act(page, 'solve');
    await expect(verdict(page), id).toHaveText('Geschafft!');
    expect(await page.locator('.sol [data-sol]').count(), id).toBeGreaterThan(0);
  }
  await expect(page.locator('.levels .stars i.on')).toHaveCount(0);
  await ctx.close();
});

test('Handy: Regler ziehen, Bild und Messgerät bleiben im Blick', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'de-DE' });
  const page = await ctx.newPage();
  await page.goto(`${base}simulator.html#match`);
  const knob = page.locator('[data-ctl="whiteR"] .kn-dial');
  // Without the scroll margin the knob would come to rest behind the sticky picture
  await page.locator('[data-ctl="whiteR"]').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.locator('[data-ctl="whiteR"] .kn-btn').last().click();
  await expect(knob).toHaveAttribute('aria-valuenow', '129');
  const r = (await knob.boundingBox())!;
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  await page.mouse.down(); await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2 - 40, { steps: 4 }); await page.mouse.up();
  await expect(knob).toHaveAttribute('aria-valuenow', '149');
  for (const sel of ['.picbox', '.scope', '[data-act="check"]']) await expect(page.locator(sel), sel).toBeInViewport({ ratio: 0.95 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: join(SHOTS, 'phone.png') });
  await ctx.close();
});

test('Auf Sendung: die Zeit läuft weiter, während man dreht', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE' });
  const page = await ctx.newPage();
  await page.goto(`${base}simulator.html#live`);
  await act(page, 'start');
  await page.keyboard.press('i');
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('.kn-fader')).toHaveAttribute('aria-valuenow', '161');
  await expect(page.locator('.ltime')).toHaveText('noch 42 s');
  await act(page, 'stop');
  await expect(page.locator('.livebar')).toBeHidden();
  await ctx.close();
});
