import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { type App, expectOk, launchApp, until } from './app';

// Share with an iPad (#355, server/tablet.mjs, server/tabletPage.mjs): the whole way in the desktop
// app. The "iPad" is a window with its own storage and cookies that comes in over the shared port.

interface Share { on: boolean; port: number; token: string; code: string; devices: { mode: string }[] }
const setShare = async (a: App, on: boolean): Promise<Share> => (await fetch(`${a.base}/api/tablet`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ on }),
})).json() as Promise<Share>;
const readShare = async (a: App) => (await fetch(`${a.base}/api/tablet`)).json() as Promise<Share>;
/** Windows of the app: which there are, and whether they stand on the screen. */
const windows = (a: App) => a.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => ({ url: w.webContents.getURL(), visible: w.isVisible() })));
const outputs = async (a: App) => (await windows(a)).filter((w) => w.url.includes('hidden=1'));

/**
 * CI has no graphics card: all windows share one software renderer. Measured there (12/2026): with the six
 * scopes of the start layout a picture for the iPad takes 5 to 20 s, with a single panel about 4 s.
 */
const SOFTWARE = process.platform === 'linux';
const PICTURE_MS = 120_000;
const lightLoad = async (a: App) => { expectOk(await a.control({ cmd: 'layout.preset', preset: 1 })); };

test.describe('ein iPad im Netz', () => {
  let a: App, s: Share, shared = '';
  test.beforeAll(async () => {
    a = await launchApp();
    await lightLoad(a);
    expectOk(await a.control({ cmd: 'pattern.select', pattern: 'diagonal' }));
    s = await setShare(a, true);
    shared = `http://127.0.0.1:${s.port}`;
  });
  test.afterAll(async () => { await a?.close(); });

  async function ipad(path: string): Promise<Page> {
    const opened = a.app.waitForEvent('window');
    await a.app.evaluate(({ BrowserWindow }, url) => {
      const w = new BrowserWindow({ width: 1180, height: 820, webPreferences: { partition: `ipad-${Date.now()}`, contextIsolation: true, sandbox: true } });
      void w.loadURL(url);
    }, `${shared}${path}`);
    return opened;
  }
  /** Fingerprint of the picture on the iPad ('' before the first one). */
  const picture = (p: Page) => p.evaluate(() => {
    const c = document.getElementById('pic') as HTMLCanvasElement;
    if (c.width <= 16) return '';
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 997) sum = (sum * 31 + d[i]) >>> 0;
    return `${c.width}x${c.height}:${sum}`;
  });

  test('ohne Kopplung gibt es die Seite und sonst nichts, der Code führt hinein', async () => {
    const p = await ipad('/');
    // the bare address leads to the page that says how to pair, not to the app
    await expect(p.locator('#pair h1')).toHaveText('Dieses iPad koppeln');
    await p.locator('#pair input').fill(s.code === '000000' ? '111111' : '000000');
    await p.locator('#pair button').click();
    await expect(p.locator('#pair .warn')).toHaveText('Dieser Code stimmt nicht.');
    await p.locator('#pair input').fill(s.code);
    await p.locator('#pair button').click();
    await expect(p.locator('#pick .job')).toHaveCount(3);
    await p.close();
  });

  test('Bild mit Overlays: läuft, ohne dass am Rechner ein Fenster aufgeht', async () => {
    test.setTimeout(6 * PICTURE_MS);
    const p = await ipad(`/tablet?k=${s.token}`);
    await p.locator('[data-job="overlay"]').click();
    const first = await until(() => picture(p), PICTURE_MS, 'erstes Bild auf dem iPad');
    await until(async () => (await picture(p)) !== first, PICTURE_MS, 'das Bild bewegt sich');
    await expect(p.locator('#flag')).toBeHidden();
    const out = await outputs(a);
    expect(out).toHaveLength(1);
    expect(out[0].visible).toBe(false);
    expect((await readShare(a)).devices.map((d) => d.mode)).toEqual(['overlay']);
    // the picture goes along with the source selected on the computer
    expect(await p.evaluate(() => (document.querySelector('[data-view="overlay"]') as HTMLElement).getAttribute('aria-pressed'))).toBe('true');
    // the scopes of the computer instead
    await p.locator('[data-view="grid"]').click();
    await until(async () => (await outputs(a)).length === 2, 30_000, 'Ausgabe mit den Scopes');
    await until(() => picture(p), PICTURE_MS, 'Scopes auf dem iPad');
    // a reload leads straight back to the job, and stays one entry in the list
    await p.reload();
    await until(() => picture(p), PICTURE_MS, 'Bild nach dem Neuladen');
    await until(async () => (await readShare(a)).devices.length === 1, 15_000, 'ein Eintrag je iPad');
    await p.close();
    await until(async () => (await readShare(a)).devices.length === 0, 30_000, 'iPad abgemeldet');
  });

  test('Fernbedienung: Tasten wirken am Rechner', async () => {
    const p = await ipad(`/tablet?k=${s.token}&job=rcp`);
    const button = (name: string | RegExp) => p.locator('#panel button', { hasText: name });
    await expect(button('Einfrieren')).toBeVisible();
    await button('Einfrieren').click();
    await expect(button('Einfrieren')).toHaveAttribute('aria-pressed', 'true');
    await button('Einfrieren').click();
    await expect(button('Einfrieren')).toHaveAttribute('aria-pressed', 'false');
    const st = await a.state() as unknown as { presets: { key: string; label: string }[]; preset: string };
    const other = st.presets.find((x) => x.key !== st.preset)!;
    await p.locator('#panel section', { hasText: 'Layouts' }).getByRole('button', { name: other.label, exact: true }).click();
    await until(async () => (await a.state()).preset === other.key, 15_000, 'Layout gewechselt');
    await lightLoad(a);
    await p.close();
  });

  test('Zweiter Bildschirm: beginnt mit Anordnung und Quelle des Rechners', async () => {
    const before = await a.state();
    expect(before).toMatchObject({ pattern: { id: 'diagonal' } });
    const p = await ipad(`/tablet?k=${s.token}`);
    // Distinguish a refused/busy bridge from a bad import or a missing control
    // connection. Do not log the pairing URL, workspace or source names.
    const responses: number[] = [];
    p.on('response', r => { if (new URL(r.url()).pathname === '/api/tablet/workspace') responses.push(r.status()); });
    await p.locator('[data-job="screen"]').click();
    const second = async () => (await (await fetch(`${a.base}/api/control?window=ipad`)).json()).state as { layoutName: string; pattern: { id: string } | null; panels: { scope: string }[] } | null;
    const st = await until(async () => {
      const x = await second();
      if (x?.pattern?.id === 'diagonal') return x;
      throw new Error(`workspace HTTP ${responses.join(',') || '–'}, iPad ${x ? x.pattern?.id ?? 'kein Testbild' : 'kein Zustand'}`);
    }, 60_000, 'Quelle des Rechners übernommen');
    expect(st.panels.map((x) => x.scope)).toEqual(before.panels.map((x) => x.scope));
    // the window of the test before was torn down without a goodbye: it goes after the timeout (20 s)
    await until(async () => (await readShare(a)).devices.map((d) => d.mode).join() === 'screen', 40_000, 'nur der zweite Bildschirm in der Liste');
    await p.close();
  });

  test('Teilen beenden: das iPad sagt es und nichts bleibt offen', async () => {
    const p = await ipad(`/tablet?k=${s.token}&job=rcp`);
    await expect(p.locator('#panel button').first()).toBeVisible();
    await setShare(a, false);
    await expect(p.locator('#note')).toContainText('verloren');
    // shared again with a new pairing: the old token is worth nothing, and the page asks for the code
    const again = await setShare(a, true);
    expect(again.port).toBe(s.port);
    expect(again.token).not.toBe(s.token);
    await expect(p.locator('#pair .warn')).toContainText('beendet oder neu gestartet');
    await p.close();
  });
});

// Playwright's launcher keeps every page "visible"; these need windows that are really hidden.
test.describe('verdeckte Fenster', () => {
  let a: App;
  test.beforeAll(async () => { a = await launchApp({ plain: true }); });
  test.afterAll(async () => { await a?.close(); });

  /** Pictures of an output: from the first one on for `ms`, and how many different ones are among them. */
  const receive = (port: number, token: string, name: string, ms: number) => new Promise<{ n: number; different: number }>((ok, fail) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/out/${name}?token=${token}`);
    const seen = new Set<string>();
    let n = 0;
    const none = setTimeout(() => { ws.close(); fail(new Error(`kein Bild in ${PICTURE_MS / 1000} s`)); }, PICTURE_MS);
    ws.binaryType = 'arraybuffer';
    ws.onmessage = (e) => {
      if (!n++) { clearTimeout(none); setTimeout(() => { ws.close(); ok({ n, different: seen.size }); }, ms); }
      const b = Buffer.from(e.data as ArrayBuffer); seen.add(createHash('sha1').update(b).digest('hex'));
    };
    ws.onerror = () => { clearTimeout(none); fail(new Error('kein Bild-WebSocket')); };
  });

  test('das iPad bekommt weiter neue Bilder, wenn das Hauptfenster versteckt ist', async () => {
    test.setTimeout(3 * PICTURE_MS);
    await lightLoad(a);
    expectOk(await a.control({ cmd: 'pattern.select', pattern: 'diagonal' }));
    const s = await setShare(a, true);
    expectOk(await a.control({ cmd: 'output.open', name: 'ipad', view: 'overlay', stream: 'ipad', fullscreen: false, hidden: true }));
    await until(async () => (await (await fetch(`${a.base}/api/outputs`)).json() as { name: string }[]).some((o) => o.name === 'ipad'), 60_000, 'Ausgabe meldet sich');
    await a.app.evaluate(({ BrowserWindow }) => { for (const w of BrowserWindow.getAllWindows()) if (w.isVisible()) w.hide(); });
    await new Promise((r) => setTimeout(r, 6000));
    expect((await windows(a)).every((w) => !w.visible)).toBe(true);
    // The pattern moves: a window at rest would send the same picture again and again, or none.
    const got = await receive(s.port, s.token, 'ipad', SOFTWARE ? 40_000 : 5000);
    expect(got.different, `${got.n} Bilder`).toBeGreaterThan(SOFTWARE ? 3 : 8);
  });

  test('lädt das Hauptfenster neu, endet die alte Ausgabe und eine neue geht auf', async () => {
    expect(await outputs(a)).toHaveLength(1);
    await a.app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows().find((w) => !w.webContents.getURL().includes('view='))!.webContents.reload(); });
    await until(async () => (await outputs(a)).length === 0, 30_000, 'alte Ausgabe geschlossen');
    await until(async () => (await a.control({ cmd: 'output.open', name: 'ipad', view: 'overlay', stream: 'ipad', fullscreen: false, hidden: true })).ok, 60_000, 'neue Ausgabe');
    await until(async () => (await outputs(a)).length === 1, 30_000, 'neue Ausgabe offen');
  });

  test('ein unsichtbares Fenster hält die App beim Schließen nicht am Leben', async () => {
    expect(await outputs(a)).toHaveLength(1);
    const p = a.app.process();
    const gone = new Promise<void>((ok) => { p.once('exit', () => ok()); });
    // closed a moment later, once the test has let go: an attached inspector alone would keep the process waiting
    await a.app.evaluate(({ BrowserWindow }) => { setTimeout(() => BrowserWindow.getAllWindows().find((w) => !w.webContents.getURL().includes('view='))!.close(), 2000); });
    await (a.app as unknown as { release: () => Promise<void> }).release();
    await Promise.race([gone, new Promise((_, fail) => { setTimeout(() => fail(new Error('App läuft nach dem Schließen des Hauptfensters weiter')), 30_000); })]);
  });
});
