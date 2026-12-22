// Minimal bridge to the main process: list this computer's screens for the output windows.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('lzsDesktop', {
  /** app.getLocale() (#94): the UI language when the user has not chosen one. */
  locale: (() => { try { return String(ipcRenderer.sendSync('lzs:locale') || ''); } catch { return ''; } })(),
  shadingMcp: {
    share: (on) => ipcRenderer.invoke('lzs:ai-share', on),
    listen: (handler) => {
      ipcRenderer.on('lzs:ai', async (_event, id, command) => {
        let reply;
        try { reply = await handler(command); }
        catch (err) { reply = { error: err.message || 'Shading failed' }; }
        ipcRenderer.send('lzs:ai-result', id, reply);
      });
    },
  },
  displays: () => ipcRenderer.invoke('lzs:displays'),
  /** true: pictures and timers go on at full speed while another window covers this one (lamp colour match). */
  keepRunning: (on) => ipcRenderer.send('lzs:keep-running', on),
  /** Built-in camera bridge (electron/cameraBridge.cjs): status, and start when Touch Shading needs it. */
  cameraBridge: {
    status: () => ipcRenderer.invoke('lzs:camera-bridge-status'),
    start: () => ipcRenderer.invoke('lzs:camera-bridge-start'),
  },
  /** VISCA over IP (UDP, electron/viscaIp.cjs) for the colour match; → { ok, reply } | { ok: false, error, code }. */
  visca: { send: (host, port, bytes) => ipcRenderer.invoke('lzs:visca-send', host, port, bytes) },
  /** Feedback report: OS, CPU, RAM, GPU, screens (no host or user name). */
  checkUpdates: () => ipcRenderer.invoke('lzs:updates'),
  sysinfo: () => ipcRenderer.invoke('lzs:sysinfo'),
  /** Windows and screens for capture (Resolve, Lightroom, Capture One …) with thumbnails. */
  captureSources: () => ipcRenderer.invoke('lzs:capture-sources'),
  /** System display profile and DDC/CI (#17); every call returns { ok, value | error }. */
  displayProfile: {
    support: () => ipcRenderer.invoke('lzs:profile-support'),
    list: () => ipcRenderer.invoke('lzs:profile-list'),
    set: (id, profile) => ipcRenderer.invoke('lzs:profile-set', id, profile),
    restore: (id) => ipcRenderer.invoke('lzs:profile-restore', id),
    ddc: (id, code, value) => ipcRenderer.invoke('lzs:ddc-set', id, code, value),
  },
  /** Web Bluetooth device list (Opple Light Master, #11): scan results, pick one, pre-select a remembered id. */
  bluetooth: {
    onDevices: (cb) => { const f = (_e, m) => cb(m); ipcRenderer.on('lzs:bt-devices', f); return () => ipcRenderer.removeListener('lzs:bt-devices', f); },
    select: (id) => ipcRenderer.invoke('lzs:bt-select', id),
    prefer: (id) => ipcRenderer.invoke('lzs:bt-prefer', id),
  },
  /** Release a folder to the bridge's watch-folder input (native dialog); → { name, url } or null. */
  watchFolder: () => ipcRenderer.invoke('lzs:watch-folder'),
  /** Release a file to the bridge's file input (native dialog); → { name, url, file } or null. */
  mediaFile: () => ipcRenderer.invoke('lzs:media-file'),
  /** Release one more recording folder (native dialog); → { name } or null. */
  recordFolder: () => ipcRenderer.invoke('lzs:record-folder'),
  /** Folder of a Companion module (native dialog, #274); → path or null. */
  companionFolder: () => ipcRenderer.invoke('lzs:companion-folder'),
  /** Test videos (#52): status, download (checked SHA-256), cancel, delete; progress events. */
  testVideos: {
    status: (list) => ipcRenderer.invoke('lzs:tv-status', list),
    download: (entry) => ipcRenderer.invoke('lzs:tv-download', entry),
    cancel: (id) => ipcRenderer.invoke('lzs:tv-cancel', id),
    remove: (entry) => ipcRenderer.invoke('lzs:tv-delete', entry),
    folder: () => ipcRenderer.invoke('lzs:tv-folder'),
    onProgress: (cb) => { const f = (_e, m) => cb(m); ipcRenderer.on('lzs:tv-progress', f); return () => ipcRenderer.removeListener('lzs:tv-progress', f); },
  },
  /** Native application menu (#53): set the model, receive the chosen command ids. */
  menu: {
    set: (model, lang) => ipcRenderer.send('lzs:menu-set', model, lang),
    onCommand: (cb) => { const f = (_e, id) => cb(String(id)); ipcRenderer.on('lzs:menu', f); return () => ipcRenderer.removeListener('lzs:menu', f); },
  },
});
