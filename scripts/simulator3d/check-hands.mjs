// node scripts/simulator3d/check-hands.mjs http://127.0.0.1:PORT /path/to/review
// Uses an isolated browser context. Probe reads and seat selection only, never CCU writes.
import { chromium } from 'playwright';
import { strict as assert } from 'node:assert';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const url = new URL('/simulator.html?view=3d&probe', process.argv[2]);
assert(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) && url.protocol === 'http:');
const dir = mkdtempSync(join(process.argv[3], 'Spiel-'));
console.log(dir);
const browser = await chromium.launch({ headless: process.env.HEADED !== '1' });
const viewport = { width: 1440, height: 900 };
const page = await browser.newPage({ viewport, locale: 'de-DE' });
page.setDefaultTimeout(150000);
const report = { url: url.href, viewport, browser: browser.version(), errors: [], runs: [] };
page.on('pageerror', e => report.errors.push(e.message));

async function aim(key) {
  const project = () => page.evaluate(id => {
    const g = window.game, p = g.devices.keyPosition(id, g.cam.position.clone()).project(g.cam);
    const r = document.querySelector('canvas.view').getBoundingClientRect();
    return [r.left + (p.x + 1) * r.width / 2, r.top + (1 - p.y) * r.height / 2];
  }, key);
  let p = await project();
  for (let i = 0; i < 16; ++i) {
    await page.mouse.move(...p);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve())));
    const q = await project();
    if (Math.hypot(p[0] - q[0], p[1] - q[1]) <= 1.5) {
      assert(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.matches('canvas.view'), p), key);
      return p;
    }
    p = q;
  }
  throw Error('Pointer could not settle on ' + key);
}

// Sample animation intervals outside screenshot capture. CPU task time applies
// to this renderer main thread only. Names and draw calls are not GPU timings.
async function benchmark() {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]));
  const before = await metrics();
  const stats = await page.evaluate(async () => {
    const gl = document.querySelector('canvas.view').getContext('webgl2');
    const debug = gl?.getExtension('WEBGL_debug_renderer_info');
    const frames = [];
    for (let i = 0; i < 61; ++i) frames.push(await new Promise(resolve => requestAnimationFrame(resolve)));
    const times = frames.slice(1).map((t, i) => t - frames[i]).sort((a,b) => a - b);
    return { frameCount: times.length, fps: 60000 / (frames.at(-1) - frames[0]), p95ms: times[56],
      graphics: debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL), draw: window.game.info() };
  });
  const after = await metrics();
  await cdp.detach();
  return { ...stats, mainThreadBusyPercent: 100 * (after.TaskDuration - before.TaskDuration) / (after.Timestamp - before.Timestamp) };
}

async function pull(cam, control) {
  const key = 'rcp/' + control + ':' + cam, name = cam + '-' + control;
  const ccu = () => page.evaluate(() => window.game.s.ccu);
  const before = await ccu();
  // An iris push selects the feed on release. Dragging alone deliberately
  // leaves scope routing alone, as does turning the white balance controls.
  await page.mouse.click(...await aim('rcp/iris:' + cam));
  await page.waitForFunction(cam => window.game.s.router.out.scope === cam, cam);
  const [x, y] = await aim(key);
  const run = { key, x, y, before: before[cam].controls[control], shots: [] };
  const from = await page.evaluate(() => window.handPointerTrace.length);
  report.runs.push(run);
  async function shot(phase) {
    const file = name + '-' + phase;
    await page.screenshot({ path: join(dir, file + '.png') });
    const clip = { x: Math.max(0, Math.min(viewport.width - 420, Math.round(x - 210))),
      y: Math.max(0, Math.min(viewport.height - 310, Math.round(y - 170))), width: 420, height: 310 };
    await page.screenshot({ path: join(dir, file + '-nah.png'), clip });
    run.shots.push({ phase, ...await page.evaluate(([key, cam, control]) => {
      const g = window.game, d = g.player.me.desk, c = g.devices.contact(key);
      return { value: g.s.ccu[cam].controls[control], blend: d.blend, side: d.target?.side,
        center: c.center.toArray(), turn: c.turn };
    }, [key, cam, control]) });
  }
  await page.mouse.down();
  await page.waitForFunction(key => {
    const d = window.game.player.me.desk;
    return d.active && d.key === key && d.blend > .999;
  }, key, { timeout: 30000 });
  await shot('1-Griff');
  run.events = await page.evaluate(from => window.handPointerTrace.slice(from), from);
  assert.deepEqual(await ccu(), before, key + ' changed on touch');
  assert.equal(run.shots[0].side, ['cam1', 'cam2'].includes(cam) ? 'l' : 'r');
  const dy = control === 'iris' ? -40 : -20;
  await page.mouse.move(x, y + dy / 2, { steps: 3 });
  await shot('2-Zug');
  if (cam === 'cam1' && control === 'iris') report.held = await benchmark();
  await page.mouse.move(x, y + dy, { steps: 3 });
  await page.mouse.up();
  await page.waitForFunction(() => window.game.player.me.desk.blend === 0);
  await shot('3-Los');
  const after = await ccu();
  run.after = after[cam].controls[control];
  run.events = await page.evaluate(from => window.handPointerTrace.slice(from), from);
  assert(run.shots[1].value > run.before && run.after > run.shots[1].value, key + ' moved backwards or stopped');
  assert.equal(run.shots[1].blend, 1, key + ' lost contact');
  assert.deepEqual(after[cam].controls, { ...before[cam].controls, [control]: run.after }, key);
  for (const id of Object.keys(before)) if (id !== cam) assert.deepEqual(after[id], before[id], key + ' affected ' + id);
  const source = await page.evaluate(() => {
    const s = window.game.s, id = s.router.out.scope;
    return { id, label: s.router.names[id] ?? id.toUpperCase() };
  });
  assert.equal(source.id, cam);
  const scope = await (await page.locator('.lap-app').elementHandle()).contentFrame();
  const receive = () => scope.evaluate(() => window.receivedScope);
  const last = await receive();
  for (let i = 0; i < 50; i++) {
    await page.waitForTimeout(150);
    run.scope = await receive();
    if (run.scope?.label === source.label && run.scope.number > (last?.number ?? 0)) break;
  }
  console.log({ source, last: last?.number, current: run.scope?.number });
  assert.equal(run.scope?.label, source.label);
  assert(run.scope.number > (last?.number ?? 0));
  // Compare sampled RGB values against the actual routed texture. Some test
  // charts are dim. An absolute minimum contrast cannot verify the routing.
  const expected = await page.evaluate(async cam => {
    const data = await window.game.feeds.read(cam), samples = [];
    for (let i = 0; i < data.length; i += 16252) samples.push(data[i], data[i + 1], data[i + 2]);
    return samples;
  }, cam);
  assert.equal(run.scope.samples.length, expected.length);
  run.meanAbsoluteError = expected.reduce((sum, v, i) => sum + Math.abs(v - run.scope.samples[i]), 0) / expected.length;
  delete run.scope.samples;
  assert(run.meanAbsoluteError < 10, 'Scope RGB mismatch: ' + run.meanAbsoluteError);
  console.log(name, run.before, run.after, run.scope);
}

try {
  // Observe the actual RGBA message at the Scopes iframe, before its buffer is transferred.
  await page.addInitScript(() => {
    if (window === window.top) {
      window.handPointerTrace = [];
      for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
        addEventListener(type, e => {
          window.handPointerTrace.push({
            type, buttons: e.buttons, x: e.clientX, y: e.clientY, dx: e.movementX, dy: e.movementY, trusted: e.isTrusted,
          });
        }, true);
      }
      return;
    }
    addEventListener('message', ({ data, source }) => {
      if (source !== window.parent || data?.lz !== 'frame') return;
      const rgba = new Uint8Array(data.buf);
      let lo = 255, hi = 0;
      const samples = [];
      for (let i = 0; i < rgba.length; i += 16252) samples.push(rgba[i], rgba[i + 1], rgba[i + 2]);
      for (let i = 0; i < rgba.length; i += 388) { lo = Math.min(lo, rgba[i]); hi = Math.max(hi, rgba[i]); }
      window.receivedScope = { number: (window.receivedScope?.number ?? 0) + 1,
        label: data.name, width: data.w, height: data.h, range: hi - lo, samples };
    });
  });
  await page.goto(url.href);
  await page.waitForFunction(() => !!window.game);
  await page.evaluate(() => window.game.begin('first'));
  await page.locator('.g3 .btn2.main').click();
  await page.waitForFunction(() => !window.game.hud.open);
  await page.evaluate(() => window.game.sit('shading'));
  await page.waitForFunction(() => !window.game.player.travelling && window.game.laptop.state === 'ready');
  report.idle = await benchmark();
  for (const cam of ['cam1', 'cam2', 'cam3', 'cam4']) await pull(cam, 'iris');
  await pull('cam1', 'whiteR');
  await pull('cam4', 'whiteB');
  await page.evaluate(() => window.game.sit('laptop', true));
  await page.waitForFunction(() => !window.game.player.travelling);
  await page.screenshot({ path: join(dir, 'Notebook.png') });
  assert.deepEqual(report.errors, []);
  report.ok = true;
} catch (error) {
  report.failure = error.message;
  report.trace = await page.evaluate(() => window.handPointerTrace?.slice(-24)).catch(() => undefined);
  await page.screenshot({ path: join(dir, 'Abbruch.png'), timeout: 10000 }).catch(() => {});
  throw error;
} finally {
  writeFileSync(join(dir, 'Spiel.json'), JSON.stringify(report, null, 2), { flag: 'wx' });
  await browser.close();
}
