import { createRequire } from 'node:module';
import { createServer, type RequestListener } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
const require = createRequire(import.meta.url);
const { errorCode, loadLocalUI, probeBridge } = require('../electron/startup.cjs');
const origin = 'http://127.0.0.1:50875';
const fail = () => Object.assign(new Error(`ERR_FAILED (-2) loading '${origin}'`), { errno: -2 });
const tick = () => Promise.resolve();
const server = createServer();
afterEach(async () => { if (server.listening) await new Promise<void>(r => server.close(() => r())); server.removeAllListeners('request'); });
async function listen(handler: RequestListener) {
  server.on('request', handler);
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('test port');
  return `http://127.0.0.1:${address.port}`;
}
describe('local desktop startup (# ERR_FAILED)', () => {
  it('recovers from the exact screenshot error without changing the URL', async () => {
    const win = { isDestroyed: () => false, loadURL: vi.fn().mockRejectedValueOnce(fail()).mockResolvedValue(undefined) };
    const probe = vi.fn().mockResolvedValue(undefined); const wait = vi.fn(tick); const retry = vi.fn();
    await loadLocalUI(win, origin, { probe, wait, delays: [0, 250], onRetry: retry });
    expect(win.loadURL.mock.calls).toEqual([[origin], [origin]]); expect(probe).toHaveBeenCalledTimes(2);
    expect(retry).toHaveBeenCalledWith('ERR_FAILED', 1); expect(wait).toHaveBeenCalledWith(250);
    expect(errorCode(fail())).toBe('ERR_FAILED');
  });
  it('does not navigate until the actual bridge is ready', async () => {
    const win = { isDestroyed: () => false, loadURL: vi.fn().mockResolvedValue(undefined) };
    const probe = vi.fn().mockRejectedValueOnce(Object.assign(new Error('refused'), { code: 'ECONNREFUSED' })).mockResolvedValue(undefined);
    await loadLocalUI(win, origin, { probe, wait: tick, delays: [0, 1] });
    expect(win.loadURL).toHaveBeenCalledOnce(); expect(probe).toHaveBeenCalledTimes(2);
  });
  it('fails boundedly and classifies a proxy without revealing its URL', async () => {
    const win = { isDestroyed: () => false, loadURL: vi.fn().mockRejectedValue(fail()) };
    const resolveProxy = vi.fn().mockResolvedValue('PROXY confidential.example:1234; DIRECT');
    await expect(loadLocalUI(win, origin, { probe: tick, wait: tick, delays: [0, 1, 2], resolveProxy })).rejects.toMatchObject({ code: 'ERR_FAILED', bridge: 'HTTP 200', stage: 'renderer', proxy: 'proxy' });
    expect(win.loadURL).toHaveBeenCalledTimes(3); expect(resolveProxy).toHaveBeenCalledOnce();
  });
  it('does not retry a permanent bridge error or navigate', async () => {
    const win = { isDestroyed: () => false, loadURL: vi.fn() };
    const probe = vi.fn().mockRejectedValue(Object.assign(new Error('missing dist'), { code: 'LZS_HTTP_500' }));
    await expect(loadLocalUI(win, origin, { probe, wait: tick })).rejects.toMatchObject({ code: 'LZS_HTTP_500', stage: 'bridge' });
    expect(probe).toHaveBeenCalledOnce(); expect(win.loadURL).not.toHaveBeenCalled();
  });
  it('stops if the window closes instead of opening a new window', async () => {
    let destroyed = false; const win = { isDestroyed: () => destroyed, loadURL: vi.fn(async () => { destroyed = true; throw fail(); }) };
    await expect(loadLocalUI(win, origin, { probe: tick, wait: tick })).rejects.toBeTruthy(); expect(win.loadURL).toHaveBeenCalledOnce();
  });
  it('rejects nonlocal, redirected or credentialed origins before navigation', async () => {
    const win = { isDestroyed: () => false, loadURL: vi.fn() }; const probe = vi.fn();
    for (const url of ['http://example.test:50875', 'http://user:pass@127.0.0.1:50875', 'http://127.0.0.1:50875/foo', 'https://127.0.0.1:50875']) await expect(loadLocalUI(win, url, { probe })).rejects.toBeTruthy();
    expect(probe).not.toHaveBeenCalled(); expect(win.loadURL).not.toHaveBeenCalled();
  });
  it('probes real HTML on an ephemeral loopback port', async () => {
    const url = await listen((_req, res) => { res.writeHead(200, {'content-type':'text/html; charset=utf-8'}); res.end('<html>Scopes</html>'); });
    await expect(probeBridge(url)).resolves.toBeUndefined();
  });
  it('rejects real non-HTML or redirected bridge responses', async () => {
    let status = 200; const url = await listen((_req, res) => { res.writeHead(status, {'content-type':'application/json', location:'/other'}); res.end('{}'); });
    await expect(probeBridge(url)).rejects.toMatchObject({ code:'LZS_HTTP_200' });
    status = 302; await expect(probeBridge(url)).rejects.toMatchObject({ code:'LZS_HTTP_302' });
  });
  it('bounds a hung real HTTP request', async () => {
    const url = await listen(() => {}); await expect(probeBridge(url, 20)).rejects.toMatchObject({ code:'ETIMEDOUT' });
  });
});
