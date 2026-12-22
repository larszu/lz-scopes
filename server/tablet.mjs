// Share the scopes with an iPad (#355): one switch in the app ("Output → Share with iPad") opens a
// second listener of this very bridge on the local network, announces it via Bonjour and hands out
// a pairing token. The iPad scans the QR code and picks one of three jobs:
//
//   screen   the app itself as a second window (/?window=ipad): own layout, live scopes, touch
//   overlay  the picture of an output window as MJPEG (/out/<name>.mjpeg) – what the Mac renders,
//            overlays included; the page asks for it over the control API if none runs yet
//   rcp      remote control panel: the control API (server/control.mjs) as a touch surface
//
// Why a second listener instead of `--host 0.0.0.0`: the app stays on 127.0.0.1 until someone
// really wants to share, no environment variable, no restart, and the share can be switched off
// again. Everything beyond the plain pages needs the pairing token, which only lives while the
// share is on and changes with every switch-on.

import { randomBytes, randomInt } from 'node:crypto';
import { lanAddresses } from './phone.mjs';

/** Window name of the second screen on the bridge (src/remote.ts windowName). */
export const TABLET_WINDOW = 'ipad';
/** Output/stream name the overlay mirror asks for (control API: stream.start). */
export const TABLET_STREAM = 'ipad';
/** A device counts as gone when it has not said hello for this long (its page pings every 10 s). */
export const DEVICE_TIMEOUT_MS = 35000;
/** Wrong pairing codes the short address answers before it closes for this session (#355). */
export const MAX_CODE_TRIES = 10;
export const MODES = ['screen', 'overlay', 'rcp'];

/** Pairing token for the QR code: 32 hex characters, new with every switch-on. */
export const newToken = () => randomBytes(16).toString('hex');
/** Six digits to type by hand (http://<address>/t/<code> leads to the same page as the QR code). */
export const newCode = () => String(randomInt(0, 1000000)).padStart(6, '0');

const isToken = (t) => typeof t === 'string' && /^[a-f0-9]{32}$/.test(t);

/**
 * The share itself: state plus the listener, which the bridge opens and closes (`open`/`close`
 * are injected so this module stays free of http and Bonjour).
 *
 * @param {{ open: (port: number) => Promise<{ port: number, stop: () => void | Promise<void>, bonjour?: string | null }>, now?: () => number }} io
 */
export class TabletShare {
  constructor({ open, now = Date.now } = {}) {
    this.openListener = open;
    this.now = now;
    /** @type {null | { port: number, stop: () => void | Promise<void>, bonjour?: string | null }} */
    this.listener = null;
    this.token = '';
    this.code = '';
    this.since = 0;
    /** Wrong pairing codes since the share went on: the short address stops answering after MAX_CODE_TRIES. */
    this.codeTries = 0;
    /** A start that is still opening its listener, so a second one does not open another. */
    this.pending = null;
    /** A stop arrived while a start was still opening: that listener is taken down again. */
    this.stopped = false;
    /** @type {Map<string, { ip: string, mode: string, agent: string, at: number }>} */
    this.seenDevices = new Map();
  }

  get on() { return !!this.listener; }

  /** Switch the share on (idempotent: an open listener keeps its token). `port` 0 = any free port. */
  async start(port = 0) {
    if (this.listener) return this.status();
    // two switch-ons at once (the dialog and the auto-start) must not open two listeners, and the
    // loser would never be closed again: the second caller waits for the first one's listener
    if (this.pending) { await this.pending.catch(() => {}); return this.status(); }
    if (!this.openListener) throw new Error('no listener factory');
    this.pending = this.openListener(port);
    let l;
    try { l = await this.pending; } finally { this.pending = null; }
    // a stop() that came in while the listener was opening wins: take it down again
    if (this.stopped) { this.stopped = false; await l.stop(); return this.status(); }
    this.listener = l;
    this.token = newToken();
    this.code = newCode();
    this.codeTries = 0;
    this.since = this.now();
    return this.status();
  }

  /** Switch it off: the listener closes, the token becomes invalid, the device list is cleared. */
  async stop() {
    // a start that is still opening finishes first, so its listener cannot survive this stop
    if (this.pending) { this.stopped = true; await this.pending.catch(() => {}); }
    const l = this.listener;
    this.listener = null;
    this.token = '';
    this.code = '';
    this.codeTries = 0;
    this.since = 0;
    this.seenDevices.clear();
    if (l) await l.stop();
    return this.status();
  }

  /** Does this request carry the valid pairing token? (`presented` may be null.) */
  accepts(presented) {
    return !!this.token && isToken(presented) && presented === this.token;
  }

  /**
   * The token behind a typed pairing code, or '' (wrong code, or the share is off). Six digits are
   * a million tries for a patient stranger on the same network, so the short address stops
   * answering after a few wrong ones; the QR code keeps working, and switching the share off and
   * on again mints a fresh code.
   */
  tokenForCode(code) {
    if (!this.code || this.codeTries >= MAX_CODE_TRIES) return '';
    if (String(code) !== this.code) { this.codeTries++; return ''; }
    return this.token;
  }

  /** Is the short address still open, or were there too many wrong codes? (The dialog says so.) */
  get codeBurnt() { return this.codeTries >= MAX_CODE_TRIES; }

  /** A tablet page says it is there (`/api/tablet/ping`). One entry per address and job. */
  seen({ ip = '', mode = '', agent = '' } = {}) {
    const m = MODES.includes(mode) ? mode : '';
    this.seenDevices.set(`${ip}|${m}`, { ip, mode: m, agent: String(agent).slice(0, 80), at: this.now() });
    this.prune();
  }

  /** A device is gone (its window closed): drop it from the list without waiting for the timeout. */
  forget({ ip = '', mode = '' } = {}) {
    this.seenDevices.delete(`${ip}|${MODES.includes(mode) ? mode : ''}`);
  }

  prune() {
    const limit = this.now() - DEVICE_TIMEOUT_MS;
    for (const [k, d] of this.seenDevices) if (d.at < limit) this.seenDevices.delete(k);
  }

  /** The tablets seen just now, newest first. */
  devices() {
    this.prune();
    return [...this.seenDevices.values()].sort((a, b) => b.at - a.at);
  }

  status() {
    return { on: this.on, port: this.listener?.port ?? 0, code: this.codeBurnt ? '' : this.code, token: this.token, since: this.since, bonjour: this.listener?.bonjour ?? null, codeBurnt: this.codeBurnt };
  }
}

/**
 * Addresses the iPad can reach this share at. One URL per network interface; the token rides in
 * the query (`k`), so the QR code alone is enough. `short` is what a person types instead.
 * @param {{ port: number, token: string, code?: string, ifaces?: ReturnType<typeof lanAddresses> }} o
 */
export function tabletUrls({ port, token, code = '', ifaces = lanAddresses() }) {
  if (!port || !token) return [];
  return ifaces.map((i) => ({
    name: i.name,
    address: i.address,
    url: `http://${i.address}:${port}/tablet?k=${token}`,
    short: code ? `http://${i.address}:${port}/t/${code}` : '',
  }));
}

/** Answer of GET /api/tablet: everything the dialog of the app shows. */
export function tabletInfo(share, { ifaces = lanAddresses() } = {}) {
  const s = share.status();
  return {
    ...s,
    urls: tabletUrls({ port: s.port, token: s.token, code: s.code, ifaces }),
    devices: share.devices(),
    network: ifaces.length > 0,
  };
}

// Page dictionary; German on purpose (the page follows the tablet's language, it has no i18n build)
const T = {
  en: {
    title: 'LZ Scopes · iPad',
    pick: 'What should this iPad be?',
    screen: 'Second screen',
    screenWhat: 'The scopes on the iPad, with their own layout. Touch and Apple Pencil included.',
    overlay: 'Picture with overlays',
    overlayWhat: 'What the computer renders: the picture with the measuring overlays over it.',
    rcp: 'Remote control',
    rcpWhat: 'Sources, cameras, layouts, freeze, recording – a control panel for the big screen.',
    back: 'Change job',
    waiting: 'waiting for the picture …',
    asking: 'asking the computer for the picture …',
    noPicture: 'No picture yet. The computer has to open an output window – tap “Request picture”.',
    request: 'Request picture',
    fit: 'Fit',
    fill: 'Fill',
    lost: 'Connection to the computer lost. Trying again …',
    denied: 'This iPad is no longer paired. Scan the QR code in LZ Scopes again (Output → Share with iPad).',
    sources: 'Sources',
    cameras: 'Cameras',
    layouts: 'Layouts',
    scenes: 'Scenes',
    more: 'More',
    freeze: 'Freeze',
    record: 'Record',
    pattern: 'Test pattern',
    prev: 'Back',
    next: 'Next',
    noApp: 'LZ Scopes is not open on the computer.',
    clip: 'Clipping',
    black: 'Black',
    white: 'White',
    loud: 'Loudness',
    none: 'nothing to choose yet',
  },
  // the German texts on one line, so the lang-ok marker below covers them (as in server/phone.mjs)
  de: { title: 'LZ Scopes · iPad', pick: 'Was soll dieses iPad sein?', screen: 'Zweiter Bildschirm', screenWhat: 'Die Scopes auf dem iPad, mit eigenem Layout. Touch und Apple Pencil inklusive.', overlay: 'Bild mit Overlays', overlayWhat: 'Was der Rechner ausgibt: das Bild mit den Mess-Overlays darüber.', rcp: 'Fernbedienung', rcpWhat: 'Quellen, Kameras, Layouts, Einfrieren, Aufnahme – ein Bedienfeld für den großen Bildschirm.', back: 'Aufgabe wechseln', waiting: 'warte auf das Bild …', asking: 'frage den Rechner nach dem Bild …', noPicture: 'Noch kein Bild. Der Rechner muss ein Ausgabefenster öffnen – auf „Bild anfordern“ tippen.', request: 'Bild anfordern', fit: 'Einpassen', fill: 'Füllen', lost: 'Verbindung zum Rechner verloren. Neuer Versuch …', denied: 'Dieses iPad ist nicht mehr gekoppelt. In LZ Scopes den QR-Code neu anzeigen (Ausgabe → Auf iPad teilen).', sources: 'Quellen', cameras: 'Kameras', layouts: 'Layouts', scenes: 'Szenen', more: 'Mehr', freeze: 'Einfrieren', record: 'Aufnahme', pattern: 'Testbild', prev: 'Zurück', next: 'Weiter', noApp: 'LZ Scopes ist auf dem Rechner nicht offen.', clip: 'Clipping', black: 'Schwarz', white: 'Weiß', loud: 'Lautheit', none: 'noch nichts zur Auswahl', }, // lang-ok: dictionary of the tablet page, which the bridge serves without the app's i18n
};

/** The page served at /tablet. `lang` picks the dictionary (en, de). */
export function tabletPage(lang = 'en') {
  const tx = JSON.stringify(T[lang] ?? T.en);
  const win = TABLET_WINDOW, stream = TABLET_STREAM;
  return `<!doctype html>
<html lang="${T[lang] ? lang : 'en'}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,user-scalable=no">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="LZ Scopes">
<meta name="theme-color" content="#1e1f23">
<title>${(T[lang] ?? T.en).title}</title>
<style>
  :root { color-scheme: dark; --bg:#1e1f23; --card:#28292e; --card2:#33343a; --line:#3c3e45; --fg:#f6f5f0; --dim:#a7acb5; --acc:#b9c7d8; --live:#d6402e; --ok:#2f7d5c; }
  * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  /* the blocks below set display on an id selector, which would beat the browser's [hidden] */
  [hidden] { display: none !important; }
  html, body { margin:0; height:100%; background:var(--bg); color:var(--fg); font:16px/1.5 -apple-system, system-ui, sans-serif; overscroll-behavior:none; }
  body { display:flex; flex-direction:column; padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left); }
  h1 { font-size:1.4rem; font-weight:700; margin:0 0 4px; }
  p { margin:0; color:var(--dim); }
  button { font:inherit; color:var(--fg); background:var(--card2); border:1px solid var(--line); border-radius:10px; padding:12px 16px; min-height:44px; touch-action:manipulation; }
  button:active { transform:scale(.97); }
  button[aria-pressed="true"], button.on { border-color:var(--acc); color:var(--acc); }
  button.live[aria-pressed="true"] { border-color:var(--live); color:var(--live); }
  button:disabled { opacity:.45; }
  /* job chooser */
  #pick { flex:1; display:flex; flex-direction:column; justify-content:center; gap:16px; padding:24px; max-width:720px; margin:0 auto; width:100%; }
  #pick button { display:block; text-align:left; background:var(--card); border-radius:20px; padding:20px 22px; }
  #pick b { display:block; font-size:1.15rem; margin-bottom:4px; }
  #pick span { color:var(--dim); font-size:.95rem; }
  /* mirror */
  #mirror { flex:1; position:relative; background:#000; display:none; }
  #mirror img { position:absolute; inset:0; width:100%; height:100%; object-fit:contain; }
  #mirror.fill img { object-fit:cover; }
  #msg { position:absolute; inset:0; display:grid; place-items:center; text-align:center; padding:24px; color:var(--dim); gap:12px; grid-auto-flow:row; align-content:center; }
  /* bar, shared by mirror and panel */
  #bar { display:flex; gap:8px; align-items:center; padding:8px; background:var(--bg); border-top:1px solid var(--line); }
  #bar.top { border-top:0; border-bottom:1px solid var(--line); }
  #bar .sp { flex:1; }
  #bar button { padding:10px 14px; }
  /* control panel */
  #rcp { flex:1; display:none; flex-direction:column; gap:12px; padding:12px; overflow:auto; }
  .grp { background:var(--card); border-radius:20px; padding:12px; }
  .grp h2 { font-size:.8125rem; font-weight:600; letter-spacing:.08em; text-transform:uppercase; color:var(--dim); margin:0 0 8px; }
  .grid { display:grid; grid-template-columns:repeat(auto-fit, minmax(140px, 1fr)); gap:8px; }
  .vals { display:grid; grid-template-columns:repeat(auto-fit, minmax(110px, 1fr)); gap:8px; }
  .val { background:var(--card2); border-radius:10px; padding:8px 10px; }
  .val b { display:block; font-size:1.25rem; font-variant-numeric:tabular-nums; }
  .val span { font-size:.8125rem; color:var(--dim); }
  .warn { color:#e2a04a; }
  @media (prefers-reduced-motion: reduce) { button:active { transform:none; } }
</style></head><body>
<div id="pick" hidden></div>
<div id="mirror"><img id="pic" alt=""><div id="msg"></div></div>
<div id="rcp"></div>
<div id="bar" hidden></div>
<script>
(() => {
  const T = ${tx}, WIN = ${JSON.stringify(win)}, STREAM = ${JSON.stringify(stream)};
  const q = new URLSearchParams(location.search);
  const KEY = 'lzs.tablet';
  // Safari with cookies blocked throws on every localStorage access, so the page must not depend
  // on it: without storage the job is simply asked again after a reload.
  const store = {
    get: (k) => { try { return localStorage.getItem(KEY + k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(KEY + k, v); } catch { /* storage off */ } },
    del: (k) => { try { localStorage.removeItem(KEY + k); } catch { /* storage off */ } },
  };
  // the token comes from the QR code (?k=…); it is kept so a reload works without the code
  const token = (q.get('k') || store.get('.k') || '').replace(/[^a-f0-9]/g, '');
  if (token) store.set('.k', token);
  const pick = document.getElementById('pick'), mirror = document.getElementById('mirror');
  const pic = document.getElementById('pic'), msg = document.getElementById('msg'), rcp = document.getElementById('rcp'), bar = document.getElementById('bar');
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const btn = (label, on, cls) => { const b = el('button', cls, label); b.onclick = on; return b; };
  const api = (path, body) => fetch(path + (path.includes('?') ? '&' : '?') + 'token=' + token, body
    ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}).then((r) => r.json().catch(() => ({})));

  // ---- one job at a time: a job releases its timers and sockets before the next one starts,
  // otherwise two heartbeats keep pinging and the computer lists one iPad twice.
  let pingTimer = 0, watchTimer = 0, sock = null, live = 0, busy = false;
  function stopJob() {
    clearInterval(pingTimer); clearInterval(watchTimer); pingTimer = 0; watchTimer = 0;
    live++;
    pic.removeAttribute('src'); msg.replaceChildren();
    const s = sock; sock = null;
    if (s) { s.onclose = null; s.onmessage = null; try { s.close(); } catch { /* already gone */ } }
  }

  // ---- job chooser
  function showPick() {
    stopJob();
    store.del('.mode');
    mirror.style.display = 'none'; rcp.style.display = 'none'; bar.hidden = true;
    pick.hidden = false;
    pick.replaceChildren(el('h1', '', T.pick));
    for (const [mode, name, what] of [['screen', T.screen, T.screenWhat], ['overlay', T.overlay, T.overlayWhat], ['rcp', T.rcp, T.rcpWhat]]) {
      const b = btn('', () => start(mode));
      b.append(el('b', '', name), el('span', '', what));
      pick.append(b);
    }
  }
  /** The share was switched off, or this is an old token from a Home Screen icon: say so. */
  function denied() {
    stopJob();
    store.del('.k'); store.del('.mode');
    mirror.style.display = 'none'; rcp.style.display = 'none'; bar.hidden = true;
    pick.hidden = false;
    pick.replaceChildren(el('h1', '', T.title), el('p', 'warn', T.denied));
  }
  function start(mode) {
    stopJob();
    store.set('.mode', mode);
    pick.hidden = true;
    // the second screen is the app itself from here on; it keeps the history entry, so the back
    // gesture leads to the chooser instead of out of the page
    if (mode === 'screen') { location.href = '/?window=' + WIN + '&k=' + token; return; }
    ping(mode); pingTimer = setInterval(() => ping(mode), 10000);
    bar.className = ''; bar.hidden = false;
    if (mode === 'overlay') return runMirror();
    runRcp();
  }
  // the heartbeat is also the check on the token: a refused ping means the share is no longer ours
  const ping = (mode) => { if (token) api('/api/tablet/ping?mode=' + mode).then((r) => { if (r && r.ok === false) denied(); }).catch(() => {}); };

  // ---- picture with overlays: MJPEG of an output window of the computer
  function runMirror() {
    mirror.style.display = 'block';
    let fill = store.get('.fill') === '1';
    mirror.classList.toggle('fill', fill);
    const fitBtn = btn(fill ? T.fill : T.fit, () => {
      fill = !fill; store.set('.fill', fill ? '1' : '0');
      mirror.classList.toggle('fill', fill); fitBtn.textContent = fill ? T.fill : T.fit;
    });
    bar.replaceChildren(btn(T.back, showPick), el('span', 'sp'), fitBtn, btn(T.request, () => { void request(true); }));
    // the job was chosen on purpose, so ask the computer for the picture right away
    void request(true);
    watchTimer = setInterval(() => { void watch(); }, 5000);
  }
  /**
   * Is the picture still alive? A multipart response that the bridge ends cleanly (the output
   * window was closed) raises no error in the browser, and a sleeping computer raises none
   * either – so the bridge is asked, and an unreachable bridge counts as gone.
   */
  async function watch() {
    if (busy) return;
    if (!pic.getAttribute('src')) return void request(false);
    const list = await api('/api/outputs').catch(() => null);
    const out = Array.isArray(list) ? list.find((o) => o.name === STREAM) || list[0] : null;
    if (!out) { pic.removeAttribute('src'); msg.replaceChildren(el('p', 'warn', T.lost)); }
  }
  /** Show the running output stream; force = ask the computer to open one (control API). */
  let lastError = '';
  async function request(force) {
    if (busy) return;
    busy = true;
    try {
      msg.replaceChildren(el('p', lastError ? 'warn' : '', lastError || T.waiting));
      let list = await api('/api/outputs').catch(() => []);
      let out = Array.isArray(list) ? list.find((o) => o.name === STREAM) || list[0] : null;
      if (!out && force) {
        msg.replaceChildren(el('p', '', T.asking));
        const r = await api('/api/control', { cmd: 'stream.start', stream: STREAM }).catch(() => ({}));
        // what the computer says (no window open, pop-up blocked in a browser) stays on screen
        if (r && r.ok === false) { lastError = r.error || T.noApp; msg.replaceChildren(el('p', 'warn', lastError)); return; }
        lastError = '';
        list = await api('/api/outputs').catch(() => []);
        out = Array.isArray(list) ? list.find((o) => o.name === STREAM) || list[0] : null;
      }
      if (!out) { msg.replaceChildren(el('p', lastError ? 'warn' : '', lastError || T.noPicture)); return; }
      lastError = '';
      pic.onload = () => msg.replaceChildren();
      pic.onerror = () => { pic.removeAttribute('src'); msg.replaceChildren(el('p', 'warn', T.lost)); };
      pic.src = out.url + '?token=' + token + '&t=' + Date.now();
    } finally { busy = false; }
  }

  // ---- remote control panel: state over the control WebSocket, commands over HTTP
  function runRcp() {
    rcp.style.display = 'flex';
    bar.className = 'top'; bar.replaceChildren(btn(T.back, showPick), el('span', 'sp'), el('span', 'dim'));
    document.body.insertBefore(bar, rcp);
    const gen = live;
    let state = null, retry = 1000, shown = '';
    const send = (cmd) => api('/api/control', cmd).then((r) => { if (r && r.ok === false && r.error) note(r.error); }).catch(() => note(T.lost));
    const note = (text) => { const s = bar.lastChild; s.textContent = text; setTimeout(() => { if (s.textContent === text) s.textContent = ''; }, 4000); };
    const open = () => {
      if (gen !== live) return; // the job was left while this socket was waiting to reconnect
      const ws = new WebSocket((location.protocol === 'https:' ? 'wss' : 'ws') + '://' + location.host + '/control?token=' + token);
      sock = ws;
      ws.onopen = () => { retry = 1000; };
      ws.onmessage = (e) => {
        let m = null;
        try { m = JSON.parse(e.data); } catch { return; }
        if (m.type === 'hello' || m.type === 'state') { state = m.state; draw(); }
        if (m.type === 'connected' && !m.connected) { state = null; draw(); }
      };
      ws.onclose = () => {
        if (sock === ws) sock = null;
        if (gen !== live) return;
        state = null; draw();
        setTimeout(open, retry); retry = Math.min(15000, retry * 2);
      };
      ws.onerror = () => {};
    };
    const group = (title, kids) => { const g = el('div', 'grp'); g.append(el('h2', '', title), ...kids); return g; };
    const gridOf = (items) => { const d = el('div', 'grid'); d.append(...items); return d; };
    const vals = el('div', 'vals');
    /** The measured values change four times a second; they get their own box, nothing else moves. */
    function paintValues(s) {
      const tiles = [];
      const val = (label, v, unit) => { const d = el('div', 'val'); d.append(el('b', '', v == null ? '–' : v + (unit || '')), el('span', '', label)); tiles.push(d); };
      val(T.clip, s.clip == null ? null : s.clip.toFixed(1), ' %');
      val(T.black, s.yMin == null ? null : s.yMin.toFixed(1), ' %');
      val(T.white, s.yMax == null ? null : s.yMax.toFixed(1), ' %');
      if (s.audio && s.audio.integrated != null) val(T.loud, s.audio.integrated.toFixed(1), ' LUFS');
      vals.replaceChildren(...tiles);
    }
    /** Which button is lit – read off the state, without building a single node anew. */
    function paintMarks(s) {
      for (const b of rcp.querySelectorAll('[data-src]')) b.classList.toggle('on', !!(s.source && s.source.id === b.dataset.src));
      for (const b of rcp.querySelectorAll('[data-cam]')) b.classList.toggle('on', !!(s.cameras && s.cameras.active === b.dataset.cam));
      for (const b of rcp.querySelectorAll('[data-preset]')) b.classList.toggle('on', s.preset === b.dataset.preset);
      for (const b of rcp.querySelectorAll('[data-scene]')) b.classList.toggle('on', !!(s.scene && s.scene.id === b.dataset.scene));
      const fr = rcp.querySelector('[data-freeze]'), re = rcp.querySelector('[data-rec]');
      if (fr) fr.setAttribute('aria-pressed', String(!!s.frozen));
      if (re) re.setAttribute('aria-pressed', String(!!(s.recording && s.recording.active)));
      const head = rcp.querySelector('[data-head]');
      if (head) head.textContent = s.source && s.source.name ? s.source.name : T.sources;
    }
    function draw() {
      if (!state) { shown = ''; rcp.replaceChildren(el('p', 'warn', T.noApp)); return; }
      const s = state;
      // rebuild only when the buttons themselves change: the state arrives four times a second,
      // and a panel that rebuilds under the thumb swallows the tap
      const sig = JSON.stringify([
        (s.sources || []).filter((x) => x.kind !== 'audio').map((x) => [x.id, x.name, x.index]),
        ((s.cameras && s.cameras.list) || []).map((c) => [c.id, c.name, c.index]),
        (s.presets || []).map((p) => [p.key, p.label]),
        (s.scenes || []).map((x) => [x.id, x.name]),
        !!s.pattern, !!(s.audio && s.audio.integrated != null),
      ]);
      if (sig === shown) { paintValues(s); paintMarks(s); return; }
      shown = sig;
      const kids = [];
      const head = group(s.source && s.source.name ? s.source.name : T.sources, [vals]);
      head.firstChild.setAttribute('data-head', '');
      paintValues(s);
      kids.push(head);
      // sources – numbered as everywhere else in the app (the audio sources are left out here)
      const srcs = (s.sources || []).filter((x) => x.kind !== 'audio');
      kids.push(group(T.sources, [srcs.length ? gridOf(srcs.map((x, i) => {
        const b = btn((x.index || i + 1) + ' · ' + x.name, () => send({ cmd: 'source.select', source: x.id }));
        b.dataset.src = x.id;
        return b;
      })) : el('p', '', T.none)]));
      // cameras (Touch Shading, #217)
      const cams = (s.cameras && s.cameras.list) || [];
      if (cams.length) kids.push(group(T.cameras, [gridOf(cams.map((c) => {
        const b = btn(c.index + ' · ' + c.name, () => send({ cmd: 'camera.select', camera: c.id }));
        b.dataset.cam = c.id;
        return b;
      }))]));
      // layouts and scenes
      const pres = s.presets || [];
      if (pres.length) kids.push(group(T.layouts, [gridOf(pres.map((p, i) => {
        const b = btn(p.label || p.key || String(i + 1), () => send({ cmd: 'layout.preset', preset: p.key || i + 1 }));
        if (p.key) b.dataset.preset = p.key;
        return b;
      }))]));
      const scenes = s.scenes || [];
      if (scenes.length) kids.push(group(T.scenes, [gridOf(scenes.map((sc) => {
        const b = btn(sc.name || sc.id, () => send({ cmd: 'scene.select', scene: sc.id || sc.name }));
        if (sc.id) b.dataset.scene = sc.id;
        return b;
      }))]));
      // switches
      const freeze = btn(T.freeze, () => send({ cmd: 'freeze', mode: 'toggle' }));
      freeze.dataset.freeze = '';
      const rec = btn(T.record, () => send({ cmd: 'record', mode: 'toggle' }), 'live');
      rec.dataset.rec = '';
      const more = [freeze, rec];
      if (s.pattern) more.push(btn(T.prev, () => send({ cmd: 'pattern.prev' })), btn(T.next, () => send({ cmd: 'pattern.next' })));
      kids.push(group(T.more, [gridOf(more)]));
      rcp.replaceChildren(...kids);
      paintMarks(s);
    }
    draw();
    open();
  }

  // ---- start: without a token nothing works, otherwise the remembered job
  if (!token) { pick.hidden = false; pick.replaceChildren(el('h1', '', T.title), el('p', 'warn', T.denied)); }
  else {
    const mode = store.get('.mode');
    if (mode === 'overlay' || mode === 'rcp') start(mode); else showPick();
  }
})();
</script></body></html>`;
}
