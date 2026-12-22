import { test, expect } from '@playwright/test';
import { addMenu, launchApp, singlePanel, until, waveLevels } from './app';

// A lost WebGL context (GPU process gone, driver reset) used to leave every scope black until the
// app was restarted: nobody asked the browser to give the context back.
test('Nach verlorenem WebGL-Kontext messen die Scopes weiter', async () => {
  const a = await launchApp();
  const { page } = a;
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await addMenu(page, 'Testbild');
    await until(async () => (await a.state()).sources.find((s) => s.kind === 'pattern' && s.status === 'live'), 15000, 'Testbild');
    await singlePanel(a, 'wf-luma');
    // four columns of the test picture; two equal readings in a row: the layout has settled
    const level = () => {
      let last = '';
      return until(async () => {
        const v = await waveLevels(page, 'wf-luma', [0.06, 0.2, 0.5, 0.9]), key = v.map((x) => x.toFixed(3)).join();
        const same = key === last; last = key;
        return same && v.every(Number.isFinite) ? v : null;
      }, 60_000, 'Spur');
    };
    const before = await level();
    await page.evaluate(async () => {
      const cv = document.querySelector<HTMLCanvasElement>('#gl')!;
      const ext = cv.getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
      const event = (n: string) => new Promise((ok) => cv.addEventListener(n, ok, { once: true }));
      const lost = event('webglcontextlost'); ext.loseContext(); await lost;
      // the trace must come from the new context, not from the picture still on the panel
      for (const c of document.querySelectorAll<HTMLCanvasElement>('canvas.blit')) c.getContext('2d')!.clearRect(0, 0, c.width, c.height);
      await new Promise((ok) => setTimeout(ok, 0));
      const back = event('webglcontextrestored'); ext.restoreContext(); await back;
    });
    const after = await level();
    after.forEach((v, i) => expect(Math.abs(v - before[i])).toBeLessThan(0.01));
    expect(errors).toEqual([]);
  } finally { await a.close(); }
});
