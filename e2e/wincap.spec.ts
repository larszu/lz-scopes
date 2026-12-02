import { expect, test } from '@playwright/test';
import { join } from 'node:path';
import { type App, ROOT, launchApp } from './app';

// Windows HDR screen capture (#204) through the bridge, with a stand-in for lz-wincap (HDR display
// with 1000 cd/m², PQ pictures). Not checked on Windows with a real HDR display yet.
test.skip(process.platform === 'win32', 'shell stand-in for the helper');

test.describe('Windows HDR screen capture', () => {
  let a: App;
  test.beforeAll(async () => { a = await launchApp({ lang: 'de', env: { LZS_WINCAP_HELPER: join(ROOT, 'test/fixtures/fake-wincap.sh') } }); });
  test.afterAll(async () => { await a?.close(); });

  test('+ Quelle → Bildschirm (HDR, Windows): Display wählen, PQ-Bild kommt live an', async () => {
    const { page } = a;
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.locator('#add').getByRole('button', { name: 'Bildschirm (HDR, Windows)' }).click();
    const dlg = page.locator('dialog');
    await expect(dlg.getByRole('button', { name: /DISPLAY1 · 3840×2160 · HDR · bis 1000 cd\/m²/ })).toBeVisible();
    await expect(dlg.getByRole('button', { name: /DISPLAY2 · 1920×1080 · SDR/ })).toBeVisible();
    await dlg.getByRole('button', { name: /DISPLAY1/ }).click();
    await expect.poll(async () => (await a.state()).sources.find((x) => x.kind === 'stream')?.status, { timeout: 30_000 }).toBe('live');
    // the test pattern closes by itself once a real signal is there
    await expect.poll(async () => (await a.state()).sources.map((x) => x.kind), { timeout: 10_000 }).toEqual(['stream']);
    const card = page.locator('#source-list .src').first();
    await expect(card).toContainText('Windows DXGI Desktop Duplication');
    // the card reports the signal as the helper described it: PQ, Rec.709 primaries, picture size of the display
    await expect(card).toContainText('3840×2160');
    const info = await page.evaluate(() => {
      const w = window as unknown as { lzs: { sources: () => { id: string }[]; source: (id: string) => { url: string; info: { transfer?: string; primaries?: string } | null } | null } };
      const s = w.lzs.source(w.lzs.sources()[0].id);
      return { url: s?.url, transfer: s?.info?.transfer, primaries: s?.info?.primaries };
    });
    expect(info).toEqual({ url: 'wincap:0', transfer: 'smpte2084', primaries: 'bt709' });
    await page.screenshot({ path: join(ROOT, 'test-results/e2e/wincap.png') });
    expect(errors).toEqual([]);
  });
});
