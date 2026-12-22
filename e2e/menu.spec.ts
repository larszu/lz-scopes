import { expect, test } from '@playwright/test';
import { type App, launchApp, menuClick, until } from './app';

// Application menu (#53): the desktop app shows the native menu built from the page's model;
// the in-page menu bar is hidden there. Menu items run their commands, checkmarks follow the
// state, and the global settings live in one settings window.

let a: App;
test.beforeAll(async () => { a = await launchApp(); });
test.afterAll(async () => { await a?.close(); });

const menuLabels = () => a.app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.items.map((i) => i.label) ?? []);
const checked = (id: string) => a.app.evaluate(({ Menu }, id) => Menu.getApplicationMenu()?.getMenuItemById(id)?.checked ?? null, id);

test('Native Menüleiste in der Standard-Reihenfolge', async () => {
  const labels = await until(async () => { const l = await menuLabels(); return l.includes('Hilfe') ? l : false; }, 30_000, 'Menü gesetzt');
  const ours = labels.filter((l) => ['Datei', 'Bearbeiten', 'Ansicht', 'Quellen', 'Scopes', 'Ausgabe', 'Fenster', 'Hilfe'].includes(l));
  expect(ours).toEqual(['Datei', 'Bearbeiten', 'Ansicht', 'Quellen', 'Scopes', 'Ausgabe', 'Fenster', 'Hilfe']);
  if (process.platform === 'darwin') expect(labels[0]).not.toBe('Datei'); // app menu first
  await expect(a.page.locator('#menubar')).toBeHidden();
  // header: no stray tool buttons any more, settings reachable
  await expect(a.page.locator('#settings-btn')).toBeVisible();
  await expect(a.page.locator('header #led, header #snap, header #laymenu, header #outmenu')).toHaveCount(0);
});

test('Einstellungen-Fenster mit allen Rubriken', async () => {
  await menuClick(a, 'settings');
  const dlg = a.page.locator('dialog#settings');
  await expect(dlg).toBeVisible();
  const tabs = await dlg.locator('[role=tab]').allTextContents();
  for (const t of ['Oberfläche', 'Display', 'Scopes', 'Messpunkt / CST', 'Latenz', 'Uhr / Timecode', 'Bridge / ffmpeg', 'Audio', 'Tastatur', 'Über / Lizenzen']) expect(tabs).toContain(t);
  const find = dlg.locator('.set-find');
  await find.fill('Aufnah');
  await expect(dlg.locator('[role=tab]')).toHaveCount(1);
  await expect(dlg.locator('.set-body')).toHaveAttribute('data-page', 'record');
  await find.fill('zzzzzzz');
  await expect(dlg.locator('.set-body [role=status]')).toBeVisible();
  await find.press('Escape');
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('[role=tab]')).toHaveCount(tabs.length);
  await dlg.locator('[role=tab]', { hasText: 'Tastatur' }).click();
  await expect(dlg.locator('table.keys')).toContainText('Layout-Vorlage');
  // Escape closes; keys typed inside do not reach the global shortcuts
  await a.page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
  // Help → Tastenkürzel opens the same window on that page
  await menuClick(a, 'settings:keys');
  await expect(dlg.locator('.set-body')).toHaveAttribute('data-page', 'keys');
  await a.page.keyboard.press('Escape');
});

test('Menübefehle und Häkchen folgen dem Zustand', async () => {
  const { page } = a;
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'neutral');
  expect(await checked('theme:lzm')).toBeNull();
  expect(await checked('theme:original')).toBeNull();

  expect(await checked('sidebar')).toBe(true);
  await menuClick(a, 'sidebar');
  await expect(page.locator('#side')).toBeHidden();
  await until(async () => (await checked('sidebar')) === false, 10_000, 'Häkchen Seitenleiste');
  // (header button; a key press depends on window focus after the native menu, flaky on CI)
  await page.locator('#toggle-side').click();
  await expect(page.locator('#side')).toBeVisible();

  await menuClick(a, 'freeze');
  await expect(page.locator('#freeze')).toHaveClass(/on/);
  await until(async () => (await checked('freeze')) === true, 10_000, 'Häkchen Einfrieren');
  await menuClick(a, 'freeze');

  const before = (await a.state()).panels.length;
  await menuClick(a, 'scope:hist');
  await until(async () => (await a.state()).panels.length === before + 1, 10_000, 'Panel über das Scopes-Menü');

  await menuClick(a, 'output');
  await expect(page.locator('dialog#outmenu')).toBeVisible();
  await expect(page.locator('#outbody')).toContainText('Ausgabe öffnen');
  await page.keyboard.press('Escape');
});

test('Feedback senden: Bericht zeigt genau die gewählten Daten', async () => {
  await menuClick(a, 'feedback');
  const dlg = a.page.locator('dialog#feedback');
  await expect(dlg).toBeVisible();
  const report = dlg.locator('.feedback-report');
  // desktop: OS, CPU and screens from the main process
  await expect(report).toContainText('## System', { timeout: 30_000 });
  await expect(report).toContainText(/OS: \S+/);
  await expect(report).toContainText(/Screen 1: \d+×\d+/);
  await dlg.locator('textarea').fill('Test 1 2 3');
  await expect(report).toContainText(/^Test 1 2 3/);
  await a.page.screenshot({ path: test.info().outputPath('feedback.png') });
  await dlg.getByRole('checkbox', { name: 'System' }).uncheck();
  await expect(report).not.toContainText('## System');
  await expect(report).toContainText('## Leistung');
  await dlg.locator('.modal-head button.icon').click();
  await expect(dlg).toHaveCount(0);
});

test('Scope-Hilfe: „?“ im Panelkopf öffnet die Karte, Menü schaltet sie aus und an', async () => {
  const q = a.page.locator('.phead button[title^="Was ist"]');
  await expect(q.first()).toBeVisible();
  await q.first().click();
  const card = a.page.locator('.popover.scopehelp:popover-open');
  await expect(card).toContainText('Ausprobieren');
  // short card (#256): the task folds out
  await card.locator('details.help-try > summary').click();
  await card.getByRole('checkbox', { name: 'Ausprobiert' }).check();
  await expect(card).toContainText(/1 von \d+ Aufgaben ausprobiert/);
  await a.page.keyboard.press('Escape');
  await menuClick(a, 'help:toggle');
  await expect(q).toHaveCount(0);
  await expect.poll(() => checked('help:toggle')).toBe(false);
  await menuClick(a, 'help:toggle');
  await expect(q.first()).toBeVisible();
});

test('Hilfe → Üben: Shading-Simulator öffnet ein Fenster der App', async () => {
  // the page asks for ./simulator.html with window.open; without the branch in electron/main.cjs
  // the main process would hand the address to the system browser and no window would appear
  const opening = a.app.waitForEvent('window');
  await menuClick(a, 'simulator');
  const sim = await opening;
  expect(new URL(sim.url()).pathname).toBe('/simulator.html');
  await expect(sim.locator('h1')).toHaveText('Shading-Simulator', { timeout: 60_000 });
  // the mouse for looking around: a step gets the player up and catches the pointer, which the main
  // process has to allow. Without WebGL there is no room and so nothing to catch.
  const go = sim.locator('[data-act="go"]');
  if (await go.isVisible()) {
    await expect(sim.locator('.roomload')).toBeHidden({ timeout: 60_000 });
    await go.click();
    await sim.keyboard.press('w');
    await expect.poll(() => sim.evaluate(() => document.pointerLockElement?.className), { timeout: 30_000 }).toBe('world');
    await sim.keyboard.press('f');
  }
  // links in that window follow the rules of the main one: outside pages go to the system browser and
  // the way back to the app does not load a second app over the simulator
  await a.app.evaluate(({ shell }) => { const g = globalThis as unknown as { went: string[] }; g.went = []; shell.openExternal = async (u: string) => { g.went.push(u); }; });
  const windows = a.app.windows().length;
  await sim.evaluate(() => { window.open('https://example.com/a', '_blank'); });
  await expect.poll(() => a.app.evaluate(() => (globalThis as unknown as { went: string[] }).went)).toEqual(['https://example.com/a']);
  await sim.evaluate(() => { location.href = './index.html'; });
  await sim.waitForTimeout(500);
  expect(new URL(sim.url()).pathname).toBe('/simulator.html');
  expect(a.app.windows().length).toBe(windows);
  await sim.close();
});
