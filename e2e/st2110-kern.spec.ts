import { expect, test } from '@playwright/test';
import { type App, expectOk, freePort, launchApp, singlePanel, until } from './app';

// ST 2110 generator and packet timing end to end (#237, #229) over the loopback interface: the
// bridge's own test signal generator (GLITS, ST 2110-30) is started through the control API, shows
// up in the generator dialog, the ST 2110… dialog receives it, and the "Packet timing" panel shows
// its timing values. No third-party 2110 device; software receive times.

let a: App;
test.beforeAll(async () => { a = await launchApp({ lang: 'en' }); });
test.afterAll(async () => { await a?.close(); });

type Gen = { id: string; label: string; running: boolean };
type Net = { st2110: { flows: { essence: string; timing?: { packets: number; timestamps: string; history: unknown[] } }[] } | null };

test('2110 generator via control API and dialog → receive → packet timing panel', async () => {
  const { page } = a;
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const port = await freePort();
  const started = await a.control({ cmd: 'st2110.gen.start', kind: 'audio', host: '127.0.0.1', port, signal: 'glits', channels: 2 });
  expectOk(started);
  const gen = started.result as Gen;
  expect(gen.label).toBe('ST 2110-30 2 ch GLITS');
  expect(((await a.control({ cmd: 'st2110.gen.list' })).result as Gen[])[0]).toMatchObject({ id: gen.id, running: true });

  // the generator dialog lists it with a stop button
  await page.locator('#add button', { hasText: '2110 test signal…' }).click();
  const dlg = page.locator('dialog.modal[open]');
  await expect(dlg.locator(`[data-gen2110-id="${gen.id}"] [data-gen2110="stop"]`)).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('Escape');

  // receive it like any 2110-30 flow
  await page.locator('#add button', { hasText: 'ST 2110…' }).click();
  const rx = page.locator('dialog.modal[open]');
  await rx.locator('[data-st2110="primary"]').fill(`127.0.0.1:${port}`);
  await rx.locator('[data-st2110="connect"]').click();
  const st = await until(async () => {
    const s = await a.state();
    return s.sources.find((x) => x.kind === 'stream' && x.status === 'live') ? s : false;
  }, 60_000, 'ST-2110-Quelle wird live');
  const src = st.sources.find((x) => x.kind === 'stream')!;
  await singlePanel(a, 'ipnet');
  expectOk(await a.control({ cmd: 'source.select', source: src.index, panel: 1 }));

  const panel = page.locator('.panel').first();
  const label = await until(async () => {
    const l = (await panel.locator('canvas.overlay').getAttribute('aria-label')) ?? '';
    return l.includes('2110-30') && l.includes('IAT') && /\d+ packets\/s/.test(l) ? l : false;
  }, 60_000, 'Paket-Timing im Panel');
  console.log('packet timing panel', label);
  const net = await until(async () => {
    const s = (await a.state()) as unknown as Net;
    const f = s.st2110?.flows[0];
    return f?.timing && f.timing.packets > 500 && f.timing.history.length > 1 ? f : false;
  }, 60_000, 'Timing-Werte im Zustand');
  expect(net.timing!.timestamps).toBe('software');

  // stop through the control API: the state of the control clients follows
  const stopped = await a.control({ cmd: 'st2110.gen.stop', id: gen.id });
  expectOk(stopped);
  expect((stopped.state as unknown as { st2110gen: Gen[] }).st2110gen[0].running).toBe(false);
  await page.screenshot({ path: 'test-results/e2e/st2110-timing.png' });
  expect(errors).toEqual([]);
});
