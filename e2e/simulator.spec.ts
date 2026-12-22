import { expect, test, type Page } from '@playwright/test';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, freePort, until } from './app';

// Shading simulator (simulator.html, src/simulator): played in headless Chromium, no Electron – the
// bridge serves the built dist. That the exercises can be solved at all is proven in
// test/simulator.test.ts; here the knobs, the buttons, the saved progress and the phone layout, on the
// flat page (?view=2d) and in the 3D control room (?view=3d&probe: window.simWorld for the tests).

const SHOTS = join(ROOT, 'test-results', 'simulator');
let bridge: ChildProcess, base = '', config = '';
test.beforeAll(async () => {
  mkdirSync(SHOTS, { recursive: true });
  config = mkdtempSync(join(tmpdir(), 'lzs-sim-'));
  const port = await freePort();
  bridge = spawn(process.execPath, [join(ROOT, 'server', 'index.mjs'), '--port', String(port), '--config-dir', config], { cwd: ROOT, stdio: 'ignore' });
  base = `http://127.0.0.1:${port}/`;
  await until(async () => { try { return (await fetch(base)).ok; } catch { return false; } }, 30_000, 'Bridge liefert dist aus');
});
test.afterAll(() => { bridge?.kill(); rmSync(config, { recursive: true, force: true }); });

const verdict = (page: Page) => page.locator('.verdict > b');
const act = (page: Page, name: string) => page.locator(`[data-act="${name}"]`).click();

test('Aufgabe 1 mit der Tastatur lösen, Fortschritt bleibt', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'de-DE' });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}simulator.html?view=2d`);
  await expect(page.locator('h1')).toHaveText('Shading-Simulator');
  await expect(page.locator('.task h2')).toHaveText('Belichtung');
  await act(page, 'check');
  await expect(verdict(page)).toHaveText('0 von 1 im Ziel');
  // I picks the iris, Page Up turns it by 10: 108 → 158
  await page.keyboard.press('i');
  for (let i = 0; i < 5; i++) await page.keyboard.press('PageUp');
  await expect(page.locator('.kn-fader')).toHaveAttribute('aria-valuenow', '158');
  await expect(page.locator('.verdict')).toHaveCount(0); // the old result is gone
  await act(page, 'check');
  await expect(verdict(page)).toHaveText('Geschafft!');
  await expect(page.locator('.levels [data-level="iris"] .stars i.on')).toHaveCount(3);
  await page.screenshot({ path: join(SHOTS, 'desktop.png') });
  await act(page, 'next');
  await expect(page.locator('.task h2')).toHaveText('Schwarzabgleich');
  // back later: stars are kept, the first open exercise comes up
  await page.goto('about:blank');
  await page.goto(`${base}simulator.html?view=2d`);
  await expect(page.locator('.task h2')).toHaveText('Schwarzabgleich');
  await expect(page.locator('.levels [data-level="iris"] .stars i.on')).toHaveCount(3);
  // English
  await page.locator('.top .seg button', { hasText: 'EN' }).click();
  await expect(page.locator('.task h2')).toHaveText('Black balance');
  expect(errors).toEqual([]);
  await ctx.close();
});

test('Auflösen bringt jede ruhende Aufgabe ins Ziel, ohne Sterne', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE' });
  const page = await ctx.newPage();
  await page.goto(`${base}simulator.html?view=2d`);
  for (const id of ['iris', 'black', 'white', 'knee', 'match', 'skin', 'full']) {
    await page.locator(`.levels [data-level="${id}"]`).click();
    await act(page, 'solve');
    await expect(verdict(page), id).toHaveText('Geschafft!');
    expect(await page.locator('.sol [data-sol]').count(), id).toBeGreaterThan(0);
  }
  await expect(page.locator('.levels .stars i.on')).toHaveCount(0);
  await ctx.close();
});

test('Handy: Regler ziehen, Bild und Messgerät bleiben im Blick', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'de-DE' });
  const page = await ctx.newPage();
  await page.goto(`${base}simulator.html?view=2d#match`);
  const knob = page.locator('[data-ctl="whiteR"] .kn-dial');
  // Without the scroll margin the knob would come to rest behind the sticky picture
  await page.locator('[data-ctl="whiteR"]').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.locator('[data-ctl="whiteR"] .kn-btn').last().click();
  await expect(knob).toHaveAttribute('aria-valuenow', '129');
  const r = (await knob.boundingBox())!;
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  await page.mouse.down(); await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2 - 40, { steps: 4 }); await page.mouse.up();
  await expect(knob).toHaveAttribute('aria-valuenow', '149');
  for (const sel of ['.picbox', '.scope', '[data-act="check"]']) await expect(page.locator(sel), sel).toBeInViewport({ ratio: 0.95 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: join(SHOTS, 'phone.png') });
  await ctx.close();
});

test('Auf Sendung: die Zeit läuft weiter, während man dreht', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE' });
  const page = await ctx.newPage();
  await page.goto(`${base}simulator.html?view=2d#live`);
  await act(page, 'start');
  await page.keyboard.press('i');
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('.kn-fader')).toHaveAttribute('aria-valuenow', '161');
  await expect(page.locator('.ltime')).toHaveText('noch 42 s');
  await act(page, 'stop');
  await expect(page.locator('.livebar')).toBeHidden();
  await ctx.close();
});

test('Verfolger: das Messfeld geht mit der Person, die Vorführung hält das Gesicht im Ziel', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE' });
  const page = await ctx.newPage();
  await page.goto(`${base}simulator.html?view=2d#follow`);
  const mark = page.locator('.marks i'), left = () => mark.evaluate((el) => parseFloat((el as HTMLElement).style.left));
  await act(page, 'start');
  // one stop too dark at the start: not good, whatever the time does
  await expect(page.locator('.ltime')).toHaveText('noch 43 s');
  await expect(page.locator('.lstate')).toHaveText('Helligkeit!');
  await act(page, 'stop');
  await act(page, 'solve');
  const at = await left();
  await expect(page.locator('.ltime')).toHaveText('noch 40 s', { timeout: 30_000 });
  await expect(page.locator('.lstate')).toHaveText('Passt');
  expect(Math.abs((await left()) - at)).toBeGreaterThan(3);
  expect(Number.parseInt((await page.locator('.livebar').innerText()).match(/(\d+) %/)![1])).toBeGreaterThan(90);
  await page.screenshot({ path: join(SHOTS, 'stage.png') });
  await ctx.close();
});

test('Showfile: MVR und Kameraliste laden, Lampen und Namen wirken, zurück zur eingebauten Bühne', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'de-DE' });
  const page = await ctx.newPage();
  const errors: string[] = [], sent: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => { if (r.method() !== 'GET') sent.push(r.url()); });
  await page.goto(`${base}simulator.html?view=2d#follow`);
  const panel = page.locator('.showfile'), file = page.locator('input[data-show="file"]');
  const picture = () => page.evaluate(() => { const c = document.querySelector<HTMLCanvasElement>('.picbox canvas')!, d = c.getContext('2d')!.getImageData(280, 60, 80, 200).data; let s = 0; for (let i = 0; i < d.length; i++) s += d[i]; return s; });
  await expect(panel).toBeVisible();
  await expect.poll(picture).toBeGreaterThan(80 * 200 * 255 * 1.05);
  const before = await picture();
  // the show files of the programs themselves: only a hint how to export
  await file.setInputFiles({ name: 'tour.c2p', mimeType: '', buffer: Buffer.from('x') });
  await expect(panel.locator('.shownote')).toContainText('My Virtual Rig');
  await file.setInputFiles({ name: 'kaputt.mvr', mimeType: '', buffer: Buffer.from('PK') });
  await expect(panel.locator('.shownote')).toContainText('beschädigt');
  await expect(panel.locator('[data-act="show-reset"]')).toHaveCount(0);

  await file.setInputFiles(join(ROOT, 'test', 'fixtures', 'light-planner.mvr'));
  await expect(panel.locator('[data-show="rig"]')).toContainText('12 Lampen gelesen');
  await expect(panel).toContainText('10 leuchten auf die Person'); await expect(panel).toContainText('S1 Verfolger 1200');
  await expect(panel.locator('.shownote')).toHaveCount(0);
  await expect(panel.locator('circle')).toHaveCount(12);
  await expect.poll(picture).not.toBe(before);

  // dropping works on every exercise and leads to the stage
  await page.locator('.levels [data-level="iris"]').click();
  const list = JSON.stringify({ kind: 'camera-list', formatVersion: 3, cameras: [{ id: '1', label: 'Totale' }, { id: '2', label: 'Schulter' }, { id: '3', label: 'Kran' }] });
  const data = await page.evaluateHandle((s) => { const d = new DataTransfer(); d.items.add(new File([s], 'kameras.json')); return d; }, list);
  await page.locator('main').dispatchEvent('dragover', { dataTransfer: data });
  await expect(page.locator('.drophere')).toBeVisible();
  await page.locator('main').dispatchEvent('drop', { dataTransfer: data });
  await expect(page.locator('.drophere')).toBeHidden();
  await expect(page.locator('.task h2')).toHaveText('Verfolger');
  await expect(panel).toContainText('12 Lampen gelesen');
  await expect(page.locator('.tag2 b')).toHaveText('Kamera 2 · Schulter');
  await panel.locator('select[data-pick="2"]').selectOption('2');
  await expect(page.locator('.tag2 b')).toHaveText('Kamera 2 · Kran');
  await page.screenshot({ path: join(SHOTS, 'showfile.png') });

  // the run counts under this light: the demonstration keeps the face on target
  await act(page, 'solve');
  await expect(page.locator('.ltime')).toHaveText('noch 41 s', { timeout: 30_000 });
  await expect(page.locator('.lstate')).toHaveText('Passt');
  await act(page, 'stop');

  await act(page, 'show-reset');
  await expect(panel.locator('[data-show="rig"]')).toHaveCount(0);
  await expect(page.locator('.tag2 b')).toHaveText('Kamera 2');
  await expect.poll(picture).toBe(before);
  expect(errors).toEqual([]); expect(sent).toEqual([]);
  await ctx.close();
});

/** Opens the 3D room, closes the mission briefing and waits until the camera stands still. */
async function enterRoom(page: Page, hash: string) {
  await page.goto(`${base}simulator.html?view=3d&probe${hash}`);
  await expect(page.locator('.roomload')).toBeHidden();
  await page.locator('[data-act="go"]').click();
  await expect(page.locator('.screen-brief')).toBeHidden();
  await still(page);
}
/**
 * The pause menu (Esc) holds everything the game does not show while playing. While walking the first
 * Esc gives the mouse back, so it may take two.
 */
async function pause(page: Page) {
  const menu = page.locator('.screen-pause');
  await page.keyboard.press('Escape');
  if (!await menu.isVisible()) await page.keyboard.press('Escape');
  await expect(menu).toBeVisible();
}
async function resume(page: Page) {
  await page.locator('[data-act="resume"]').click();
  await expect(page.locator('.screen-pause')).toBeHidden();
}
/** Walks to a station over the pause menu and waits until the camera is there. */
async function goTo(page: Page, name: string) {
  await pause(page);
  await page.locator('.places button', { hasText: name }).click();
  await resume(page);
  // the flight to the place starts a frame later; only when it is over does the projection hold
  await page.waitForTimeout(500);
  await still(page);
}
type Probe = { simWorld: { moving: boolean; place: string; locate(c: string): { x: number; y: number }; screens: Map<string, HTMLCanvasElement> } };
/** The loading note can be hidden before the room exists: wait for the room itself. */
const still = (page: Page) => page.waitForFunction(() => (window as unknown as Partial<Probe>).simWorld?.moving === false);
const place = (page: Page) => page.evaluate(() => (window as unknown as Probe).simWorld.place);
/** Where a key of the mixer or the router panel is on the screen, in page pixels. */
async function keySpot(page: Page, panel: 'mixer' | 'router' | 'laptop', kx: number, ky: number) {
  return page.evaluate(([name, ux, uy]) => {
    const w = (window as unknown as { simWorld: PanelProbe }).simWorld;
    let mesh: PanelMesh | null = null;
    w.scene.traverse((o: PanelMesh) => { if (o.userData?.screen === name) mesh = o; });
    const g = (mesh as unknown as PanelMesh).geometry, pos = g.attributes.position, uv = g.attributes.uv;
    const at = (u: number, v: number) => {
      for (let i = 0; i < uv.count; i++) if (Math.abs(uv.getX(i) - u) < 0.01 && Math.abs(uv.getY(i) - v) < 0.01) return [pos.getX(i), pos.getY(i), pos.getZ(i)];
      throw new Error('corner missing');
    };
    const tl = at(0, 1), tr = at(1, 1), bl = at(0, 0), f = (i: number) => tl[i] + (tr[i] - tl[i]) * (ux as number) + (bl[i] - tl[i]) * (uy as number);
    const q = (mesh as unknown as PanelMesh).position.clone().set(f(0), f(1), f(2));
    q.project(w.camera);
    const c = w.canvas.getBoundingClientRect();
    return { x: c.left + (q.x * 0.5 + 0.5) * c.width, y: c.top + (-q.y * 0.5 + 0.5) * c.height };
  }, [panel, kx, ky] as const);
}
interface PanelMesh {
  userData?: { screen?: string };
  geometry: { attributes: { position: Numbers; uv: Numbers } };
  position: { clone(): { set(x: number, y: number, z: number): Vec } };
}
interface Numbers { count: number; getX(i: number): number; getY(i: number): number; getZ(i: number): number }
interface Vec { project(cam: unknown): void; x: number; y: number }
interface PanelProbe { scene: { traverse(f: (o: PanelMesh) => void): void }; camera: unknown; canvas: HTMLCanvasElement }

/** Drags a control of the 3D panel by some pixels. */
async function drag(page: Page, control: string, dx: number, dy: number) {
  const at = await page.evaluate((c) => (window as unknown as Probe).simWorld.locate(c), control);
  const box = (await page.locator('canvas.world').boundingBox())!, x = box.x + at.x, y = box.y + at.y;
  await page.mouse.move(x, y); await page.mouse.down();
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 3 }); await page.mouse.move(x + dx, y + dy, { steps: 3 });
  await page.mouse.up();
}

test('Bildregie in 3D: am Blendenhebel ziehen löst Aufgabe 1, die Monitore zeigen es', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'de-DE' });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await enterRoom(page, '#iris');
  const iris = page.locator('[data-ctl="iris"] .kn-fader');
  const level = () => page.evaluate(() => {
    const c = (window as unknown as Probe).simWorld.screens.get('monitor')!, d = c.getContext('2d')!.getImageData(600, 300, 60, 60).data;
    let s = 0; for (let i = 1; i < d.length; i += 4) s += d[i];
    return s / (d.length / 4);
  });
  await expect(iris).toHaveAttribute('aria-valuenow', '108');
  const dark = await level();
  await drag(page, 'iris', 0, -60);
  const v = Number(await iris.getAttribute('aria-valuenow'));
  expect(v).toBeGreaterThan(130);
  await expect.poll(level).toBeGreaterThan(dark * 1.2);
  // the last steps with the keyboard, as at the real panel with a light hand
  await page.keyboard.press('i');
  for (let i = v; i !== 158; i += Math.sign(158 - i)) await page.keyboard.press(v < 158 ? 'ArrowUp' : 'ArrowDown');
  // the knob strip has the focus; a click into the room gives it back to the game, Enter reports ready
  await page.locator('canvas.world').click({ position: { x: 6, y: 6 } });
  await page.keyboard.press('Enter');
  await expect(verdict(page)).toHaveText('Geschafft!');
  await page.screenshot({ path: join(SHOTS, 'room.png') });
  expect(errors).toEqual([]);
  await ctx.close();
});

test('Bildregie in 3D: Standorte, seitlich am Hebel ist Schwarz, zurück zur einfachen Ansicht', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'de-DE' });
  const page = await ctx.newPage();
  await enterRoom(page, '#match');
  await page.keyboard.press('7'); await still(page);
  expect(await place(page)).toBe('panel');
  await pause(page);
  await expect(page.locator('.places button[aria-pressed="true"]').first()).toHaveText('Bedienfeld');
  await resume(page);
  await drag(page, 'masterBlack', 40, 0);
  const black = page.locator('[data-ctl="masterBlack"] .kn-dial'), whiteR = page.locator('[data-ctl="whiteR"] .kn-dial');
  expect(Number(await black.getAttribute('aria-valuenow'))).toBeGreaterThan(Number(await page.locator('[data-ctl="blackR"] .kn-dial').getAttribute('aria-valuenow')) + 10);
  const before = Number(await whiteR.getAttribute('aria-valuenow'));
  await drag(page, 'whiteR', 0, -30);
  expect(Number(await whiteR.getAttribute('aria-valuenow'))).toBe(before + 15);
  // knobs this exercise does not need stay where they are
  await drag(page, 'saturation', 0, -30);
  await expect(page.locator('[data-ctl="saturation"]')).toHaveCount(0);
  const value = await whiteR.getAttribute('aria-valuenow');
  await pause(page);
  await page.locator('.pfoot .seg button', { hasText: '2D' }).click();
  await expect(page.locator('.picbox')).toBeVisible();
  await expect(whiteR).toHaveAttribute('aria-valuenow', value!);
  await ctx.close();
});

test('Laufen wie im Spiel: gehen, Regler anvisieren und drehen, auch mit dem Gamepad', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 760 }, locale: 'de-DE' });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    const w = window as unknown as { pad: Gamepad | null };
    w.pad = null; navigator.getGamepads = () => [w.pad, null, null, null];
  });
  await enterRoom(page, '#match');
  type Walk = { simWorld: { goal: { p: { x: number; z: number }; yaw: number }; stance: { x: number; z: number; eye: string; seated: boolean; crouch: number }; avatar: { group: { visible: boolean } } | null } };
  const at = () => page.evaluate(() => { const g = (window as unknown as Walk).simWorld.goal; return { x: g.p.x, z: g.p.z, yaw: g.yaw }; });
  const stance = () => page.evaluate(() => (window as unknown as Walk).simWorld.stance);
  const value = async (c: string) => Number(await page.locator(`[data-ctl="${c}"] [role="slider"]`).getAttribute('aria-valuenow'));
  // S is a step back here, not the saturation; W forward, not the waveform
  const from = await at();
  await page.keyboard.press('f');
  await expect(page.locator('.cross')).toBeVisible();
  await page.keyboard.down('s'); await expect.poll(async () => (await at()).z).toBeGreaterThan(from.z + 40); await page.keyboard.up('s');
  await pause(page);
  await expect(page.locator('.bar2 button[aria-pressed="true"]', { hasText: 'RGB-Parade' })).toBeVisible();
  await resume(page);
  // standing up: no longer on the chair, and V shows the operator from behind
  expect((await stance()).seated).toBe(false);
  await page.keyboard.press('v');
  const third = await stance();
  expect(third.eye).toBe('third');
  // in the middle of the room the figure is far enough from the camera to be drawn
  await page.evaluate(() => { const w = (window as unknown as { simWorld: { body: { x: number; z: number }; wake(): void } }).simWorld; w.body.x = -4; w.body.z = 150; w.wake(); });
  await expect.poll(async () => page.evaluate(() => (window as unknown as Walk).simWorld.avatar?.group.visible)).toBe(true);
  await page.keyboard.down('c'); await expect.poll(async () => (await stance()).crouch).toBe(1); await page.keyboard.up('c');
  await expect.poll(async () => (await stance()).crouch).toBe(0);
  await page.screenshot({ path: join(SHOTS, 'third-person.png') });
  await page.keyboard.press('v');
  await expect.poll(async () => (await stance()).eye).toBe('first');
  await page.keyboard.press('q'); await still(page);
  expect(await place(page)).toBe('seat');
  await page.keyboard.press('f');
  await expect(page.locator('.cross')).toBeHidden();
  // the gamepad takes over with the first button: next control, trigger turns it, start checks
  const pad = (buttons: Record<number, number>, axes = [0, 0, 0, 0]) => page.evaluate(([b, a]) => {
    const on = b as Record<number, number>;
    (window as unknown as { pad: unknown }).pad = { connected: true, mapping: 'standard', axes: a, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: (on[i] ?? 0) > 0.1, value: on[i] ?? 0 })) };
    window.dispatchEvent(new Event('gamepadconnected'));
  }, [buttons, axes] as const);
  const iris = await value('iris');
  await pad({ 5: 1 }); await expect(page.locator('.cross.held')).toBeVisible();
  await pad({ 7: 1 }); await expect.poll(() => value('iris')).toBeGreaterThan(iris + 10);
  await pad({}, [0, 0, 1, 0]); const yaw = (await at()).yaw; await expect.poll(async () => (await at()).yaw).toBeLessThan(yaw - 0.2);
  await pad({ 9: 1 }); await expect(verdict(page)).toBeVisible();
  // A presses the main button of the open screen, the room gets nothing of it
  await pad({}); await pad({ 0: 1 });
  await expect(page.locator('.screen-after')).toBeHidden();
  await pad({ 1: 1 }); await expect(page.locator('.cross.held')).toHaveCount(0);
  await ctx.close();
});

test('Bildmischer und Kreuzschiene: Tasten drücken, Tally folgt, Messgeräte hängen am Programm', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: 'de-DE' });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await enterRoom(page, '#match');
  type Vision = { simVision: () => { mixer: { pgm: string; pvw: string; trans: string }; router: { scope: string }; view: string } };
  const seen = () => page.evaluate(() => (window as unknown as Vision).simVision());
  const at = (name: string) => goTo(page, name);
  const press = async (panel: 'mixer' | 'router', kx: number, ky: number) => {
    const s = await keySpot(page, panel, kx, ky);
    await page.mouse.click(s.x, s.y);
  };

  await at('Bildmischer');
  expect(await place(page)).toBe('mixer');
  expect((await seen()).mixer).toMatchObject({ pgm: 'cam1', pvw: 'cam2' });
  // program row, second key: camera 2 goes on air at once
  await press('mixer', 0.3775, 0.1925);
  await expect.poll(async () => (await seen()).mixer.pgm).toBe('cam2');
  expect((await seen()).mixer.pvw).toBe('cam1');
  // preview colour bars, then take: after the dissolve they are on air
  await press('mixer', 0.6125, 0.4225);
  await expect.poll(async () => (await seen()).mixer.pvw).toBe('bars');
  await press('mixer', 0.835, 0.705);
  await expect.poll(async () => (await seen()).mixer.pgm).toBe('bars');
  await page.screenshot({ path: join(SHOTS, 'mixer.png') });

  // the router puts the program bus on the instruments; bars carry no picture, so camera 2 stays
  await at('Kreuzschiene');
  await press('router', 0.604, 0.22);
  await expect.poll(async () => (await seen()).router.scope).toBe('pgm');
  expect((await seen()).view).toBe('cam2');
  // camera 1 on air, and the instruments follow the program
  await at('Bildmischer');
  await press('mixer', 0.1425, 0.1925);
  await expect.poll(async () => (await seen()).view).toBe('cam1');
  await pause(page);
  await expect(page.locator('.bar2 button[aria-pressed="true"]', { hasText: 'Kamera 1' }).first()).toBeVisible();
  await resume(page);
  expect(errors).toEqual([]);
  await ctx.close();
});

test('Laptop im Raum: das echte LZ Scopes läuft darin und lässt sich bedienen', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: 'de-DE' });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await enterRoom(page, '#iris');
  await expect(page.locator('.lapbox')).toBeHidden();
  await goTo(page, 'Laptop');
  // at the laptop a click on its screen opens the lid
  const s = await keySpot(page, 'laptop', 0.5, 0.5);
  await page.mouse.click(s.x, s.y);
  await expect(page.locator('.lapbox')).toBeVisible();
  const app = page.frameLocator('.lapframe');
  // the room keeps drawing beside it, so the app in the frame needs a moment
  await page.waitForFunction(() => document.querySelector<HTMLIFrameElement>('.lapframe')?.contentDocument?.readyState === 'complete', null, { timeout: 60_000 });
  await expect(app.locator('body')).toContainText('Quellen', { timeout: 60_000 });
  await expect(app.getByRole('button', { name: 'Einfrieren' })).toBeVisible();
  await page.screenshot({ path: join(SHOTS, 'laptop.png') });
  await act(page, 'lap-close');
  await expect(page.locator('.lapbox')).toBeHidden();
  expect(errors).toEqual([]);
  await ctx.close();
});

test('Das Spiel auf dem Handy: Raum im Vollbild, Auftrag und Regler darüber', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'de-DE' });
  const page = await ctx.newPage();
  await enterRoom(page, '#match');
  // the room fills the window, the mission lies over it, nothing scrolls away
  for (const sel of ['canvas.world', '.hud-mission']) await expect(page.locator(sel), sel).toBeInViewport({ ratio: 0.9 });
  // without a keyboard everything goes through the three buttons. "Visible" says nothing about what lies
  // on top, a tap does: it fails when the room covers the display
  await page.locator('[data-hud="pause"]').tap();
  await expect(page.locator('.screen-pause')).toBeVisible();
  await page.locator('[data-act="resume"]').tap();
  await expect(page.locator('.hud-panel')).toBeHidden();
  await page.locator('[data-hud="knobs"]').tap();
  const whiteR = page.locator('.hud-panel [data-ctl="whiteR"]'), dial = whiteR.locator('.kn-dial');
  const before = Number(await dial.getAttribute('aria-valuenow'));
  await whiteR.locator('.kn-btn').last().tap();
  await expect(dial).toHaveAttribute('aria-valuenow', String(before + 1));
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: join(SHOTS, 'room-phone.png') });
  await page.locator('[data-hud="ready"]').tap();
  await expect(page.locator('.screen-after')).toBeVisible();
  await ctx.close();
});

test('Pause und Nachbesprechung: die Sendung steht still, nichts springt von selbst auf', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 640 }, locale: 'de-DE' });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const after = page.locator('.screen-after');
  await enterRoom(page, '#match');
  // a try that is not right yet, a question to the director, and back to the panel
  await page.keyboard.press('Enter');
  await expect(after).toBeVisible();
  await act(page, 'hint');
  await expect(after.locator('h2')).toHaveText('Rückfrage');
  await act(page, 'back');
  // turning a knob throws the old result away; that must not bring the screen back over the room
  await page.keyboard.press('r'); await page.keyboard.press('ArrowUp');
  await expect(page.locator('.hud-panel')).toBeVisible();
  await expect(after).toBeHidden();
  // what the debrief offers is in the pause menu as well
  await pause(page);
  await expect(page.locator('.screen-pause [data-act="solve"]')).toBeVisible();
  // to the flat page and back: the room must not stay frozen
  await page.locator('.pfoot .seg button', { hasText: '2D' }).click();
  await page.locator('.top .seg button', { hasText: '3D' }).click();
  expect(await page.evaluate(() => (window as unknown as { simWorld: { held: boolean } }).simWorld.held)).toBe(false);

  // on air: the clock stands still while the game is paused, and the run can be called off there
  await page.evaluate(() => { location.hash = '#live'; });
  await page.locator('[data-act="go"]').click();
  await page.keyboard.press('Enter');
  const clock = page.locator('.hud-air b');
  await expect(clock).toBeVisible();
  await pause(page);
  const stood = await clock.textContent();
  await page.waitForTimeout(3000);
  expect(await clock.textContent()).toBe(stood);
  await resume(page);
  await expect.poll(() => clock.textContent()).not.toBe(stood);
  await pause(page);
  await act(page, 'stop');
  await expect(clock).toBeHidden();
  await expect(page.locator('.screen:visible')).toHaveCount(0);
  expect(errors).toEqual([]);
  await ctx.close();
});

test('Laufen: WASD steht vom Platz auf, verlorene Maus heißt Pause, Menüs bekommen den Zeiger', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 640 }, locale: 'de-DE' });
  const page = await ctx.newPage();
  await enterRoom(page, '#match');
  const locked = () => page.evaluate(() => !!document.pointerLockElement);
  const walking = () => page.evaluate(() => (window as unknown as { simWorld: { walking: boolean } }).simWorld.walking);
  await page.keyboard.press('w');
  await expect.poll(walking).toBe(true);
  await expect.poll(locked).toBe(true);
  // a real browser keeps Esc to itself and only lets go of the mouse
  await page.evaluate(() => document.exitPointerLock());
  await expect(page.locator('.screen-pause')).toBeVisible();
  expect(await walking()).toBe(true);
  // the third person out of the pause menu: the pointer stays with the menu until it closes
  await page.locator('.places button', { hasText: '3. Person' }).click();
  await page.waitForTimeout(300);
  expect(await locked()).toBe(false);
  // another mission closes the menu and opens the briefing in one go: the pointer is needed there
  await page.locator('.levels [data-level="iris"]').click();
  await expect(page.locator('.screen-brief')).toBeVisible();
  await page.waitForTimeout(500);
  expect(await locked()).toBe(false);
  await page.locator('[data-act="go"]').click();
  await expect(page.locator('.screen-brief')).toBeHidden();
  await ctx.close();
});

test('Ohne WebGL kommt die einfache Ansicht, ohne Absturz', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE' });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, id: string, ...a: unknown[]) { return id.startsWith('webgl') ? null : (get as (...x: unknown[]) => unknown).call(this, id, ...a); } as typeof get;
  });
  await page.goto(`${base}simulator.html?view=3d#iris`);
  await expect(page.locator('.picbox')).toBeVisible();
  await expect(page.locator('.top .seg button', { hasText: '3D' })).toHaveCount(0);
  await ctx.close();
});

test('Einzeldatei: die 3D-Bildregie läuft von der Festplatte, ohne eine Anfrage nach draußen', async ({ browser }) => {
  execFileSync(process.execPath, [join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '-c', 'vite.simulator.config.ts'], { cwd: ROOT, stdio: 'ignore' });
  const ctx = await browser.newContext({ viewport: { width: 900, height: 700 }, locale: 'de-DE' });
  const page = await ctx.newPage(), asked: string[] = [];
  page.on('request', (r) => { if (!/^(data|blob):/.test(r.url())) asked.push(r.url()); });
  await page.goto(`${pathToFileURL(join(ROOT, 'dist-simulator', 'shading-simulator.html'))}?view=3d&probe#iris`);
  await page.waitForFunction(() => ((window as unknown as Probe).simWorld?.screens.size ?? 0) > 10);
  await expect(page.locator('.roomload')).toBeHidden();
  await expect(page.locator('canvas.world')).toBeVisible();
  expect(asked).toHaveLength(1);
  await ctx.close();
});
