import { expect, test } from '@playwright/test';
import { type App, lastCard, launchApp, until, addMenu } from './app';

// Source overview: one row per source in the sidebar (folded cards, groups, search from 8) and the
// compact source picker in the panel head (groups, search, recent entries, keyboard).

// the tests build on each other (sources, cameras): a retry starts again from the first one
test.describe.configure({ mode: 'serial' });
let a: App;
test.beforeAll(async () => { a = await launchApp(); });
test.afterAll(async () => { await a?.close(); });

test('Seitenleiste: eine Zeile je Quelle, Details erst per Aufklappen', async () => {
  const { page } = a;
  const card = page.locator('#source-list .src').first();
  await expect(card).toBeVisible();
  // the start source is restored folded
  await expect(card.locator('.src-body')).toBeHidden();
  await expect(card.locator('.src-head .name')).toHaveValue('Testbild');
  await card.locator('.src-toggle').click();
  await expect(card.locator('.src-body')).toBeVisible();
  await expect(card.locator('select.pattern')).toBeVisible();
  // a click on the row folds it again
  await card.locator('.src-head .idx').click();
  await expect(card.locator('.src-body')).toBeHidden();
  // ⋯ holds the rare actions
  await card.locator('.src-head .pop-trigger').click();
  await expect(page.locator('.src-menu:popover-open').getByRole('button', { name: 'Entfernen' })).toBeVisible();
  await page.keyboard.press('Escape');
});

test('Gruppen, neue Quelle klappt auf, Suche ab 8 Quellen', async () => {
  const { page } = a;
  await expect(page.locator('#source-search')).toBeHidden();
  await addMenu(page, 'RTSP / Netz');
  // a new source starts unfolded: its URL field is there
  await expect((await lastCard(page)).locator('input.url')).toBeVisible();
  await expect(page.locator('.src-group')).toHaveCount(2);
  for (let i = 0; i < 6; i++) await addMenu(page, 'RTSP / Netz');
  await until(async () => (await a.state()).sources.length === 8, 30_000, '8 Quellen');
  await expect(page.locator('#source-search')).toBeVisible();
  // group folds in and out
  const net = page.locator('.src-group[data-group="network"]');
  await expect(net.locator('.src')).toHaveCount(7);
  await net.locator('.src-ghead').click();
  await expect(net.locator('.src-gbody')).toBeHidden();
  await net.locator('.src-ghead').click();
  await expect(net.locator('.src-gbody')).toBeVisible();
  await expect(net.locator('.src')).toHaveCount(7);
  // search
  await page.locator('#source-search').fill('Testbild');
  await expect(page.locator('#source-list .src')).toHaveCount(1);
  await page.locator('#source-search').fill('gibtsnicht');
  await expect(page.locator('#source-list .src')).toHaveCount(0);
  await page.locator('#source-search').fill('');
  await expect(page.locator('#source-list .src')).toHaveCount(8);
});

test('Quellenwahl im Panelkopf: Gruppen, Suche, Tastatur, zuletzt benutzt oben', async () => {
  const { page } = a;
  const st = await a.state();
  const trigger = page.locator('.phead .picker-trigger').first();
  await trigger.click();
  const pop = page.locator('.picker-pop:popover-open');
  await expect(pop.locator('.pk-group', { hasText: 'Netz' })).toBeVisible();
  await expect(pop.locator('.pk-search')).toBeFocused();
  // search + Enter takes the first hit
  await pop.locator('.pk-search').fill('Stream 5');
  // the source itself first, then its "all panels" entry
  await expect(pop.locator('.pk-item').first()).toHaveAttribute('data-value', st.sources[4].id);
  await page.keyboard.press('Enter');
  await until(async () => (await a.state()).panels[0].source === st.sources[4].name, 10_000, 'Panel 1 auf Stream 5');
  // again: "Zuletzt benutzt" starts the list with it; arrow keys and Enter pick another one
  await trigger.click();
  await expect(pop.locator('.pk-group').first()).toHaveText('Zuletzt benutzt');
  await expect(pop.locator('.pk-item').first()).toHaveAttribute('data-value', st.sources[4].id);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await until(async () => (await a.state()).panels[0].source !== st.sources[4].name, 10_000, 'Panel 1 wechselt per Pfeiltasten');
  // Esc closes without a change
  await trigger.click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.picker-pop:popover-open')).toHaveCount(0);
});

test('Long source names keep the scope picker, settings and solo control inside the header', async () => {
  const { page } = a;
  const name = 'Blackmagic UltraStudio Recorder 3G – Hauptkamera auf der Bühne';
  const input = page.locator('#source-list .src .name').first();
  await input.fill(name, { timeout: 5000 });
  await input.press('Tab');
  const renamed = await until(async () => (await a.state()).sources.find(s => s.name === name), 5000, 'rename source');
  expect((await a.control({ cmd: 'source.select', source: renamed.id })).ok).toBe(true);
  for (const width of [1440, 1280, 1024, 944, 850]) {
    await page.setViewportSize({ width, height: 800 });
    const headers = page.locator('.dock-head .phead:visible');
    await expect(headers).toHaveCount(6, {timeout: 5000});
    await expect.poll(() => headers.evaluateAll(els => els.map(el => {
      const area = el.getBoundingClientRect();
      return [...el.querySelectorAll('.picker-trigger, .plead > select, .pop-trigger:not(.help-trigger), :scope > button.icon')].every(c => {
        const r = c.getBoundingClientRect();
        return r.width > 0 && r.left >= area.left - 1 && r.right <= area.right + 1;
      });
    })), { timeout: 5000 }).toEqual(Array(6).fill(true));
    await expect(headers.first().locator('.picker-trigger')).toHaveAttribute('title', new RegExp(name), {timeout: 5000});
  }
  await page.setViewportSize({width:1024, height:800});
  const compact = page.locator('.dock-head .phead:has(button.pin:not(:visible))').first();
  await compact.locator('.pop-trigger:not(.help-trigger)').click({ timeout: 5000 });
  const settings = page.locator('.psettings:popover-open');
  await expect(settings.getByText('Quelle anheften')).toBeVisible({timeout: 5000});
  await expect(settings.getByText('Quellengruppe', { exact: true })).toBeVisible({timeout: 5000});
  await page.keyboard.press('Escape');
});
