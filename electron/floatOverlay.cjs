// Floating scope overlay (#302): an output window (src/outputView.ts) that stays above other programs.
// Frameless, always on top, adjustable opacity, position and size remembered per screen, a global
// shortcut shows and hides it and another one lets the mouse pass through to the program underneath.
// When the scene changes, the output reports its scope rectangles in CSS pixels.
function hitsScope(boxes,x,y) {
  return !boxes || y < 22 || boxes.some(r => x >= r.x && x < r.x+r.w && y >= r.y && y < r.y+r.h);
}
const fs = require('node:fs');
const path = require('node:path');

/** Settings from the window's URL: float=1, op=<20..100 %>. */
function floatOptions(url) {
  let q;
  try { q = new URL(url).searchParams; } catch { return null; }
  if (q.get('float') !== '1') return null;
  const op = Math.min(100, Math.max(20, Number(q.get('op')) || 85));
  return { opacity: op / 100, display: q.get('display') || '', name: (q.get('name') || 'out').replace(/[^\w-]/g, '').slice(0, 40) };
}

/** Saved bounds that are still on a connected screen; otherwise null (the default placement applies). */
function usableBounds(saved, displays) {
  if (!saved || ![saved.x, saved.y, saved.width, saved.height].every(Number.isFinite)) return null;
  const cx = saved.x + saved.width / 2, cy = saved.y + saved.height / 2;
  const on = displays.find((d) => cx >= d.bounds.x && cx < d.bounds.x + d.bounds.width && cy >= d.bounds.y && cy < d.bounds.y + d.bounds.height);
  return on && saved.width >= 160 && saved.height >= 90 ? { x: Math.round(saved.x), y: Math.round(saved.y), width: Math.round(saved.width), height: Math.round(saved.height) } : null;
}

const key = (displayId, name) => `${displayId}:${name}`;

function setupFloatOverlay({ app, screen, globalShortcut, ipcMain }) {
  const file = () => path.join(app.getPath('userData'), 'overlay-bounds.json');
  const load = () => { try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return {}; } };
  const store = load();
  const wins = new Set(), areas = new WeakMap(), accelerators = new Set();
  ipcMain.on('lzs:float-areas',(e,boxes) => {
    const win = [...wins].find(w => !w.isDestroyed() && w.webContents === e.sender);
    if (!win || e.senderFrame !== e.sender.mainFrame) return;
    if (boxes === null) areas.delete(win);
    else if (Array.isArray(boxes) && boxes.length <= 128 && boxes.every(b => b && [b.x,b.y,b.w,b.h].every(Number.isFinite))) areas.set(win,boxes);
  });
  let through = false, shown = true;

  const save = (win, id) => {
    if (win.isDestroyed()) return;
    store[id] = win.getBounds();
    try { fs.writeFileSync(file(), JSON.stringify(store)); } catch { /* read-only profile: nothing is remembered */ }
  };

  /** Window options for the output window the page asks for with float=1; null for any other URL. */
  function options(url, fallback) {
    const f = floatOptions(url);
    if (!f) return null;
    const d = screen.getAllDisplays().find((x) => String(x.id) === f.display) ?? screen.getPrimaryDisplay();
    const b = usableBounds(store[key(d.id, f.name)], screen.getAllDisplays()) ?? { x: d.bounds.x + 80, y: d.bounds.y + 80, width: 960, height: 540 };
    const scene = new URL(url).searchParams.get('view') === 'overlay';
    const webPreferences = { ...fallback.webPreferences, preload:path.join(__dirname,'floatPreload.cjs') };
    return { ...fallback, ...b, webPreferences, transparent:scene, frame: false, fullscreen: false, alwaysOnTop: true, skipTaskbar: true, hasShadow: false, resizable: true, fullscreenable: false, backgroundColor: scene ? '#00000000' : '#000000' };
  }

  /** After the window exists: level above full-screen programs, opacity, remember the bounds. */
  function attach(win, url) {
    const f = floatOptions(url);
    if (!f) return;
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    win.setOpacity(f.opacity);
    if (!wins.size) register();
    wins.add(win);
    if (!shown) win.hide();
    let ignored = false;
    const poll = setInterval(() => {
      if (win.isDestroyed() || !win.isVisible()) return;
      const boxes = areas.get(win);
      let next = through;
      if (!next && boxes) {
        const pos = screen.getCursorScreenPoint(), bounds = win.getContentBounds();
        const scale = win.webContents.getZoomFactor();
        next = !hitsScope(boxes,(pos.x-bounds.x)/scale,(pos.y-bounds.y)/scale);
      }
      if (ignored !== next) { win.setIgnoreMouseEvents(next); ignored = next; }
    }, 40);
    let timer = null;
    const later = () => { clearTimeout(timer); timer = setTimeout(() => save(win, key(screen.getDisplayMatching(win.getBounds()).id, f.name)), 400); };
    win.on('moved', later); win.on('resized', later);
    win.on('close', () => save(win,key(screen.getDisplayMatching(win.getBounds()).id,f.name)));
    win.on('closed', () => {
      clearTimeout(timer); clearInterval(poll); wins.delete(win);
      if (!wins.size) { unregister(); through = false; shown = true; }
    });
  }

  const each = (fn) => { for (const w of wins) if (!w.isDestroyed()) fn(w); };
  // F-key free combinations; the page cannot know them, so they work from any program
  const reg = (accel, fn) => { try { if (globalShortcut.register(accel,fn)) accelerators.add(accel); } catch { /* taken by another program */ } };
  function register() {
    reg('CommandOrControl+Alt+O', () => { shown = !shown; each((w) => (shown ? w.showInactive() : w.hide())); });
    reg('CommandOrControl+Alt+P', () => { through = !through; });
  }
  function unregister() {
    accelerators.forEach(k => globalShortcut.unregister(k));
    accelerators.clear();
  }
  app.on('will-quit', unregister);
  ipcMain.handle('lzs:float-state', () => ({ count: wins.size, shown, through }));
  return { options, attach, wins };
}

module.exports = { hitsScope, floatOptions, usableBounds, setupFloatOverlay };
