// Renderer crash (GPU driver, out of memory, killed process): Electron leaves the window empty
// (only its dark background). Instead the main window asks whether to reload the page or quit.
// A normal end (`clean-exit`) asks nothing. The main process itself keeps Electron's default:
// an uncaught exception shows Electron's error box and the app keeps running.
const electron = require('electron');
const { text } = require('./i18n.cjs');

/** Whether a `render-process-gone` event is a crash the user should hear about. */
function isCrash(details) {
  return !!details && details.reason !== 'clean-exit';
}

/**
 * Watches the renderer of `win`. `deps` (dialog, app) only for tests; Electron's otherwise.
 * Returns the listener, so tests can call it directly.
 */
function watchRenderer(win, deps = {}) {
  const dialog = deps.dialog ?? electron.dialog;
  const app = deps.app ?? electron.app;
  const onGone = async (_event, details) => {
    if (!isCrash(details) || win.isDestroyed()) return;
    console.error(`renderer gone: ${details.reason} (exit code ${details.exitCode})`);
    const { response } = await dialog.showMessageBox(win, {
      type: 'error',
      title: 'LZ Scopes',
      message: text('rendererGone'),
      detail: text('rendererGoneDetail', details.reason, details.exitCode),
      buttons: [text('reload'), text('quitApp')],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    if (win.isDestroyed()) return;
    if (response === 0) win.webContents.reload();
    else app.quit();
  };
  win.webContents.on('render-process-gone', onGone);
  return onGone;
}

module.exports = { isCrash, watchRenderer };
