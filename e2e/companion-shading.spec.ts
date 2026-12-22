import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { type App, ROOT, launchApp, menuClick, singlePanel, until } from './app';

// Live shading over a Bitfocus Companion module (#274) and the auto setup step of the shading
// assistant (#211). The module is the self-written mini camera of the unit tests
// (test/fixtures/companion-mini, real @companion-module/base 1.x); it runs as a child process of
// the LZ Scopes server inside the desktop app (ELECTRON_RUN_AS_NODE).

const MINI = join(ROOT, 'test', 'fixtures', 'companion-mini');

let a: App;
test.beforeAll(async () => { a = await launchApp(); });
test.afterAll(async () => { await a?.close(); });

interface Conn { id: string; state: string; variables: { id: string; value: unknown }[] }
const connections = async (): Promise<Conn[]> => ((await (await fetch(`${a.base}/api/companion`)).json()) as { connections: Conn[] }).connections;
const variable = async (id: string) => (await connections())[0]?.variables.find((v) => v.id === id)?.value;

test('Companion-Modul laden, Shading-Parameter zuordnen, Rückmeldung in der Leiste, Auto White aus dem Assistenten', async () => {
  const { page } = a;
  await menuClick(a, 'shading');
  if (!(await page.locator('.shading-bar').isVisible())) await menuClick(a, 'shading');
  await page.locator('.shading-more summary').click();
  await page.selectOption('[data-shading-bridge]', 'companion');
  const setup = page.locator('[data-shading-setup]');
  await expect(setup).toBeVisible();
  await setup.locator('[data-shading-cameras]').click();

  const dlg = page.locator('dialog#companion');
  await expect(dlg).toBeVisible();
  await dlg.locator('[data-cm-path]').fill(MINI);
  await dlg.locator('[data-cm-load]').click();
  const row = dlg.locator('[data-cm-row]').first();
  await expect(row).toContainText('Mini Cam', { timeout: 20_000 });
  await expect(row.locator('.dot[data-status="live"]')).toBeVisible({ timeout: 20_000 });
  // the module wants an address: bad_config until it has one
  await expect(row).toContainText('bad_config');
  await dlg.locator('[data-cm-config="host"]').fill('192.0.2.10');
  await dlg.locator('[data-cm-apply]').click();
  await expect(row).toContainText(/läuft · ok/, { timeout: 15_000 });

  // Gain R/B on the module's "Set Gain R/B", read back from its variables; AWB on "Auto White Balance"
  await dlg.locator('[data-cm-map="whiteR-action"]').selectOption('setGain');
  await dlg.locator('[data-cm-map="whiteB-action"]').selectOption('setGain');
  await dlg.locator('[data-cm-map="whiteB-option"]').selectOption('b');
  await dlg.locator('[data-cm-map="whiteR-variable"]').selectOption('gainR');
  await dlg.locator('[data-cm-map="whiteB-variable"]').selectOption('gainB');
  await dlg.locator('[data-cm-map="autoWhite-action"]').selectOption('autoWhite');
  await dlg.locator('[data-cm-save-map]').click();
  await page.screenshot({ path: test.info().outputPath('companion-dialog.png') });
  await expect(dlg.locator('[data-cm-neutral]')).toBeEnabled({ timeout: 10_000 });

  // starting point: both gains to neutral – goes through the module (the variables follow)
  await expect.poll(variable.bind(null, 'gainR'), { timeout: 5000 }).toBe(128);
  await fetch(`${a.base}/api/companion/action`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: (await connections())[0].id, actionId: 'setGain', options: { r: 150, b: 100 } }) });
  await dlg.locator('[data-cm-neutral]').click();
  await expect.poll(variable.bind(null, 'gainR'), { timeout: 5000 }).toBe(128);
  expect(await variable('gainB')).toBe(128);

  await dlg.locator('[data-cm-target]').click();
  await expect(dlg).toHaveCount(0);
  await expect(page.locator('[data-shading-target] option:checked')).toContainText('Mini Cam');
  // a change at the camera (here: straight through the API) shows up in the bar via the variable
  await fetch(`${a.base}/api/companion/action`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: (await connections())[0].id, actionId: 'setGain', options: { r: 141, b: 128 } }) });
  await expect(page.locator('.shading-values [data-field="whiteR"]')).toContainText('141', { timeout: 10_000 });
  await expect(page.locator('.shading-values [data-field="whiteG"]')).toHaveCount(0);

  // shading assistant, step 1: Auto White at the Touch Shading target → the module's action
  await singlePanel(a, 'shguide');
  await page.locator('.phead .pop-trigger:not(.help-trigger) >> visible=true').first().click();
  await page.locator('.phead .popover:popover-open [data-shguide-awb]').click();
  await until(async () => (await variable('awb')) === 1, 10_000, 'AWB im Modul angekommen');
  // the module's AWB resets both gains – the bar follows
  await expect(page.locator('.shading-values [data-field="whiteR"]')).toContainText('128', { timeout: 10_000 });
  // the panel remembers when it was sent (shown in the assistant's text)
  const sent = await page.evaluate(() => (JSON.parse(localStorage.getItem('lz-scopes.v1') ?? '{}') as { panels: { shguide?: { auto?: { awb?: number } } }[] }).panels[0].shguide?.auto?.awb);
  expect(sent).toBeGreaterThan(0);
});
