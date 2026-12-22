import { expect, test } from '@playwright/test';
import { launchApp, expectOk } from './app';

test('Header drag swaps scopes, cancels, persists and splits without altering settings', async () => {
  const a = await launchApp();
  const { page } = a;
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  try {
    expectOk(await a.control({ cmd:'layout.preset', preset:2 }));
    expectOk(await a.control({ cmd:'panel.scope', panel:1, scope:'picture' }));
    expectOk(await a.control({ cmd:'panel.scope', panel:2, scope:'vector' }));
    const panel = (id: number) => page.locator('.panel[data-panel="' + id + '"]');
    const horizontal = async () => (await panel(0).boundingBox())!.x > (await panel(1).boundingBox())!.x;
    const drag = async (y: number, cancel = false) => {
      const handle = (await page.locator('.phead[data-panel="0"] .opts').boundingBox())!;
      const dest = (await panel(1).boundingBox())!;
      await page.mouse.move(handle.x + 8, handle.y + handle.height / 2);
      await page.mouse.down();
      await page.mouse.move(dest.x + dest.width / 2, dest.y + dest.height * y, { steps: 12 });
      await expect(page.locator('.scope-drop')).toBeVisible({timeout:3000});
      if (cancel) await page.keyboard.press('Escape');
      await page.mouse.up();
      await expect(page.locator('.scope-drop')).toHaveCount(0);
    };
    await expect(panel(0)).toBeVisible();
    await drag(0.5, true);
    expect(await horizontal()).toBe(false);
    await drag(0.5);
    await expect.poll(horizontal, {timeout:3000}).toBe(true);
    await expect(panel(0)).toHaveAttribute('data-scope','picture');
    await expect(panel(1)).toHaveAttribute('data-scope','vector');
    await expect.poll(() => page.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem('lz-scopes.v1')!).dock?.grid?.root?.data?.[0]?.data?.views))).toBe('["p1"]');
    await page.reload();
    await expect(panel(1)).toBeVisible();
    expect(await horizontal()).toBe(true);
    await drag(0.94);
    await expect.poll(async () => (await panel(0).boundingBox())!.y > (await panel(1).boundingBox())!.y, {timeout:3000}).toBe(true);
    expect(errors).toEqual([]);
  } finally { await a.close(); }
});
