// The bridge has bound its port, but Chromium's first navigation can still fail
// (e.g. transient ERR_FAILED / ERR_CONNECTION_REFUSED). Retry only the same
// verified local origin; never change system proxy/firewall settings or user data.
const http = require('node:http');
const { setTimeout: delay } = require('node:timers/promises');
const RETRY = new Set(['ERR_FAILED', 'ERR_CONNECTION_REFUSED', 'ERR_CONNECTION_RESET', 'ERR_CONNECTION_CLOSED', 'ERR_TIMED_OUT', 'ERR_NETWORK_CHANGED', 'ERR_EMPTY_RESPONSE', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE']);
function errorCode(error) {
  const code = error?.code;
  if (typeof code === 'string' && /^[A-Z0-9_]+$/.test(code)) return code;
  return String(error?.message ?? '').match(/\bERR_[A-Z0-9_]+\b/)?.[0] ?? (error?.errno === -2 ? 'ERR_FAILED' : 'UNKNOWN');
}
function startupError(code) { return Object.assign(new Error(code), { code }); }
function localOrigin(origin) {
  const u = new URL(origin);
  if (u.protocol !== 'http:' || u.hostname !== '127.0.0.1' || u.username || u.password || u.pathname !== '/' || u.search || u.hash) throw startupError('LZS_INVALID_ORIGIN');
  return u;
}
// Node HTTP connects directly, independent of Chromium's selected proxy.
// A 200 proves the bridge served the entry HTML, not that the renderer loaded.
function probeBridge(origin, timeout = 1500) {
  const url = localOrigin(origin);
  return new Promise((resolve, reject) => {
    const req = http.get({ hostname: url.hostname, port: url.port || 80, path: '/', agent: false }, res => {
      res.resume();
      if (res.statusCode !== 200 || !/^text\/html\b/i.test(res.headers['content-type'] ?? '')) {
        reject(startupError(`LZS_HTTP_${res.statusCode ?? 0}`));
      } else {
        res.once('end', resolve);
        res.once('error', reject);
        res.once('aborted', () => reject(startupError('ECONNRESET')));
      }
    });
    const timer = setTimeout(() => req.destroy(startupError('ETIMEDOUT')), timeout);
    req.once('close', () => clearTimeout(timer));
    req.once('error', reject);
  });
}
async function loadLocalUI(win, origin, { probe = probeBridge, wait = delay, delays = [0, 250, 750, 1500, 3000], resolveProxy, onRetry = () => {} } = {}) {
  localOrigin(origin);
  let code = 'UNKNOWN', bridge = 'unverified', stage = 'bridge';
  for (let attempt = 0; attempt < delays.length; attempt++) {
    if (delays[attempt]) await wait(delays[attempt]);
    if (win.isDestroyed()) throw startupError('LZS_WINDOW_CLOSED');
    try {
      stage = 'bridge'; bridge = 'unverified';
      await probe(origin);
      bridge = 'HTTP 200';
      if (win.isDestroyed()) throw startupError('LZS_WINDOW_CLOSED');
      stage = 'renderer';
      await win.loadURL(origin);
      return;
    } catch (error) {
      code = errorCode(error);
      if (win.isDestroyed() || !RETRY.has(code) || attempt === delays.length - 1) break;
      onRetry(code, attempt + 1);
    }
  }
  // Only a classification, never proxy URLs, credentials or other profile data.
  let proxy = 'unknown';
  if (stage === 'renderer' && resolveProxy) {
    let timer;
    try {
      const route = await Promise.race([resolveProxy(origin), new Promise(r => { timer = setTimeout(() => r(null), 750); })]);
      if (typeof route === 'string' && route.trim()) proxy = route.trim() === 'DIRECT' ? 'direct' : 'proxy';
    } catch { /* diagnostics must not hide the original error */ }
    finally { clearTimeout(timer); }
  }
  throw Object.assign(startupError(code), { stage, bridge, proxy });
}
module.exports = { errorCode, loadLocalUI, probeBridge };
