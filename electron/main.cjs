// Desktop shell: starts the bridge (server/index.mjs) inside the main process on a
// free local port and shows the UI from it. CommonJS on purpose – the packaged
// package.json is forced to `type: commonjs` (see electron-builder.js).
const { app, BrowserWindow, desktopCapturer, globalShortcut, ipcMain, screen, session, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
// The installed executable doubles as the stdio transport. Do not start a second
// bridge, load the GUI profile or take the desktop single-instance lock.
if (process.argv.includes('--lz-scopes-mcp')) {
  app.dock?.hide();
  app.disableHardwareAcceleration();
  process.stdin.once('end', () => app.exit(0));
  import('../mcp/server.mjs').catch(err => {
    console.error('MCP startup failed:', err.message);
    app.exit(1);
  });
  return;
}
const { setupDisplayProfiles } = require('./displayProfile.cjs');
const { setAppMenu } = require('./menu.cjs');
const { text, setLang } = require('./i18n.cjs');
const { registerScheme, setupTestVideos } = require('./testVideos.cjs');
const { setupUpdater } = require('./updater.cjs');
const { setupFloatOverlay } = require('./floatOverlay.cjs');
const { watchRenderer } = require('./crash.cjs');
const { loadLocalUI } = require('./startup.cjs');
const { setupCameraBridge } = require('./cameraBridge.cjs');
const { setupVisca } = require('./viscaIp.cjs');
const { keepRunning } = require('./keepRunning.cjs');

// test videos (#52) are played over lzs-media://; schemes must be registered before ready
registerScheme();

// Own profile (localStorage, single-instance lock) for automated tests: LZS_USER_DATA.
if (process.env.LZS_USER_DATA) app.setPath('userData', process.env.LZS_USER_DATA);
if (!app.requestSingleInstanceLock()) app.quit();
// UI language (#94): the page follows app.getLocale() unless the user chose one in the
// settings. LZS_LANG (de, en, en-US …) pins the locale, e.g. for the E2E tests.
if (process.env.LZS_LANG) app.commandLine.appendSwitch('lang', process.env.LZS_LANG);
// LZS_HIDDEN=1: main window never shown, no Dock icon, no focus taken (automated checks
// that need no pixels, e.g. the native menu in e2e/ui-audit.spec.ts).
const HIDDEN = process.env.LZS_HIDDEN === '1';
// Linux/Wayland: screen and window capture through the xdg-desktop-portal (PipeWire). Chromium
// enables it by default on current versions; the switch keeps it on for older ones and is a
// no-op under X11 (docs/research/linux.md).
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('enable-features', 'WebRTCPipeWireCapturer');
  // Web Bluetooth is "experimental" on Linux in Chromium (runtime_enabled_features.json5,
  // WebBluetoothCG implementation-status.md: partial, BlueZ 5.41+); enable only that feature.
  // Untested on Linux.
  app.commandLine.appendSwitch('enable-blink-features', 'WebBluetooth');
}
ipcMain.on('lzs:locale', (e) => { e.returnValue = app.getLocale(); });

let mainWindow = null;
let origin = '';

async function createWindow() {
  const { startBridge, ffmpegCandidates, addWatchDir, addRecordDir, addMediaFile, stopStreamProcesses, releaseLamps } = await import(pathToFileURL(path.join(__dirname, '..', 'server', 'index.mjs')).href);
  // the bridge's ffmpeg processes end with the app (an input without data would keep its own alive)
  let released = false;
  app.on('will-quit', (e) => {
    stopStreamProcesses();
    // a lamp match that is still running gives the lamps back first (server/lightdesk.mjs)
    const lamps = released ? null : releaseLamps();
    if (!lamps) return;
    released = true;
    e.preventDefault();
    // not before this event is over: Electron ignores a quit inside will-quit, and the app would hang
    void Promise.race([lamps, new Promise((ok) => setTimeout(ok, 1000))]).then(() => setTimeout(() => app.quit(), 0));
  });
  // Fixed port 4192 when free, so Bitfocus Companion finds the control API. Not 4190:
  // that is on the Fetch "bad ports" list (sieve), Chrome and Node's fetch refuse it.
  // (LZS_PORT, LZS_HOST, LZS_CONTROL_TOKEN override); otherwise any free port.
  const dist = path.join(__dirname, '..', 'dist');
  const host = process.env.LZS_HOST || '127.0.0.1';
  let port;
  // recordings (server/record.mjs): <Movies|Videos>/LZ Scopes is released by default; LZS_RECORD_DIRS adds more
  const recordDirs = [process.env.LZS_RECORD_DEFAULT || path.join(app.getPath('videos'), 'LZ Scopes')];
  // LZS_MEDIA_FILE: release files as inputs `file:<name>` at start, without the dialog (several
  // separated by the path separator). Same as `npm start --media-file`; e2e/clip.spec.ts uses it.
  const mediaFiles = (process.env.LZS_MEDIA_FILE || '').split(path.delimiter).filter(Boolean);
  // while an iPad shares (#355), covered windows must not rest: it shows their pictures
  let running = null;
  const opts = { host, dist, configDir: app.getPath('userData'), recordDirs, mediaFiles, onShare: (on) => running?.set('share', on) };
  try { ({ port } = await startBridge({ ...opts, port: Number(process.env.LZS_PORT) || 4192 })); }
  catch { ({ port } = await startBridge({ ...opts, port: 0 })); }
  origin = `http://127.0.0.1:${port}`;
  const localPage = (url) => { try { return new URL(url).origin === origin; } catch { return false; } };
  console.log(`bridge ${origin}, ffmpeg: ${ffmpegCandidates()[0] ?? 'missing'}`);

  const ses = session.defaultSession;
  // Camera and screen capture only for our own page.
  // pointerLock: the shading simulator takes the mouse for looking around while walking (src/simulator/game3d.ts)
  ses.setPermissionRequestHandler((wc, permission, cb) => cb(localPage(wc.getURL()) && ['media', 'display-capture', 'fullscreen', 'pointerLock'].includes(permission)));
  ses.setDisplayMediaRequestHandler((_req, cb) => {
    desktopCapturer.getSources({ types: ['screen', 'window'] }).then((sources) => cb({ video: sources[0] })).catch(() => cb({}));
  }, { useSystemPicker: true });

  mainWindow = new BrowserWindow({
    width: 1512, height: 900, minWidth: 900, minHeight: 560,
    // menu bar visible on Windows/Linux (app menu, #53); macOS shows it in the system bar
    title: 'LZ Scopes', backgroundColor: '#262626', autoHideMenuBar: false, show: !HIDDEN,
    // Linux carries the window/taskbar icon in the window itself (macOS and Windows take it from
    // the bundle). dist/icons/icon-512.png comes from public/icons and is inside the package.
    ...(process.platform === 'linux' ? { icon: path.join(dist, 'icons', 'icon-512.png') } : {}),
    webPreferences: { contextIsolation: true, sandbox: true, preload: path.join(__dirname, 'preload.cjs') },
  });
  running = keepRunning(mainWindow);
  // renderer crash: ask to reload or quit instead of leaving an empty window (electron/crash.cjs)
  watchRenderer(mainWindow);
  require('./shadingMcp.cjs').setupShadingMcp({ win: mainWindow, ipcMain, origin });
  // Application menu (#53): the page sends its menu model, clicks go back as command ids.
  ipcMain.on('lzs:menu-set', (e, model, lang) => {
    if (e.sender !== mainWindow.webContents) return;
    setLang(lang);
    setAppMenu(model, (id) => { if (!mainWindow.isDestroyed()) mainWindow.webContents.send('lzs:menu', id); });
  });
  // Lamp colour match (src/lightmatch): grandMA3 onPC may cover the window; a covered window gets no pictures.
  ipcMain.on('lzs:keep-running', (e, on) => { if (e.sender === mainWindow.webContents) running.set('lamps', !!on); });
  // Test videos (#52): download, check, cache in userData, play over lzs-media://
  setupTestVideos(() => mainWindow);
  // System display profile / monitor mode (#17): restored on quit and after a crash.
  setupDisplayProfiles(ipcMain, app);
  // Built-in camera bridge for Touch Shading (electron/cameraBridge.cjs): starts when wanted
  // Free/Pro: the built-in camera bridge is Pro (camera-bridge); same gate as the bridge (server/lizenz.mjs)
  const lizenz = await import(pathToFileURL(path.join(__dirname, '..', 'server', 'lizenz.mjs')).href);
  setupCameraBridge(ipcMain, app, { sperre: () => lizenz.sperre('camera-bridge') });
  setupVisca(ipcMain);
  // feedback report: hardware, OS and GPU – no host name, user name or paths
  ipcMain.handle('lzs:sysinfo', async () => {
    const os = require('node:os');
    const cpus = os.cpus();
    let gpus = [];
    try {
      const g = await app.getGPUInfo('basic');
      gpus = (g?.gpuDevice ?? []).map((d) => ({ vendorId: d.vendorId, deviceId: d.deviceId, active: !!d.active, driver: d.driverVersion ?? null }));
    } catch { /* not available */ }
    const gpu = gpus.find((d) => d.active) ?? gpus[0] ?? null;
    return {
      // macOS 26.0 / Windows 11 Pro 10.0.26100 / Linux 6.8 (Ubuntu …): readable, without the kernel build string
      os: process.platform === 'darwin' ? `macOS ${process.getSystemVersion()}`
        : process.platform === 'win32' ? `${os.version()} ${process.getSystemVersion()}`
          : `Linux ${os.release()} (${os.version()})`,
      arch: os.arch(), cpu: cpus[0]?.model?.trim() ?? '', cores: cpus.length, ramGb: Math.round(os.totalmem() / 2 ** 30),
      runtime: `Electron ${process.versions.electron} · Chromium ${process.versions.chrome} · Node ${process.versions.node}`,
      platform: process.platform, gpu, gpus, gpuFeatures: app.getGPUFeatureStatus(),
      screens: screen.getAllDisplays().map((d) => ({ width: d.size.width, height: d.size.height, scale: d.scaleFactor, hz: d.displayFrequency ?? 0, primary: d.id === screen.getPrimaryDisplay().id })),
    };
  });
  ipcMain.handle('lzs:displays', () => screen.getAllDisplays().map((d) => ({
    id: d.id, label: d.label, bounds: d.bounds, primary: d.id === screen.getPrimaryDisplay().id,
  })));
  // watch folder in the bridge (16-bit TIFF/DPX/EXR exports of Lightroom, Capture One, Resolve)
  ipcMain.handle('lzs:watch-folder', async () => {
    const { dialog } = require('electron');
    const r = await dialog.showOpenDialog(mainWindow, { title: text('watchFolder'), properties: ['openDirectory'] });
    return r.canceled || !r.filePaths[0] ? null : addWatchDir(r.filePaths[0]);
  });
  // a file for the bridge's file input (#188): ffmpeg decodes it, so ProRes, DNxHR, v210,
  // 10-bit HEVC and 16-bit stills keep their bit depth – the <video> element of the page
  // would hand out 8-bit RGBA. Only files released here are readable for the bridge.
  ipcMain.handle('lzs:media-file', async () => {
    const { dialog } = require('electron');
    const r = await dialog.showOpenDialog(mainWindow, {
      title: text('mediaFile'),
      properties: ['openFile'],
      filters: [{ name: text('mediaFilter'), extensions: ['mov', 'mp4', 'm4v', 'mxf', 'mkv', 'avi', 'webm', 'ts', 'm2ts', 'mts', 'y4m', 'yuv', 'braw', 'r3d', 'wav', 'bwf', 'w64', 'rf64', 'tif', 'tiff', 'dpx', 'exr', 'png', 'jpg', 'jpeg', 'webp', 'bmp'] }],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    try { return addMediaFile(r.filePaths[0]); } catch { return null; }
  });
  // one more recording folder (native dialog); the bridge only ever writes into released folders
  ipcMain.handle('lzs:record-folder', async () => {
    const { dialog } = require('electron');
    const r = await dialog.showOpenDialog(mainWindow, { title: text('recordFolder'), properties: ['openDirectory', 'createDirectory'] });
    return r.canceled || !r.filePaths[0] ? null : addRecordDir(r.filePaths[0]);
  });
  // folder of a Bitfocus Companion module the user installed himself (#274); the path goes to
  // /api/companion/load, which checks companion/manifest.json before anything runs
  ipcMain.handle('lzs:companion-folder', async () => {
    const { dialog } = require('electron');
    const r = await dialog.showOpenDialog(mainWindow, { title: text('companionFolder'), properties: ['openDirectory'] });
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
  });
  ipcMain.handle('lzs:capture-sources', async () => {
    const list = await desktopCapturer.getSources({ types: ['window', 'screen'], thumbnailSize: { width: 320, height: 180 }, fetchWindowIcons: false });
    return list.map((s) => ({ id: s.id, name: s.name, thumb: s.thumbnail.toDataURL() }));
  });
  // Web Bluetooth light meters (#11): without this handler Electron cancels every
  // requestDevice(). Chromium fires the event again whenever the scan finds more devices; the
  // list goes to the page (lzs:bt-devices), where the user picks one (lzs:bt-select). A
  // remembered device can be picked in advance (lzs:bt-prefer): it is taken as soon as the scan
  // sees it. The scan is cancelled after 60 s. No meter uses it at present.
  // Chromium cancels requestDevice() at once when the window is not focused.
  let bt = null;
  let btPrefer = null;
  const btSend = (m) => { if (!mainWindow.isDestroyed()) mainWindow.webContents.send('lzs:bt-devices', m); };
  const btFinish = (id) => {
    if (!bt) return false;
    const b = bt; bt = null; clearTimeout(b.timer);
    btSend({ devices: [], scanning: false, done: true });
    b.callback(id || '');
    return true;
  };
  ipcMain.handle('lzs:bt-select', (_e, id) => btFinish(String(id || '')));
  ipcMain.handle('lzs:bt-prefer', (_e, id) => { btPrefer = id ? String(id) : null; });
  mainWindow.webContents.on('select-bluetooth-device', (event, devices, callback) => {
    event.preventDefault();
    if (!bt) bt = { callback, found: new Map(), timer: setTimeout(() => { btPrefer = null; btFinish(''); }, 60000) };
    bt.callback = callback;
    for (const d of devices) bt.found.set(d.deviceId, d.deviceName || '');
    if (btPrefer && bt.found.has(btPrefer)) { const id = btPrefer; btPrefer = null; btFinish(id); return; }
    btSend({ devices: [...bt.found].map(([id, name]) => ({ id, name })), scanning: true });
  });
  // floating scope overlay above other programs (#302): output windows opened with float=1
  const floating = setupFloatOverlay({ app, screen, globalShortcut, ipcMain });
  const isSimulator = (url) => localPage(url) && new URL(url).pathname === '/simulator.html';
  // the simulator window can outlive the main one
  const mainOpen = () => !!mainWindow && !mainWindow.isDestroyed();
  const hereDisplay = () => (mainOpen() ? screen.getDisplayMatching(mainWindow.getBounds()) : screen.getPrimaryDisplay());
  const openWindow = ({ url }) => {
    const fl = localPage(url) ? floating.options(url, { backgroundColor: '#000000', autoHideMenuBar: true, title: text('output'), webPreferences: { contextIsolation: true, sandbox: true } }) : null;
    if (fl) return { action: 'allow', overrideBrowserWindowOptions: fl };
    if (isSimulator(url)) {
      // Shading simulator (src/simulator): a window of the app, so that it runs here and not in
      // the system browser. The laptop in its control room loads ./index.html, this very app.
      const b = hereDisplay().workArea;
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: Math.min(1440, b.width - 80), height: Math.min(900, b.height - 80),
          minWidth: 760, minHeight: 520,
          backgroundColor: '#1a1a1a', autoHideMenuBar: true, title: text('simulator'), fullscreenable: true,
          webPreferences: { contextIsolation: true, sandbox: true },
        },
      };
    }
    if (localPage(url) && url.includes('view=')) {
      // Scope/picture output on a chosen screen, fullscreen if asked.
      const q = new URL(url).searchParams;
      const d = screen.getAllDisplays().find((x) => String(x.id) === q.get('display'));
      const b = (d ?? hereDisplay()).bounds;
      const fs = q.get('fs') === '1' && !!d;
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          x: b.x + (fs ? 0 : 60), y: b.y + (fs ? 0 : 60), width: fs ? b.width : 1280, height: fs ? b.height : 720,
          fullscreen: fs, frame: !fs, backgroundColor: '#000000', autoHideMenuBar: true, title: text('output'),
          // opened for an iPad (#355): the picture is for over there, nothing pops up on this screen
          show: q.get('hidden') !== '1',
          // NDI and stream outputs have to keep delivering frames while something else covers them.
          webPreferences: { contextIsolation: true, sandbox: true, backgroundThrottling: !(q.has('ndi') || q.has('stream')) },
        },
      };
    }
    if (localPage(url) && url.includes('out=')) {
      // Pattern output: open on another display if there is one, e.g. the projector.
      const here = hereDisplay();
      const other = screen.getAllDisplays().find((d) => d.id !== here.id);
      const b = (other ?? here).workArea;
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          x: b.x + 40, y: b.y + 40, width: Math.min(1280, b.width - 80), height: Math.min(720, b.height - 80),
          backgroundColor: '#000000', autoHideMenuBar: true, title: text('output'), fullscreenable: true,
          webPreferences: { contextIsolation: true, sandbox: true },
        },
      };
    }
    if (/^(https?:\/\/|mailto:)/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  };
  mainWindow.webContents.setWindowOpenHandler(openWindow);
  mainWindow.webContents.on('did-create-window', (win, details) => {
    if (!localPage(details.url)) return;
    floating.attach(win, details.url);
    running.add(win);
    if (!isSimulator(details.url)) return;
    // the laptop in the simulator is the whole app, links included: same rules as the main window
    win.webContents.setWindowOpenHandler(openWindow);
    win.webContents.on('will-navigate', (e, url) => {
      if (isSimulator(url)) return; // the language switch reloads the page
      if (!localPage(url)) { e.preventDefault(); shell.openExternal(url); } else if (mainOpen()) { e.preventDefault(); mainWindow.show(); mainWindow.focus(); }
    });
  });
  mainWindow.webContents.on('will-navigate', (e, url) => { if (!localPage(url)) { e.preventDefault(); shell.openExternal(url); } });
  try {
    await loadLocalUI(mainWindow, origin, {
      resolveProxy: (url) => ses.resolveProxy(url),
      onRetry: (code, attempt) => console.warn(`local UI startup retry ${attempt}: ${code}`),
    });
  } catch (error) {
    if (mainWindow.isDestroyed() || error.code === 'LZS_WINDOW_CLOSED') return;
    throw new Error(text('startLocalFailed', error.code ?? 'UNKNOWN', error.bridge ?? 'unverified', error.proxy ?? 'unknown'));
  }
  // Linux AppImage only: update in the background from the GitHub release (latest-linux.yml)
  setupUpdater(mainWindow, origin);
}

app.on('second-instance', () => { if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); } });
// About box: the NDI SDK licence asks for the trademark notice here (docs/research/geraete-eingaenge.md)
app.setAboutPanelOptions({ applicationName: 'LZ Scopes', copyright: `© ${new Date().getFullYear()} Lars Zumpe`, credits: 'NDI® is a registered trademark of Vizrt NDI AB. https://ndi.video/' });

app.whenReady().then(() => { if (HIDDEN && process.platform === 'darwin') app.setActivationPolicy('accessory'); return createWindow(); }).catch((e) => {
  const { dialog } = require('electron');
  dialog.showErrorBox('LZ Scopes', `${text('startFailed')}\n${e && e.stack ? e.stack : e}`);
  app.quit();
});
app.on('window-all-closed', () => app.quit());
