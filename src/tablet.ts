// "Share with iPad" (#355): one switch, one QR code – the computer's side of server/tablet.mjs.
//
// The bridge normally listens on 127.0.0.1 only. Sharing opens a second listener of the same
// bridge on the local network, announces it via Bonjour (so the iPad app finds it too) and hands
// out a pairing token; the QR code carries it. On the iPad the page then offers three jobs:
// second screen (the app as its own window), picture with overlays (the MJPEG of an output
// window) and remote control (the control API as a touch surface).
//
// The dialog only works on the computer the bridge runs on: GET/POST /api/tablet are local only.

import { qrCanvas } from './greenscreen/qr';
import { t } from './i18n';
import { button, checkbox, chip, h, hint, link, openModal, row, section, select, statusDot, type Modal } from './ui';

/** Entry of GET /api/tablet: one reachable address of the share. */
interface ShareUrl { name: string; address: string; url: string; short: string }
interface ShareDevice { ip: string; mode: string; agent: string; at: number }
interface ShareInfo {
  on: boolean; port: number; code: string; token: string; since: number; bonjour: string | null;
  urls: ShareUrl[]; devices: ShareDevice[]; network: boolean;
}

const AUTO_KEY = 'lz-scopes.tablet.auto';
const autoShare = () => localStorage.getItem(AUTO_KEY) === '1';

const MODE_KEY = { screen: 'tablet.mode.screen', overlay: 'tablet.mode.overlay', rcp: 'tablet.mode.rcp' } as const;
const modeLabel = (m: string) => (m in MODE_KEY ? t(MODE_KEY[m as keyof typeof MODE_KEY]) : m);

/** Short device name of a user agent string ("iPad", "iPhone", "Android", else the browser). */
export function deviceName(agent: string): string {
  if (/iPad/i.test(agent)) return 'iPad';
  if (/iPhone/i.test(agent)) return 'iPhone';
  if (/Android/i.test(agent)) return 'Android';
  if (/Macintosh/i.test(agent)) return 'Mac';
  if (/Windows/i.test(agent)) return 'Windows';
  return agent.slice(0, 24) || '?';
}

async function ask(http: () => string, body?: { on: boolean }): Promise<ShareInfo & { ok: boolean; error?: string }> {
  const r = await fetch(`${http()}/api/tablet`, body
    ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
    : { signal: AbortSignal.timeout(5000) });
  return (await r.json()) as ShareInfo & { ok: boolean; error?: string };
}

let dlg: Modal | null = null;

/** Open the dialog (Output → Share with iPad …). */
export function openTabletShare(http: () => string) {
  if (dlg) { dlg.open(); return; }
  const box = h('div', { class: 'tablet-share' });
  let info: ShareInfo | null = null, busy = false, iface = 0, error = '';
  let timer = 0;

  const render = () => {
    const on = !!info?.on;
    const urls = info?.urls ?? [];
    const u = urls[Math.min(iface, Math.max(0, urls.length - 1))];
    const kids: HTMLElement[] = [
      hint(t('tablet.lead')),
      row(
        button(busy ? t('tablet.starting') : on ? t('tablet.stop') : t('tablet.start'),
          () => { void toggle(!on); },
          { variant: on ? 'default' : 'primary', disabled: busy, attrs: { 'data-tablet': 'toggle' } }),
        chip(on ? t('tablet.on') : t('tablet.off'), { tone: on ? 'ok' : undefined }),
      ),
    ];
    if (error) kids.push(hint(h('span', { class: 'warn' }, error)));
    if (on && !urls.length) kids.push(hint(h('span', { class: 'warn' }, t('tablet.noNet'))));
    if (on && u) {
      // the QR code is the whole pairing: scan it and the iPad is in
      kids.push(section(t('tablet.scan'),
        ...(urls.length > 1 ? [row(h('span', { class: 'field-label' }, t('tablet.iface')),
          select(String(iface), urls.map((x, i) => [String(i), `${x.name} · ${x.address}`] as [string, string]), (v) => { iface = Number(v); render(); }))] : []),
        h('div', { class: 'qr', 'data-qr': u.url }, qrCanvas(u.url, 240)),
        hint(t('tablet.typed')),
        h('p', { class: 'mono tablet-url' }, link(u.short || u.url, u.short || u.url)),
        ...(info?.code ? [h('p', { class: 'tablet-code' }, h('span', { class: 'field-label' }, `${t('tablet.code')} `), h('b', {}, info.code))] : []),
      ));
      kids.push(section(t('tablet.devices'),
        ...(info?.devices.length
          ? info.devices.map((d) => row(statusDot('live', modeLabel(d.mode)), h('span', {}, `${deviceName(d.agent)} · ${modeLabel(d.mode)}`), h('span', { class: 'mono hint' }, d.ip)))
          : [hint(t('tablet.noDevices'))])));
    }
    kids.push(
      checkbox(autoShare(), t('tablet.auto'), (v) => { localStorage.setItem(AUTO_KEY, v ? '1' : '0'); }, '', { 'data-tablet': 'auto' }),
      hint(t('tablet.modes', { screen: t('tablet.mode.screen'), overlay: t('tablet.mode.overlay'), rcp: t('tablet.mode.rcp') })),
      hint(t('tablet.bonjour')),
      hint(h('span', { class: 'warn' }, t('tablet.warn'))),
    );
    box.replaceChildren(...kids);
  };

  const refresh = async () => {
    try { info = await ask(http); error = ''; }
    catch { info = null; error = t('tablet.remote'); }
    render();
  };
  const toggle = async (on: boolean) => {
    busy = true; error = ''; render();
    try {
      const r = await ask(http, { on });
      info = r;
      if (r.ok === false) error = t('tablet.failed', { error: r.error ?? '' });
    } catch (e) { error = t('tablet.failed', { error: (e as Error).message }); }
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
  if (!autoShare()) return;
  // the bridge may not be up yet when the page is: one quiet try, no dialog, no error on screen
  window.setTimeout(() => { void ask(http, { on: true }).catch(() => {}); }, 1500);
}
