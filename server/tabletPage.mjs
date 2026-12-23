// The page an iPad opens when the computer shares LZ Scopes (#355, server/tablet.mjs): pairing, the
// choice between three jobs, and two of the jobs themselves – the picture of the computer and the
// remote control panel. The third, the second screen, is the app itself (/?window=ipad).
//
// One file without a build step, like server/phone.mjs. It is served over plain http from the
// local network, where a browser withholds a lot (no wake lock, no service worker, no clipboard).
// What it must never do is look alive when it is not: every picture has an age, every loss of
// the connection is said, and buttons that would act on an outdated state are switched off.

import { TABLET_OUTPUTS, TABLET_WINDOW } from './tablet.mjs';

/** Texts of the page; it follows the tablet's language and is served without the app's i18n. */
export const TEXTS = {
  en: {
    title: 'LZ Scopes · iPad',
    pick: 'What should this iPad be?',
    screen: 'Second screen',
    screenWhat: 'The scopes on the iPad, with their own arrangement and touch.',
    overlay: 'Picture with overlays',
    overlayWhat: 'What the computer shows: the picture with the measuring overlays, or its scopes.',
    rcp: 'Remote control',
    rcpWhat: 'Sources, cameras, layouts, freeze, recording – a control panel for the big screen.',
    awake: 'So that the iPad stays awake: Settings → Display & Brightness → Auto-Lock → Never.',
    home: 'Without the bars of Safari, with an icon of its own: Share → Add to Home Screen.',
    back: 'Change job',
    picture: 'Picture',
    scopes: 'Scopes',
    fill: 'Fill',
    full: 'Full screen',
    asking: 'Asking the computer for the picture …',
    again: 'Try again',
    late: 'No picture arrived. Is LZ Scopes open on the computer, with a running source?',
    still: 'Standing picture – nothing new from the computer',
    closed: 'The window with this picture was closed on the computer.',
    lost: 'Connection to the computer lost. Trying again …',
    connecting: 'Connecting …',
    noApp: 'LZ Scopes is not open on the computer.',
    pair: 'Pair this iPad',
    pairHow: 'On the computer in LZ Scopes: Output → Share with iPad. Scan the QR code there with the camera, or type the pairing code:',
    pairQr: 'On the computer in LZ Scopes: Output → Share with iPad. Scan the QR code there with the camera.',
    pairGo: 'Pair',
    ended: 'The sharing has ended, or it was started anew.',
    wrong: 'This code is not right.',
    burnt: 'Too many wrong codes: the code is closed. The QR code still works.',
    sources: 'Sources',
    cameras: 'Cameras',
    layouts: 'Layouts',
    scenes: 'Scenes',
    more: 'More',
    freeze: 'Freeze',
    record: 'Record',
    prev: 'Test pattern back',
    next: 'Test pattern on',
    clip: 'Clipping',
    black: 'Black',
    white: 'White',
    loud: 'Loudness',
    none: 'Nothing to choose yet.',
  },
  // the German texts on one line, so the lang-ok marker behind them covers them (as in server/phone.mjs)
  de: { title: 'LZ Scopes · iPad', pick: 'Was soll dieses iPad sein?', screen: 'Zweiter Bildschirm', screenWhat: 'Die Scopes auf dem iPad, mit eigener Anordnung und Touch.', overlay: 'Bild mit Overlays', overlayWhat: 'Was der Rechner zeigt: das Bild mit den Mess-Overlays oder seine Scopes.', rcp: 'Fernbedienung', rcpWhat: 'Quellen, Kameras, Layouts, Einfrieren, Aufnahme – ein Bedienfeld für den großen Bildschirm.', awake: 'Damit das iPad anbleibt: Einstellungen → Anzeige & Helligkeit → Automatische Sperre → Nie.', home: 'Ohne die Leisten von Safari, mit eigenem Symbol: Teilen → Zum Home-Bildschirm.', back: 'Aufgabe wechseln', picture: 'Bild', scopes: 'Scopes', fill: 'Füllen', full: 'Vollbild', asking: 'Frage den Rechner nach dem Bild …', again: 'Noch einmal', late: 'Es kam kein Bild an. Ist LZ Scopes auf dem Rechner offen, mit einer laufenden Quelle?', still: 'Das Bild steht – vom Rechner kommt nichts Neues', closed: 'Das Fenster mit diesem Bild wurde am Rechner geschlossen.', lost: 'Verbindung zum Rechner verloren. Neuer Versuch …', connecting: 'Verbinde …', noApp: 'LZ Scopes ist auf dem Rechner nicht offen.', pair: 'Dieses iPad koppeln', pairHow: 'Am Rechner in LZ Scopes: Ausgabe → Auf iPad teilen. Dort den QR-Code mit der Kamera scannen oder den Kopplungscode eintippen:', pairQr: 'Am Rechner in LZ Scopes: Ausgabe → Auf iPad teilen. Dort den QR-Code mit der Kamera scannen.', pairGo: 'Koppeln', ended: 'Das Teilen wurde beendet oder neu gestartet.', wrong: 'Dieser Code stimmt nicht.', burnt: 'Zu viele falsche Codes: Der Code ist gesperrt. Der QR-Code geht weiter.', sources: 'Quellen', cameras: 'Kameras', layouts: 'Layouts', scenes: 'Szenen', more: 'Mehr', freeze: 'Einfrieren', record: 'Aufnahme', prev: 'Testbild zurück', next: 'Testbild weiter', clip: 'Clipping', black: 'Schwarz', white: 'Weiß', loud: 'Lautheit', none: 'Noch nichts zur Auswahl.' }, // lang-ok: dictionary of the tablet page, which the bridge serves without the app's i18n
};

const STYLE = `
  :root { color-scheme: dark; --bg:#1e1f23; --card:#28292e; --card2:#33343a; --line:#4a4d55; --fg:#f6f5f0; --dim:#b3b8c1; --acc:#b9c7d8; --on-acc:#1d324f; --live:#d6402e; --live-text:#ec9d94; --warn:#ecc58f; }
  * { box-sizing:border-box; -webkit-tap-highlight-color:transparent; }
  [hidden] { display:none !important; }
  html, body { margin:0; height:100%; background:var(--bg); color:var(--fg); font:16px/1.5 -apple-system, system-ui, sans-serif; overscroll-behavior:none; }
  body { display:flex; flex-direction:column; height:100dvh; padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left); }
  main { flex:1; min-height:0; }
  h1 { font-size:1.4rem; font-weight:700; margin:0; }
  p { margin:0; color:var(--dim); }
  .warn { color:var(--warn); }
  button, input { font:inherit; color:var(--fg); background:var(--card2); border:1px solid var(--line); border-radius:10px; min-height:44px; }
  button { padding:10px 16px; touch-action:manipulation; }
  button:active { transform:scale(.97); }
  button.go { background:var(--acc); border-color:var(--acc); color:var(--on-acc); font-weight:600; }
  button[aria-pressed="true"] { border-color:var(--acc); background:var(--acc); color:var(--on-acc); }
  button.live[aria-pressed="true"] { border-color:var(--live); background:var(--live); color:#fff; }
  :focus-visible { outline:2px solid var(--acc); outline-offset:2px; }
  /* choice and pairing */
  .sheet { overflow:auto; }
  .sheet > div { min-height:100%; display:flex; flex-direction:column; justify-content:center; gap:16px; padding:24px; max-width:720px; margin:0 auto; }
  .job { display:block; width:100%; text-align:left; background:var(--card); border-radius:20px; padding:20px 22px; }
  .job b { display:block; font-size:1.15rem; }
  .job span { color:var(--dim); }
  .tips p { font-size:.875rem; }
  form { display:flex; flex-wrap:wrap; gap:8px; }
  form input { width:9.5em; font-size:1.25rem; letter-spacing:.2em; text-align:center; font-variant-numeric:tabular-nums; }
  /* picture of the computer */
  #mirror { position:relative; background:#000; }
  #pic { position:absolute; inset:0; width:100%; height:100%; object-fit:contain; }
  #mirror.fill #pic { object-fit:cover; }
  #mirror.old #pic { opacity:.35; }
  #flag { position:absolute; top:12px; left:50%; transform:translateX(-50%); max-width:90%; padding:6px 14px; border-radius:10px; background:var(--card); color:var(--warn); }
  #msg { position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:16px; padding:24px; text-align:center; }
  #msg p { max-width:36em; }
  /* bar of a job */
  #bar { display:flex; flex-wrap:wrap; gap:8px; align-items:center; padding:8px; }
  #bar .sp { flex:1; }
  #bar .seg { display:flex; }
  #bar .seg button { border-radius:0; margin-left:-1px; }
  #bar .seg button:first-child { border-radius:10px 0 0 10px; }
  #bar .seg button:last-child { border-radius:0 10px 10px 0; }
  /* control panel */
  #rcp { overflow:auto; padding:0 12px 12px; }
  #panel { display:flex; flex-direction:column; gap:12px; }
  #panel.off { opacity:.45; pointer-events:none; }
  #note { min-height:1.5em; padding:0 4px 8px; }
  .grp { background:var(--card); border-radius:20px; padding:12px; }
  .grp h2 { font-size:1rem; font-weight:600; margin:0 0 8px; }
  .grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(140px, 1fr)); gap:8px; }
  .grid button { overflow-wrap:anywhere; }
  .val { background:var(--card2); border-radius:10px; padding:8px 10px; }
  .val b { display:block; font-size:1.25rem; font-variant-numeric:tabular-nums; }
  .val span { font-size:.8125rem; color:var(--dim); }
  @media (prefers-reduced-motion:reduce) { button:active { transform:none; } }`;

/** The script of the page; runs in the tablet's browser (Safari 15 and later) and gets its texts and names passed in. */
function page(T, WIN, OUT, PROBLEM) {
  const $ = (id) => document.getElementById(id);
  const q = new URLSearchParams(location.search);
  // Safari with cookies blocked throws on every storage access; the page works without
  const box = (area) => ({
    get: (k) => { try { return window[area].getItem('lzs.tablet.' + k) || ''; } catch { return ''; } },
    set: (k, v) => { try { if (v) window[area].setItem('lzs.tablet.' + k, v); else window[area].removeItem('lzs.tablet.' + k); } catch { /* storage off */ } },
  });
  const kept = box('localStorage'), tab = box('sessionStorage');
  const el = (tag, cls, ...kids) => { const n = document.createElement(tag); if (cls) n.className = cls; n.append(...kids.filter((x) => x != null)); return n; };
  const btn = (label, run, cls) => { const b = el('button', cls, label); b.type = 'button'; b.onclick = run; return b; };
  const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
  /** This page in the list of the computer, a reload included. */
  const id = tab.get('id') || Math.random().toString(36).slice(2, 12);
  tab.set('id', id);

  let token = '';
  /** One request to the computer; status 0 = not reached. It never throws. */
  async function api(path, body, ms = 5000) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), ms);
    try {
      const headers = { authorization: 'Bearer ' + token, ...(body ? { 'content-type': 'application/json' } : {}) };
      const r = await fetch(path, { signal: ctl.signal, cache: 'no-store', headers, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) });
      return { status: r.status, ok: r.ok, data: await r.json().catch(() => null) };
    } catch { return { status: 0, ok: false, data: null }; } finally { clearTimeout(timer); }
  }
  const socket = (path) => new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + path + '?token=' + token);

  // ---- one view and one job at a time; a job lets go of its timers and sockets before the next one starts
  /** @type {null | { stop: () => void, reach: (there: boolean) => void, wake: () => void }} */
  let job = null;
  let mode = '', pulse = 0;
  function show(view) {
    clearInterval(pulse); mode = '';
    const j = job; job = null; if (j) j.stop();
    for (const v of ['pick', 'pair', 'mirror', 'rcp']) $(v).hidden = v !== view;
    $('bar').hidden = view !== 'mirror' && view !== 'rcp';
  }
  const address = (more) => history.replaceState(null, '', '/tablet?k=' + token + (more || ''));
  const bye = () => { if (navigator.sendBeacon) navigator.sendBeacon('/api/tablet/ping?bye=1&id=' + id + '&token=' + token); };

  /** The heartbeat: the computer lists this iPad, and the answer says whether it is there and still knows it. */
  async function beat() {
    const m = mode;
    const r = await api('/api/tablet/ping?id=' + id + '&mode=' + m + '&touch=' + (navigator.maxTouchPoints > 1 ? 1 : 0), null, 4000);
    if (m !== mode || !job) return;
    if (r.status === 401 || r.status === 403) { kept.set('k', ''); return pair(T.ended); }
    job.reach(r.ok);
  }

  function pair(why, field = true) {
    show('pair');
    const code = el('input');
    Object.assign(code, { inputMode: 'numeric', autocomplete: 'off', maxLength: 6, placeholder: '000000', required: true, pattern: '[0-9]{6}' });
    code.setAttribute('aria-label', T.pair);
    const go = el('button', 'go', T.pairGo);
    const form = el('form', '', code, go);
    form.onsubmit = (e) => { e.preventDefault(); location.href = '/t/' + code.value; };
    $('pair').replaceChildren(el('div', '', el('h1', '', T.pair), why ? el('p', 'warn', why) : null, el('p', '', field ? T.pairHow : T.pairQr), field ? form : null));
  }

  function choose() {
    if (mode) bye();
    show('pick');
    address();
    const kids = [['screen', T.screen, T.screenWhat], ['overlay', T.overlay, T.overlayWhat], ['rcp', T.rcp, T.rcpWhat]].map(([m, name, what]) => {
      const b = btn('', () => start(m), 'job');
      b.append(el('b', '', name), el('span', '', what));
      b.dataset.job = m;
      return b;
    });
    $('pick').replaceChildren(el('div', '', el('h1', '', T.pick), ...kids, el('div', 'tips', el('p', '', T.awake), navigator.standalone ? null : el('p', '', T.home))));
  }

  function start(m) {
    // from here on it is the app itself; the choice stays as it is, so the back gesture finds it
    if (m === 'screen') { location.href = '/?window=' + WIN + '&k=' + token; return; }
    show(m === 'rcp' ? 'rcp' : 'mirror');
    mode = m;
    address('&job=' + m); // a reload or an icon on the Home Screen leads straight back here
    job = m === 'rcp' ? remote() : mirror();
    beat(); pulse = setInterval(beat, 5000);
  }

  // ---- the picture of the computer: an output window of its own, opened there on request
  function mirror() {
    const cv = $('pic'), ctx = cv.getContext('2d'), root = $('mirror');
    let view = kept.get('view') === 'grid' ? 'grid' : 'overlay';
    let on = true, run = 0, ws = null, there = true;
    /** When the current socket was opened, or was opened anew for lack of pictures. */
    let since = 0;
    /** When the last picture arrived (0 = none yet), the newest one not drawn yet, and whether one is being drawn. */
    let at = 0, next = null, busy = false;
    /** Whether the window may be asked for without anyone tapping: yes at first, on waking, and when it went away by itself. */
    let ask = true;
    const say = (text, warn, again) => $('msg').replaceChildren(...(text ? [el('p', warn ? 'warn' : '', text)] : []), ...(again ? [btn(T.again, () => { ask = true; say(T.asking); join(); }, 'go')] : []));
    /** Is what is on the screen still true? Checked by the clock, not by events: a dead connection sends none. */
    const check = () => {
      const old = at > 0 && performance.now() - at > 2000;
      root.classList.toggle('old', old || !there);
      $('flag').textContent = !there ? T.lost : T.still;
      $('flag').hidden = !(old || !there) || !!$('msg').firstChild;
      // a socket can be dead without saying so (the iPad changed the network): a quiet one is replaced
      if (ws && there && performance.now() - Math.max(at, since) > 6000) { if (!at) say(T.late, true, true); join(); }
    };
    const clock = setInterval(check, 250);
    async function draw() {
      if (busy) return;
      busy = true;
      // only the newest picture counts: what a slow iPad cannot draw in time is left out, not queued
      while (next) {
        const blob = next; next = null;
        try {
          const pic = await createImageBitmap(blob);
          if (cv.width !== pic.width || cv.height !== pic.height) { cv.width = pic.width; cv.height = pic.height; }
          ctx.drawImage(pic, 0, 0);
          pic.close();
        } catch { /* a damaged picture is left out */ }
      }
      busy = false;
    }
    const drop = () => { const s = ws; ws = null; if (s) { s.onclose = null; s.onmessage = null; s.close(); } };
    /** Join the picture if the computer already shows it, otherwise ask for it once and wait until it is there. */
    async function join() {
      const my = ++run, name = OUT[view], mine = () => on && my === run;
      drop();
      if (!at && !$('msg').querySelector('button')) say(T.asking);
      let until = 0;
      while (mine()) {
        const list = await api('/api/outputs');
        if (!mine()) return;
        if (Array.isArray(list.data) && list.data.some((o) => o.name === name)) return watch(my, name);
        if (list.status !== 0 && !until) {
          if (!ask) { at = 0; return say(T.closed, true, true); }
          const r = await api('/api/control', { cmd: 'output.open', name, view, stream: name, fullscreen: false, hidden: true }, 8000);
          if (!mine()) return;
          if (r.ok) {
            // a window the computer opened out of sight comes back by itself; one that stands on its screen was closed by someone
            ask = !!(r.data && r.data.result && r.data.result.hidden);
            until = performance.now() + 12000;
          } else if (r.status === 503) { at = 0; say(T.noApp, true); await pause(2000); continue; } // LZ Scopes is starting, or was closed: goes on by itself
          else if (r.status !== 0) { at = 0; return say((r.status !== 504 && r.data && r.data.error) || T.late, true, true); }
        } else if (until && performance.now() > until) { at = 0; return say(T.late, true, true); }
        await pause(400);
      }
    }
    function watch(my, name) {
      const s = ws = socket('/out/' + name);
      since = performance.now();
      s.onmessage = (e) => { if (typeof e.data === 'string') return; at = performance.now(); say(''); next = e.data; draw(); };
      s.onclose = () => { if (ws === s) ws = null; if (on && my === run) setTimeout(() => { if (on && my === run) join(); }, 500); };
    }
    const seg = el('div', 'seg'), views = [['overlay', T.picture], ['grid', T.scopes]].map(([v, label]) => {
      const b = btn(label, () => { if (v === view) return; view = v; kept.set('view', v === 'grid' ? 'grid' : ''); at = 0; ask = true; cv.width = cv.width; say(''); mark(); join(); });
      b.dataset.view = v;
      return b;
    });
    const mark = () => { for (const b of views) b.setAttribute('aria-pressed', String(b.dataset.view === view)); };
    seg.setAttribute('role', 'group');
    seg.append(...views); mark();
    const fill = btn(T.fill, () => { const f = root.classList.toggle('fill'); kept.set('fill', f ? '1' : ''); fill.setAttribute('aria-pressed', String(f)); });
    root.classList.toggle('fill', kept.get('fill') === '1');
    fill.setAttribute('aria-pressed', String(kept.get('fill') === '1'));
    const page = document.documentElement, enter = page.requestFullscreen || page.webkitRequestFullscreen;
    const isFull = () => document.fullscreenElement || document.webkitFullscreenElement;
    const full = enter && !navigator.standalone ? btn(T.full, () => { if (isFull()) (document.exitFullscreen || document.webkitExitFullscreen).call(document); else enter.call(page); }) : null;
    $('bar').replaceChildren(btn(T.back, choose), el('span', 'sp'), seg, fill, ...(full ? [full] : []));
    cv.width = 16; cv.height = 9; // empty until the first picture
    join();
    return {
      stop: () => { on = false; clearInterval(clock); drop(); next = null; say(''); $('flag').hidden = true; root.classList.remove('old'); if (isFull()) (document.exitFullscreen || document.webkitExitFullscreen).call(document); },
      // the socket of a computer that went to sleep stays open without a word: once it answers again, join anew
      reach: (r) => { if (r && !there) { ask = true; there = r; join(); } there = r; check(); },
      wake: () => { ask = true; if (!ws || performance.now() - at > 2000) join(); },
    };
  }

  // ---- control panel: state over the control socket, commands over HTTP
  function remote() {
    let on = true, ws = null, retry = 0, wait = 1000, state = null, shown = '', noteTimer = 0;
    /** '' = connected and the app is open; otherwise the reason why nothing can be operated. */
    let trouble = T.connecting;
    const note = el('p', 'warn'), panel = el('div'), vals = el('div', 'grid');
    note.id = 'note'; note.setAttribute('role', 'status'); panel.id = 'panel';
    $('rcp').replaceChildren(note, panel);
    $('bar').replaceChildren(btn(T.back, choose));
    const settle = (why) => {
      trouble = why;
      clearTimeout(noteTimer);
      note.textContent = why;
      // the last state stays readable, but nobody operates a state that may be over
      panel.classList.toggle('off', !!why); panel.inert = !!why;
    };
    const tell = (text) => { if (trouble) return; note.textContent = text; clearTimeout(noteTimer); noteTimer = setTimeout(() => { if (!trouble) note.textContent = ''; }, 6000); };
    const send = async (cmd) => {
      const r = await api('/api/control', cmd);
      if (!on || r.ok) return;
      tell(r.status === 0 ? T.lost : (r.data && r.data.error) || String(r.status));
    };
    function open() {
      clearTimeout(retry);
      const s = ws = socket('/control');
      s.onmessage = (e) => {
        let m = null;
        try { m = JSON.parse(e.data); } catch { return; }
        if (m.type === 'hello' || m.type === 'connected') { wait = 1000; settle(m.connected ? '' : T.noApp); }
        if ((m.type === 'hello' || m.type === 'state') && m.state) { state = m.state; draw(); }
      };
      s.onclose = () => { if (!on || ws !== s) return; ws = null; settle(T.lost); retry = setTimeout(open, wait); wait = Math.min(8000, wait * 2); };
    }
    const close = () => { clearTimeout(retry); const s = ws; ws = null; if (s) { s.onclose = null; s.onmessage = null; s.close(); } };
    const group = (title, ...kids) => el('section', 'grp', el('h2', '', title), ...kids);
    /** A grid of buttons; `lit` tells from the state whether one is the active one. */
    const lit = [];
    const choice = (items) => el('div', 'grid', ...items.map(({ label, cmd, is }) => {
      const b = btn(label, () => send(cmd));
      lit.push([b, is]);
      return b;
    }));
    function paint(s) {
      const pct = (v) => (v == null ? '–' : v.toFixed(1) + ' %');
      const tiles = [[T.clip, pct(s.clip)], [T.black, pct(s.yMin)], [T.white, pct(s.yMax)]];
      if (s.audio && s.audio.integrated != null) tiles.push([T.loud, s.audio.integrated.toFixed(1) + ' LUFS']);
      vals.replaceChildren(...tiles.map(([label, v]) => el('div', 'val', el('b', '', v), el('span', '', label))));
      vals.previousSibling.textContent = (s.source && s.source.name) || T.sources;
      for (const [b, is] of lit) b.setAttribute('aria-pressed', String(!!is(s)));
    }
    function draw() {
      const s = state;
      const srcs = (s.sources || []).filter((x) => x.kind !== 'audio'), cams = (s.cameras && s.cameras.list) || [];
      // the state arrives up to four times a second; the buttons are only built anew when they
      // themselves changed – a panel that rebuilds under the thumb swallows the tap
      const sig = JSON.stringify([srcs.map((x) => [x.id, x.name, x.index]), cams.map((c) => [c.id, c.name, c.index]), s.layouts, s.presets, (s.scenes || []).map((x) => [x.id, x.name]), !!s.pattern]);
      if (sig !== shown) {
        shown = sig;
        lit.length = 0;
        const kids = [group('', vals)];
        kids.push(group(T.sources, srcs.length ? choice(srcs.map((x) => ({ label: x.index + ' · ' + x.name, cmd: { cmd: 'source.select', source: x.id }, is: (z) => z.source && z.source.id === x.id }))) : el('p', '', T.none)));
        if (cams.length) kids.push(group(T.cameras, choice(cams.map((c) => ({ label: c.index + ' · ' + c.name, cmd: { cmd: 'camera.select', camera: c.id }, is: (z) => z.cameras && z.cameras.active === c.id })))));
        const own = (s.layouts || []).map((n) => ({ label: n, cmd: { cmd: 'layout.load', name: n }, is: (z) => z.layoutName === n }));
        const presets = (s.presets || []).map((p) => ({ label: p.label, cmd: { cmd: 'layout.preset', preset: p.key }, is: (z) => z.preset === p.key && !(z.layouts || []).includes(z.layoutName) }));
        if (own.length + presets.length) kids.push(group(T.layouts, choice([...own, ...presets])));
        const scenes = s.scenes || [];
        if (scenes.length > 1) kids.push(group(T.scenes, choice(scenes.map((x) => ({ label: x.name, cmd: { cmd: 'scene.select', scene: x.id }, is: (z) => z.scene && z.scene.id === x.id })))));
        // on and off by name, not "the other way round": a second tap by mistake changes nothing
        const freeze = btn(T.freeze, () => send({ cmd: 'freeze', mode: state.frozen ? 'off' : 'on' }));
        const rec = btn(T.record, () => send({ cmd: 'record', mode: state.recording && state.recording.active ? 'off' : 'on' }), 'live');
        lit.push([freeze, (z) => z.frozen], [rec, (z) => z.recording && z.recording.active]);
        kids.push(group(T.more, el('div', 'grid', freeze, rec, ...(s.pattern ? [btn(T.prev, () => send({ cmd: 'pattern.prev' })), btn(T.next, () => send({ cmd: 'pattern.next' }))] : []))));
        panel.replaceChildren(...kids);
      }
      paint(s);
    }
    settle(T.connecting);
    open();
    const anew = () => { close(); wait = 1000; open(); };
    return {
      stop: () => { on = false; clearTimeout(noteTimer); close(); },
      reach: (r) => { if (!r) settle(T.lost); else if (trouble === T.lost) anew(); },
      // after sleeping the socket may be dead without knowing it
      wake: anew,
    };
  }

  // ---- start: a token that is still good (from the QR code, else the one kept from last time), then the job
  async function boot() {
    if (PROBLEM) return pair(T[PROBLEM], PROBLEM !== 'burnt');
    const tokens = [q.get('k'), kept.get('k')].filter((t) => /^[a-f0-9]{32}$/.test(t || ''));
    for (const t of tokens) {
      token = t;
      let r = await api('/api/tablet/ping');
      while (r.status === 0) {
        show('pair');
        $('pair').replaceChildren(el('div', '', el('h1', '', T.title), el('p', 'warn', T.lost)));
        await pause(1500);
        r = await api('/api/tablet/ping');
      }
      if (!r.ok) continue;
      kept.set('k', token);
      const j = q.get('job');
      return j === 'overlay' || j === 'rcp' ? start(j) : choose();
    }
    kept.set('k', '');
    pair(tokens.length ? T.ended : '');
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && job) { beat(); job.wake(); } });
  addEventListener('pagehide', () => { if (mode) bye(); });
  addEventListener('pageshow', (e) => { if (e.persisted && job) { beat(); job.wake(); } });
  boot();
}

/**
 * The page served at /tablet and, with a `problem`, for a wrong pairing code at /t/<code>.
 * @param {string} [lang] picks the texts (en, de)
 * @param {'' | 'wrong' | 'burnt'} [problem]
 */
export function tabletPage(lang = 'en', problem = '') {
  const T = TEXTS[lang] ?? TEXTS.en;
  return `<!doctype html>
<html lang="${TEXTS[lang] ? lang : 'en'}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black">
<meta name="apple-mobile-web-app-title" content="LZ Scopes">
<meta name="theme-color" content="#1e1f23">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<link rel="icon" href="/icons/favicon.svg">
<title>${T.title}</title>
<style>${STYLE}</style></head><body>
<main id="pick" class="sheet" hidden></main>
<main id="pair" class="sheet" hidden></main>
<main id="mirror" hidden><canvas id="pic"></canvas><p id="flag" role="status" hidden></p><div id="msg"></div></main>
<main id="rcp" hidden></main>
<nav id="bar" hidden></nav>
<script>(${page.toString()})(${JSON.stringify(T)}, ${JSON.stringify(TABLET_WINDOW)}, ${JSON.stringify(TABLET_OUTPUTS)}, ${JSON.stringify(problem)});</script>
</body></html>`;
}
