import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { isCrash, watchRenderer } = require('../electron/crash.cjs');
const { TEXT } = require('../electron/i18n.cjs');

function fakeWindow() {
  const listeners: Record<string, (...a: unknown[]) => unknown> = {};
  return {
    destroyed: false,
    isDestroyed() { return this.destroyed; },
    webContents: { on: (ev: string, f: (...a: unknown[]) => unknown) => { listeners[ev] = f; }, reload: vi.fn() },
    listeners,
  };
}

describe('renderer crash (electron/crash.cjs)', () => {
  it('a clean exit is no crash, everything else is', () => {
    expect(isCrash({ reason: 'clean-exit', exitCode: 0 })).toBe(false);
    for (const reason of ['crashed', 'oom', 'killed', 'launch-failed', 'abnormal-exit', 'integrity-failure']) expect(isCrash({ reason, exitCode: 1 })).toBe(true);
  });

  it('registers on render-process-gone and reloads on the first button', async () => {
    const win = fakeWindow();
    const dialog = { showMessageBox: vi.fn().mockResolvedValue({ response: 0 }) };
    const app = { quit: vi.fn() };
    watchRenderer(win, { dialog, app });
    await win.listeners['render-process-gone']({}, { reason: 'crashed', exitCode: 11 });
    expect(dialog.showMessageBox).toHaveBeenCalledOnce();
    expect(dialog.showMessageBox.mock.calls[0][1].detail).toContain('crashed');
    expect(win.webContents.reload).toHaveBeenCalledOnce();
    expect(app.quit).not.toHaveBeenCalled();
  });

  it('quits on the second button, asks nothing on a clean exit', async () => {
    const win = fakeWindow();
    const dialog = { showMessageBox: vi.fn().mockResolvedValue({ response: 1 }) };
    const app = { quit: vi.fn() };
    const onGone = watchRenderer(win, { dialog, app });
    await onGone({}, { reason: 'clean-exit', exitCode: 0 });
    expect(dialog.showMessageBox).not.toHaveBeenCalled();
    await onGone({}, { reason: 'oom', exitCode: -1 });
    expect(app.quit).toHaveBeenCalledOnce();
    expect(win.webContents.reload).not.toHaveBeenCalled();
  });

  it('has its texts in English and German', () => {
    for (const l of ['en', 'de']) for (const k of ['rendererGone', 'rendererGoneDetail', 'reload', 'quitApp']) expect(TEXT[l][k], `${l}.${k}`).toBeTruthy();
  });
});
