import { expect, test } from '@playwright/test';
import { type App, expectOk, launchApp, singlePanel, until } from './app';

// Level meter of #183 in the app, fed by the tone generator's loop-back (no sound card):
// VU and PPM display next to sample peak, and the channel routing, which the project keeps and
// which the surround star follows. The ballistics themselves are checked against the norm
// figures in test/ballistics.test.ts.

let a: App;
const shot = (name: string) => a.page.screenshot({ path: `test-results/e2e/${name}.png`, timeout: 15_000 }).catch((e: Error) => console.log('screenshot', name, e.message.split('\n')[0]));
test.beforeAll(async () => { a = await launchApp({ lang: 'en' }); });
test.afterAll(async () => { await a?.close(); });

test('level meter: VU/PPM display and channel routing, stored with the panel (#183)', async () => {
  const { page } = a;
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  expectOk(await a.control({ cmd: 'generator', mode: 'on', signal: 'sine', freq: 1000, level: -12 }));
  await page.evaluate(() => [...document.querySelectorAll<HTMLButtonElement>('#gen button')].find((b) => b.textContent?.includes('measuring source'))?.click());
  await until(async () => (await a.state()).sources.some((s) => s.name === 'Generator' && s.status === 'live'), 60_000, 'generator source live');
  // quick preset "L": only the left channel carries the tone
  await page.evaluate(() => [...document.querySelectorAll<HTMLButtonElement>('#gen button')].filter((b) => b.textContent === 'L').pop()?.click());
  await singlePanel(a, 'audio-meter');
  expectOk(await a.control({ cmd: 'source.select', source: 'Generator', panel: 1 }));
  const panel = page.locator('.panel').first();
  const label = () => panel.locator('canvas.overlay').getAttribute('aria-label').then((l) => l ?? '');
  const level = (name: string) => label().then((l) => { const m = l.match(new RegExp(`(?:^|; )${name} (−?[\\d.]+|–) dBFS`)); return m ? m[1] : ''; });
  const near12 = /^−1[12]\.\d$/;
  await expect.poll(() => level('L'), { timeout: 60_000 }).toBe('−12.0');
  await expect.poll(() => level('R'), { timeout: 30_000 }).toBe('–');

  const open = async () => { await page.getByRole('button', { name: /^Settings: / }).first().click(); return page.locator('.popover.psettings'); };
  const choose = async (value: string) => {
    const pop = await open();
    await pop.locator('select').filter({ has: page.locator('option[value="vu"]') }).selectOption(value);
    await page.keyboard.press('Escape');
  };
  // VU: the 300 ms rise has settled after a few seconds, a sine of −12 dBFS reads −12
  await choose('vu');
  await expect.poll(label, { timeout: 30_000 }).toContain('VU (IEC 60268-17)');
  await expect.poll(() => level('L'), { timeout: 30_000 }).toMatch(near12);
  await shot('audio-meter-vu');
  await choose('ppm1');
  await expect.poll(label, { timeout: 30_000 }).toContain('PPM Type I, DIN');
  await expect.poll(() => level('L'), { timeout: 30_000 }).toMatch(near12);
  await choose('ppm2a');
  await expect.poll(label, { timeout: 30_000 }).toContain('PPM Type IIa');
  await expect.poll(() => level('L'), { timeout: 30_000 }).toMatch(near12);
  await shot('audio-meter-ppm');

  // routing: slot 1 (L) takes stream channel 2, which is silent; slot 2 (R) takes channel 1
  const pop = await open();
  const map = pop.getByPlaceholder('1,2,3,4,5,6');
  await map.fill('2,1');
  await map.press('Enter');
  await page.keyboard.press('Escape');
  await expect.poll(() => level('R'), { timeout: 30_000 }).toMatch(near12);
  expect(await level('L')).toBe('–');
  await shot('audio-meter-routed');
  // stored with the panel: the project keeps it
  const saved = await page.evaluate(() => localStorage.getItem('lz-scopes.v1') ?? '');
  expect(saved).toContain('"map":"2,1"');
  expect(saved).toContain('"ballistic":"ppm2a"');

  // the surround star follows the same routing (its own setting: the panel keeps both options)
  expectOk(await a.control({ cmd: 'panel.scope', panel: 1, scope: 'audio-surround' }));
  await expect.poll(label, { timeout: 30_000 }).toMatch(/R −1[12]\.\d dBFS/);
  expect(await label()).toMatch(/L −(?:[4-9]\d|\d{3})\.\d dBFS|L –/);
  expect(errors).toEqual([]);
});
