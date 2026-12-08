import { expect, test, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT, freePort, until } from './app';

// Tablet layout (#185) in headless Chromium with touch, portrait and landscape: the layout
// preset 1+3, the panel ⚙ settings as a sheet over their panel, a long press (real touch events
// through CDP, so the popover's light dismiss runs as on a device) opens them, a short tap does
// not, 44 px panel-head targets. Screenshots in test-results/tablet/. No Electron.

const SIZES = [[768, 1024], [1024, 768]] as const;
const SHOTS = join(ROOT, 'test-results', 'tablet');

let bridge: ChildProcess, base = '', config = '';
test.beforeAll(async () => {
  mkdirSync(SHOTS, { recursive: true });
  config = mkdtempSync(join(tmpdir(), 'lzs-tab-'));
  const port = await freePort();
  bridge = spawn(process.execPath, [join(ROOT, 'server', 'index.mjs'), '--port', String(port), '--config-dir', config], { cwd: ROOT, stdio: 'ignore' });
  base = `http://127.0.0.1:${port}/`;
  await until(async () => { try { return (await fetch(base)).ok; } catch { return false; } }, 30_000, 'Bridge liefert dist aus');
});
test.afterAll(() => { bridge?.kill(); rmSync(config, { recursive: true, force: true }); });

/** Centre of the body of the panel showing `scope`. */
const bodyCentre = (page: Page, scope: string) => page.evaluate((scope) => {
  const el = [...document.querySelectorAll<HTMLElement>('.panel')].find((p) =>
    p.getBoundingClientRect().width > 4 && ((document.querySelector(`.phead[data-panel="${p.dataset.panel}"] select`) ?? p.querySelector('.phead select')) as HTMLSelectElement | null)?.value.split(':')[0] === scope)!;
  const b = el.querySelector('.body')!.getBoundingClientRect();
  return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) };
}, scope);

for (const [w, hgt] of SIZES) {
  test(`${w}×${hgt} touch`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: hgt }, hasTouch: true, colorScheme: 'dark', locale: 'en-GB' });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => { try { if (!localStorage.getItem('lz-scopes.v1')) localStorage.setItem('lz-scopes.v1', JSON.stringify({ panels: [] })); } catch { /* ignore */ } });
    await page.goto(base);
    await expect(page.locator('.panel').first()).toBeVisible({ timeout: 60_000 });
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), 'Touch-Zeiger').toBe(true);

    // touch up to 1400 px: the presets sit in the overflow menu, the header stays one row
    await expect(page.locator('#layouts')).toBeHidden();
    expect((await page.locator('header, .bar').first().boundingBox())!.height, 'Kopfleiste einzeilig').toBeLessThan(80);
    await page.locator('#bar-more .pop-trigger').click();
    await page.locator('#bar-more .popover').getByRole('button', { name: '1+3', exact: true }).click();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);
    const boxes = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.panel')]
      .filter((p) => p.getBoundingClientRect().width > 4)
      .map((p) => { const r = p.getBoundingClientRect(); return { scope: ((document.querySelector(`.phead[data-panel="${p.dataset.panel}"] select`) ?? p.querySelector('.phead select')) as HTMLSelectElement).value.split(':')[0], x: r.left, y: r.top, w: r.width, h: r.height }; }));
    expect(boxes.length, 'vier Panels').toBe(4);
    const big = boxes.find((b) => b.scope === 'wf-luma')!;
    for (const b of boxes.filter((b) => b !== big)) {
      expect(b.y, `${b.scope} unter dem Waveform`).toBeGreaterThan(big.y + big.h - 2);
      expect(b.w * b.h, `${b.scope} kleiner`).toBeLessThan(big.w * big.h);
    }
    await page.screenshot({ path: join(SHOTS, `${w}x${hgt}-1plus3.png`) });

    // panel heads: 44 px targets
    // (#261: the head sits in the dock tab, outside .panel)
    for (const b of await page.locator('.phead button.icon').all()) {
      if (!(await b.isVisible())) continue;
      const r = (await b.boundingBox())!;
      expect(r.height, 'Kopf-Taste Höhe').toBeGreaterThanOrEqual(44);
      expect(r.width, 'Kopf-Taste Breite').toBeGreaterThanOrEqual(44);
    }

    // ⚙ as a sheet over its panel
    const waveHead = page.locator('.phead', { has: page.locator('select option:checked[value^="wf-luma"]') }).first();
    const wave = page.locator(`.panel[data-panel="${await waveHead.getAttribute('data-panel')}"]`);
    await waveHead.locator('.pop-trigger:not(.help-trigger)').first().click();
    const pop = page.locator('.popover.psettings:popover-open');
    await expect(pop).toBeVisible();
    await expect(pop).toHaveClass(/\bover\b/);
    await page.waitForTimeout(400);
    const pr = (await pop.boundingBox())!, wr = (await wave.boundingBox())!;
    expect(pr.x).toBeGreaterThanOrEqual(wr.x - 1);
    expect(pr.x + pr.width).toBeLessThanOrEqual(wr.x + wr.width + 1);
    expect(pr.y + pr.height).toBeLessThanOrEqual(Math.min(wr.y + wr.height, hgt) + 1);
    expect(pr.y).toBeGreaterThanOrEqual(-1);
    await page.screenshot({ path: join(SHOTS, `${w}x${hgt}-sheet.png`) });
    await page.keyboard.press('Escape');
    await expect(pop).toBeHidden();

    // long press with real touch events opens it, a short tap does not
    const cdp = await ctx.newCDPSession(page);
    const touch = async (scope: string, ms: number) => {
      const c = await bodyCentre(page, scope);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y }] });
      await page.waitForTimeout(ms);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(300);
    };
    await touch('vector', 120);
    await expect(page.locator('.popover.psettings:popover-open')).toHaveCount(0);
    await touch('vector', 800);
    const open = page.locator('.popover.psettings:popover-open');
    // (a short panel gets the anchored popover instead of a sheet: placeOver() in src/ui/popover.ts)
    await expect(open).toBeVisible();
    expect(await open.locator('.popover-head').textContent()).toMatch(/vector/i);
    await page.screenshot({ path: join(SHOTS, `${w}x${hgt}-longpress.png`) });
    await page.keyboard.press('Escape');

    expect(errors).toEqual([]);
    await ctx.close();
  });
}

// Panel gestures with the finger (#185): swipe on the head = full screen and back, and moving a
// panel by its tab (dockview's pointer drag: hold briefly, then drag; the browser's own HTML5
// drag does not run on touch).
test('1024×768 touch: head swipe for full screen, tab drag moves a panel', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1024, height: 768 }, hasTouch: true, colorScheme: 'dark', locale: 'en-GB' });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => { try { if (!localStorage.getItem('lz-scopes.v1')) localStorage.setItem('lz-scopes.v1', JSON.stringify({ panels: [] })); } catch { /* ignore */ } });
  await page.goto(base);
  await expect(page.locator('.panel').first()).toBeVisible({ timeout: 60_000 });
  const cdp = await ctx.newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number, y?: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y: y! }] });
  const drag = async (from: { x: number; y: number }, to: { x: number; y: number }, hold: number) => {
    await touch('touchStart', from.x, from.y);
    await page.waitForTimeout(hold);
    const steps = 12;
    for (let i = 1; i <= steps; i++) { await touch('touchMove', from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps); await page.waitForTimeout(30); }
    await touch('touchEnd');
    await page.waitForTimeout(500);
  };
  // where the finger starts: the ⚙/help button of the head. Two panels side by side leave a head
  // of nothing but controls (no free spot a finger could hit: Chromium's touch adjustment moves a
  // touch beside a button onto it), so the swipe has to work from a button – and leave its tap alone
  const headSpot = (idx: number) => page.evaluate((idx) => {
    const b = document.querySelector<HTMLElement>(`.phead[data-panel="${idx}"] button.pop-trigger`);
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  }, idx);
  const popoverOpen = () => page.locator('.popover:popover-open').count();
  const box = (idx: number) => page.evaluate((idx) => { const r = document.querySelector<HTMLElement>(`.panel[data-panel="${idx}"]`)!.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }, idx);

  // two panels side by side
  await page.keyboard.press('Escape');
  await page.locator('#bar-more .pop-trigger').click();
  await page.locator('#bar-more .popover').getByRole('button', { name: '1+1', exact: true }).click();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);
  const idxs = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.panel')].filter((p) => p.getBoundingClientRect().width > 4).map((p) => Number(p.dataset.panel)));
  expect(idxs.length).toBe(2);
  const [a0, a1] = idxs;
  const before0 = await box(a0);
  const maximized = async () => (await box(a0)).w > before0.w * 1.6;

  // swipe up on the head of panel a0: it fills the dock; swipe down: back
  const spot = (await headSpot(a0))!;
  expect(spot, 'Knopf im Panelkopf').toBeTruthy();
  await drag(spot, { x: spot.x, y: spot.y - 90 }, 50);
  await expect.poll(maximized).toBe(true);
  expect(await popoverOpen(), 'Wischen öffnet den Knopf nicht').toBe(0);
  const spot2 = (await headSpot(a0))!;
  await drag(spot2, { x: spot2.x, y: spot2.y + 90 }, 50);
  await expect.poll(maximized).toBe(false);
  expect(await popoverOpen()).toBe(0);
  expect(Math.abs((await box(a0)).w - before0.w)).toBeLessThan(4);

  // a short tap on the same button is the button's: its popover opens, the panel stays as it is
  await touch('touchStart', spot.x, spot.y); await touch('touchEnd'); await page.waitForTimeout(300);
  expect(await maximized()).toBe(false);
  await expect.poll(popoverOpen).toBe(1);
  await page.keyboard.press('Escape');
  await expect.poll(popoverOpen).toBe(0);

  // tab drag: panel a1 (right) by its tab onto the left edge of panel a0 → a1 is now left of a0
  expect((await box(a1)).x).toBeGreaterThan((await box(a0)).x);
  const tab = (await page.locator(`.dv-tab`).filter({ has: page.locator('.tnum', { hasText: String(a1 + 1) }) }).first().boundingBox())!;
  const left = await box(a0);
  // the finger takes the tab in its middle: its first 12 px belong to the sash between the two
  // panels, whose touch area reaches 12 px to either side (.dv-sash::after, src/style.css)
  // dockview 8 arms the drag after 250 ms of holding still and turns a hold of 500 ms into its
  // long press (context menu, cancels the drag): the finger moves after 350 ms
  await drag({ x: tab.x + tab.width / 2, y: tab.y + tab.height / 2 }, { x: left.x + 24, y: left.y + left.h / 2 }, 350);
  await page.screenshot({ path: join(SHOTS, 'tabdrag.png') });
  await expect.poll(async () => (await box(a1)).x < (await box(a0)).x, { timeout: 5000 }).toBe(true);
  expect(errors).toEqual([]);
  await ctx.close();
});
