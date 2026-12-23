// Phone page of the bridge (#284): the picture of an output window (MJPEG, /out/<name>.mjpeg)
// with the social safe zones over it, in real portrait size on a phone in the same network.
// Slim on purpose: one HTML page, no framework. The masks come from /safe-zones.json (the file
// shared with lz-resolve-tools, docs/safe-zones.md); the desktop overlays use the same numbers.

import { networkInterfaces } from 'node:os';

/** Rarely the network a phone or an iPad is in: virtual switches and internet sharing, then tunnels (VPN), then addresses without DHCP. */
const rank = ({ name, address }) => (address.startsWith('169.254.') ? 3
  : /^(utun|tun|tap|ppp|ipsec|wg|zt)|tailscale|zerotier|wireguard|openvpn/i.test(name) ? 2
    : /^(bridge|br-|docker|veth|virbr|vmnet|vmenet|vnic|ap\d)|vethernet|virtualbox|vmware|hyper-v/i.test(name) ? 1 : 0);

/** IPv4 addresses of this computer in its networks, the likely one for a phone or an iPad first (the QR code takes that one). */
export function lanAddresses(ifaces = networkInterfaces()) {
  const out = [];
  for (const [name, list] of Object.entries(ifaces)) {
    for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) out.push({ name, address: a.address });
  }
  return out.sort((a, b) => rank(a) - rank(b));
}

const loopback = (host) => !host || host === 'localhost' || host === '::1' || /^127\./.test(host);

/**
 * Answer of GET /api/phone: whether the bridge listens on the network at all, the URLs of the
 * phone page (one per interface) and the output windows streaming right now.
 * @param {{ port: number, host: string, outputs: string[], fmt?: string, out?: string, ifaces?: ReturnType<typeof lanAddresses> }} o
 */
export function phoneInfo({ port, host, outputs, fmt = '9:16', out = '', ifaces = lanAddresses() }) {
  const lan = !loopback(host);
  const q = new URLSearchParams({ fmt });
  const name = out || outputs[0] || '';
  if (name) q.set('out', name);
  const hosts = lan ? (host === '0.0.0.0' || host === '::' ? ifaces : ifaces.filter((i) => i.address === host)) : [];
  return { lan, port, outputs, urls: hosts.map((i) => ({ name: i.name, url: `http://${i.address}:${port}/phone?${q}` })) };
}

// phone page dictionary; German on purpose (the page follows the phone's language)
const T = {
  en: { none: 'No output window is streaming yet. Open an output with a stream name in LZ Scopes.', wait: 'waiting for the output …', ui: 'platform controls', caption: 'captions', overlay: 'Overlay', thirds: 'Thirds', title: 'LZ Scopes · Phone preview' },
  de: { none: 'Noch läuft kein Ausgabefenster mit Stream-Namen. In LZ Scopes eine Ausgabe mit Stream-Namen öffnen.', wait: 'warte auf die Ausgabe …', ui: 'Bedienelemente', caption: 'Untertitel', overlay: 'Overlay', thirds: 'Drittel', title: 'LZ Scopes · Handy-Vorschau' }, // lang-ok: phone page dictionary
};

/** The page. `lang` picks the dictionary (en, de). */
export function phonePage(lang = 'en') {
  const tx = JSON.stringify(T[lang] ?? T.en);
  return `<!doctype html>
<html lang="${T[lang] ? lang : 'en'}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${(T[lang] ?? T.en).title}</title>
<style>
  :root { color-scheme: dark; --bg:#0b0d10; --fg:#e8eaed; --dim:#9aa0a6; --acc:#4ade80; }
  * { box-sizing: border-box; }
  html, body { margin: 0; height: 100%; background: var(--bg); color: var(--fg); font: 14px system-ui, sans-serif; }
  body { display: flex; flex-direction: column; align-items: center; justify-content: flex-start; gap: 10px; padding: env(safe-area-inset-top) 8px env(safe-area-inset-bottom); }
  #bar { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; padding-top: 8px; }
  button { font: inherit; color: var(--fg); background: #1b1f26; border: 1px solid #333a45; border-radius: 10px; padding: 10px 14px; min-height: 44px; }
  button[aria-pressed="true"] { border-color: var(--acc); color: var(--acc); }
  #stage { position: relative; width: min(calc(100vw - 16px), calc((100dvh - 90px) * var(--a))); aspect-ratio: var(--a); background: #000; overflow: hidden; border-radius: 6px; }
  #stage img, #stage canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
  #stage img { object-fit: cover; }
  #msg { position: absolute; inset: 0; display: grid; place-items: center; text-align: center; padding: 24px; color: var(--dim); }
</style></head><body>
<div id="bar"></div>
<div id="stage" style="--a:9/16"><img id="pic" alt=""><canvas id="ov"></canvas><div id="msg"></div></div>
<script>
const T = ${tx};
const q = new URLSearchParams(location.search);
let fmt = q.get('fmt') || '9:16', out = q.get('out') || '', zones = null, on = q.get('ov') !== '0', thirds = false;
const $ = (id) => document.getElementById(id), stage = $('stage'), pic = $('pic'), cv = $('ov'), msg = $('msg'), bar = $('bar');
const btn = (label, pressed, fn) => { const b = document.createElement('button'); b.textContent = label; b.setAttribute('aria-pressed', String(!!pressed)); b.onclick = fn; return b; };
function draw() {
  const r = stage.getBoundingClientRect(), d = devicePixelRatio || 1;
  cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d);
  const c = cv.getContext('2d'); c.scale(d, d); c.clearRect(0, 0, r.width, r.height);
  if (!zones) return;
  const w = r.width, h = r.height;
  if (thirds) { c.strokeStyle = 'rgba(255,255,255,.7)'; c.beginPath(); for (const f of zones.thirds.lines) { c.moveTo(f * w, 0); c.lineTo(f * w, h); c.moveTo(0, f * h); c.lineTo(w, f * h); } c.stroke(); }
  const z = zones.formats[fmt]; if (!on || !z) return;
  c.font = '11px ui-monospace, Menlo, monospace'; c.textBaseline = 'top';
  for (const k of z.rects) {
    const x = k.x * w, y = k.y * h, ww = k.w * w, hh = k.h * h;
    if (k.kind === 'caption') { c.strokeStyle = '#4ade80'; c.setLineDash([5, 3]); c.lineWidth = 1.5; c.strokeRect(x, y, ww, hh); c.setLineDash([]); c.fillStyle = '#4ade80'; c.fillText(T.caption, x + 4, y + 3); }
    else { c.fillStyle = k.kind === 'ui' ? 'rgba(255,70,70,.28)' : 'rgba(255,200,60,.16)'; c.fillRect(x, y, ww, hh); if (k.kind === 'ui' && hh > 16 && ww > 60) { c.fillStyle = 'rgba(255,210,210,.9)'; c.fillText(T.ui, x + 4, y + 3); } }
  }
}
function setFmt(f) { fmt = f; const z = zones && zones.formats[f]; stage.style.setProperty('--a', z ? z.aspect[0] + '/' + z.aspect[1] : '9/16'); menu(); draw(); }
function menu() {
  bar.replaceChildren(...Object.keys(zones ? zones.formats : {}).map((f) => btn(f, f === fmt, () => setFmt(f))), btn(T.overlay, on, () => { on = !on; menu(); draw(); }), btn(T.thirds, thirds, () => { thirds = !thirds; menu(); draw(); }));
}
async function pick() {
  if (!out) { try { const l = await (await fetch('/api/outputs')).json(); out = l[0] ? l[0].name : ''; } catch {} }
  if (!out) { msg.textContent = T.none; msg.hidden = false; setTimeout(pick, 3000); return; }
  msg.hidden = true; pic.src = '/out/' + encodeURIComponent(out) + '.mjpeg';
  pic.onerror = () => { msg.textContent = T.wait; msg.hidden = false; setTimeout(() => { pic.src = '/out/' + encodeURIComponent(out) + '.mjpeg?' + Date.now(); }, 3000); };
  pic.onload = () => { msg.hidden = true; };
}
fetch('/safe-zones.json').then((r) => r.json()).then((z) => { zones = z; setFmt(zones.formats[fmt] ? fmt : '9:16'); }).catch(() => {});
new ResizeObserver(draw).observe(stage); pick();
</script></body></html>`;
}
