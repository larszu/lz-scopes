// Chromium lets a window that nobody sees rest: covered, minimised or hidden it gets no animation
// frames and its timers fire once a second or less. When its picture is watched elsewhere – on an
// iPad, on the lighting desk – that means a still picture that looks live. So: as long as there is
// a reason, no window of the app rests. (Switching over has to happen while the window is still
// visible; for one that already rests, only the timers come back.)

/** @param {import('electron').BrowserWindow} mainWindow */
function keepRunning(mainWindow) {
  const reasons = new Set(), windows = new Set([mainWindow]);
  const apply = (w) => { if (!w.isDestroyed()) w.webContents.setBackgroundThrottling(!reasons.size); };
  return {
    /** A reason comes or goes, e.g. 'share' or 'lamps'; the windows rest again when the last one is gone. */
    set(reason, on) {
      if (on) reasons.add(reason); else reasons.delete(reason);
      for (const w of windows) apply(w);
    },
    /** One more window that shows the pictures of the main window. */
    add(win) {
      windows.add(win);
      win.once('closed', () => windows.delete(win));
      if (reasons.size) apply(win);
    },
  };
}
module.exports = { keepRunning };
