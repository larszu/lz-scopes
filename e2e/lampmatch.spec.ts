import dgram from 'node:dgram';
import { expect, type Page, test } from '@playwright/test';
import { GAMUTS, inv3, linearToSignal, mul3, rgbToXyzMatrix } from '../src/color';
import { deltaOf } from '../src/lightmatch/engine';
import { simKey } from '../src/lightmatch/sim';
import { decodeOsc, encodeOsc } from '../server/lightdesk.mjs';
import { Cam, FakeMa3, Rig } from '../test/lightRig';
import { type App, launchApp, menuClick, until } from './app';

// Lamp colour match (src/lightmatch): the dialog with the simulated lamp, and the whole way round
// with stand-ins for camera, grandMA3 and lamp. The loop itself is in test/lightmatch.test.ts.

let a: App;
test.afterEach(async () => { await a?.close(); });
/** LZS_HIDDEN never shows the window, so there is nothing that could be covered. */
const HIDDEN = process.env.LZS_HIDDEN === '1';
const udp = () => new Promise<dgram.Socket>((ok) => { const s = dgram.createSocket('udp4'); s.bind(0, '127.0.0.1', () => ok(s)); });

test('Lampen angleichen: Simulation bis zur Referenz', async () => {
  a = await launchApp();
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
  // the focus stays where the hand is, so that Space stops and does not freeze the picture behind
  await expect(dlg.getByRole('button', { name: 'Stopp' })).toBeFocused();
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press('Space');
  await expect(dlg.getByText(/angeglichen an Frontlicht 3200 K/)).toBeVisible({ timeout: 90_000 });
  await expect(page.locator('#freeze')).not.toHaveAttribute('aria-pressed', 'true');
  const [from, to] = (await dlg.getByRole('status').textContent())!.match(/([\d,]+) → ([\d,]+)/)!.slice(1).map((v) => Number(v.replace(',', '.')));
  expect(from).toBeGreaterThan(0.02);
  expect(to).toBeLessThanOrEqual(0.002);
  // every step is in the list, and the list shows it at any window height
  expect(await dlg.locator('.lm-list tbody tr').count()).toBeGreaterThan(5);
  expect(await dlg.locator('.lm-list').evaluate((l) => l.scrollHeight - l.clientHeight)).toBeLessThanOrEqual(1);
  if (process.env.LM_SHOT) await dlg.screenshot({ path: process.env.LM_SHOT });
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(0);
  expect(errors).toEqual([]);
});

/** A camera made of code: one colour with sensor grain, 25 pictures a second, set over window.lzCam (signal 0…1). */
async function fakeCamera(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { lzCam: number[]; MediaStreamTrackGenerator: new (o: { kind: string }) => MediaStreamTrack & { writable: WritableStream<VideoFrame> } };
    w.lzCam = [0, 0, 0];
    navigator.mediaDevices.getUserMedia = async () => {
      const c = new OffscreenCanvas(160, 90), ctx = c.getContext('2d')!, img = ctx.createImageData(160, 90), t0 = performance.now();
      const track = new w.MediaStreamTrackGenerator({ kind: 'video' }), out = track.writable.getWriter();
      setInterval(() => {
        for (let i = 0; i < img.data.length; i++) img.data[i] = i % 4 === 3 ? 255 : w.lzCam[i % 4] * 255 + Math.random() * 4 - 2;
        ctx.putImageData(img, 0, 0);
        void out.write(new VideoFrame(c, { timestamp: Math.round((performance.now() - t0) * 1000) })).catch(() => {});
      }, 40);
      return new MediaStream([track]);
    };
  });
}

// The whole way once round: camera picture → app → bridge → OSC → desk → lamp → camera picture.
test('Lampen angleichen: vom Pult gestartet, Kamera misst, nur die eigenen Leuchten bekommen Werte', async () => {
  test.setTimeout(240_000);
  a = await launchApp({ plain: true });
  const { page } = a, front = [1, 2, 3, 4, 5, 6, 7, 8], lamps = [101, 102, 103, 104];
  const clock = { now: () => performance.now() }, lamp = new Rig(clock, { latency: 40 }, 0), desk = new FakeMa3([...front, ...lamps]);
  // what the camera sees: the front light alone, the lamp alone, or both by mistake
  const alone = new Cam(clock, lamp, { noise: 0 }), both = new Cam(clock, lamp, { noise: 0, key: true });
  let scene: 'front' | 'lamp' | 'both' = 'front', lines = 0;
  const toRgb = inv3(rgbToXyzMatrix(GAMUTS['709']));
  await fakeCamera(page);
  const film = setInterval(() => {
    const xyz = scene === 'front' ? alone.reference() : (scene === 'lamp' ? alone : both).read();
    page.evaluate((c) => { (window as unknown as { lzCam: number[] }).lzCam = c; }, linearToSignal(mul3(toRgb, xyz), 'sdr').map((v) => Math.max(0, Math.min(1, v)))).catch(() => {});
  }, 20);
  const ma = await udp(), free = await udp(), listen = free.address().port;
  await new Promise<void>((ok) => { free.close(ok); });
  ma.on('message', (b) => {
    lines++;
    desk.exec(String(decodeOsc(b)?.args[0]));
    void lamp.set({ ColorRGB_R: 0, ColorRGB_G: 0, ColorRGB_B: 0, ...desk.programmer.get(101) });
    // the operator goes on working with the front light
    desk.exec('Fixture 1 Thru 8');
  });
  const fromDesk = (address: string, ...args: string[]) => ma.send(encodeOsc({ address, args }), listen, '127.0.0.1');
  try {
    await page.locator('#add button[data-add-kind="webcam"]').evaluate((b) => (b as HTMLButtonElement).click());
    const cam = await until(async () => (await a.state()).sources.find((s) => s.kind === 'webcam' && s.status === 'live'), 30_000, 'Kamera läuft');
    // covered by another window the app rests …
    const rests = () => a.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getBackgroundThrottling());
    const cover = async (on: boolean) => { if (!HIDDEN) await a.app.evaluate(({ BrowserWindow }, on) => { const w = BrowserWindow.getAllWindows()[0]; if (on) w.hide(); else w.showInactive(); }, on); };
    const seen = () => page.evaluate(() => document.visibilityState);
    await cover(true);
    if (!HIDDEN) await expect.poll(seen).toBe('hidden');
    await cover(false);
    await expect.poll(seen).toBe('visible');
    await menuClick(a, 'lampmatch');
    const dlg = page.locator('dialog.lampmatch'), status = dlg.getByRole('status');
    await expect.poll(rests).toBe(false);
    // the camera is there: it is chosen, and its white is the target without a measurement
    await expect(dlg.getByRole('combobox', { name: 'Messen mit' })).toHaveValue(cam.id);
    await expect(dlg.getByText('Referenz: Kamera-Weiß')).toBeVisible();
    // a click puts the measuring area there, a right click does not
    const patch = () => page.evaluate(() => (JSON.parse(localStorage.getItem('lz-scopes.lampmatch') ?? '{}') as { view?: { patch: number[] } }).view?.patch[0] ?? null);
    await dlg.locator('.lm-view').click({ button: 'right', position: { x: 8, y: 8 } });
    expect(await patch()).toBeNull();
    await dlg.locator('.lm-view').click();
    expect(await patch()).toBeCloseTo(0.44, 1);
    await dlg.getByLabel('IP-Adresse des Pults').fill('127.0.0.1');
    await dlg.getByLabel('OSC-Port des Pults').fill(String(ma.address().port));
    await dlg.getByLabel('Geschützte Leuchten').fill('1 Thru 8');
    await dlg.getByText('Pult einrichten').click();
    await expect(dlg.getByText(/Mode UDP, dem Port von hier und Receive Command/)).toBeVisible();
    await dlg.getByText('Vom Pult aus starten').click();
    await dlg.getByLabel(/Empfangsport/).fill(String(listen));
    await dlg.getByRole('button', { name: 'Verbinden' }).click();
    await expect(dlg.getByText('Sendet an 127.0.0.1')).toBeVisible();
    await expect(dlg.getByText('Geschützt: 1 Thru 8')).toBeVisible();
    await expect(dlg.getByText(`Empfängt auf Port ${listen}`)).toBeVisible();

    fromDesk('/lz/reference');
    await expect(status).toHaveText(/Referenz gespeichert/);
    await expect(dlg.getByText('Referenz: Kamera-Weiß')).toHaveCount(0);

    // front light left on: said, not matched – and the lamp does not stay dark
    scene = 'both';
    fromDesk('/lz/match', '101 Thru 104');
    await expect(status).toHaveText(/zu viel anderes Licht \(\d+ %\)/);
    expect(desk.programmer.get(101)).toEqual({ ColorRGB_R: 70, ColorRGB_G: 70, ColorRGB_B: 70 });

    // … but it goes on measuring while lamps are matched: grandMA3 onPC may be in front of it
    scene = 'lamp';
    await cover(true);
    fromDesk('/lz/match', '101 Thru 104');
    await expect(status).toHaveText(/101 Thru 104 angeglichen an das Frontlicht: Δu′v′/, { timeout: 90_000 });
    expect(await seen()).toBe('visible');
    await cover(false);
    // the operator reads it at the desk
    await until(async () => /^LZ Scopes: 101 Thru 104 angeglichen an das Frontlicht: duv/.test(desk.history.at(-1) ?? ''), 15_000, 'Ergebnis am Pult');
    if (process.env.LM_SHOT2) await dlg.screenshot({ path: process.env.LM_SHOT2 });
    // not what the app says, but what the lamp shines
    expect(deltaOf(lamp.light(), simKey()).duv).toBeLessThanOrEqual(0.004);
    expect(desk.touched(lamps)).toEqual(lamps);
    expect(desk.touched(front)).toEqual([]);
    expect(desk.errors).toEqual([]);

    // stop from the desk: the lamp keeps the best try
    fromDesk('/lz/match', '101 Thru 104');
    await until(async () => desk.programmer.get(101)?.ColorRGB_R === 0, 15_000, 'Lampe aus');
    fromDesk('/lz/stop');
    await expect(status).toHaveText(/Angehalten/);
    expect(desk.programmer.get(101)!.ColorRGB_G).toBeGreaterThan(0);

    // protected fixtures: refused by the bridge, nothing reaches the desk (every command goes out twice)
    await until(async () => /^LZ Scopes: Angehalten/.test(desk.history.at(-1) ?? ''), 15_000, 'Stopp am Pult');
    await page.waitForTimeout(500);
    const n = lines;
    await dlg.getByLabel(/Leuchtennummern/).fill('5');
    await dlg.getByRole('button', { name: 'Color Match' }).click();
    await expect(status).toHaveText(/Diese Leuchten sind geschützt/);
    expect(lines).toBe(n);

    // the values go out of the programmer again
    await dlg.getByRole('button', { name: 'Farbe loslassen: 101 Thru 104' }).click();
    await until(async () => desk.touched([...lamps, ...front]).length === 0, 15_000, 'Programmer leer');
    await page.keyboard.press('Escape');
    await expect(dlg).toHaveCount(0);
    await expect.poll(rests).toBe(true);

    // dialog closed, another window in front: the button on the desk is enough
    await cover(true);
    fromDesk('/lz/match', '101 Thru 104');
    await expect(status).toHaveText(/angeglichen an das Frontlicht: Δu′v′/, { timeout: 90_000 });
    expect(deltaOf(lamp.light(), simKey()).duv).toBeLessThanOrEqual(0.004);

    // the app quits while the lamps are off for a moment: they come back
    fromDesk('/lz/match', '101 Thru 104');
    await until(async () => desk.programmer.get(101)?.ColorRGB_R === 0, 15_000, 'Lampe aus');
    await a.close();
    await until(async () => (desk.programmer.get(101)?.ColorRGB_G ?? 0) > 0, 10_000, 'Lampe wieder an');
    expect(desk.touched(front)).toEqual([]);
  } finally { clearInterval(film); ma.close(); }
});
