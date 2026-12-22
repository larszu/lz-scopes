import { expect, test } from '@playwright/test';
import { type App, expectOk, launchApp, menuClick, until, addMenu } from './app';

// Workspaces and events, second round (#238, #239, #232): source groups of panels, a second
// window on the control API, sound and light blocks as widgets, source names in a share link, and
// the settings of the event log (permanent monitor, traps, automatic capture).

let a: App;
test.beforeAll(async () => { a = await launchApp(); });
test.afterAll(async () => { await a?.close(); });

const settings = async () => (await (await fetch(`${a.base}/api/events/settings`)).json()) as { settings: { ptpMonitor: boolean; autoCapture: { enabled: boolean; triggers: string[] }; snmp: { enabled: boolean; target: string } }; status: { ptpRunning: boolean } };

test('Quellengruppe: Panels einer Gruppe teilen die Quelle', async () => {
  const { page } = a;
  expectOk(await a.control({ cmd: 'layout.preset', preset: '2×2' }));
  await addMenu(page, 'Testbild');
  await until(async () => (await a.state()).sources.length >= 2, 30_000, 'zweite Quelle');
  const [s1, s2] = (await a.state()).sources;
  expectOk(await a.control({ cmd: 'source.select', source: 1 }));
  // panels 1 and 2 form group A; the third joins by a click on its group button and takes the source of the group
  expectOk(await a.control({ cmd: 'panel.group', panel: 1, group: 'A' }));
  expectOk(await a.control({ cmd: 'panel.group', panel: 2, group: 'A' }));
  const srcOf = async (n: number) => (await a.state()).panels.find((p) => p.panel === n)?.source;
  // switching the source in a member of the group moves the whole group, and only it
  expectOk(await a.control({ cmd: 'source.select', source: 2, panel: 1 }));
  await until(async () => (await srcOf(2)) === s2.name, 15_000, 'Panel 2 folgt der Gruppe');
  expect(await srcOf(3)).toBe(s1.name);
  // the head of a panel without a group: one click puts it into group A, with the source of the group
  await page.locator('button.srcgroup[data-group=""]').first().click();
  await expect(page.locator('button.srcgroup[data-group="A"]')).toHaveCount(3);
  const st = await a.state() as unknown as { panels: { panel: number; source: string; group?: string }[] };
  const members = st.panels.filter((p) => p.group === 'A');
  expect(members.length).toBe(3);
  expect(members.every((p) => p.source === s2.name)).toBe(true);
  // out of the group again: the others keep theirs
  for (const m of members.filter((p) => p.panel > 2)) expectOk(await a.control({ cmd: 'panel.group', panel: m.panel, group: 'none' }));
  await expect(page.locator('button.srcgroup[data-group="A"]')).toHaveCount(2);
  expect((await a.state() as unknown as { panels: { group?: string }[] }).panels.filter((p) => p.group === 'A').length).toBe(2);
});

test('zweites Fenster an der Control-API: window wählt das Ziel', async ({ browser }) => {
  // a second app window in plain Chromium renders in software: slow on a busy machine
  test.setTimeout(420_000);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE' });
  try {
    // Keep the second software renderer responsive while testing routing and link import.
    await ctx.addInitScript(() => localStorage.setItem('lz-scopes.v1', JSON.stringify({ maxSamples: 250_000, panels: [] })));
    const other = await ctx.newPage();
    await other.goto(`${a.base}/?window=studio2`);
    const info = await until(async () => {
      const r = await (await fetch(`${a.base}/api/control?window=studio2`)).json() as { ok: boolean; state?: { panels: unknown[] } };
      return r.ok && r.state ? r : null;
    }, 240_000, 'Fenster studio2 meldet sich');
    expect(info.state!.panels.length).toBeGreaterThan(0);
    const mainBefore = (await a.state()).panels.length;
    // the command goes to the named window; the main window stays as it was
    const r = await a.control({ cmd: 'layout.preset', preset: 1, window: 'studio2' });
    expectOk(r);
    await until(async () => ((await (await fetch(`${a.base}/api/control?window=studio2`)).json()) as { state: { panels: unknown[] } }).state.panels.length === 1, 120_000, 'studio2 hat ein Panel');
    expect((await a.state()).panels.length).toBe(mainBefore);
    const list = (await (await fetch(`${a.base}/api/control`)).json()) as { windows: string[]; connected: boolean };
    expect(list.windows).toContain('studio2');
    expect(list.connected).toBe(true);
    const gone = await fetch(`${a.base}/api/control`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cmd: 'freeze', window: 'nowhere' }) });
    expect(gone.status).toBe(404);
  } finally { await ctx.close(); }
});

test('Widget mit Ton- und Licht-Blöcken', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 }, locale: 'de-DE' });
  try {
    const w = await ctx.newPage();
    // the bridge's own test source has a 1 kHz tone: the level meter and the loudness block measure it
    await w.goto(`${a.base}/?widget=audio-meter,audio-loudness,light-cie,light-trend&src=test:bars`);
    await until(() => w.evaluate(() => (window as unknown as { lzsWidget?: { status: () => string } }).lzsWidget?.status() === 'live'), 60_000, 'Widget-Quelle läuft');
    await expect(w.locator('.lzs-panel')).toHaveCount(4);
    // every block draws something (the light blocks say that no meter is connected)
    await until(() => w.evaluate(() => [...document.querySelectorAll<HTMLCanvasElement>('.lzs-body canvas')].every((c) => {
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      for (let i = 3; i < d.length; i += 4) if (d[i]) return true;
      return false;
    })), 30_000, 'Widget zeichnet alle vier Blöcke');
  } finally { await ctx.close(); }
});

test('Link nennt Quellen mit Namen, nie mit Adresse', async ({ browser }) => {
  test.setTimeout(420_000);
  const { page } = a;
  expectOk(await a.control({ cmd: 'layout.preset', preset: '2×2' }));
  expectOk(await a.control({ cmd: 'pattern.select', pattern: 'gray50' }));
  await menuClick(a, 'layouts');
  await page.locator('#laybody input[placeholder^="Name"]').fill('Namen');
  await page.locator('#laybody button', { hasText: 'Speichern' }).click();
  await page.keyboard.press('Escape');
  await page.locator('#ws-tabs .ws-share').click();
  const url = await page.locator('dialog.link-dlg textarea').first().inputValue();
  await page.keyboard.press('Escape');
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE' });
  try {
    // Keep the second software renderer responsive while testing routing and link import.
    await ctx.addInitScript(() => localStorage.setItem('lz-scopes.v1', JSON.stringify({ maxSamples: 250_000, panels: [] })));
    const other = await ctx.newPage();
    await other.goto(url);
    await expect(other.locator('#ws-tabs [role=tab][aria-selected=true]')).toHaveText('Namen', { timeout: 200_000 });
    // the pattern of the sender is a source of the receiver now, and its panels show it
    const got = await until(async () => other.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('lz-scopes.v1') ?? '{}') as { sources?: { kind: string; pattern?: { id: string } }[]; panels?: { sourceId: string }[] };
      return s.sources?.some((x) => x.kind === 'pattern' && x.pattern?.id === 'gray50') ? s : null;
    }), 200_000, 'Quelle aus dem Link');
    expect(got.sources!.length).toBeGreaterThan(0);
  } finally { await ctx.close(); }
});

test('Ereignisprotokoll: Einstellungen für Überwachung, Traps und Sicherung', async () => {
  const { page } = a;
  expect((await settings()).settings).toMatchObject({ ptpMonitor: false, snmp: { enabled: false }, autoCapture: { enabled: false } }); // LZS_PTP_MONITOR=0 in e2e
  await menuClick(a, 'eventlog');
  const dlg = page.locator('dialog.ops[open]');
  await dlg.locator('details.ops-settings-wrap > summary').click();
  await dlg.locator('[data-ops=autoOn]').check();
  await until(async () => (await settings()).settings.autoCapture.enabled, 15_000, 'automatische Sicherung an');
  await dlg.locator('[data-ops=trig-gm]').uncheck();
  await until(async () => !(await settings()).settings.autoCapture.triggers.includes('gm'), 15_000, 'Grandmaster-Wechsel abgewählt');
  await dlg.locator('[data-ops=snmpTarget]').fill('192.0.2.10:162');
  await dlg.locator('[data-ops=snmpTarget]').blur();
  await dlg.locator('[data-ops=snmpOn]').check();
  await until(async () => { const s = (await settings()).settings.snmp; return s.enabled && s.target === '192.0.2.10:162'; }, 15_000, 'Trap-Ziel gesetzt');
  // a refused value says so and changes nothing
  await dlg.locator('[data-ops=rtpWatch]').fill('kein ziel');
  await dlg.locator('[data-ops=rtpWatch]').blur();
  await expect(dlg.locator('.ops-settings .hint').last()).toContainText('Abgelehnt', { timeout: 15_000 });
  // the permanent PTP monitor
  await dlg.locator('[data-ops=ptpMonitor]').check();
  await until(async () => (await settings()).status.ptpRunning, 15_000, 'PTP-Beobachtung läuft ohne Uhr-Panel');
  await dlg.locator('[data-ops=ptpMonitor]').uncheck();
  await until(async () => !(await settings()).status.ptpRunning, 15_000, 'PTP-Beobachtung beendet');
  await dlg.locator('[data-ops=snmpOn]').uncheck();
  await page.keyboard.press('Escape');
});
