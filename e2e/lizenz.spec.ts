import { expect, test } from '@playwright/test';
import { type App, launchApp, menuClick, until } from './app';

// Free/Pro (src/lizenz.ts, #323). The catalogue keeps the licence duty off until sales start: the
// app starts as always and Pro sources only carry the quiet mark. The page's preview switch
// (localStorage lzs.lizenzpflicht=1) shows the later behaviour: Pro sources stay listed with
// "🔒 In Pro", do not start, and the licence dialog says Free.

let a: App;
test.beforeAll(async () => { if (process.env.LZS_DESKTOP_LICENCE_MODE !== 'paid-candidate') a = await launchApp(); });
test.afterAll(async () => { await a?.close(); });

test('Lizenzpflicht aus: nichts gesperrt, Pro nur leise markiert', async () => {
  test.skip(process.env.LZS_DESKTOP_LICENCE_MODE === 'paid-candidate', 'legacy preview only');
  const { page } = a;
  await expect(page.locator('#add button[data-add-kind="decklink"]')).toHaveAttribute('data-pro', 'Pro');
  await expect(page.locator('#add button[data-add-kind="stream"]')).not.toHaveAttribute('data-pro', /./);
  await until(async () => (await a.state()).sources.some((s) => s.kind === 'pattern' && s.status === 'live'), 30_000, 'Testbild läuft');
  // no way to buy before the shop is open
  await menuClick(a, 'lizenz');
  const dlg = page.locator('dialog#lizenz');
  await expect(dlg.locator('[data-lizenz-frei]')).toBeVisible();
  await expect(dlg.locator('a.btn')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
});

test('Vorschau Lizenzpflicht: Pro-Quellen sichtbar mit Schloss, starten nicht; Lizenzdialog zeigt Free', async () => {
  test.skip(process.env.LZS_DESKTOP_LICENCE_MODE === 'paid-candidate', 'legacy preview only');
  const { page } = a;
  await page.evaluate(() => localStorage.setItem('lzs.lizenzpflicht', '1'));
  await page.reload();
  await until(async () => { try { return (await a.state()).sources.length > 0; } catch { return false; } }, 60_000, 'Fenster wieder da');
  // the saved test pattern stays in the list but does not start
  await until(async () => (await a.state()).sources.some((s) => s.kind === 'pattern' && s.status === 'error'), 30_000, 'Testbild gesperrt');
  await expect(page.locator('#add button[data-add-kind="decklink"]')).toHaveAttribute('data-pro', /In Pro/);
  await expect(page.locator('#add button[data-add-kind="stream"]')).not.toHaveAttribute('data-pro', /./);
  // choosing a locked kind says why instead of adding it
  const before = (await a.state()).sources.length;
  await page.locator('#add button[data-add-kind="decklink"]').evaluate((b) => (b as HTMLButtonElement).click());
  await expect(page.locator('#fps')).toContainText('Pro');
  expect((await a.state()).sources.length).toBe(before);
  // licence dialog
  await menuClick(a, 'lizenz');
  const dlg = page.locator('dialog#lizenz');
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('[data-lizenz-edition]')).toHaveText(/Free/);
  await expect(dlg.locator('a.btn')).toHaveAttribute('href', 'https://lizenz.zumpelars.de/kaufen/lz-scopes');
  await page.screenshot({ path: test.info().outputPath('lizenz.png') });
  await page.evaluate(() => localStorage.removeItem('lzs.lizenzpflicht'));
});

// Standalone candidate check; normal public CI retains the original preview tests above.
test('Kommerzieller Kandidat: Preview-Aus kann Pro nicht freischalten', async () => {
  test.skip(process.env.LZS_DESKTOP_LICENCE_MODE !== 'paid-candidate', 'requires independently staged paid build');
  const paid = await launchApp({ freeEdition: true, env: { LZ_LIZENZPFLICHT: '0' } });
  try {
    const { page, base } = paid;
    await page.evaluate(() => localStorage.setItem('lzs.lizenzpflicht', '0'));
    await page.reload();
    const status = await (await fetch(`${base}/api/lizenz`)).json();
    expect(status).toMatchObject({ pflicht: true, pro: false });
    expect((await fetch(`${base}/api/companion`)).status).toBe(403);
    await expect(page.locator('#add button[data-add-kind="decklink"]')).toHaveAttribute('data-pro', /In Pro/);
    await expect(page.locator('#add button[data-add-kind="stream"]')).not.toHaveAttribute('data-pro', /./);
    await menuClick(paid, 'lizenz');
    await expect(page.locator('dialog#lizenz [data-lizenz-edition]')).toHaveText(/Free/);
  } finally { await paid.close(); }
});
