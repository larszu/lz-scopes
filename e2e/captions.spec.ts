import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { type App, ROOT, expectOk, launchApp, singlePanel } from './app';

// Per-frame ancillary data (#235) end to end without hardware: the simulated DeckLink helper
// (test/fixtures/fake-decklink-live.mjs, LZS_FAKE_ANC=captions) sends CEA-608/708 captions,
// ATC, OP-47 teletext and SCTE 104 in every frame (ANCF), plus a flash and a beep at frame 00 of
// every second; the captions appear 2 frames (80 ms) after them. Bridge → page → decoders →
// caption overlay on the picture and the rows of the SDI signal info panel.

let a: App;
test.beforeAll(async () => {
  a = await launchApp({ lang: 'en', env: { LZS_DECKLINK_HELPER: join(ROOT, 'test/fixtures/fake-decklink-live.sh'), LZS_FAKE_ANC: 'captions' } });
});
test.afterAll(async () => { await a?.close(); });

test.setTimeout(300_000);
test('captions on the picture (608, 708, teletext), decoder rows and ancillary sync in the SDI panel', async () => {
  const { page } = a;
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.locator('#add button', { hasText: 'Blackmagic DeckLink' }).click();
  await expect.poll(async () => (await a.state()).sources.find((x) => x.kind === 'stream')?.status, { timeout: 30_000 }).toBe('live');
  await singlePanel(a, 'picture');
  const overlay = page.locator('.panel').first().locator('canvas.overlay');
  const shown = () => overlay.getAttribute('data-captions').then((v) => v ?? '');

  expectOk(await a.control({ cmd: 'panel.captions', panel: 1, captions: 'cc1' }));
  await expect.poll(shown, { timeout: 60_000 }).toMatch(/^LZ SCOPES \d\d$/);
  expectOk(await a.control({ cmd: 'panel.captions', panel: 1, captions: 's1' }));
  await expect.poll(shown, { timeout: 60_000 }).toMatch(/^LZ 708 \d\d$/);
  expectOk(await a.control({ cmd: 'panel.captions', panel: 1, captions: 'tt:801' }));
  await expect.poll(shown, { timeout: 60_000 }).toMatch(/LZ TELETEXT \d\d/);
  // wrong values are refused by the bridge, picture panels only
  expect((await a.control({ cmd: 'panel.captions', panel: 1, captions: 'cc9' })).ok).toBe(false);

  // the switch in the picture panel's ⚙
  await page.locator('.phead').getByRole('button', { name: 'Settings: Picture' }).click({ timeout: 120_000 });
  const sel = page.locator('.popover.psettings select', { has: page.locator('option', { hasText: '708 service 1' }) });
  await expect(sel).toHaveValue('tt:801', { timeout: 60_000 });
  await sel.selectOption('cc1');
  await page.keyboard.press('Escape');
  await expect.poll(shown, { timeout: 60_000 }).toMatch(/^LZ SCOPES \d\d$/);
  await page.screenshot({ path: join(ROOT, 'test-results/e2e/captions-picture.png') });

  await singlePanel(a, 'sdi');
  const label = () => page.locator('.panel').first().locator('canvas.overlay').getAttribute('aria-label').then((l) => l ?? '');
  await expect.poll(label, { timeout: 30_000 }).toContain('CC1 pop-on');
  const l = await label();
  expect(l).toMatch(/708 S1/);
  expect(l).toMatch(/Per frame: \d+ frames · ATC 10:\d\d:\d\d:\d\d/);
  expect(l).toContain('Splice start normal');
  // ancillary sync: captions 80 ms after flash and beep, time code and SCTE 104 on the flash frame
  await expect.poll(label, { timeout: 120_000 }).toMatch(/Captions: picture -80 ms · sound -[78]\d ms/);
  expect(await label()).toMatch(/Time code: picture \+0 ms/);
  expect(await label()).not.toMatch(/parity errors [1-9]|coding errors [1-9]|sequence gaps [1-9]/);
  expect(errors).toEqual([]);
});
