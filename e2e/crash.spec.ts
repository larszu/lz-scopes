import { expect, test } from '@playwright/test';
import { type App, launchApp, until } from './app';

// Renderer crash (electron/crash.cjs): instead of an empty window the app asks whether to reload
// or quit. The native dialog is replaced by a stub in the main process that answers "Reload".

let a: App;
test.beforeAll(async () => { a = await launchApp(); });
test.afterAll(async () => { await a?.close(); });

test('Renderer-Absturz: Dialog mit Grund, Neu laden stellt das Fenster wieder her', async () => {
  await expect(a.page.locator('#settings-btn')).toBeVisible();
  await a.app.evaluate(({ dialog }) => {
    const g = globalThis as typeof globalThis & { crashAsked?: unknown[] };
    g.crashAsked = [];
    dialog.showMessageBox = (async (...args: unknown[]) => { g.crashAsked!.push(args[1] ?? args[0]); return { response: 0, checkboxChecked: false }; }) as typeof dialog.showMessageBox;
  });
  await a.app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].webContents.forcefullyCrashRenderer(); });
  const asked = await until(() => a.app.evaluate(() => {
    const l = (globalThis as typeof globalThis & { crashAsked?: { message: string; detail: string; buttons: string[] }[] }).crashAsked ?? [];
    return l.length ? l : false;
  }), 30_000, 'Absturz-Dialog');
  expect(asked).toHaveLength(1);
  expect(asked[0].detail).toMatch(/crashed|killed|abnormal/);
  expect(asked[0].buttons).toHaveLength(2);
  // Playwright's page object ends with the crashed renderer; ask the reloaded page through the main process
  await until(() => a.app.evaluate(async ({ BrowserWindow }) => {
    const wc = BrowserWindow.getAllWindows()[0].webContents;
    if (wc.isCrashed() || wc.isLoading()) return false;
    return wc.executeJavaScript("!!document.querySelector('#settings-btn')");
  }), 60_000, 'Fenster neu geladen');
});
