// Shared helpers for the E2E tests: start the desktop app with its own profile and port,
// drive it over the control API (docs/control-api.md), read panel pixels.

import { _electron as electron, chromium, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

/** Same constants as src/renderer.ts (WAVE_MIN/WAVE_MAX) and src/graticule.ts (plotRect of waveforms). */
export const WAVE_MIN = -0.07, WAVE_MAX = 1.1;

export function freePort(): Promise<number> {
  return new Promise((ok, fail) => {
    const s = createServer();
    s.once('error', fail);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address() as { port: number }; s.close(() => ok(port)); });
  });
}

export interface App {
  app: ElectronApplication; page: Page; port: number; base: string;
  control: (cmd: Record<string, unknown>) => Promise<{ ok: boolean; error?: string; result?: unknown; state?: AppState }>;
  state: () => Promise<AppState>;
  profile: string;
  /** quit the app; the profile (localStorage) is deleted unless keepProfile */
  close: (keepProfile?: boolean) => Promise<void>;
}
export interface AppState {
  sources: { index: number; id: string; name: string; kind: string; status: string }[];
  panels: { panel: number; scope: string; source: string }[];
  outputs: { name: string; view: string; stream: string }[];
  layoutName: string; preset: string; layouts: string[];
  clip: number | null; yMin: number | null; yMax: number | null;
}

/** Launch the desktop app from this checkout (dist must be built: npm run test:e2e does that). */
/** `profile` and `port` to restart with the same localStorage (it belongs to the origin, port included). */
/** `lang` pins the UI language (LZS_LANG → Electron --lang); the tests below expect German by default. */
/** `hidden` keeps the window off screen (LZS_HIDDEN): for checks that need no pixels, e.g. the native menu. */
/** `env` adds environment variables, e.g. LZS_MEDIA_FILE (files released as inputs, e2e/clip.spec.ts). */
/** `plain` starts without Playwright's focus emulation (plainElectron): for windows that are really hidden. */
export async function launchApp(opts: { profile?: string; port?: number; lang?: 'de' | 'en'; hidden?: boolean; plain?: boolean; freeEdition?: boolean; env?: Record<string, string> } = {}): Promise<App> {
  if (!existsSync(join(ROOT, 'dist', 'index.html'))) throw new Error('dist fehlt – npm run test:e2e baut es');
  const port = opts.port ?? await freePort();
  const profile = opts.profile ?? mkdtempSync(join(tmpdir(), 'lzs-e2e-'));
  const start = {
    // Linux CI (xvfb, no GPU): no SUID sandbox helper, WebGL through SwiftShader
    // A packaged executable already knows its app directory. Exercise the same UI and IPC tests on it.
    executablePath: process.env.LZS_E2E_EXECUTABLE || undefined,
    args: [...(process.env.LZS_E2E_EXECUTABLE ? [] : [ROOT]), ...(process.platform === 'linux' ? ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : process.env.LZS_E2E_SWIFTSHADER === '1' ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [])],
    cwd: ROOT,
    env: { ...process.env, LZS_PORT: String(port), LZS_USER_DATA: profile, LZS_TEST_CAMERA_PORT: String(await freePort()), LZS_LANG: opts.lang ?? 'de', LZS_PTP_MONITOR: '0', ELECTRON_ENABLE_LOGGING: '0', ...(opts.hidden ? { LZS_HIDDEN: '1' } : {}), ...opts.env },
    timeout: 120_000,
  };
  const app = opts.plain ? await plainElectron(start) : await electron.launch(start);
  const page = await app.firstWindow({ timeout: 120_000 });
  // page.screenshot() prepares the page in Playwright's utility world (caret, animations, fonts).
  // In this Electron window that world is at times never created: the screenshot then waits until
  // the test times out (v1.17 CI: strip, Diamond, ui-audit; see also hecto.spec). The pictures are
  // a record, never compared – take them straight from CDP instead.
  const shots = await page.context().newCDPSession(page);
  page.screenshot = (async (o: { path?: string } = {}) => {
    const buf = Buffer.from((await shots.send('Page.captureScreenshot', { format: 'png' })).data, 'base64');
    if (o.path) { mkdirSync(dirname(o.path), { recursive: true }); writeFileSync(o.path, buf); }
    return buf;
  }) as Page['screenshot'];
  // app errors in the test log (otherwise a hanging main window leaves no trace in CI)
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(`[app ${m.type()}]`, m.text().slice(0, 500)); });
  const base = `http://127.0.0.1:${port}`;
  const post = async (cmd: Record<string, unknown>) => {
    const r = await fetch(`${base}/api/control`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cmd) });
    return { status: r.status, body: await r.json() };
  };
  // The bridge gives the window 4 s per command. In CI (software WebGL) the window can be busy
  // longer – a heavy panel such as the simulcast map blocks the main thread for a moment, and
  // the command then comes back with "Main window does not answer" instead of a 504. Both mean
  // the same thing: ask again, with a short pause, instead of failing the test. A 1080p file
  // decoded in software keeps the thread busy far longer than a panel, so the budget has to be
  // generous: twenty tries are about a minute of patience and cost nothing when nobody is busy.
  const busy = (r: { status: number; body: { ok?: boolean; error?: string } }) =>
    r.status === 504 || (r.body?.ok === false && /does not answer|antwortet nicht/i.test(r.body.error ?? ''));
  const control = async (cmd: Record<string, unknown>) => {
    for (let i = 0; ; i++) {
      const r = await post(cmd);
      if (!busy(r) || i >= 20) return r.body;
      await new Promise((res) => setTimeout(res, 500));
    }
  };
  // the main window connects to /control?role=app once it has booted, then answers commands
  await until(async () => (await (await fetch(`${base}/api/control`)).json()).connected === true, 60_000, 'Hauptfenster verbindet sich nicht mit der Bridge');
  // Free clients may read the state but remote-control POST is deliberately Pro-only.
  const readState = async () => (await (await fetch(`${base}/api/control`)).json()).state as AppState | null;
  if (opts.freeEdition) await until(readState, 90_000, 'Hauptfenster meldet keinen Zustand');
  else await until(async () => (await post({ cmd: 'state' })).body.ok === true, 90_000, 'Hauptfenster beantwortet keine Steuerbefehle');
  // the tests measure trace levels by brightness: a white mono trace instead of the picture-colour
  // standard, where a blue bar draws darker than a white one (a spec needing another colour sets it)
  if (!opts.profile && !opts.freeEdition) await control({ cmd: 'setting', key: 'tint', value: 'white' });
  const state = async () => {
    if (opts.freeEdition) { const s = await readState(); if (!s) throw Error('App state missing'); return s; }
    const r = await control({ cmd: 'state' });
    if (!r.ok) throw new Error(r.error);
    return r.result as AppState;
  };
  return {
    app, page, port, base, control, state, profile,
    close: async (keepProfile = false) => {
      // Playwright waits until every process holding the app's stdout/stderr has gone; when that
      // takes long, say which processes are still there (CI: sendeton hung here on Linux)
      const pid = app.process().pid;
      const closing = app.close().catch(() => {});
      const slow = setTimeout(() => {
        if (process.platform === 'win32' || !pid) return;
        const ps = spawnSync('ps', ['-eo', 'pid,ppid,pgid,stat,etime,args'], { encoding: 'utf8' }).stdout ?? '';
        console.log(`[close] Prozess ${pid} nach 30 s noch nicht beendet:\n${ps.split('\n').filter((l, i) => i === 0 || new RegExp(`^\\s*\\d+\\s+\\d+\\s+${pid}\\s`).test(l) || /electron|ffmpeg/i.test(l)).map((l) => l.slice(0, 240)).join('\n')}`);
      }, 30_000);
      await closing; clearTimeout(slow);
      if (!keepProfile) rmSync(profile, { recursive: true, force: true });
    },
  };
}

/**
 * Electron without Playwright's launcher. That one switches on focus emulation, and Chromium then keeps
 * the page "visible" whatever happens to its window (EmulationHandler::SetFocusEmulationEnabled), so
 * nothing can be learned about hidden windows. Offers the part of ElectronApplication used in this file.
 */
async function plainElectron(o: { executablePath?: string; args: string[]; cwd: string; env: NodeJS.ProcessEnv }): Promise<ElectronApplication> {
  const p = own(spawn(o.executablePath ?? createRequire(import.meta.url)('electron') as string, ['--inspect=0', '--remote-debugging-port=0', ...o.args],
    { cwd: o.cwd, env: { ...o.env, NODE_OPTIONS: undefined }, stdio: ['ignore', 'ignore', 'pipe'] }));
  let log = '';
  p.stderr!.on('data', (d) => { log += d; });
  const url = (what: string) => until(() => log.match(new RegExp(`^${what} listening on (ws://\\S+)\\r?\\n`, 'm'))?.[1], 120_000, `${what} meldet sich nicht`);
  // main process over its Node inspector
  const node = new WebSocket(await url('Debugger'));
  await new Promise((ok, fail) => { node.onopen = ok; node.onerror = () => fail(new Error('Inspector nicht erreichbar')); });
  let n = 0;
  const evaluate = (fn: unknown, arg?: unknown) => new Promise((ok, fail) => {
    const id = ++n, answer = (e: MessageEvent) => {
      const m = JSON.parse(String(e.data)), bad = m.error ?? m.result?.exceptionDetails;
      if (m.id !== id) return;
      node.removeEventListener('message', answer);
      if (bad) fail(new Error(bad.exception?.description ?? bad.message ?? bad.text)); else ok(m.result.result.value);
    };
    if (node.readyState !== WebSocket.OPEN) { fail(new Error('App läuft nicht mehr')); return; }
    node.addEventListener('message', answer);
    node.addEventListener('close', () => fail(new Error('App läuft nicht mehr')), { once: true });
    node.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: `(${fn})(require('electron'), ${JSON.stringify(arg)})`, includeCommandLineAPI: true, awaitPromise: true, returnByValue: true } }));
  });
  const browser = await chromium.connectOverCDP(await url('DevTools'), { noDefaults: true });
  return {
    evaluate, process: () => p,
    // for a test that watches the app end by itself: Node does not end while the inspector is attached
    release: async () => { await browser.close().catch(() => {}); node.close(); },
    firstWindow: () => until(() => browser.contexts()[0]?.pages()[0], 120_000, 'Fenster'),
    close: async () => {
      const late = setTimeout(() => p.kill('SIGKILL'), 60_000);
      const gone = new Promise((ok) => { if (p.exitCode !== null || p.signalCode !== null) ok(0); else p.once('exit', ok); });
      await browser.close().catch(() => {});
      await evaluate(({ app }: typeof Electron) => app.quit()).catch(() => {});
      node.close(); // Node waits at its end until the inspector has let go
      await gone; clearTimeout(late);
    },
  } as unknown as ElectronApplication;
}

export async function until<T>(fn: () => Promise<T | false | null | undefined> | T | false | null | undefined, timeoutMs = 60_000, what = 'Bedingung'): Promise<T> {
  const t0 = Date.now();
  let last: unknown;
  for (;;) {
    try { const v = await fn(); if (v) return v; } catch (e) { last = e; }
    if (Date.now() - t0 > timeoutMs) throw new Error(`${what} nach ${timeoutMs} ms nicht erfüllt${last ? `: ${(last as Error).message}` : ''}`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

/**
 * Trace intensity (0 … 1 of the column maximum) by signal level, for column positions
 * `fractions` (0 … 1 of the picture width) in the visible panel showing `scope`. Reads the
 * blit canvas: trace only, the graticule is on a separate overlay canvas.
 */
export async function waveProfile(page: Page, scope: string, fractions: number[], range: [number, number] = [WAVE_MIN, WAVE_MAX]): Promise<{ level: number; v: number }[][]> {
  return page.evaluate(({ scope, fr, wmin, wmax }) => {
    const el = [...document.querySelectorAll<HTMLElement>('.panel')].find((p) =>
      p.getBoundingClientRect().width > 4 && p.dataset.scope === scope);
    if (!el) throw new Error(`kein sichtbares Panel ${scope}`);
    const c = el.querySelector<HTMLCanvasElement>('canvas.blit')!;
    const dpr = c.width / c.getBoundingClientRect().width;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    const cssW = c.width / dpr, cssH = c.height / dpr;
    const r = { x: 44, y: 8, w: Math.max(10, cssW - 52), h: Math.max(10, cssH - 16) };
    return fr.map((f) => {
      const x = Math.round((r.x + f * r.w) * dpr);
      const y0 = Math.round(r.y * dpr), y1 = Math.round((r.y + r.h) * dpr);
      const col = ctx.getImageData(x - 2, y0, 5, y1 - y0).data;
      const rows: { level: number; v: number }[] = [];
      let max = 0;
      for (let y = 0; y < y1 - y0; y++) {
        let s = 0;
        for (let k = 0; k < 5; k++) { const i = (y * 5 + k) * 4; s += col[i] + col[i + 1] + col[i + 2]; }
        rows.push({ level: wmax - ((y + 0.5) / (y1 - y0)) * (wmax - wmin), v: s });
        max = Math.max(max, s);
      }
      return rows.map((q) => ({ level: q.level, v: max ? q.v / max : 0 }));
    });
  }, { scope, fr: fractions, wmin: range[0], wmax: range[1] });
}

/** Level of the brightest trace row per column (NaN = empty column). */
export async function waveLevels(page: Page, scope: string, fractions: number[], range?: [number, number]): Promise<number[]> {
  return (await waveProfile(page, scope, fractions, range)).map((col) => {
    let best = col[0];
    for (const q of col) if (q.v > best.v) best = q;
    return best && best.v > 0 ? best.level : NaN;
  });
}

/** Strongest trace within ±tol around `level` (0 … 1 of the column maximum). */
export const traceNear = (profile: { level: number; v: number }[], level: number, tol = 0.012) =>
  Math.max(0, ...profile.filter((q) => Math.abs(q.level - level) <= tol).map((q) => q.v));


/** Set up: one large panel with the given scope, showing source 1. */
export async function singlePanel(a: App, scope: string) {
  expectOk(await a.control({ cmd: 'layout.preset', preset: 1 }));
  expectOk(await a.control({ cmd: 'panel.scope', panel: 1, scope }));
}

export function expectOk(r: { ok: boolean; error?: string }) {
  if (!r.ok) throw new Error(`Steuerbefehl fehlgeschlagen: ${r.error}`);
  return r;
}

export function which(bin: string): string | null {
  const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', [bin], { encoding: 'utf8' });
  if (r.status === 0 && r.stdout.trim()) return r.stdout.trim().split(/\r?\n/)[0];
  for (const d of ['/opt/homebrew/bin', '/usr/local/bin']) if (existsSync(join(d, bin))) return join(d, bin);
  return null;
}

/**
 * The ffmpeg the desktop app ships, fetched for this machine (npm run ffmpeg:fetch,
 * vendor/ffmpeg/<target>/); the bridge of the test app takes it before any system ffmpeg.
 */
export const SHIPPED_FFMPEG = ((): string | null => {
  const target = process.platform === 'darwin' ? 'darwin-universal' : `${process.platform}-${process.arch}`;
  const f = join(ROOT, 'vendor', 'ffmpeg', target, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
  return existsSync(f) ? f : null;
})();

/**
 * Child processes of this worker (publishers, receivers, mediamtx): killed when the worker
 * exits, so none outlives an aborted run and keeps its port (#123). Per test cleanup stays in
 * afterEach/afterAll of the spec.
 */
const owned = new Set<ChildProcess>();
export function own<T extends ChildProcess>(p: T): T {
  owned.add(p); p.once('exit', () => owned.delete(p));
  return p;
}
process.once('exit', () => { for (const p of owned) p.kill('SIGKILL'); });

/** Give a listener a deadline of its own: ffmpeg ends by itself if nobody connects or the stream stalls. */
export const LISTEN_TIMEOUT_S = 300, RW_TIMEOUT_S = 60;

/** mediamtx on free ports: RTSP (TCP and UDP), with `srt` also an SRT listener (UDP). */
export async function startMediamtx(bin: string, opts: { srt?: boolean } = {}): Promise<{ rtsp: number; srt: number; stop: () => Promise<void>; proc: ChildProcess }> {
  const rtsp = await freePort(), rtp = 20000 + 2 * Math.floor(Math.random() * 10000);
  const srt = opts.srt ? await freePort() : 0;
  const dir = mkdtempSync(join(tmpdir(), 'lzs-mtx-'));
  const cfg = join(dir, 'mediamtx.yml');
  writeFileSync(cfg, [
    'logLevel: warn',
    `rtspAddress: 127.0.0.1:${rtsp}`,
    // UDP as well (own RTP reception over UDP, low-latency mode); RTP port even, RTCP = RTP + 1
    'rtspTransports: [tcp, udp]', `rtpAddress: :${rtp}`, `rtcpAddress: :${rtp + 1}`,
    'rtmp: no', 'hls: no', 'webrtc: no', ...(srt ? ['srt: yes', `srtAddress: 127.0.0.1:${srt}`] : ['srt: no']), 'moq: no', 'api: no', 'metrics: no', 'pprof: no', 'playback: no',
    'paths:', '  all_others:',
  ].join('\n'));
  // cwd = temp dir: mediamtx writes auto.crt/auto.key into its working directory
  const proc = own(spawn(bin, [cfg], { cwd: dir, stdio: ['ignore', 'ignore', 'pipe'] }));
  let err = '';
  proc.stderr?.on('data', (d) => { err += d; });
  await until(() => new Promise<boolean>((ok) => {
    const s = createServer();
    s.once('error', () => ok(true)); // port taken = mediamtx listens
    s.listen(rtsp, '127.0.0.1', () => s.close(() => ok(false)));
  }), 15_000, `mediamtx startet nicht ${err}`);
  // On Windows a live process locks its working directory until exit.
  const exited = new Promise<void>(resolve => {
    if (proc.exitCode !== null || proc.signalCode !== null) resolve();
    else proc.once('exit', () => resolve());
  });
  return { rtsp, srt, proc, stop: async () => {
    proc.kill('SIGKILL');
    await exited;
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  } };
}

/** Click an item of the native application menu by its command id (src/menu/appMenu.ts). */
/**
 * Click an item of the "+ Quelle" bar: its groups are dropdowns (popover menus), so the menu that
 * holds the item is opened first. `name` as in hasText; `exact` for a whole-label match.
 */
export async function addMenu(page: Page, name: string | RegExp, exact = false) {
  const has = exact && typeof name === 'string' ? new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) : name;
  const item = page.locator('#add .add-menu button', { hasText: has }).first();
  await item.evaluate((b) => { const m = b.closest<HTMLElement>('[popover]'); if (m && !m.matches(':popover-open')) m.showPopover(); });
  await item.click();
}

export async function menuClick(a: App, id: string) {
  await until(() => a.app.evaluate(({ Menu }, id) => !!Menu.getApplicationMenu()?.getMenuItemById(id), id), 30_000, `Menüpunkt ${id}`);
  await a.app.evaluate(({ Menu }, id) => Menu.getApplicationMenu()!.getMenuItemById(id)!.click(), id);
}

/** Unfold a source card of the sidebar (cards start folded to one row; a new source starts unfolded). */
export async function openCard(card: Locator): Promise<Locator> {
  await card.waitFor();
  if (!(await card.evaluate((el) => el.classList.contains('open')))) await card.locator('.src-toggle').first().click();
  return card;
}

/** Choose a source in a panel head's picker (value = source id, `all:<id>` or `follow:<n>`); the picker is a dropdown with search. */
export async function pickSource(page: Page, value: string, head = 0): Promise<void> {
  await page.locator('.phead .picker-trigger').nth(head).click();
  await page.locator(`.picker-pop:popover-open .pk-item[data-value="${value}"]`).click();
}

/** The newest source's card: the sidebar lists sources in groups, so the last card in the DOM is not the last source. */
export async function lastCard(page: Page): Promise<Locator> {
  const n = await page.locator('#source-list .src').count();
  return page.locator(`#source-list .src[data-idx="${n - 1}"]`);
}
