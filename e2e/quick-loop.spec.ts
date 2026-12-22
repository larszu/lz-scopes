import { test, expect } from '@playwright/test';
import { createServer } from 'vite';
test('ColorChecker writes to the selected camera, swaps direction and restores on cancel', async ({ page }) => {
  const vite = await createServer({
    server: { port: 0, host: '127.0.0.1', strictPort: false },
    plugins: [
      {
        name: 'fixture',
        configureServer(s) {
          s.middlewares.use('/quick-test', (_, res) => {
            res.setHeader('Content-Type', 'text/html');
            res.end('<body></body>');
          });
        },
      },
    ],
  });
  await vite.listen();
  try {
    await page.goto(vite.resolvedUrls!.local[0] + 'quick-test');
    await page.evaluate(async () => {
      const load = (path: string) => import(path);
      const { quickMatch } = await load('/src/colormatch/quick.ts');
      const { CHARTS } = await load('/src/colormatch/charts.ts');
      const space = { transfer: 'sdr', gamut: '709', hlgLw: 1000 };
      const colors = CHARTS.classic24.reference(space);
      const cameras = [
        { label: 'URSA', cameraNumber: 3, connected: true, mode: 'blackmagic' },
        { label: 'PMW-F5', cameraNumber: 4, connected: true, mode: 'sony-700' },
      ];
      const states = new Map(
        cameras.map((c) => [
          c.cameraNumber,
          { paint: { blackR: 128, blackG: 128, blackB: 128, whiteR: 128, whiteG: 128, whiteB: 128 } },
        ]),
      );
      const sources = cameras.map(({ label, cameraNumber: n }) => {
        const element = document.createElement('canvas');
        element.width = 400;
        element.height = 300;
        const ctx = element.getContext('2d')!;
        const draw = () => {
          ctx.fillStyle = '#ccc';
          ctx.fillRect(0, 0, 400, 300);
          ctx.fillStyle = '#111';
          ctx.fillRect(44, 44, 312, 212);
          const p = states.get(n)!.paint;
          colors.forEach(([r, g, b]: number[], i: number) => {
            const rgb = [r + (n === 4 ? 0.04 : 0) + (p.blackR - 128) * 0.005 + (p.whiteR - 128) * 0.005 * r, g, b];
            ctx.fillStyle = 'rgb(' + rgb.map((x) => Math.round(x * 255)).join(',') + ')';
            ctx.fillRect(50 + 50 * (i % 6), 50 + 50 * Math.floor(i / 6), 50, 50);
          });
        };
        draw();
        return {
          ...space,
          element,
          draw,
          id: label,
          name: label,
          ready: true,
          width: 400,
          height: 300,
          get frameSeq() {
            return performance.now();
          },
        };
      });
      const calls: number[] = [];
      Object.assign(window, { calls, states });
      const link = {
        cameras,
        states,
        status: 'open',
        data: new Map(),
        cameraErrors: new Map(),
        subscribe: () => () => {},
        send: (n: number, cmd: string, p: Record<string, number>) => {
          calls.push(n);
          const patch =
            cmd === 'setBlackBalance'
              ? { blackR: p.r, blackG: p.g, blackB: p.b }
              : { whiteR: p.r, whiteG: p.g, whiteB: p.b };
          Object.assign(states.get(n)!.paint, patch);
          sources[n - 3].draw();
          return true;
        },
      };
      let routed = 0;
      const capture = {
        ...sources[0],
        id: 'capture',
        name: 'UltraStudio SDI',
        get element() {
          return sources[routed].element;
        },
        get frameSeq() {
          return performance.now();
        },
      };
      Object.assign(window, {
        openSingle: () => quickMatch({ sources: () => [capture], link }),
        route: (i: number) => {
          routed = i;
        },
      });
      quickMatch({ sources: () => sources, link });
    });
    const primary = page.locator('.quick-match .primary');
    const status = page.locator('.qm-status');
    const calls = () => page.evaluate(() => (window as any).calls as number[]);
    await primary.click({ timeout: 3000 });
    await page.waitForTimeout(1200);
    expect(await calls(), await status.innerText()).toContain(4);
    await page.locator('.quick-match .modal-foot button').first().click();
    await expect(primary).toBeVisible({ timeout: 3000 });
    expect(new Set(await calls())).toEqual(new Set([4]));
    expect(await page.evaluate(() => Object.values((window as any).states.get(4).paint))).toEqual(
      Array(6).fill(128),
    );
    await page.evaluate(() => {
      (window as any).calls.length = 0;
    });
    await page.locator('.qm-swap').click();
    await primary.click();
    await expect(status).toContainText('ΔE', { timeout: 30000 });
    expect(new Set(await calls())).toEqual(new Set([3]));
    const [before, after] = (await status.innerText()).match(/\d+\.\d+/g)!.map(Number);
    expect(after).toBeLessThan(before);
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
      const w = window as any;
      w.calls.length = 0;
      w.openSingle();
    });
    const save = page.locator('[data-capture]');
    await page.locator('[data-refcam]').selectOption('3');
    await page.locator('.qm-reference input').fill('Studio A');
    await save.click();
    await expect(page.locator('.qm-still')).toBeVisible({ timeout: 3000 });
    await expect(page.locator('.qm-reference')).toContainText('UltraStudio SDI');
    await expect(page.locator('.qm-reference img')).toHaveJSProperty('naturalWidth', 400);
    expect(await calls()).toEqual([]);
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
      const w = window as any;
      w.route(1);
      w.openSingle();
    });
    await expect(page.locator('[data-library] option')).toHaveCount(2, { timeout: 3000 });
    await page.locator('[data-library]').selectOption({ index: 1 });
    await expect(page.locator('.qm-reference')).toContainText('Studio A');
    await page.locator('[data-target-camera]').selectOption('3');
    await expect(primary).toBeDisabled();
    await page.locator('[data-target-camera]').selectOption('4');
    await expect(primary).toBeDisabled();
    await page.locator('[data-confirm-feed]').check();
    await primary.click();
    await expect(status).toContainText('ΔE', { timeout: 30000 });
    expect(new Set(await calls())).toEqual(new Set([4]));
    await expect(page.locator('.qm-history')).toContainText('PMW-F5');
    await page.getByText('Next camera', { exact: true }).click();
    await expect(page.locator('[data-target-camera]')).toHaveValue('');
    await expect(page.locator('.qm-still')).toBeVisible();
    await expect(primary).toBeDisabled();
  } finally {
    await vite.close();
  }
});
