// Share with an iPad (#355): the share itself (token, pairing code, device list, addresses) and
// the bridge end to end – the second listener really serves the page, the pairing code leads to
// it, a paired tablet is counted, and switching off closes the listener again.
import { connect } from 'node:net';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
// @ts-expect-error plain JS module
import { DEVICE_TIMEOUT_MS, MAX_CODE_TRIES, MODES, TabletShare, newCode, newToken, tabletInfo, tabletUrls } from '../server/tablet.mjs';
// @ts-expect-error plain JS module
import { TEXTS, tabletPage } from '../server/tabletPage.mjs';
import { controlAccess } from '../server/control.mjs';
import { deviceName, tabletWorkspace } from '../src/tablet';

/** A share whose listener is a stub: no socket, but the same state machine. */
const stubShare = (now = () => 1000) => {
  let opened = 0, stopped = 0;
  const share = new TabletShare({
    now,
    open: async (port: number) => { opened++; return { port: port || 41930, stop: () => { stopped++; } }; },
  });
  return { share, counts: () => ({ opened, stopped }) };
};

describe('pairing', () => {
  it('token is 32 hex characters, the code six digits', () => {
    for (let i = 0; i < 20; i++) {
      expect(newToken()).toMatch(/^[a-f0-9]{32}$/);
      expect(newCode()).toMatch(/^\d{6}$/);
    }
    expect(new Set(Array.from({ length: 20 }, newToken)).size).toBe(20);
  });

  it('accepts only the current token, and nothing while the share is off', async () => {
    const { share } = stubShare();
    expect(share.on).toBe(false);
    expect(share.accepts(newToken())).toBe(false);
    const on = await share.start(0);
    expect(on.on).toBe(true);
    expect(share.accepts(share.token)).toBe(true);
    expect(share.accepts(share.token.toUpperCase())).toBe(false);
    expect(share.accepts(`${share.token}x`)).toBe(false);
    expect(share.accepts('')).toBe(false);
    expect(share.accepts(null)).toBe(false);
    const old = share.token;
    await share.stop();
    expect(share.accepts(old)).toBe(false);
  });

  it('a new switch-on makes a new token and a new code', async () => {
    const { share, counts } = stubShare();
    await share.start(0);
    const first = { token: share.token, code: share.code };
    await share.stop();
    await share.start(0);
    expect(share.token).not.toBe(first.token);
    expect(share.code).not.toBe(first.code);
    expect(counts()).toEqual({ opened: 2, stopped: 1 });
  });

  it('takes the pairing of the last session back, and only a real one', async () => {
    const { share } = stubShare();
    const old = newToken();
    await share.start(0, { token: old });
    expect(share.accepts(old)).toBe(true);
    await share.stop();
    await share.start(0, { token: 'guess' });
    expect(share.accepts('guess')).toBe(false);
    expect(share.token).toMatch(/^[a-f0-9]{32}$/);
  });

  it('a switch-on that fails says so and does not hold up the next', async () => {
    let busy = true;
    const share = new TabletShare({ open: async (port: number) => { if (busy) throw new Error('EADDRINUSE'); return { port: port || 41930, stop: () => {} }; } });
    await expect(share.start(0)).rejects.toThrow('EADDRINUSE');
    expect(share.on).toBe(false);
    busy = false;
    expect((await share.start(0)).on).toBe(true);
  });

  it('switching on twice keeps the one listener and its token', async () => {
    const { share, counts } = stubShare();
    await share.start(0);
    const token = share.token;
    await share.start(0);
    expect(share.token).toBe(token);
    expect(counts().opened).toBe(1);
  });

  it('the typed pairing code leads to the token, a wrong one nowhere', async () => {
    const { share } = stubShare();
    await share.start(0);
    expect(share.tokenForCode(share.code)).toBe(share.token);
    expect(share.tokenForCode('000000' === share.code ? '111111' : '000000')).toBe('');
    await share.stop();
    expect(share.tokenForCode('123456')).toBe('');
  });
});

describe('devices', () => {
  it('one entry per page, newest first, forgotten after the timeout', async () => {
    let now = 1000;
    const { share } = stubShare(() => now);
    await share.start(0);
    share.seen({ id: 'a', ip: '192.0.2.5', mode: 'overlay', agent: 'iPad' });
    now += 1000;
    share.seen({ ip: '192.0.2.6', mode: 'rcp', agent: 'iPad' });
    now += 1000;
    share.seen({ id: 'a', ip: '192.0.2.5', mode: 'rcp', agent: 'iPad' }); // same page, another job
    expect(share.devices().map((d: { ip: string; mode: string }) => `${d.ip} ${d.mode}`)).toEqual(['192.0.2.5 rcp', '192.0.2.6 rcp']);
    // a second page behind the same address is a second device
    share.seen({ id: 'b', ip: '192.0.2.5', mode: 'overlay', agent: 'iPad' });
    expect(share.devices()).toHaveLength(3);
    now += DEVICE_TIMEOUT_MS + 1;
    expect(share.devices()).toEqual([]);
  });

  it('keeps only known jobs and a short agent string', async () => {
    const { share } = stubShare();
    await share.start(0);
    share.seen({ ip: '192.0.2.7', mode: 'nonsense', agent: 'iPad' });
    expect(share.devices()).toEqual([]);
    share.seen({ ip: '192.0.2.7', mode: 'rcp', agent: 'x'.repeat(500) });
    const [d] = share.devices();
    expect(d.agent.length).toBeLessThanOrEqual(80);
    expect(MODES).toEqual(['screen', 'overlay', 'rcp']);
  });

  it('switching off clears the list', async () => {
    const { share } = stubShare();
    await share.start(0);
    share.seen({ ip: '192.0.2.8', mode: 'screen', agent: 'iPad' });
    await share.stop();
    expect(share.devices()).toEqual([]);
  });
});

describe('addresses', () => {
  const ifaces = [{ name: 'en0', address: '192.0.2.10' }, { name: 'en1', address: '198.51.100.4' }];

  it('one URL per interface, with the token, plus the short one with the code', () => {
    const urls = tabletUrls({ port: 4193, token: 'a'.repeat(32), code: '123456', ifaces });
    expect(urls).toHaveLength(2);
    expect(urls[0].url).toBe(`http://192.0.2.10:4193/tablet?k=${'a'.repeat(32)}`);
    expect(urls[0].short).toBe('http://192.0.2.10:4193/t/123456');
    expect(urls[1].name).toBe('en1');
  });

  it('no addresses while the share is off', () => {
    expect(tabletUrls({ port: 0, token: '', ifaces })).toEqual([]);
    expect(tabletUrls({ port: 4193, token: '', ifaces })).toEqual([]);
  });

  it('the dialog answer carries state, addresses and devices', async () => {
    const { share } = stubShare();
    expect(tabletInfo(share, { ifaces }).on).toBe(false);
    await share.start(0);
    share.seen({ ip: '192.0.2.5', mode: 'rcp', agent: 'iPad' });
    const info = tabletInfo(share, { ifaces });
    expect(info).toMatchObject({ on: true, port: 41930, network: true });
    expect(info.code).toMatch(/^\d{6}$/);
    expect(info.urls).toHaveLength(2);
    expect(info.devices).toHaveLength(1);
    expect(tabletInfo(share, { ifaces: [] }).network).toBe(false);
  });
});

describe('access with the pairing token', () => {
  it('the pairing code closes after too many wrong tries, the QR code does not', async () => {
    const { share } = stubShare();
    await share.start(0);
    const code = share.code, token = share.token;
    for (let i = 0; i < MAX_CODE_TRIES; i++) expect(share.tokenForCode('000000' === code ? '111111' : '000000')).toBe('');
    // the right code no longer helps either – but whoever scanned the QR code keeps working
    expect(share.tokenForCode(code)).toBe('');
    expect(share.codeBurnt).toBe(true);
    expect(share.status().code).toBe('');
    expect(share.accepts(token)).toBe(true);
    // switching off and on again mints a fresh code with a fresh budget
    await share.stop();
    await share.start(0);
    expect(share.codeBurnt).toBe(false);
    expect(share.tokenForCode(share.code)).toBe(share.token);
  });

  it('two switch-ons at once open one listener, and a stop in between leaves none', async () => {
    let opened = 0, stopped = 0;
    const slow = new TabletShare({
      open: async (port: number) => {
        opened++;
        await new Promise((r) => setTimeout(r, 20));
        return { port: port || 41930, stop: () => { stopped++; } };
      },
    });
    await Promise.all([slow.start(0), slow.start(0), slow.start(0)]);
    expect(opened).toBe(1);
    expect(slow.on).toBe(true);
    await slow.stop();
    expect(stopped).toBe(1);
    // a stop while the listener is still opening must not leave it running
    const race = slow.start(0);
    const off = slow.stop();
    await Promise.all([race, off]);
    expect(slow.on).toBe(false);
    expect(stopped).toBe(2);
  });

  it('a window that closes is gone from the list at once', async () => {
    const { share } = stubShare();
    await share.start(0);
    share.seen({ id: 'a', ip: '192.0.2.5', mode: 'screen', agent: 'iPad' });
    share.seen({ ip: '192.0.2.6', mode: 'rcp', agent: 'iPad' });
    expect(share.devices()).toHaveLength(2);
    share.forget({ id: 'a', ip: '192.0.2.5' });
    expect(share.devices().map((d: { ip: string }) => d.ip)).toEqual(['192.0.2.6']);
  });

  it('a page of a foreign origin stays refused even with the token', async () => {
    const { share } = stubShare();
    await share.start(0);
    expect(controlAccess({
      remote: '192.0.2.5', token: share.token, presented: share.token,
      origin: 'http://evil.example', host: '192.0.2.10:4193',
    })).toMatchObject({ status: 403 });
  });
});

describe('the dialog on the computer', () => {
  it('names a device by its user agent', () => {
    expect(deviceName('Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15')).toBe('iPad');
    expect(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe('iPhone');
    expect(deviceName('Mozilla/5.0 (Linux; Android 14; Pixel 8)')).toBe('Android');
    expect(deviceName('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe('Mac');
    // Safari on the iPad calls itself a Mac; the touch screen gives it away
    expect(deviceName('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', true)).toBe('iPad');
    expect(deviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('Windows');
    expect(deviceName('')).toBe('?');
    // anything else is cut, so one long agent string cannot stretch the dialog
    expect(deviceName('x'.repeat(80))).toHaveLength(24);
  });
});

describe('the page', () => {
  it('offers the three jobs and carries the token from the QR code', () => {
    const page = tabletPage('de');
    expect(page).toContain('Zweiter Bildschirm');
    expect(page).toContain('Bild mit Overlays');
    expect(page).toContain('Fernbedienung');
    // what the jobs do is checked on the running page (e2e/share.spec.ts); here only that it can start
    const script = /<script>([\s\S]*)<\/script>/.exec(page)![1];
    expect(() => new Function(script)).not.toThrow();
  });

  it('English by default, German when asked', () => {
    expect(tabletPage('en')).toContain('Second screen');
    expect(tabletPage('fr')).toContain('Second screen');
    expect(tabletPage('de')).toContain('lang="de"');
    expect(Object.keys(TEXTS.de).sort()).toEqual(Object.keys(TEXTS.en).sort());
  });
});

describe('first workspace on a paired second screen', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  it('retries a busy bridge once and reads the returned workspace', async () => {
    vi.useFakeTimers();
    const read = vi.fn().mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ link: '#ws=Studio~jabc' }));
    vi.stubGlobal('fetch', read);
    const loading = tabletWorkspace('http://bridge', new AbortController().signal);
    await vi.advanceTimersByTimeAsync(500);
    expect(await loading).toBe('Studio~jabc');
    expect(read).toHaveBeenCalledTimes(2);
    expect(read.mock.calls.map(([url]) => url)).toEqual(Array(2).fill('http://bridge/api/tablet/workspace'));
  });
  it('gives up after the second busy reply and stops immediately if pairing is refused', async () => {
    vi.useFakeTimers();
    const read = vi.fn().mockResolvedValue(new Response(null, { status: 503 }));
    vi.stubGlobal('fetch', read);
    const signal = new AbortController().signal;
    const loading = tabletWorkspace('http://bridge', signal);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await loading).toBeNull();
    expect(read).toHaveBeenCalledTimes(2);
    read.mockClear().mockResolvedValue(new Response(null, { status: 403 }));
    expect(await tabletWorkspace('http://bridge', signal)).toBeNull();
    expect(read).toHaveBeenCalledOnce();
  });
  it('leaves a local selection intact if the operator intervenes before the retry', async () => {
    vi.useFakeTimers();
    const read = vi.fn().mockResolvedValue(new Response(null, { status: 503 }));
    vi.stubGlobal('fetch', read);
    const controller = new AbortController();
    const loading = tabletWorkspace('http://bridge', controller.signal);
    await vi.advanceTimersByTimeAsync(100);
    controller.abort();
    await vi.advanceTimersByTimeAsync(500);
    expect(await loading).toBeNull();
    expect(read).toHaveBeenCalledOnce();
  });
});

// ---- the bridge end to end: the second listener really answers
describe('bridge', () => {
  let bridge: { port: number; close: () => void } | null = null;
  let base = '';
  let share: { port: number; code: string; token: string; on: boolean } | null = null;
  const api = (path: string, body?: unknown) => fetch(`${base}${path}`, body
    ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {})
    .then(async (r) => ({ status: r.status, body: (await r.json()) as Record<string, never> }));

  beforeAll(async () => {
    process.env.LZS_BONJOUR = '0'; // no mDNS from a test run
    // @ts-expect-error plain JS module
    const { startBridge } = await import('../server/index.mjs');
    bridge = await startBridge({ port: 0, host: '127.0.0.1' });
    base = `http://127.0.0.1:${bridge!.port}`;
  });
  afterAll(() => bridge?.close());

  it('is off until the app switches it on', async () => {
    const r = await api('/api/tablet');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ ok: true, on: false, port: 0, code: '' });
    expect(await fetch(`${base}/t/123456`).then((x) => x.status)).toBe(404);
  });

  it('serves the page, the short address and the heartbeat on the shared port', async () => {
    const r = await api('/api/tablet', { on: true });
    expect(r.status).toBe(200);
    share = r.body as unknown as typeof share;
    expect(share!.on).toBe(true);
    expect(share!.port).toBeGreaterThan(0);
    const shared = `http://127.0.0.1:${share!.port}`;

    const page = await fetch(`${shared}/tablet`);
    expect(page.status).toBe(200);
    expect(page.headers.get('content-type')).toMatch(/text\/html/);
    expect(await page.text()).toContain('LZ Scopes');
    // /ipad is the same page, for anyone who types what they know
    expect(await fetch(`${shared}/ipad`).then((x) => x.status)).toBe(200);

    const jump = await fetch(`${shared}/t/${share!.code}`, { redirect: 'manual' });
    expect(jump.status).toBe(302);
    expect(jump.headers.get('location')).toBe(`/tablet?k=${share!.token}`);
    expect(await fetch(`${shared}/t/000000`, { redirect: 'manual' })
      .then((x) => (x.headers.get('location') === `/tablet?k=${share!.token}` ? 302 : x.status))).toBe(404);

    // the gate of the share listener answers before the route does: no token, no data
    expect(await fetch(`${shared}/api/tablet/ping?mode=overlay`).then((x) => x.status)).toBe(403);
    const ping = await fetch(`${shared}/api/tablet/ping?mode=overlay&id=p1&token=${share!.token}`);
    expect(ping.status).toBe(200);
    const info = await api('/api/tablet');
    expect((info.body as unknown as { devices: { mode: string }[] }).devices.map((d) => d.mode)).toEqual(['overlay']);
    // the page says goodbye when it closes
    await fetch(`${shared}/api/tablet/ping?id=p1&bye&token=${share!.token}`);
    expect(((await api('/api/tablet')).body as unknown as { devices: unknown[] }).devices).toEqual([]);
  });

  it('keeps waiting for a workspace while a software frame delays the main window beyond 4 s', async () => {
    const app = new WebSocket(base.replace('http', 'ws') + '/control?role=app');
    try {
      await new Promise<void>((ok, fail) => { app.once('open', ok); app.once('error', fail); });
      const link = '#ws=Studio~jabc';
      app.on('message', data => {
        const { type, id, command } = JSON.parse(data.toString());
        if (type !== 'command' || command?.cmd !== 'workspace.link') return;
        setTimeout(() => app.send(JSON.stringify({ type: 'result', id, ok: true, result: { link } })), 4250);
      });
      const result = await fetch(`http://127.0.0.1:${share!.port}/api/tablet/workspace`, { headers: { cookie: `lzs_share=${share!.token}` } });
      expect(result.status).toBe(200);
      expect(await result.json()).toEqual({ ok: true, link });
    } finally { app.close(); }
  }, 25_000);

  it('hands out nothing but the page without the pairing token', async () => {
    const shared = `http://127.0.0.1:${share!.port}`;
    // what a stranger on the same Wi-Fi gets without the QR code: the page, and nothing else
    for (const path of ['/api/devices', '/api/outputs', '/api/recordings', '/api/known-sources', '/out/x.mjpeg', '/api/control', '/api/tablet', '/api/tablet/workspace', '/metrics', '/safe-zones.json', '/index.html', '/assets/x.js']) {
      expect([path, await fetch(`${shared}${path}`).then((x) => x.status)]).toEqual([path, 403]);
    }
    // a person who opens the bare address lands where the code is asked for
    const bare = await fetch(`${shared}/?window=ipad`, { headers: { accept: 'text/html', 'sec-fetch-mode': 'navigate' }, redirect: 'manual' });
    expect([bare.status, bare.headers.get('location')]).toEqual([302, '/tablet']);
    // with the token the same routes answer (403 only ever came from the gate)
    for (const path of ['/api/devices', '/api/outputs']) {
      expect([path, await fetch(`${shared}${path}?token=${share!.token}`).then((x) => x.status)]).toEqual([path, 200]);
    }
    // a WebSocket without the token is refused at the upgrade
    const sock = await fetch(`${shared}/stream?url=pattern:bars`, { headers: { upgrade: 'websocket', connection: 'Upgrade', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', 'sec-websocket-version': '13' } }).catch((e: Error) => e);
    expect(sock instanceof Error ? 'refused' : sock.status).not.toBe(101);
  });

  it('the page sets the pairing cookie, so the app on the iPad needs no token in every address', async () => {
    const shared = `http://127.0.0.1:${share!.port}`;
    const page = await fetch(`${shared}/tablet?k=${share!.token}`);
    const cookie = page.headers.get('set-cookie') ?? '';
    expect(cookie).toContain(`lzs_share=${share!.token}`);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    // and that cookie alone opens the same doors as the token in the query
    expect(await fetch(`${shared}/api/devices`, { headers: { cookie: `lzs_share=${share!.token}` } }).then((x) => x.status)).toBe(200);
    expect(await fetch(`${shared}/api/devices`, { headers: { cookie: 'lzs_share=' + 'b'.repeat(32) } }).then((x) => x.status)).toBe(403);
  });

  it('the switch itself stays with this computer, and the listener really is on the network', async () => {
    const info = (await api('/api/tablet')).body as unknown as { network: boolean; urls: { address: string; url: string }[] };
    if (!info.network) return; // a machine without a network interface of its own
    const { address } = info.urls[0];
    // the second listener binds 0.0.0.0, so its own LAN address answers too
    expect(await fetch(`http://${address}:${share!.port}/tablet`, { signal: AbortSignal.timeout(2000) }).then((x) => x.status)).toBe(200);
    // but switching the share on or off is never a thing the network may do
    expect(await fetch(`http://${address}:${share!.port}/api/tablet?token=${share!.token}`, { signal: AbortSignal.timeout(2000) }).then((x) => x.status)).toBe(403);
    // control, however, is exactly what the token is for
    expect(await fetch(`http://${address}:${share!.port}/api/control?token=${share!.token}`, { signal: AbortSignal.timeout(2000) }).then((x) => x.status)).toBe(200);
    expect(await fetch(`http://${address}:${share!.port}/api/control`, { signal: AbortSignal.timeout(2000) }).then((x) => x.status)).toBe(403);
  });

  it('a broken address is answered, not a reason to fall over', async () => {
    const shared = `http://127.0.0.1:${share!.port}`;
    expect(await fetch(`${shared}/%zz`).then((x) => x.status)).toBe(403);
    expect(await fetch(`${shared}/%zz?token=${share!.token}`).then((x) => x.status)).toBe(400);
    // a mistyped short address lands on the hint, not on the whole app
    expect(await fetch(`${shared}/t/4815`).then((x) => x.status)).toBe(404);
    expect(await fetch(`${shared}/t/48150x`).then((x) => x.status)).toBe(404);
    // and the listener is still there afterwards
    expect(await fetch(`${shared}/tablet`).then((x) => x.status)).toBe(200);
  });

  // Each of these ended the whole bridge once: anyone in the Wi-Fi could have switched the scopes off.
  const raw = (port: number, text: string, hangUp = false) => new Promise<string>((ok) => {
    let got = '';
    const c = connect(port, '127.0.0.1', () => { c.write(text); if (hangUp) c.resetAndDestroy(); });
    c.on('data', (d) => { got += d; }); c.on('error', () => {}); c.on('close', () => ok(got));
    setTimeout(() => c.destroy(), 3000).unref();
  });
  const upgrade = (path: string) => `GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n`;

  it('no request from the network ends the bridge', async () => {
    const port = share!.port;
    expect(await raw(port, 'GET // HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n')).toMatch(/^HTTP\/1\.1 400/);
    expect(await raw(port, upgrade('//'))).toMatch(/^HTTP\/1\.1 400/);
    await Promise.all(Array.from({ length: 30 }, () => raw(port, upgrade('/stream'), true)));
    // a frame no WebSocket may send, on a connection that is properly paired
    const ws = new WebSocket(`ws://127.0.0.1:${port}/out/nobody?token=${share!.token}`);
    await new Promise((ok, no) => { ws.on('open', ok); ws.on('error', no); });
    const closed = new Promise((ok) => { ws.on('close', ok); }); ws.on('error', () => {});
    (ws as unknown as { _socket: { write: (b: Buffer) => void } })._socket.write(Buffer.from([0xff, 0xff, 0xff, 0xff]));
    await closed;
    expect((await api('/api/tablet')).status).toBe(200);
    expect(await fetch(`http://127.0.0.1:${port}/tablet`).then((x) => x.status)).toBe(200);
  });

  it('a page of a foreign origin cannot read the picture of an output window', async () => {
    const answer = (origin?: string) => new Promise<number>((ok) => {
      const ws = new WebSocket(`${base.replace('http', 'ws')}/out/ipad`, origin ? { headers: { origin } } : {});
      ws.on('open', () => { ws.close(); ok(101); }); ws.on('unexpected-response', (_q, r) => { ok(r.statusCode ?? 0); ws.terminate(); }); ws.on('error', () => {});
    });
    expect(await answer('http://evil.example')).toBe(403);
    expect(await answer(base)).toBe(101);
  });

  it('switching off closes the listener and voids the token', async () => {
    const port = share!.port;
    const r = await api('/api/tablet', { on: false });
    expect(r.body).toMatchObject({ ok: true, on: false, code: '', devices: [] });
    await expect(fetch(`http://127.0.0.1:${port}/tablet`, { signal: AbortSignal.timeout(1500) })).rejects.toThrow();
    expect(await fetch(`${base}/t/${share!.code}`).then((x) => x.status)).toBe(404);
  });

  it('refuses nonsense on the switch', async () => {
    expect((await api('/api/tablet', { on: 'maybe' })).status).toBe(400);
    expect(await fetch(`${base}/api/tablet`, { method: 'PUT' }).then((r) => r.status)).toBe(405);
  });
});
