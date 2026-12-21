import { expect, test } from '@playwright/test';
import { launchApp, menuClick, singlePanel } from './app';
test('Compact shading and chart controls fit small and wide displays', async () => {
  const a = await launchApp();
  try {
    const { page } = a;
    // Leave the scopes out of this width test. Six software-rendered scopes can
    // delay the animation frames Playwright needs to check button stability.
    await singlePanel(a, 'picture');
    await menuClick(a, 'shading');
    const bar = page.locator('.shading-bar');
    await expect(bar).toBeVisible({ timeout: 8000 });
    for (const width of [360, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 720 });
      await expect.poll(() => bar.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
      await page.locator('[data-shading-chart]').click({ timeout: 20000 });
      const d = page.locator('dialog.quick-match');
      await expect(d).toBeVisible({ timeout: 4000 });
      expect(await d.locator('.modal-body').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
      await expect(d.locator('.primary')).toBeDisabled();
      if (await d.locator('.qm-swap').isVisible()) {
        await d.locator('.qm-swap').click();
        await d.locator('.qm-mode button').first().click();
      }
      await expect(d.locator('[data-capture]')).toBeDisabled();
      expect(await d.locator('.modal-body').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
      await page.keyboard.press('Escape');
      await expect(d).toBeHidden();
    }
  } finally {
    await a.close();
  }
});
