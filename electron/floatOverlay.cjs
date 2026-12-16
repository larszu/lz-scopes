// Floating scope overlay (#302): an output window (src/outputView.ts) that stays above other programs.
// Frameless, always on top, adjustable opacity, position and size remembered per screen, a global
// shortcut shows and hides it and another one lets the mouse pass through to the program underneath.
// Per-pixel click-through outside the scope areas is not possible with the opaque GL canvas: the
// whole window is either solid for the mouse or transparent for it.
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
  const wins = new Set();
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
    return { ...fallback, ...b, frame: false, fullscreen: false, alwaysOnTop: true, skipTaskbar: true, hasShadow: false, resizable: true, fullscreenable: false, backgroundColor: '#000000' };
  }

  /** After the window exists: level above full-screen programs, opacity, remember the bounds. */
  function attach(win, url) {
    const f = floatOptions(url);
    if (!f) return;
    const d = screen.getDisplayMatching(win.getBounds());
    const id = key(d.id, f.name);
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    win.setOpacity(f.opacity);
    wins.add(win);
    if (!shown) win.hide();
    if (through) win.setIgnoreMouseEvents(true, { forward: false });
    let timer = null;
    const later = () => { clearTimeout(timer); timer = setTimeout(() => save(win, key(screen.getDisplayMatching(win.getBounds()).id, f.name)), 400); };
    win.on('moved', later); win.on('resized', later);
    win.on('closed', () => wins.delete(win));
    void id;
  }

  const each = (fn) => { for (const w of wins) if (!w.isDestroyed()) fn(w); };
  // F-key free combinations; the page cannot know them, so they work from any program
  const reg = (accel, fn) => { try { globalShortcut.register(accel, fn); } catch { /* taken by another program */ } };
  app.whenReady().then(() => {
    reg('CommandOrControl+Alt+O', () => { shown = !shown; each((w) => (shown ? w.showInactive() : w.hide())); });
    reg('CommandOrControl+Alt+P', () => { through = !through; each((w) => w.setIgnoreMouseEvents(through, { forward: false })); });
  });
  app.on('will-quit', () => globalShortcut.unregisterAll());
  ipcMain.handle('lzs:float-state', () => ({ count: wins.size, shown, through }));
  return { options, attach, wins };
}

module.exports = { floatOptions, usableBounds, setupFloatOverlay };
