// "Share with iPad" (#355): one switch, one QR code – the computer's side of server/tablet.mjs.
//
// The bridge normally listens on 127.0.0.1 only. Sharing opens a second listener of the same
// bridge on the local network and hands out a pairing token; the QR code carries it. On the iPad
// the page then offers three jobs: second screen (the app as its own window), picture with
// overlays (an output window of this computer) and remote control (the control API as a touch
// surface).
//
// The dialog only works on the computer the bridge runs on: GET/POST /api/tablet are local only.

import { qrCanvas } from './greenscreen/qr';
import { t } from './i18n';
import { shareFromHash } from './workspace';
import { button, checkbox, chip, h, hint, link, openModal, row, section, select, statusDot, type Modal } from './ui';

/** Entry of GET /api/tablet: one reachable address of the share. */
interface ShareUrl { name: string; address: string; url: string; short: string }
interface ShareDevice { ip: string; mode: string; agent: string; touch?: boolean; at: number }
interface ShareInfo {
  on: boolean; port: number; code: string; token: string; since: number;
  urls: ShareUrl[]; devices: ShareDevice[]; network: boolean; codeBurnt?: boolean;
}

const AUTO_KEY = 'lz-scopes.tablet.auto';
/** Marks an explicit "end sharing" for the life of this window, so a reload does not undo it. */
const STOP_KEY = 'lz-scopes.tablet.stopped';
/** The pairing of the last session, kept while the app is to share again at start: the iPads stay paired. */
const TOKEN_KEY = 'lz-scopes.tablet.token';
/** Name of the network interface chosen last (en0, Ethernet …). */
const IFACE_KEY = 'lz-scopes.tablet.iface';
const store = {
  get: (k: string) => { try { return localStorage.getItem(k) ?? ''; } catch { return ''; } },
  set: (k: string, v: string) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* storage off */ } },
};
const autoShare = () => store.get(AUTO_KEY) === '1';
const stoppedHere = () => { try { return sessionStorage.getItem(STOP_KEY) === '1'; } catch { return false; } };

const MODE_KEY = { screen: 'tablet.mode.screen', overlay: 'tablet.mode.overlay', rcp: 'tablet.mode.rcp' } as const;
const modeLabel = (m: string) => (m in MODE_KEY ? t(MODE_KEY[m as keyof typeof MODE_KEY]) : m);

/** Short device name of a user agent string. Safari on the iPad calls itself "Macintosh"; only the touch screen (`touch`) tells the two apart. */
export function deviceName(agent: string, touch = false): string {
  if (/iPad/i.test(agent) || (touch && /Macintosh/i.test(agent))) return 'iPad';
  if (/iPhone/i.test(agent)) return 'iPhone';
  if (/Android/i.test(agent)) return 'Android';
  if (/Macintosh/i.test(agent)) return 'Mac';
  if (/Windows/i.test(agent)) return 'Windows';
  return agent.slice(0, 24) || '?';
}

async function ask(http: () => string, body?: { on: boolean; token?: string }): Promise<ShareInfo & { ok: boolean; error?: string }> {
  const r = await fetch(`${http()}/api/tablet`, body
    ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
    : { signal: AbortSignal.timeout(5000) });
  const j = (await r.json().catch(() => ({}))) as ShareInfo & { ok: boolean; error?: string };
  if (r.ok && j.on && autoShare()) store.set(TOKEN_KEY, j.token);
  // fetch resolves for 403 too; a refusal must not become the dialog's idea of the state
  if (!r.ok) throw Object.assign(new Error(j.error ?? String(r.status)), { status: r.status });
  return j;
}

// A fresh second screen only imports once. A busy or briefly disconnected
// main window returns 503, so give the read one more chance before falling
// back to the local workspace. Never retry a pairing refusal or a bad link.
export async function tabletWorkspace(http: string, signal: AbortSignal): Promise<string | null> {
  const url = http + '/api/tablet/workspace';
  const read = () => fetch(url, { signal, cache: 'no-store' });
  let response = await read();
  if (response.status === 503 || response.status === 504) {
    await new Promise(resolve => setTimeout(resolve, 500));
    if (signal.aborted) return null;
    response = await read();
  }
  if (!response.ok || signal.aborted) return null;
  const { link } = await response.json() as { link?: unknown };
  return !signal.aborted && typeof link === 'string' ? shareFromHash(link) : null;
}

let dlg: Modal | null = null;

/** Open the dialog (Output → Share with iPad …). */
export function openTabletShare(http: () => string) {
  if (dlg) { dlg.open(); return; }
  const box = h('div', { class: 'tablet-share' });
  let info: ShareInfo | null = null, busy = false, iface = store.get(IFACE_KEY), error = '', actionError = '';
  let timer = 0, shown = '';

  const render = () => {
    const on = !!info?.on;
    // the poll runs every three seconds: rebuilding the body then would take the focus out of the
    // network chooser or the checkbox under the user's hands, so nothing moves unless it changed
    const sig = JSON.stringify([on, busy, error, actionError, iface, info?.code, info?.codeBurnt,
      info?.urls?.map((x) => x.address), info?.devices?.map((d) => [d.ip, d.mode, d.agent, d.touch])]);
    if (sig === shown) return;
    shown = sig;
    const urls = info?.urls ?? [];
    const u = urls.find((x) => x.name === iface) ?? urls[0];
    const kids: HTMLElement[] = [
      hint(t('tablet.lead')),
      row(
        button(busy ? t(on ? 'tablet.stopping' : 'tablet.starting') : on ? t('tablet.stop') : t('tablet.start'),
          () => { void toggle(!on); },
          { variant: on ? 'default' : 'primary', disabled: busy, attrs: { 'data-tablet': 'toggle' } }),
        chip(on ? t('tablet.on') : t('tablet.off'), { tone: on ? 'ok' : undefined }),
      ),
    ];
    for (const e of [error, actionError]) if (e) kids.push(hint(h('span', { class: 'warn' }, e)));
    // too many wrong codes: the short address is closed until the share is switched on again
    if (on && info?.codeBurnt) kids.push(hint(h('span', { class: 'warn' }, t('tablet.codeBurnt'))));
    if (on && !urls.length) kids.push(hint(h('span', { class: 'warn' }, t('tablet.noNet'))));
    if (on && u) {
      // the QR code is the whole pairing: scan it and the iPad is in
      kids.push(section(t('tablet.scan'),
        ...(urls.length > 1 ? [row(h('span', { class: 'field-label' }, t('tablet.iface')),
          select(u.name, urls.map((x) => [x.name, `${x.name} · ${x.address}`] as [string, string]), (v) => { iface = v; store.set(IFACE_KEY, v); render(); }))] : []),
        h('div', { class: 'qr', 'data-qr': u.url }, qrCanvas(u.url, 240)),
        hint(t('tablet.typed')),
        h('p', { class: 'mono tablet-url' }, link(u.short || u.url, u.short || u.url)),
        ...(info?.code ? [h('p', { class: 'tablet-code' }, h('span', { class: 'field-label' }, `${t('tablet.code')} `), h('b', {}, info.code))] : []),
      ));
      kids.push(section(t('tablet.devices'),
        ...(info?.devices.length
          ? info.devices.map((d) => row(statusDot('live', modeLabel(d.mode)), h('span', {}, `${deviceName(d.agent, d.touch)} · ${modeLabel(d.mode)}`), h('span', { class: 'mono hint' }, d.ip)))
          : [hint(t('tablet.noDevices')), hint(t('tablet.trouble'))])));
    }
    kids.push(
      checkbox(autoShare(), t('tablet.auto'), (v) => { store.set(AUTO_KEY, v ? '1' : ''); store.set(TOKEN_KEY, v && info?.on ? info.token : ''); }, '', { 'data-tablet': 'auto' }),
      hint(t('tablet.modes', { screen: t('tablet.mode.screen'), overlay: t('tablet.mode.overlay'), rcp: t('tablet.mode.rcp') })),
      hint(h('span', { class: 'warn' }, t('tablet.warn'))),
    );
    box.replaceChildren(...kids);
  };

  /** What went wrong, in words that lead somewhere: a refusal, no bridge at all, or its own message. */
  const reason = (e: unknown, key: 'tablet.failed' | 'tablet.stopFailed') => {
    const { status, message } = e as { status?: number; message: string };
    // this dialog belongs to the computer the bridge runs on; from a shared iPad it is refused
    if (status === 401 || status === 403) return t('tablet.remote');
    // no answer, or something else answers on that port (a dev server, an older bridge)
    if (status === undefined || status === 404) return t('tablet.noBridge');
    return t(key, { error: message });
  };
  const refresh = async () => {
    if (busy) return;
    try { const r = await ask(http); if (busy) return; info = r; error = ''; }
    catch (e) { info = null; error = reason(e, 'tablet.failed'); }
    render();
  };
  const toggle = async (on: boolean) => {
    busy = true; error = ''; actionError = ''; render();
    try {
      info = await ask(http, { on });
      if (!on) store.set(TOKEN_KEY, ''); // ended on purpose: the next share pairs anew
      // an explicit stop must not be undone by "share again at the start" after a reload of the
      // window (a language change reloads it); the mark dies with the window, the wish survives
      try { if (on) sessionStorage.removeItem(STOP_KEY); else sessionStorage.setItem(STOP_KEY, '1'); } catch { /* storage off */ }
    } catch (e) { actionError = reason(e, on ? 'tablet.failed' : 'tablet.stopFailed'); }
    busy = false;
    render();
  };

  dlg = openModal({
    title: t('tablet.title'), id: 'tablet-share', cls: 'tablet-share-dlg', size: 'md', body: [box],
    onClose: () => { window.clearInterval(timer); dlg = null; },
  });
  render();
  void refresh();
  timer = window.setInterval(() => { void refresh(); }, 3000);
}

/**
 * Register the menu command and, if the share was wanted last time, switch it on again at start.
 * main.ts calls this once with the bridge's HTTP address.
 */
export function setupTabletShare(http: () => string, register: (run: () => void) => void) {
  register(() => openTabletShare(http));
  if (!autoShare() || stoppedHere()) return;
  // the bridge may not be up yet when the page is: one quiet try, no dialog, no error on screen
  window.setTimeout(() => { void ask(http, { on: true, token: store.get(TOKEN_KEY) }).catch(() => {}); }, 1500);
}
