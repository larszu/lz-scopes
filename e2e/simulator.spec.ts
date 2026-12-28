import { expect, test, type Page } from '@playwright/test';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, freePort, until } from './app';

// Shading simulator (simulator.html, src/simulator): played in headless Chromium, no Electron – the
// bridge serves the built dist. That the exercises can be solved at all is proven in
// test/simulator.test.ts and test/simMissions.test.ts; here the flat page (?view=2d: knobs, buttons, saved
// progress, phone layout) and the game (?view=3d&probe: window.game for the tests).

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

test('Simulator directly accessible from the main Scopes window', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, locale: 'de-DE' });
  const page = await ctx.newPage();
  await page.goto(base);
  const button = page.locator('#simulator-btn');
  await expect(button).toBeVisible();
  const popup = page.waitForEvent('popup');
  await button.click();
  const simulator = await popup;
  await expect(simulator).toHaveURL(/simulator\.html/);
  await simulator.close();
  await page.setViewportSize({ width: 900, height: 700 });
  await expect(button).toBeHidden();
  // The responsive media-query event resets the drawer asynchronously after resize.
  // Wait for that real closed state, then exercise the normal open action.
  await expect(page.locator('#side')).toHaveClass(/\bhidden\b/);
  await page.locator('#toggle-side').click();
  await expect(page.locator('#simulator-side')).toBeVisible();
  await ctx.close();
});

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

test('Bühne lädt noch: der Monitor bleibt schwarz und zeigt nicht das Bild der vorigen Aufgabe', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE' });
  const page = await ctx.newPage();
  let release = () => {};
  const held = new Promise<void>((ok) => { release = ok; });
  await page.route(/stage-.*\.webp/, async (r) => { await held; await r.continue(); });
  // sum of a part of the picture; black is only the alpha
  const picture = () => page.evaluate(() => { const c = document.querySelector<HTMLCanvasElement>('.picbox canvas')!, d = c.getContext('2d')!.getImageData(280, 60, 80, 200).data; let s = 0; for (let i = 0; i < d.length; i++) s += d[i]; return s; });
  const black = 80 * 200 * 255;
  await page.goto(`${base}simulator.html?view=2d#iris`);
  await expect(page.locator('.picbox canvas')).toBeVisible();
  await expect.poll(picture).toBeGreaterThan(black * 1.05);
  await page.locator('.levels [data-level="follow"]').click();
  await expect(page.locator('.task h2')).toHaveText('Verfolger');
  await expect.poll(picture).toBe(black);
  release();
  await expect.poll(picture).toBeGreaterThan(black * 1.05);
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

// ------------------------------------------------------------------ the game
// CI draws it on the processor: few pictures a second, but the same rooms, devices and signals. So the tests wait for
// states, never for a time, and read the state of the game from window.game. Everything is done with mouse and keys.
test.describe.configure({ timeout: 300_000 });

type Station = 'shading' | 'mixer' | 'router' | 'laptop' | 'wall';
interface Game {
  s: { studio: { chart: string; pattern?: string; mounted?: string }; mixer: { pgm: string; pvw: string; pos: number; key: boolean }; router: { out: Record<string, string>; locked: Record<string, boolean> }; hand: string; ccu: Record<string, { dead: boolean; cap: boolean; controls: { iris: number; masterBlack: number; blackR: number; blackB: number } }> };
  cam: { position: { clone(): Point; toArray(): number[] }; quaternion: { toArray(): number[] } };
  laptop: { root: { position: { x:number; y:number; z:number } } };
  regie: { screens: { shading: { position: { clone(): WorldPoint }; localToWorld(p: WorldPoint): WorldPoint } } };
  devices: { keyPosition(key: string, to: Point): Point | null };
  player: { w: { x: number; z: number }; station: Station | null; third: boolean; travelling: boolean; me: { root: { visible: boolean }; headHidden: boolean } };
  hud: { open: string | null; say(who:string,text:string):void };
  begin(id: string): void; sit(id: Station): void; stand(): void; put(x: number, z: number, yaw?: number): void;
}
interface Point { x: number; y: number; project(cam: unknown): Point }
interface WorldPoint extends Point { z: number; set(x: number,y: number,z: number): WorldPoint }
declare global { interface Window { game?: Game } }

/** Opens the game and starts a mission; the briefing is left with its button. */
async function play(page: Page, mission: string, address = `${base}simulator.html?view=3d&probe`) {
  await page.goto(address);
  await page.waitForFunction(() => !!window.game, null, { timeout: 150_000 });
  await page.evaluate((id) => window.game!.begin(id), mission);
  await page.locator('.g3 .btn2.main').click();
  await expect.poll(() => page.evaluate(() => window.game!.hud.open)).toBeNull();
}
/** Waits until the camera stands. */
async function calm(page: Page) {
  // Compare two rendered poses two frames apart in the same animation loop.
  // Polling over the protocol costs several extra frames on software renderers.
  await page.evaluate(() => new Promise<void>((done, reject) => {
    const poses: string[] = [];
    const deadline = performance.now() + 90_000;
    function observe() {
      const c = window.game!.cam;
      const pose = [...c.position.toArray(), ...c.quaternion.toArray()].map(v => v.toFixed(2)).join();
      if (poses.length === 2 && poses.shift() === pose && poses[0] === pose) return done();
      if (performance.now() > deadline) return reject(new Error('Camera pose did not settle'));
      poses.push(pose);
      requestAnimationFrame(observe);
    }
    requestAnimationFrame(observe);
  }));
}
async function sit(page: Page, place: Station) { await page.evaluate((id) => window.game!.sit(id), place); await calm(page); }
/** Points at a key of a device. The head follows the mouse a little, so the aim is taken more than once. */
async function aim(page: Page, key: string): Promise<[number, number]> {
  let at: [number, number] = [0, 0];
  for (let i = 0; i < 3; i++) {
    at = await page.evaluate((id) => {
      const g = window.game!, p = g.devices.keyPosition(id, g.cam.position.clone()); if (!p) throw new Error(`no key ${id}`);
      p.project(g.cam); const c = document.querySelector('canvas.view')!.getBoundingClientRect();
      return [c.left + ((p.x + 1) / 2) * c.width, c.top + ((1 - p.y) / 2) * c.height] as [number, number];
    }, key);
    await page.mouse.move(at[0], at[1]); await calm(page);
  }
  return at;
}
async function press(page: Page, key: string) {
  const [x,y] = await aim(page, key);
  expect(await page.evaluate(([x,y]) => document.elementFromPoint(x,y)?.matches('canvas.view'), [x,y]), key).toBe(true);
  await page.mouse.down(); await page.waitForTimeout(80); await page.mouse.up();
}
async function pull(page: Page, key: string, dy: number) {
  const [x, y] = await aim(page, key); await page.mouse.down();
  for (let i = 1; i <= 6; i++) await page.mouse.move(x, y + (dy * i) / 6);
  await page.mouse.up();
}
const state = <T,>(page: Page, read: (g: Game) => T) => expect.poll(() => page.evaluate(`(${read.toString()})(window.game)`) as Promise<T>);
const small = { viewport: { width: 760, height: 460 }, locale: 'de-DE' };

test('Spiel: der Blendenhebel fährt die Blende, ein Druck darauf legt die Kamera auf Monitor und Scopes', async ({ browser }) => {
  const ctx = await browser.newContext(small), page = await ctx.newPage(), errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await play(page, 'first'); await sit(page, 'shading');
  await press(page, 'rcp/iris:cam3');
  await state(page, (g) => [g.s.router.out.scope, g.s.router.out.monitor]).toEqual(['cam3', 'cam3']);
  await press(page, 'rcp/iris:cam2');
  await state(page, (g) => [g.s.router.out.scope, g.s.router.out.monitor]).toEqual(['cam2', 'cam2']);
  const before = await page.evaluate(() => window.game!.s.ccu.cam2.controls.iris);
  await pull(page, 'rcp/iris:cam2', -40);
  await state(page, (g) => g.s.ccu.cam2.controls.iris).toBeGreaterThan(before);
  await page.screenshot({ path: join(SHOTS, 'game-shading.png') });
  expect(errors).toEqual([]);
  await ctx.close();
});

test('Spiel: Bildmischer schneidet und blendet', async ({ browser }) => {
  const ctx = await browser.newContext(small), page = await ctx.newPage(), errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await play(page, 'mixer'); await sit(page, 'mixer');
  const was = await page.evaluate(() => window.game!.s.mixer.pgm);
  await aim(page, 'mixer/pvw:cam2');
  await expect(page.locator('.ttip')).toHaveClass(/panel-label/);
  await press(page, 'mixer/pvw:cam2');
  await state(page, (g) => g.s.mixer.pvw).toBe('cam2');
  await press(page, 'mixer/fn:cut');
  await state(page, (g) => [g.s.mixer.pgm, g.s.mixer.pvw]).toEqual(['cam2', was]);
  await press(page, 'mixer/pvw:cam3');
  await press(page, 'mixer/fn:auto');
  await state(page, (g) => [g.s.mixer.pgm, g.s.mixer.pvw]).toEqual(['cam3', 'cam2']);
  await page.screenshot({ path: join(SHOTS, 'game-mixer.png') });
  expect(errors).toEqual([]);
  await ctx.close();
});

test('Spiel: rechter Multiviewer zeigt echte PVW/PGM-Bilder, Kamera- und Lyrics-Tally', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'de-DE' }), page = await ctx.newPage(), errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await play(page, 'mixer'); await sit(page, 'mixer');
  // Four physical mixer key presses each require three camera settling passes.
  test.setTimeout(720_000);
  // Read actual composed WebGL wall texture (960×540, top-down), not just the mixer state.
  const colors = () => page.evaluate(async () => {
    const feeds = (window.game! as unknown as { feeds: { read(id: string): Promise<Uint8Array> } }).feeds, d = await feeds.read('multi2');
    const at = (x: number, y: number) => Array.from(d.slice((y * 960 + x) * 4, (y * 960 + x) * 4 + 3));
    // Centre of top borders, then left border of camera 1/2 and lyrics tiles.
    return [at(240, 1), at(720, 1), at(1, 330), at(241, 330), at(1, 465)].map(([r,g,b]) => r > 170 && g < 95 && b < 95 ? 'air' : g > 145 && r < 100 && b < 125 ? 'preview' : 'off');
  });
  await press(page, 'mixer/pgm:cam1'); await press(page, 'mixer/pvw:cam2');
  await expect.poll(colors).toEqual(['preview', 'air', 'air', 'preview', 'off']);
  await press(page, 'mixer/pvw:lyrics');
  await state(page, g => g.s.mixer.pvw).toBe('lyrics');
  await expect.poll(colors).toEqual(['preview', 'air', 'air', 'off', 'preview']);
  await press(page, 'mixer/fn:cut');
  await state(page, g => [g.s.mixer.pgm, g.s.mixer.pvw]).toEqual(['lyrics', 'cam1']);
  await expect.poll(colors).toEqual(['preview', 'air', 'preview', 'off', 'air']);
  // Compare the contained 16:9 Programme picture with the real rendered Lyrics source.
  const same = () => page.evaluate(async () => {
    const f = (window.game! as unknown as { feeds: { read(id: string): Promise<Uint8Array> } }).feeds, wall = await f.read('multi2'), lyric = await f.read('lyrics');
    // top-right tile's source aspect rect = centred 583.11×328 in 640×360 before scaling to 960×540.
    let diff = 0, n = 0, high = 0;
    for (let j = 0; j < 20; j++) for (let i = 0; i < 32; i++) {
      const u = (i + 0.5) / 32, v = (j + 0.5) / 20;
      const x = Math.floor((640 + (640 - 328 * 16 / 9) / 2 + u * 328 * 16 / 9) * 0.75), y = Math.floor(v * 328 * 0.75);
      const a = (y * 960 + x) * 4, b = (Math.floor(v * 540) * 960 + Math.floor(u * 960)) * 4;
      for (let k = 0; k < 3; k++) { diff += Math.abs(wall[a+k] - lyric[b+k]); n++; }
      if (wall[a] > 170 && wall[a+1] > 170 && wall[a+2] > 170) high++;
    }
    return { mae: diff / n, high };
  });
  await expect.poll(async () => (await same()).mae).toBeLessThan(12);
  expect((await same()).high).toBeGreaterThan(5);
  await sit(page, 'wall'); await page.screenshot({ path: join(SHOTS, 'game-multiview-right.png') });
  expect(errors).toEqual([]); await ctx.close();
});

test('Spiel: die Kreuzschiene schaltet erst mit TAKE', async ({ browser }) => {
  const ctx = await browser.newContext(small), page = await ctx.newPage(), errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await play(page, 'router'); await sit(page, 'router');
  const led = await page.evaluate(() => window.game!.s.router.out.led);
  await aim(page, 'router/out:led');
  await expect(page.locator('.ttip')).toHaveClass(/panel-label/);
  await press(page, 'router/out:led'); await press(page, 'router/in:cam4');
  expect(await page.evaluate(() => window.game!.s.router.out.led)).toBe(led);
  await press(page, 'router/take');
  await state(page, (g) => g.s.router.out.led).toBe('cam4');
  await page.screenshot({ path: join(SHOTS, 'game-router.png') });
  expect(errors).toEqual([]);
  await ctx.close();
});

test('Spiel: auf dem Laptop läuft das echte LZ Scopes mit dem geschalteten Signal', async ({ browser }) => {
  const ctx = await browser.newContext({ ...small, viewport: { width: 1000, height: 640 } }), page = await ctx.newPage(), errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await play(page, 'first'); await sit(page, 'laptop');
  await expect.poll(() => page.frames().some((f) => f.url().includes('index.html'))).toBe(true);
  const app = page.frames().find((f) => f.url().includes('index.html'))!;
  await app.waitForFunction(() => document.querySelectorAll('canvas').length > 1, null, { timeout: 120_000 });
  // the frame answers to its own name on the bridge, not to that of the main window
  expect(new URL(app.url()).searchParams.get('window')).toBe('simulator');
  await expect(app.locator('body')).toContainText(/960×540\s*SDI/, { timeout: 60_000 });
  // a press on the iris lever of another camera, and LZ Scopes gets the picture of that one
  await app.evaluate(() => { const w = window as unknown as { got: string }; addEventListener('message', (e) => { if (e.data?.lz === 'frame') w.got = e.data.name; }); });
  const measured = () => app.evaluate(() => (window as unknown as { got?: string }).got);
  await sit(page, 'shading'); await press(page, 'rcp/iris:cam4');
  await expect.poll(measured).toContain('4');
  await sit(page, 'laptop');
  await expect(page.locator('.g3 .ttip.on')).toHaveCount(0);
  await page.screenshot({ path: join(SHOTS, 'game-laptop.png') });
  expect(errors).toEqual([]);
  await ctx.close();
});

test('Spiel: laufen, Ansicht wechseln, Pause hält an, zurück ins Menü', async ({ browser }) => {
  const ctx = await browser.newContext(small), page = await ctx.newPage(), errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await play(page, 'first');
  expect(await page.evaluate(() => [window.game!.player.third, window.game!.player.station])).toEqual([true, null]);
  const spot = () => page.evaluate(() => { const { x, z } = window.game!.player.w; return [x, z] as const; }), from = await spot();
  await page.keyboard.down('s');
  await expect.poll(async () => { const p = await spot(); return Math.hypot(p[0] - from[0], p[1] - from[1]); }).toBeGreaterThan(20);
  await page.keyboard.up('s');
  await page.screenshot({ path: join(SHOTS, 'game-walk.png') });
  await page.keyboard.press('v');
  await state(page, (g) => g.player.third).toBe(false);
  await page.keyboard.press('Escape');
  await state(page, (g) => g.hud.open).toBe('pause');
  const held = await spot();
  await page.keyboard.down('w'); await page.waitForTimeout(700); await page.keyboard.up('w');
  expect(await spot()).toEqual(held);
  expect(errors).toEqual([]);
  await ctx.close();
});

test('Spiel: E im Third-Person-Modus – keine kopflose Figur beim Hinsetzen und Aufstehen', async ({ browser }) => {
  const ctx = await browser.newContext(small), page = await ctx.newPage();
  await play(page, 'first');
  await page.evaluate(() => window.game!.put(0, 245, 0));
  await calm(page);
  await state(page, (g) => [g.player.third, g.player.me.headHidden]).toEqual([true, false]);
  const watch = () => page.evaluate(() => new Promise<{ travelling: boolean; visible: boolean; headHidden: boolean }[]>((resolve) => {
    const frames: { travelling: boolean; visible: boolean; headHidden: boolean }[] = [];
    function sample() {
      const p = window.game!.player;
      frames.push({ travelling: p.travelling, visible: p.me.root.visible, headHidden: p.me.headHidden });
      if (frames.length > 200 || (frames.some((f) => f.travelling) && !p.travelling)) resolve(frames);
      else requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  }));
  const sitting = watch(); await page.keyboard.press('e');
  await state(page, (g) => g.player.station).toBe('shading');
  const sitFrames = await sitting;
  expect(sitFrames.some((f) => f.travelling && f.visible && !f.headHidden)).toBe(true);
  expect(sitFrames.filter((f) => f.travelling && f.visible && f.headHidden)).toEqual([]);
  await state(page, (g) => [g.player.travelling, g.player.me.headHidden]).toEqual([false, true]);
  const standing = watch(); await page.keyboard.press('e');
  await state(page, (g) => g.player.station).toBeNull();
  const standFrames = await standing;
  expect(standFrames.some((f) => f.travelling && f.visible && !f.headHidden)).toBe(true);
  expect(standFrames.filter((f) => f.travelling && f.visible && f.headHidden)).toEqual([]);
  await state(page, (g) => [g.player.third, g.player.travelling, g.player.me.headHidden]).toEqual([true, false, false]);
  await ctx.close();
});

test('Spiel auf dem Handy: Menü und Auftrag passen, Tippen bedient', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 740, height: 360 }, hasTouch: true, isMobile: true, locale: 'de-DE' }), page = await ctx.newPage();
  await page.goto(`${base}simulator.html?view=3d&probe`);
  await page.waitForFunction(() => !!window.game, null, { timeout: 150_000 });
  await page.locator('[data-mission="first"]').tap();
  await page.locator('.g3 .btn2.main').tap();
  await expect.poll(() => page.evaluate(() => window.game!.hud.open)).toBeNull();
  await expect(page.locator('.quest')).toBeVisible();
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(wide).toBeLessThanOrEqual(0);
  await page.screenshot({ path: join(SHOTS, 'game-phone.png') });
  await ctx.close();
});

test('Ohne Grafikchip öffnet sich die einfache Seite, das Spiel auf Wunsch', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE' }), page = await ctx.newPage();
  await page.goto(`${base}simulator.html`);
  const soft = await page.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2'), i = g?.getExtension('WEBGL_debug_renderer_info'); return !!g && !!i && /swiftshader|llvmpipe/i.test(String(g.getParameter(i.UNMASKED_RENDERER_WEBGL))); });
  test.skip(!soft, 'dieser Rechner zeichnet mit einem Grafikchip');
  await expect(page.locator('.picbox')).toBeVisible();
  await act(page, 'to3d');
  await expect(page.locator('[data-mission="first"]')).toBeVisible({ timeout: 150_000 });
  await ctx.close();
});

test('Ohne WebGL kommt die einfache Seite, ohne Absturz', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE' });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, id: string, ...a: unknown[]) { return id.startsWith('webgl') ? null : (get as (...x: unknown[]) => unknown).call(this, id, ...a); } as typeof get;
  });
  await page.goto(`${base}simulator.html?view=3d#iris`);
  await expect(page.locator('.picbox')).toBeVisible();
  await expect(page.locator('[data-act="to3d"]')).toHaveCount(0);
  await ctx.close();
});

test('Einzeldatei: das Spiel läuft von der Festplatte, ohne eine Anfrage nach draußen', async ({ browser }) => {
  test.setTimeout(420_000);
  execFileSync(process.execPath, [join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '-c', 'vite.simulator.config.ts'], { cwd: ROOT, stdio: 'ignore' });
  const ctx = await browser.newContext(small);
  const page = await ctx.newPage(), asked: string[] = [];
  page.on('request', (r) => { if (!/^(data|blob|about):/.test(r.url())) asked.push(r.url()); });
  await play(page, 'first', `${pathToFileURL(join(ROOT, 'dist-simulator', 'shading-simulator.html'))}?view=3d&probe`);
  expect(await page.evaluate(()=>{let n=0;(window.game!.devices as unknown as {root:{traverse(f:(o:{name:string})=>void):void}}).root.traverse(o=>{if(o.name==='historic-rcp-shell') n++;});return n;})).toBe(4);
  await sit(page, 'laptop');
  await expect.poll(async () => { for (const f of page.frames().slice(1)) if (await f.locator('canvas').count().catch(() => 0) > 1) return true; return false; }, { timeout: 120_000 }).toBe(true);
  await page.screenshot({ path: join(SHOTS, 'game-file.png') });
  expect(asked.filter((u) => !u.startsWith('file:'))).toEqual([]);
  await ctx.close();
});

// Real mouse hit testing with transformed DOM, not selectOption()/scripted DOM change.
async function laptopPoint(page: Page, selector: string): Promise<{x:number;y:number}> {
  const app = page.frames().find(f=>f.url().includes('index.html'))!;
  const pt = await app.locator(selector).first().evaluate(el=>{const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}});
  return page.evaluate(({x,y})=>{const frame=document.querySelector<HTMLIFrameElement>('.lap-app')!;const p=new DOMPoint(x,y,0,1).matrixTransform(new DOMMatrix(getComputedStyle(frame).transform));return {x:p.x/p.w,y:p.y/p.w}},pt);
}
test('Laptop: real pointer reaches scope selection', async ({ browser }) => {
  const ctx=await browser.newContext({viewport:{width:1280,height:800},locale:'de-DE'}), page=await ctx.newPage();
  await play(page,'first'); await sit(page,'shading');
  await page.locator('.places button').filter({hasText:'LZ Scopes'}).click();await calm(page);
  const app=page.frames().find(f=>f.url().includes('index.html'))!;
  await app.waitForFunction(()=>document.querySelectorAll('canvas').length>1);
  const selector='[data-scope="wf-luma"] .plead select';
  await expect(app.locator(selector).first()).toBeVisible();
  const pt=await laptopPoint(page,selector);
  const hit=await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.tagName,pt);
  console.log('Projected control top-level hit',hit,pt);
  expect(hit).toBe('IFRAME');
  await page.mouse.click(pt.x,pt.y);
  expect(await app.locator(selector).first().evaluate(el=>document.activeElement===el)).toBe(true);
  // The direct on-screen shortcuts live inside the real Scopes UI (not the game canvas).
  const hist=await laptopPoint(page,'#sim-measure [data-measure="hist"]');
  await page.mouse.click(hist.x,hist.y);
  if(!await app.locator('[data-scope="hist"] .plead select').count()) await page.mouse.click(hist.x,hist.y);
  await expect(app.locator('[data-scope="hist"] .plead select').first()).toBeVisible();
  const wave=await laptopPoint(page,'#sim-measure [data-measure="wf-luma"]');await page.mouse.click(wave.x,wave.y);
  await expect(app.locator(selector).first()).toBeVisible();
  // Open the actual settings popover by pointer and operate a real range control.
  const settings=`[data-scope="wf-luma"] .opts .pop:has(.psettings) > .pop-trigger`;
  const gear=await laptopPoint(page,settings); await page.mouse.click(gear.x,gear.y);
  await expect(app.locator('[popover]:popover-open')).toBeVisible();
  const range='[popover]:popover-open input[type="range"]';
  await expect(app.locator(range).first()).toBeVisible();
  const r=await laptopPoint(page,range); await page.mouse.click(r.x,r.y);
  const previous=await app.locator(range).first().inputValue(); await page.keyboard.press('ArrowRight');
  await expect.poll(()=>app.locator(range).first().inputValue()).not.toBe(previous);
  await page.keyboard.press('Escape'); await expect(app.locator('[popover]:popover-open')).toHaveCount(0);
  await state(page,g=>g.player.station).toBe('laptop');
  await page.keyboard.press('Escape'); await state(page,g=>g.player.station).toBeNull();
  await expect(page.locator('canvas.view')).not.toHaveCSS('pointer-events','none');
  await ctx.close();
});


test('Laptop: standard controller D-pad selects real scopes, B leaves seat', async ({ browser }) => {
  const ctx=await browser.newContext({viewport:{width:1280,height:800},locale:'de-DE'});
  await ctx.addInitScript(()=>{
    const buttons=Array.from({length:17},()=>({pressed:false,touched:false,value:0}));
    const host=window as unknown as {testPad:{buttons:typeof buttons}};host.testPad={buttons};
    Object.defineProperty(navigator,'getGamepads',{value:()=>[{connected:true,mapping:'standard',axes:[0,0,0,0],buttons}]});
  });
  const page=await ctx.newPage();await play(page,'first');await sit(page,'shading');
  await press(page,'rcp/iris:cam3');await state(page,g=>g.s.router.out.scope).toBe('cam3');
  await page.locator('.places button').filter({hasText:'LZ Scopes'}).click();await calm(page);
  const app=page.frames().find(f=>f.url().includes('index.html'))!;
  await expect(app.locator('[data-scope="wf-luma"] .plead select').first()).toBeVisible();
  async function tap(i:number){await page.evaluate(async i=>{const p=(window as unknown as {testPad:{buttons:{pressed:boolean;value:number}[]}}).testPad.buttons[i];p.pressed=true;p.value=1;await new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())));p.pressed=false;p.value=0;await new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())));},i)}
  await tap(14);await expect(app.locator('[data-scope="hist"] .plead select').first()).toBeVisible();
  await tap(15);await expect(app.locator('[data-scope="hist"] .plead select')).toHaveCount(0);
  await tap(13);await tap(12);await expect(app.locator('[data-scope="wf-luma"] .plead select').first()).toBeVisible();
  await state(page,g=>g.s.router.out.scope).toBe('cam3');
  await tap(1);await state(page,g=>g.player.station).toBeNull();
  await ctx.close();
});

// Keep each real pointer workflow within its own test budget. The browser may use software WebGL;
// do not spend a single 5-minute budget repeatedly settling a camera across all 12 devices.
const rcpViewport = { width: 1000, height: 650 };
async function rcpAim(page: Page, key: string): Promise<[number,number]> {
  const projected = () => page.evaluate(id => {
    const g=window.game!, p=g.devices.keyPosition(id,g.cam.position.clone()); if(!p)throw Error(`no key ${id}`);
    p.project(g.cam); const r=document.querySelector('canvas.view')!.getBoundingClientRect();
    return [r.left+(p.x+1)*r.width/2,r.top+(1-p.y)*r.height/2] as [number,number];
  },key);
  let at: [number,number]=await projected();
  await expect.poll(async()=>{
    await page.mouse.move(...at);
    // As the seated head follows the pointer, wait one actual rendered frame, then reproject.
    await page.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>r())));
    const next=await projected(), delta=Math.hypot(next[0]-at[0],next[1]-at[1]);
    if(delta>1.5)at=next;
    return delta;
  }).toBeLessThanOrEqual(1.5);
  expect(await page.evaluate(([x,y])=>document.elementFromPoint(x,y)?.tagName,at)).toBe('CANVAS');
  return at;
}
async function rcpPull(page:Page,key:string,dy:number,segments=2) {
  const [x,y]=await rcpAim(page,key);await page.mouse.down();
  // Two real successive movements exercise the held control without six software-rendered
  // pointer round trips per knob; the finer (<=14 px) movement path still applies at 20 px.
  for(let i=1;i<=segments;i++)await page.mouse.move(x,y+dy*i/segments);
  await page.mouse.up();
}
const otherCameras=(page:Page)=>page.evaluate(()=>JSON.stringify(Object.fromEntries(Object.entries(window.game!.s.ccu).filter(([id])=>id!=='cam4'))));

test('Spiel: Original-RCP-Gehäuse, vier echte Iris-Taster und Blendensteuerung', async ({ browser }) => {
  const ctx=await browser.newContext({viewport:rcpViewport,locale:'de-DE'}), page=await ctx.newPage(),errors:string[]=[];
  page.on('pageerror',e=>errors.push(e.message));
  await play(page,'first');await sit(page,'shading');
  const parts=await page.evaluate(()=>{
    const names:Record<string,number>={};(window.game!.devices as unknown as {root:{traverse(f:(o:{name:string;visible:boolean})=>void):void}}).root.traverse(o=>{if(o.name.startsWith('historic-rcp:')&&o.visible)names[o.name]=(names[o.name]??0)+1;});return names;
  });
  expect(parts).toEqual(Object.fromEntries(['lever','knob_gamma','knob_knee','knob_sat','knob_hue','knob_whiteR','knob_whiteB','knob_blackR','knob_blackB'].map(n=>[`historic-rcp:${n}`,4])));
  expect(await page.evaluate(()=>{let n=0;(window.game!.devices as unknown as {root:{traverse(f:(o:{name:string})=>void):void}}).root.traverse(o=>{if(o.name==='historic-rcp-shell')n++;});return n;})).toBe(4);
  for(const cam of ['cam1','cam2','cam3','cam4']){
    const positions=await page.evaluate(id=>{const g=window.game!,p=(key:string)=>g.devices.keyPosition(`rcp/${key}:${id}`,g.cam.position.clone())!;return {wr:p('whiteR').x,wb:p('whiteB').x,br:p('blackR').x,bb:p('blackB').x};},cam);
    expect(positions.wr).toBeLessThan(positions.wb);expect(positions.br).toBeLessThan(positions.bb);
    await rcpAim(page,`rcp/iris:${cam}`); await page.mouse.down();await page.waitForTimeout(80);await page.mouse.up();
    await state(page,g=>g.s.router.out.scope).toBe(cam);
  }
  const other=await otherCameras(page), read=()=>page.evaluate(()=>window.game!.s.ccu.cam4.controls.iris),before=await read();
  await rcpPull(page,'rcp/iris:cam4',-40,6);await expect.poll(read).toBeGreaterThan(before);
  expect(await otherCameras(page)).toBe(other); expect(errors).toEqual([]);await ctx.close();
});
for(const group of [{name:'Weiß-/Schwarzabgleich',controls:['whiteR','whiteB','blackR','blackB']},{name:'Gamma/Knee/Farbe',controls:['masterGamma','knee','saturation','hue']}]){
  test(`Spiel: Original-RCP-Drehknöpfe ${group.name} verändern nur Kamera 4`,async({browser})=>{
    // The four-control sequence is tested on its own CI runner: each mouse command
    // waits for a WebGL frame on software-backed Chromium, not just JavaScript execution.
    test.setTimeout(480_000);
    const ctx=await browser.newContext({viewport:rcpViewport,locale:'de-DE'}),page=await ctx.newPage(),errors:string[]=[];
    page.on('pageerror',e=>errors.push(e.message));await play(page,'first');await sit(page,'shading');
    const other=await otherCameras(page);
    for(const control of group.controls){
      const get=()=>page.evaluate(k=>(window.game!.s.ccu.cam4.controls as unknown as Record<string,number>)[k],control);
      const v=await get();await rcpPull(page,`rcp/${control}:cam4`,-20);await expect.poll(get).not.toBe(v);
      expect(await otherCameras(page)).toBe(other);
    }
    await expect.poll(()=>page.evaluate(()=>window.game!.s.hand)).toBe('cam4');
    expect(errors).toEqual([]);await ctx.close();
  });
}

for (const width of [1000,1280]) test(`Spiel: horizontaler Master-Black-Zug am Original-RCP verändert nur Kamera 4 (#366, ${width}px)`, async ({ browser }) => {
  const viewport={...rcpViewport,width};
  const ctx=await browser.newContext({viewport,locale:'de-DE'}), page=await ctx.newPage(),errors:string[]=[];
  page.on('pageerror',e=>errors.push(e.message));
  await play(page,'first');await sit(page,'shading');
  const other=await otherCameras(page), read=()=>page.evaluate(()=>window.game!.s.ccu.cam4.controls.masterBlack),before=await read();
  const [x,y]=await rcpAim(page,'rcp/masterBlack:cam4');
  await page.mouse.down();
  await page.mouse.move(x+20,y);await page.mouse.move(x+40,y);
  await page.mouse.up();
  await expect.poll(read).toBeGreaterThan(before+10);
  expect(await otherCameras(page)).toBe(other);
  // The station buttons remain real, keyboard-accessible buttons outside the active 3D viewport.
  const canvas=page.locator('canvas.view'), navigation=page.locator('.places button');
  await expect(navigation).toHaveCount(5);
  expect(await navigation.evaluateAll(buttons=>buttons.every(b=>b.getBoundingClientRect().top>=document.querySelector('canvas.view')!.getBoundingClientRect().bottom))).toBe(true);
  await canvas.focus();
  for(const button of await navigation.all()){await page.keyboard.press('Tab');await expect(button).toBeFocused();}
  await page.keyboard.press('Shift+Tab');await page.keyboard.press('Shift+Tab');
  await expect(navigation.filter({hasText:'Kreuzschiene'})).toBeFocused();
  await page.keyboard.press('Enter');await state(page,g=>g.player.station).toBe('router');
  expect(await canvas.evaluate(c=>c.clientHeight)).toBe(viewport.height);
  await navigation.filter({hasText:'Übersicht'}).click();await state(page,g=>g.player.station).toBe('shading');
  expect(await canvas.evaluate(c=>c.clientHeight)).toBeLessThan(viewport.height);
  await page.keyboard.press('Escape');await state(page,g=>g.player.station).toBeNull();
  await expect(page.locator('.places')).toBeHidden();
  expect(await canvas.evaluate(c=>c.clientHeight)).toBe(viewport.height);
  expect(errors).toEqual([]);await ctx.close();
});

test('Web simulator recovers from loss of the active game canvas without a reload loop', async ({ page }) => {
  await page.goto(base + 'simulator.html?view=3d&probe');
  await page.waitForFunction(() => !!window.game, null, { timeout: 150_000 });
  await page.locator('canvas.view').evaluate(c => c.dispatchEvent(new Event('webglcontextlost')));
  await expect(page).toHaveURL(/view=2d/);
  await expect(page.locator('.picbox')).toBeVisible();
  await expect(page.locator('canvas.view')).toHaveCount(0);
});

test('Laptop can move physically on desk and show the actual picture monitor beside working scopes', async ({ browser }) => {
  test.setTimeout(720_000); // A full series of real clicks and movements on software WebGL.
  const ctx=await browser.newContext({viewport:{width:1440,height:900},locale:'de-DE'}), page=await ctx.newPage();
  await play(page,'first'); await sit(page,'shading');
  await press(page,'rcp/iris:cam3'); await state(page,g=>g.s.router.out.scope).toBe('cam3');
  await page.locator('.places button').filter({hasText:'LZ Scopes'}).click();await calm(page);
  const app=page.frames().find(f=>f.url().includes('index.html'))!;
  await app.waitForFunction(()=>document.querySelectorAll('canvas').length>1);
  const left=page.getByRole('button',{name:'Laptop nach links verschieben'}), right=page.getByRole('button',{name:'Laptop nach rechts verschieben'});
  await state(page,g=>g.laptop.root.position.x).toBe(84);
  await left.click();await left.click();await calm(page);
  await state(page,g=>g.laptop.root.position.x).toBe(68);await expect(left).toBeDisabled();
  for(let n=0;n<4;n++)await right.click(); await calm(page);
  await state(page,g=>g.laptop.root.position.x).toBe(100);await expect(right).toBeDisabled();
  await page.getByRole('button',{name:'Laptop zurücksetzen'}).click();await calm(page);
  await state(page,g=>g.laptop.root.position.x).toBe(84);
  const together=page.getByRole('button',{name:'Bild + Scopes'});
  await together.click();await calm(page);await expect(together).toHaveAttribute('aria-pressed','true');
  const bounds=await page.evaluate(()=>{
    const g=window.game!, screen=g.regie.screens.shading, frame=document.querySelector<HTMLIFrameElement>('.lap-app')!;
    const points=[[-30,-16.875],[30,-16.875],[-30,16.875],[30,16.875]].map(([x,y])=>screen.localToWorld(screen.position.clone().set(x,y,0)).project(g.cam));
    const picture={left:Math.min(...points.map(p=>(p.x+1)*innerWidth/2)),right:Math.max(...points.map(p=>(p.x+1)*innerWidth/2)),top:Math.min(...points.map(p=>(1-p.y)*innerHeight/2)),bottom:Math.max(...points.map(p=>(1-p.y)*innerHeight/2))};
    const f=frame.getBoundingClientRect();return {picture,scopes:{left:f.left,right:f.right,top:f.top,bottom:f.bottom},width:innerWidth,height:innerHeight};
  });
  for(const b of [bounds.picture,bounds.scopes]){expect(b.left).toBeGreaterThan(0);expect(b.right).toBeLessThan(bounds.width);expect(b.top).toBeGreaterThan(0);expect(b.bottom).toBeLessThan(bounds.height);}
  expect(bounds.picture.right).toBeLessThan(bounds.scopes.left);
  await page.screenshot({path:join(SHOTS,'game-laptop-together.png')});
  await page.evaluate(()=>window.game!.hud.say('Regie','Bitte Kamera 3 abgleichen.'));
  const caption=(await page.locator('.say.on').boundingBox())!, move=(await page.locator('.lap-layout').boundingBox())!;
  expect(caption.y+caption.height).toBeLessThan(move.y);
  const hist=await laptopPoint(page,'#sim-measure [data-measure="hist"]');
  expect(await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.tagName,hist)).toBe('IFRAME'); await page.mouse.click(hist.x,hist.y);
  await expect(app.locator('[data-scope="hist"] .plead select').first()).toBeVisible();
  await state(page,g=>g.s.router.out.scope).toBe('cam3');
  await together.click();await calm(page);await expect(together).toHaveAttribute('aria-pressed','false');
  await page.getByRole('button',{name:'Aufstehen'}).click();await state(page,g=>g.player.station).toBeNull();
  await expect(left).toBeHidden();await ctx.close();
});


test('Seated head-look and physical laptop grip keep the Scopes iframe interactive', async ({ browser }) => {
  test.setTimeout(720_000); // A full series of real clicks and movements on software WebGL.
  const ctx=await browser.newContext({viewport:{width:1440,height:900},locale:'de-DE'}), page=await ctx.newPage(), errors:string[]=[];
  page.on('pageerror', e=>errors.push(e.message));
  await play(page,'first'); await sit(page,'shading');
  const q=()=>page.evaluate(()=>window.game!.cam.quaternion.toArray());
  const before=await q();
  await page.mouse.move(600,280); await page.mouse.down({button:'right'});await page.mouse.move(940,280,{steps:10});await page.mouse.up({button:'right'});await calm(page);
  const turned=await q();
  expect(Math.abs(before.reduce((sum,n,i)=>sum+n*turned[i],0))).toBeLessThan(0.9);
  await page.getByRole('button',{name:'Blick zurücksetzen'}).click();await calm(page);
  const reset=await q();expect(Math.abs(before.reduce((sum,n,i)=>sum+n*reset[i],0))).toBeGreaterThan(0.98);
  await page.mouse.move(400,110);await page.mouse.down();await page.mouse.move(70,110,{steps:10});await page.mouse.up();await calm(page);
  const leftTurn=await q();expect(Math.abs(reset.reduce((sum,n,i)=>sum+n*leftTurn[i],0))).toBeLessThan(0.9);
  expect(Math.abs(turned.reduce((sum,n,i)=>sum+n*leftTurn[i],0))).toBeLessThan(0.65);
  await page.getByRole('button',{name:'Blick zurücksetzen'}).click();await calm(page);
  const left=page.getByRole('button',{name:'Laptop nach links verschieben'});
  await expect(left).toBeVisible(); await left.click();
  await state(page,g=>g.laptop.root.position.x).toBe(76);
  await page.keyboard.press('ArrowRight');await state(page,g=>g.laptop.root.position.x).toBe(84);
  // Shading may not frame the physical base until a turn; the combined view
  // automatically goes to the laptop and exposes its grip below the real display.
  await page.getByRole('button',{name:'Bild + Scopes'}).click();await calm(page);
  await state(page,g=>g.player.station).toBe('laptop');
  const grip=page.getByRole('button',{name:'Laptop greifen und ziehen (Pfeiltasten zum Verschieben)'});
  await expect(grip).toBeVisible();
  const box=(await grip.boundingBox())!, x=box.x+box.width/2,y=box.y+box.height/2;
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+210,y,{steps:12});await page.mouse.up();await calm(page);
  await state(page,g=>g.laptop.root.position.x).toBe(100);
  const moved=(await grip.boundingBox())!, gx=moved.x+moved.width/2,gy=moved.y+moved.height/2;
  await page.mouse.move(gx,gy);await page.mouse.down();await page.mouse.move(gx-350,gy,{steps:12});await page.mouse.up();await calm(page);
  await state(page,g=>g.laptop.root.position.x).toBe(68);
  const hist=await laptopPoint(page,'#sim-measure [data-measure="hist"]');
  expect(await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.tagName,hist)).toBe('IFRAME');
  await page.mouse.click(hist.x,hist.y);
  const app=page.frames().find(f=>f.url().includes('index.html'))!;
  await expect(app.locator('[data-scope="hist"] .plead select').first()).toBeVisible();
  expect(errors).toEqual([]);await ctx.close();
});


test('Mission: Check gives concrete real RGB feedback without applying a correction', async ({ browser }) => {
  const ctx=await browser.newContext({viewport:{width:1440,height:900},locale:'de-DE'}), page=await ctx.newPage();
  const errors:string[]=[]; page.on('pageerror',e=>errors.push(e.message));
  await play(page,'white'); await sit(page,'shading');
  const values=page.locator('.quest .val'); await expect(values).toContainText(/R [0-9.]+\s+G [0-9.]+\s+B [0-9.]+/);
  const before=await page.evaluate(()=>JSON.stringify(window.game!.s.ccu));
  await page.getByRole('button',{name:'Prüfen',exact:true}).click();
  const feedback=page.locator('.quest-feedback'); await expect(feedback).toBeVisible(); await expect(feedback).toContainText('Noch nicht im Ziel');
  await expect(feedback).toContainText(/Weiß R.*absenken/); await expect(feedback).toContainText(/Weiß B.*anheben/);
  expect(await page.evaluate(()=>JSON.stringify(window.game!.s.ccu))).toBe(before);
  await page.screenshot({path:join(SHOTS,'game-mission-review.png')});
  expect(errors).toEqual([]);await ctx.close();
});

test('Mission: carry the chart to its red floor tape and set it down using E', async ({ browser }) => {
  const ctx=await browser.newContext({viewport:{width:1200,height:800},locale:'de-DE'}), page=await ctx.newPage();
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  await play(page,'lineup');
  const chartState=()=>page.evaluate(()=>{const g=window.game! as unknown as {s:{studio:{chart:string}};studio:{root:{getObjectByName(n:string):{visible:boolean;layers:{mask:number}}}}};const m=g.studio.root.getObjectByName('chart-floor-mark'),h=g.studio.root.getObjectByName('chart-home-mark');return {chart:g.s.studio.chart,marks:[m.visible,h.visible],layers:[m.layers.mask,h.layers.mask]};});
  await expect.poll(chartState).toEqual({chart:'home',marks:[false,false],layers:[1,1]});
  await page.evaluate(()=>window.game!.put(1420,266,0)); await page.keyboard.press('e');
  await expect.poll(chartState).toEqual({chart:'carried',marks:[true,true],layers:[1,1]});
  await page.evaluate(()=>window.game!.put(1005,-278,0));
  await expect(page.locator('.g3 .act.on')).toContainText('Tafel auf die Marke stellen');
  await page.screenshot({path:join(SHOTS,'game-chart-tape.png')});await page.keyboard.press('e');
  await expect.poll(chartState).toEqual({chart:'mark',marks:[false,false],layers:[1,1]});
  expect(errors).toEqual([]);await ctx.close();
});

test('Studio LED: original abstract background animates and VT remains a separate input', async ({ browser }) => {
  const ctx=await browser.newContext({viewport:{width:1280,height:800},locale:'de-DE'}), page=await ctx.newPage();
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  await play(page,'lineup'); await sit(page,'router');
  await state(page,g=>g.s.router.out.led).toBe('studioBg');
  const background=()=>page.evaluate(async()=>{const g=window.game! as unknown as {feeds:{read(id:string):Promise<Uint8Array>}};const d=await g.feeds.read('studioBg');let checksum=0;for(let i=0;i<d.length;i+=40)checksum=(checksum+d[i]*(i%47+1))>>>0;return checksum;});
  const first=await background();await expect.poll(background,{timeout:30_000}).not.toBe(first);
  await press(page,'router/out:led');await press(page,'router/in:line1');
  await state(page,g=>g.s.router.out.led).toBe('studioBg');await press(page,'router/take');
  await state(page,g=>g.s.router.out.led).toBe('line1');
  await press(page,'router/in:studioBg');await press(page,'router/take');await state(page,g=>g.s.router.out.led).toBe('studioBg');
  expect(errors).toEqual([]);await ctx.close();
});


test('Mission: real laptop guidance requires selecting RGB Parade and dragging the chart ROI', async ({ browser }) => {
  const ctx=await browser.newContext({viewport:{width:1440,height:900},locale:'de-DE'}), page=await ctx.newPage();
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  await play(page,'white');await sit(page,'shading');await page.locator('.places button').filter({hasText:'LZ Scopes'}).click();await calm(page);
  const app=page.frames().find(f=>f.url().includes('index.html'))!;
  const guide=app.locator('.sim-guide-text');await expect(guide).toContainText('RGB-Parade');
  const button=app.locator('#sim-measure [data-measure="parade"]');await expect(button).toHaveClass(/sim-guide-active/);
  const pt=await laptopPoint(page,'#sim-measure [data-measure="parade"]');await page.mouse.click(pt.x,pt.y);
  await expect(button).not.toHaveClass(/sim-guide-active/);await expect(guide).toContainText('Kästchen');
  const target=app.locator('.sim-roi-target');await expect(target).toBeVisible();
  const r=await target.evaluate(el=>{const b=el.getBoundingClientRect();return {x0:b.left,y0:b.top,x1:b.right,y1:b.bottom}});
  const map=async(x:number,y:number)=>page.evaluate(({x,y})=>{const frame=document.querySelector<HTMLIFrameElement>('.lap-app')!;const p=new DOMPoint(x,y,0,1).matrixTransform(new DOMMatrix(getComputedStyle(frame).transform));return {x:p.x/p.w,y:p.y/p.w}},{x,y});
  const a=await map(r.x0,r.y0),b=await map(r.x1,r.y1);
  expect(Math.hypot(b.x-a.x,b.y-a.y)).toBeGreaterThan(5);
  await page.mouse.move(a.x,a.y);await page.mouse.down();await page.mouse.move(b.x,b.y,{steps:4});await page.mouse.up();
  await expect(guide).toContainText('Bereich stimmen');await expect(target).toHaveCount(0);
  await page.screenshot({path:join(SHOTS,'game-laptop-tutorial.png')});
  const sk=await laptopPoint(page,'[data-guide-skip]');await page.mouse.click(sk.x,sk.y);await expect(guide).toBeHidden();
  expect(errors).toEqual([]);await ctx.close();
});


test('Together view: true RCP drag and real Scopes click without changing seats', async ({ browser }) => {
  const ctx=await browser.newContext({viewport:{width:1440,height:900},locale:'de-DE'}), page=await ctx.newPage();
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  await play(page,'first');await sit(page,'shading');await page.getByRole('button',{name:'Bild + Scopes'}).click();await calm(page);
  await state(page,g=>g.player.station).toBe('laptop');
  const before=await page.evaluate(()=>window.game!.s.ccu.cam4.controls.iris), other=await otherCameras(page);
  await rcpPull(page,'rcp/iris:cam4',-40);await state(page,g=>g.s.ccu.cam4.controls.iris).toBeGreaterThan(before);
  expect(await otherCameras(page)).toBe(other);await state(page,g=>g.player.station).toBe('laptop');
  const app=page.frames().find(f=>f.url().includes('index.html'))!;
  const hist=await laptopPoint(page,'#sim-measure [data-measure="hist"]');
  expect(await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.tagName,hist)).toBe('IFRAME'); await page.mouse.click(hist.x,hist.y);
  await expect(app.locator('[data-scope="hist"] .plead select').first()).toBeVisible();await state(page,g=>g.player.station).toBe('laptop');
  await page.screenshot({path:join(SHOTS,'game-together-interactive.png')});expect(errors).toEqual([]);await ctx.close();
});

test('Free practice: take a grey card, exchange at the stand and return the colour chart', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 720 } });
  const page = await ctx.newPage();
  await page.goto(`${base}simulator.html?view=3d&probe`);
  await page.waitForFunction(() => !!window.game, null, { timeout: 150_000 });
  await page.evaluate(() => { window.game!.begin('free'); window.game!.stand(); });
  await calm(page);
  async function useAt(x: number, z: number) {
    await page.evaluate(([x, z]) => window.game!.put(x, z, 0), [x, z]);
    await page.keyboard.press('e');
    return page.evaluate(() => {
      const s = window.game!.s.studio;
      return [s.chart, s.pattern, s.mounted ?? null];
    });
  }
  expect(await useAt(1346, 292)).toEqual(['carried', 'grey', 'colour']);
  expect(await useAt(1005, -278)).toEqual(['carried', 'colour', 'grey']);
  expect(await useAt(1420, 285)).toEqual(['mark', 'grey', null]);
  await ctx.close();
});

test('Concert hall: walk out and back, switch all four sources and cut to a live camera', async ({ browser }) => {
  // The simulator caps each movement tick at 100 ms. Software WebGL can
  // take several seconds per frame, especially when both rooms are visible.
  test.setTimeout(540_000);
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'de-DE' });
  const page = await ctx.newPage(), errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${base}simulator.html?view=3d&probe`);
  await page.waitForFunction(() => !!window.game, null, { timeout: 150_000 });
  await expect(page.locator('[data-mission="hall"]')).toBeVisible();
  await page.locator('[data-mission="free"]').click();
  const production = page.locator('[data-production]');
  await expect(production).toHaveAttribute('data-production', 'studio');
  const pictures = () => page.evaluate(async () => {
    const { feeds } = window.game! as unknown as { feeds: { read(id: string): Promise<Uint8Array> } };
    const result: number[][] = [];
    for (const id of ['cam1', 'cam2', 'cam3', 'cam4', 'multi2']) {
      const frame = await feeds.read(id), samples: number[] = [];
      for (let i = 0; i < frame.length; i += 1612) samples.push(frame[i], frame[i + 1], frame[i + 2]);
      result.push(samples);
    }
    return result;
  });
  await calm(page);
  const studio = await pictures(), original = await page.evaluate(() => window.game!.s.mixer.pgm);
  await page.keyboard.press('e');
  const face = (angle: number) => page.evaluate(a => {
    const g = window.game!;
    g.put(g.player.w.x, g.player.w.z, a);
  }, angle);
  await face(Math.PI / 2);
  await page.keyboard.down('Shift');
  await page.keyboard.down('w');
  await page.waitForFunction(() => window.game!.player.w.x < -780, null, { timeout: 180_000 });
  await page.keyboard.up('w');
  await page.keyboard.up('Shift');
  await expect(production).toHaveAttribute('data-production', 'hall');
  await face(.65);
  await calm(page);
  await page.screenshot({ path: join(SHOTS, 'game-hall.png') });
  const hall = await pictures();
  for (const [i, values] of hall.entries()) {
    expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(35);
    const difference = values.reduce((n, v, j) => n + Math.abs(v - studio[i][j]), 0) / values.length;
    expect(difference, 'separate feed ' + i).toBeGreaterThan(4);
  }
  await face(Math.PI / 2);
  await page.keyboard.down('Shift');
  await page.keyboard.down('s');
  await page.waitForFunction(() => window.game!.player.w.x > -250, null, { timeout: 180_000 });
  await page.keyboard.up('s');
  await page.keyboard.up('Shift');
  await expect(production).toHaveAttribute('data-production', 'hall');
  await sit(page, 'mixer');
  await page.keyboard.press('3');
  await state(page, g => g.s.mixer.pvw).toBe('cam3');
  await page.keyboard.press('Space');
  await state(page, g => g.s.mixer.pgm).toBe('cam3');
  await expect.poll(() => page.evaluate(() => {
    const { venue } = window.game! as unknown as { venue: { cameras: { rigs: { cam3: { tally: { material: { color: { r: number } } } } } } } };
    return venue.cameras.rigs.cam3.tally.material.color.r;
  })).toBeGreaterThan(1);
  await page.keyboard.press('b');
  await expect(production).toHaveAttribute('data-production', 'studio');
  await state(page, g => g.s.mixer.pgm).toBe(original);
  await production.click();
  await state(page, g => g.s.mixer.pgm).toBe('cam3');
  await page.evaluate(() => window.game!.begin('first'));
  await page.locator('.g3 .btn2.main').click();
  await page.keyboard.press('b');
  await expect(production).toBeHidden();
  await expect(production).toHaveAttribute('data-production', 'studio');
  expect(errors).toEqual([]);
  await ctx.close();
});

for (const locale of ['de-DE', 'en-US']) {
  test('CAM 4: guide the source and parade, recheck black before advancing ' + locale, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale });
    const page = await ctx.newPage(), de = locale === 'de-DE';
    await play(page, 'black');
    await page.evaluate(() => {
      const { cam2, cam4 } = window.game!.s.ccu;
      cam2.cap = cam4.cap = true;
      cam2.controls.masterBlack = 94;
    });
    await sit(page, 'shading');
    await page.locator('.places button').filter({ hasText: 'LZ Scopes' }).click();
    await calm(page);
    const app = page.frames().find(f => f.url().includes('index.html'))!;
    const guide = app.locator('.sim-guide-text'), parade = '#sim-measure [data-measure="parade"]';
    await expect(guide).toContainText('CAM 4');
    await page.evaluate(() => { window.game!.s.router.out.scope = 'cam4'; });
    await expect(app.locator(parade)).toHaveClass(/sim-guide-active/);
    const pt = await laptopPoint(page, parade);
    await page.mouse.click(pt.x, pt.y);
    await expect(guide).toContainText(de ? 'Quelle und RGB-Parade' : 'Source and RGB Parade');
    await expect(app.locator('.sim-roi-target')).toHaveCount(0);
    const check = page.locator('.quest-check'), feedback = page.locator('.quest-feedback');
    await check.click();
    await expect(feedback).toContainText(de ? 'Schwarz R' : 'Lower Black R');
    await expect(feedback).toContainText(de ? 'Schwarz B' : 'Raise Black B');
    await page.evaluate(() => { Object.assign(window.game!.s.ccu.cam4.controls, { blackR: 115, blackB: 144 }); });
    await expect(async () => {
      await check.click();
      await expect(feedback).not.toContainText(de ? 'Schwarz B um' : 'Raise Black B', { timeout: 500 });
      await expect(feedback).toContainText(de ? 'Schwarz R um' : 'Lower Black R', { timeout: 500 });
    }).toPass({ timeout: 30000 });
    await page.evaluate(() => { window.game!.s.ccu.cam4.controls.blackR = 108; });
    await expect(page.locator('.quest-current')).toContainText(de ? 'Alle Kameras wieder öffnen' : 'Open all cameras again');
    await expect(guide).toBeHidden();
    await ctx.close();
  });
}

test('Signal path: route preview, protect TX, restore camera and cut the final three calls', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'de-DE' });
  const page = await ctx.newPage();
  await play(page, 'signal');
  await sit(page, 'router');
  for (const key of ['out:monitor','in:pvw','take','out:rec','in:clean','take','out:tx','lock','in:pgm','take','lock']) {
    await press(page, 'router/' + key);
  }
  await state(page, g => g.s.router.out.tx).toBe('pgm');
  await state(page, g => g.s.router.locked.tx).toBe(true);
  await sit(page, 'mixer');
  const take = async (n: number) => {
    await page.keyboard.press(String(n));
    await state(page, g => g.s.mixer.pvw).toBe('cam' + n);
    await page.keyboard.press('Space');
    await state(page, g => g.s.mixer.pgm).toBe('cam' + n);
  };
  await take(2);
  await state(page, g => g.s.ccu.cam3.dead).toBe(true);
  await page.evaluate(() => { window.game!.stand(); window.game!.put(790,135,0); });
  await calm(page); await page.keyboard.press('e');
  await state(page, g => g.s.ccu.cam3.dead).toBe(false);
  await sit(page, 'mixer');
  for (const n of [3,1,4]) {
    const current = page.locator('.quest-current b');
    await expect(current).toContainText('CAM ' + n);
    await take(n);
  }
  await state(page, g => g.hud.open).toBe('end');
  await expect(page.getByRole('heading', { name: 'Geschafft!' })).toBeVisible();
  await page.screenshot({path:join(SHOTS,'signal-result.png')});
  await ctx.close();
});
