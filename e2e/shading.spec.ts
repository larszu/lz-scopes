import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { type App, WAVE_MAX, WAVE_MIN, expectOk, launchApp, menuClick, until, waveLevels } from './app';

// Touch Shading (#54) against the simulator: grab the red trace of the parade in the highlights,
// pull it up, and the red channel – only the red channel – rises in the scope. The stop button
// puts it back.

let a: App;
test.beforeAll(async () => { a = await launchApp(); });
test.afterAll(async () => { await a?.close(); });

/** Column of grey step `i` (0…10) of the simulator's top half, in the parade section `sec` (0 = R). */
const col = (sec: number, i: number) => (sec + (i + 0.5) / 11) / 3;

test('Parade: Rot in den Lichtern hochziehen → nur Rot steigt, Ausgangswerte stellen zurück', async () => {
  const { page } = a;
  expectOk(await a.control({ cmd: 'layout.preset', preset: 1 }));
  await menuClick(a, 'shading');
  await page.selectOption('[data-shading-target]', 'sim');
  expectOk(await a.control({ cmd: 'panel.scope', panel: 1, scope: 'parade' }));
  await page.check('[data-shading-active]');

  // grey step 8 = 80 % in R, G and B
  const at = [col(0, 8), col(1, 8)];
  await until(async () => {
    const l = await waveLevels(page, 'parade', at);
    return l.every((v) => Math.abs(v - 0.8) < 0.02) ? l : false;
  }, 60_000, 'Simulator in der Parade');

  const b = await page.evaluate(() => {
    const el = [...document.querySelectorAll<HTMLElement>('.panel')].find((p) =>
      p.getBoundingClientRect().width > 4 && p.dataset.scope === 'parade')!;
    const q = el.querySelector('.body')!.getBoundingClientRect();
    return { x: q.left, y: q.top, width: q.width, height: q.height };
  });
  const r = { x: 44, y: 8, w: b.width - 52, h: b.height - 16 };
  const yOf = (level: number) => b.y + r.y + r.h - ((level - WAVE_MIN) / (WAVE_MAX - WAVE_MIN)) * r.h;
  const x = b.x + r.x + col(0, 8) * r.w;
  await page.mouse.move(x, yOf(0.8));
  await page.mouse.down();
  for (let i = 1; i <= 40; i++) await page.mouse.move(x, yOf(0.8 + (0.12 * i) / 40));
  await page.mouse.up();

  await expect(page.locator('[data-field="whiteR"]')).not.toHaveText(/\(\+0\)/);
  const after = await until(async () => {
    const [red, green] = await waveLevels(page, 'parade', at);
    return red > 0.84 && Math.abs(green - 0.8) < 0.02 ? [red, green] : false;
  }, 60_000, 'Rot gestiegen, Grün unverändert');
  console.log('R/G nach dem Ziehen', after);

  await page.click('[data-shading-stop]');
  await until(async () => {
    const [red] = await waveLevels(page, 'parade', at);
    return Math.abs(red - 0.8) < 0.02;
  }, 60_000, 'Rot zurück auf 80 %');
  await expect(page.locator('[data-shading-active]')).not.toBeChecked();
});

test('Vectorscope: drehen = Hue, radial = Sättigung (Simulator)', async () => {
  const { page } = a;
  expectOk(await a.control({ cmd: 'panel.scope', panel: 1, scope: 'vector' }));
  await page.check('[data-shading-active]');
  const b = await page.evaluate(() => {
    const el = [...document.querySelectorAll<HTMLElement>('.panel')].find((p) =>
      p.getBoundingClientRect().width > 4 && p.dataset.scope === 'vector')!;
    const q = el.querySelector('.body')!.getBoundingClientRect();
    return { x: q.left, y: q.top, width: q.width, height: q.height };
  });
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2, R = Math.min(b.width, b.height) * 0.3;
  // a quarter turn counter-clockwise at constant radius
  await page.mouse.move(cx + R, cy);
  await page.mouse.down();
  for (let i = 1; i <= 30; i++) { const t = (i / 30) * (Math.PI / 2); await page.mouse.move(cx + R * Math.cos(t), cy - R * Math.sin(t)); }
  if (process.env.LZS_E2E_SHOTS) await page.screenshot({ path: `${process.env.LZS_E2E_SHOTS}/shading-vector.png` });
  await page.mouse.up();
  const hue = Number((await page.locator('[data-field="hue"]').textContent())!.match(/Hue (-?\d+)/)![1]);
  expect(hue).toBeGreaterThan(20); // limited per movement and by the session span (±45°)
  expect(hue).toBeLessThanOrEqual(45);
  await expect(page.locator('[data-field="saturation"]')).toHaveText(/128 \(\+0\)/);

  // radial outwards: saturation up
  await page.mouse.move(cx, cy - R * 0.5);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) await page.mouse.move(cx, cy - R * (0.5 + (0.25 * i) / 20));
  await page.mouse.up();
  await expect(page.locator('[data-field="saturation"]')).not.toHaveText(/128 \(\+0\)/);

  await page.click('[data-shading-stop]');
  await expect(page.locator('[data-field="hue"]')).toHaveText(/Hue 0° \(\+0\)/);
  await expect(page.locator('[data-field="saturation"]')).toHaveText(/128 \(\+0\)/);
});

test('Angleichen an die Referenz: ohne Referenzkamera eine Erklärung statt eines Schritts', async () => {
  const { page } = a;
  if (!(await page.locator('.shading-bar').isVisible())) await menuClick(a, 'shading');
  await page.selectOption('[data-shading-target]', 'sim');
  await page.click('[data-shading-loop]');
  await expect(page.locator('[data-shading-msg]')).toContainText('Referenzkamera');
  await expect(page.locator('[data-field="blackR"]')).toHaveText(/\(\+0\)/);
});

/**
 * The built-in camera bridge is bundled from larszu/lz-camera-bridge, which is private: without
 * the source (CAMERA_BRIDGE_TOKEN in the CI, #190) the app runs without it and says so – then
 * there is nothing here to test.
 */
const bridgeBundle = fileURLToPath(new URL('../electron/camera-bridge.cjs', import.meta.url));

test('Kamera-Bridge eingebaut: startet mit Touch Shading, Kamera anlegen, als Ziel wählen', async () => {
  test.skip(!existsSync(bridgeBundle), 'ohne eingebaute Kamera-Bridge gebaut (electron/camera-bridge.cjs fehlt)');
  const { page } = a;
  await menuClick(a, 'shading');
  if (!(await page.locator('.shading-bar').isVisible())) await menuClick(a, 'shading');
  await page.selectOption('[data-shading-target]', '');
  const setup = page.locator('[data-shading-setup]');
  await expect(setup).toBeVisible();
  // A test-specific listener keeps the production camera bridge out of the test.
  await expect(setup).toContainText(/Kamera-Bridge .* läuft auf Port \d+/, { timeout: 20_000 });
  const status = await page.evaluate(() => (window as unknown as { lzsDesktop: { cameraBridge: { status(): Promise<{ state: string }> } } }).lzsDesktop.cameraBridge.status());
  expect(status.state).toBe('running');
  await page.screenshot({ path: test.info().outputPath('setup.png') });

  // camera dialog: a demo camera (no hardware) and a VISCA head that is not there
  await page.locator('[data-shading-setup] [data-shading-cameras]').click();
  const dlg = page.locator('dialog#cameras');
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('[data-cam-editor]')).toBeVisible();
  const grip = (await dlg.locator('.modal-head').boundingBox())!;
  const from = (await dlg.boundingBox())!;
  await page.mouse.move(grip.x + 45, grip.y + 20);
  await page.mouse.down();
  await page.mouse.move(100, 55, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await dlg.boundingBox())!.x).toBeCloseTo(55 - (grip.x - from.x), 0);
  await dlg.locator('[data-cam-mode]').selectOption('demo');
  await dlg.getByPlaceholder('z. B. Bühne links').fill('Demo E2E');
  await dlg.locator('[data-cam-save]').click();
  await expect(dlg.locator('.cam-row', { hasText: 'Demo E2E' })).toBeVisible({ timeout: 15_000 });
  await expect(dlg.locator('.cam-row', { hasText: 'Demo E2E' }).locator('.dot[data-status="live"]')).toBeVisible({ timeout: 15_000 });
  await dlg.locator('[data-cam-add]').click();
  await dlg.locator('[data-cam-mode]').selectOption('visca');
  await dlg.locator('[data-cam-save]').click();
  await expect(dlg.locator('.cam-err')).toContainText('IP-Adresse');
  await page.screenshot({ path: test.info().outputPath('cameras.png') });
  await dlg.locator('button', { hasText: 'Abbrechen' }).click();

  // straight to shading: the demo camera becomes the target, the setup steps give way
  await dlg.locator('.cam-row', { hasText: 'Demo E2E' }).locator('button', { hasText: 'Diese shaden' }).click();
  await expect(dlg).toHaveCount(0);
  await expect(page.locator('[data-shading-target] option:checked')).toContainText('Demo E2E');
  await expect(setup).toHaveCount(0);
  await expect(page.locator('.shading-bar [data-shading-cameras]')).toBeVisible();
});

test('Bridge wählen statt Adresse tippen: Steuerweg NMOS (IS-12) zeigt dieselbe Kamera (#224)', async () => {
  test.skip(!existsSync(bridgeBundle), 'ohne eingebaute Kamera-Bridge gebaut (electron/camera-bridge.cjs fehlt)');
  const { page } = a;
  if (!(await page.locator('.shading-bar').isVisible())) await menuClick(a, 'shading');
  const more = page.locator('.shading-more');
  if (await more.count()) await more.locator('summary').first().click();
  const bridge = page.locator('[data-shading-bridge]').first();
  await expect(bridge).toBeVisible();
  await expect(bridge.locator('option').first()).toContainText('Dieser Rechner');
  await expect(page.locator('[data-shading-connect]').first()).toHaveText('Trennen');
  // the built-in bridge reports its NMOS node; then NMOS can be chosen without a port
  const route = page.locator('[data-shading-route]').first();
  await expect(route.locator('option[value="nmos"]')).toHaveText('NMOS (IS-12)', { timeout: 15_000 });
  await route.selectOption('nmos');
  await expect(page.locator('[data-shading-target] option', { hasText: 'Demo E2E' })).toHaveCount(1, { timeout: 15_000 });
  await expect(page.locator('[data-shading-target] option', { hasText: 'is12' })).not.toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('nmos.png') });
  await route.selectOption('bridge');
  await expect(page.locator('[data-shading-target] option', { hasText: 'Demo E2E' })).toHaveCount(1, { timeout: 15_000 });
});
