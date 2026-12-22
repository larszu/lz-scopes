import dgram from 'node:dgram';
import { expect, test } from '@playwright/test';
import { decodeOsc, encodeOsc } from '../server/lightdesk.mjs';
import { type App, launchApp, menuClick, until } from './app';

// Lamp colour match (src/lightmatch): the dialog with the simulated lamp, and the way to a desk
// and back over real UDP with a stand-in for the grandMA3. The loop is in test/lightmatch.test.ts.

let a: App;
test.beforeAll(async () => { a = await launchApp(); });
test.afterAll(async () => { await a?.close(); });

test('Lampen angleichen: Simulation bis zur Referenz', async () => {
  const { page } = a, errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await menuClick(a, 'lampmatch');
  const dlg = page.locator('dialog.lampmatch');
  await expect(dlg).toBeVisible();
  await dlg.getByRole('combobox', { name: 'Messen mit' }).selectOption('sim');
  const go = dlg.getByRole('button', { name: 'Color Match' });
  await expect(go).toBeDisabled();
  await dlg.getByRole('button', { name: 'Frontlicht messen' }).click();
  await go.click();
  await expect(dlg.getByText(/Angeglichen: Δu′v′/)).toBeVisible({ timeout: 90_000 });
  const [from, to] = (await dlg.getByRole('status').textContent())!.match(/([\d,]+) → ([\d,]+)/)!.slice(1).map((v) => Number(v.replace(',', '.')));
  expect(from).toBeGreaterThan(0.02);
  expect(to).toBeLessThanOrEqual(0.002);
  if (process.env.LM_SHOT) await dlg.screenshot({ path: process.env.LM_SHOT });
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Lampen angleichen: Pult verbinden, Befehle senden, vom Pult auslösen', async () => {
  const { page } = a, lines: string[] = [];
  const ma = dgram.createSocket('udp4');
  await new Promise<void>((ok) => { ma.bind(0, '127.0.0.1', ok); });
  ma.on('message', (b) => { lines.push(String(decodeOsc(b)?.args[0])); });
  const probe = dgram.createSocket('udp4');
  await new Promise<void>((ok) => { probe.bind(0, '127.0.0.1', ok); });
  const listen = probe.address().port;
  await new Promise<void>((ok) => { probe.close(ok); });
  try {
    await menuClick(a, 'lampmatch');
    const dlg = page.locator('dialog.lampmatch');
    const way = dlg.getByRole('combobox', { name: 'Messen mit' });
    // the test picture: a source without any lamp behind it
    await way.selectOption({ index: 0 });
    await dlg.getByLabel('IP-Adresse des Pults').fill('127.0.0.1');
    await dlg.getByLabel('OSC-Port des Pults').fill(String(ma.address().port));
    await dlg.getByLabel('Geschützte Leuchten').fill('1 Thru 8');
    await dlg.getByText('Vom Pult aus starten').click();
    await dlg.getByLabel(/Empfangsport/).fill(String(listen));
    await dlg.getByRole('button', { name: 'Verbinden' }).click();
    await expect(dlg.getByText('Sendet an 127.0.0.1')).toBeVisible();
    await expect(dlg.getByText(`Empfängt auf Port ${listen}`)).toBeVisible();
    await dlg.getByRole('button', { name: 'Kamera-Weiß nehmen' }).click();
    if (process.env.LM_SHOT2) await dlg.screenshot({ path: process.env.LM_SHOT2 });

    // the desk's macro starts the match
    ma.send(encodeOsc({ address: '/lz/match', args: ['101 Thru 104'] }), listen, '127.0.0.1');
    await until(async () => lines.some((l) => l.startsWith('Attribute')), 15_000, 'Befehle am Pult');
    expect(lines.slice(0, 2)).toEqual(['Fixture 101 Thru 104', 'Attribute "ColorRGB_R" At Absolute PercentFine 70.00']);

    // protected fixtures: refused by the bridge, nothing reaches the desk
    ma.send(encodeOsc({ address: '/lz/stop', args: [] }), listen, '127.0.0.1');
    await until(async () => ((await a.state()) as unknown as { lampMatch: { running: boolean } }).lampMatch.running === false, 15_000, 'Stopp');
    await dlg.getByLabel(/Leuchtennummern/).fill('5');
    const n = lines.length;
    await dlg.getByRole('button', { name: 'Color Match' }).click();
    await expect(dlg.getByText('Diese Leuchten sind geschützt.', { exact: false })).toBeVisible();
    expect(lines.length).toBe(n);
  } finally { ma.close(); }
});
