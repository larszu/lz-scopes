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

test('Move live shading without sending a gesture, restore position and keep the header in view', async () => {
  const a = await launchApp();
  const { page } = a;
  try {
    await singlePanel(a, 'picture');
    await menuClick(a, 'shading');
    const bar = page.locator('.shading-bar');
    await expect(page.locator('.scheme-seg')).toHaveCount(0);
    await bar.locator('[data-shading-sim]').click();
    await expect(bar.locator('[data-shading-active]')).toBeChecked();
    await expect(bar.locator('[data-shading-step]')).toContainText('Live shaden');
    await expect(bar.locator('[data-mcp-arm]')).toHaveCount(0);
    const grip = bar.locator('.sh-heading');
    const original = (await grip.boundingBox())!;
    const expectedX = 90 - 45 - (original.x - (await bar.boundingBox())!.x);
    await page.mouse.move(original.x + 45, original.y + 20);
    await page.mouse.down();
    await page.mouse.move(90, 68, { steps: 5 });
    await page.mouse.up();
    await expect.poll(async () => (await bar.boundingBox())!.x).toBeCloseTo(expectedX, 0);
    await expect(bar.locator('[data-shading-active]')).toBeChecked();
    await grip.locator('button').last().click();
    await menuClick(a, 'shading');
    await expect.poll(async () => (await bar.boundingBox())!.x).toBeCloseTo(expectedX, 0);
    await page.setViewportSize({ width: 375, height: 610 });
    await expect.poll(async () => {
      const rect = (await bar.boundingBox())!;
      return rect.x >= 0 && rect.x + rect.width <= 376 && rect.y >= 0 && rect.y + rect.height <= 611;
    }).toBe(true);
    await grip.dblclick({ position: { x: 45, y: 20 } });
    expect(await page.evaluate(() => localStorage.getItem('lz-scopes.position.shading'))).toBe(null);
  } finally { await a.close(); }
});
