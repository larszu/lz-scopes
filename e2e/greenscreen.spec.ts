import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { type App, expectOk, launchApp, singlePanel, until } from './app';

// Green Screen panel (#283) and social safe zones with the phone page (#284), driven through the
// control API and the panel ⚙. The test pattern "Greenscreen" is an unevenly lit screen with a
// subject whose rim carries spill (src/greenscreen/scene.ts).

let a: App;
test.beforeAll(async () => { a = await launchApp(); });
test.afterAll(async () => { await a?.close(); });
test.beforeEach(async () => { expectOk(await a.control({ cmd: 'freeze', mode: 'off' })); });

/** Open ⚙ of the visible panel, choose an option of a drop-down, close again. */
async function choose(label: string, value: string) {
  await a.page.locator('.phead .pop-trigger:not(.help-trigger) >> visible=true').first().click();
  await a.page.locator('.phead .popover:popover-open').getByRole('combobox', { name: label, exact: true }).selectOption(value);
  await a.page.keyboard.press('Escape');
}

/** Counts of coloured pixels on the picture canvas (the GPU result) of the visible panel. */
const shares = () => a.page.evaluate(() => {
  const el = [...document.querySelectorAll<HTMLElement>('.panel')].find((p) => p.getBoundingClientRect().width > 4)!;
  const c = el.querySelector<HTMLCanvasElement>('canvas.blit')!;
  const d = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data;
  let n = 0, blue = 0, warm = 0, yellowRed = 0, backdrop = 0, green = 0, magenta = 0;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    if (r + g + b < 30) continue;
    n++;
    if (b > 200 && r < 90) blue++;
    if (r > 200 && b < 90) warm++;
    if (r > 200 && g < 110 && b < 90 || (r > 200 && g > 190 && b < 80)) yellowRed++;
    // checkerboard backdrop: neutral greys (the canvas may be Display-P3, so no exact codes)
    if (Math.abs(r - g) < 14 && Math.abs(g - b) < 14 && r > 40 && r < 235) backdrop++;
    if (g > r + 60 && g > b + 60) green++;
    if (r > 200 && b > 150 && g < 80) magenta++;
  }
  return { n, blue, warm, yellowRed, backdrop, green, magenta };
});

/** Lit text rows of the overlay canvas (numbers of the panel). */
const textRows = () => a.page.evaluate(() => {
  const el = [...document.querySelectorAll<HTMLElement>('.panel')].find((p) => p.getBoundingClientRect().width > 4)!;
  const c = el.querySelector<HTMLCanvasElement>('canvas.overlay')!;
  const d = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data;
  const rows = new Set<number>();
  for (let i = 3; i < d.length; i += 4) if (d[i] > 200) rows.add(Math.floor((i >> 2) / c.width / 8));
  return rows.size;
});

test('Green Screen: Heatmap zeigt helle Mitte warm und dunkle Ecke blau, Zahlen stehen im Bild', async () => {
  expectOk(await a.control({ cmd: 'pattern.select', pattern: 'greenscreen' }));
  await singlePanel(a, 'greenscreen');
  await until(async () => { const s = await shares(); return s.warm > s.n * 0.005 && s.blue > s.n * 0.005 ? s : false; }, 60_000, 'Heatmap warm und blau')
    .catch(async (e) => { console.log('Anteile', await shares()); throw e; });
  await until(async () => (await textRows()) >= 8, 30_000, 'Zeilen mit den Messwerten');
});

test('Green Screen: Spill-Ansicht markiert den Rand der Person, Key-Ansicht zeigt Matte mit Kanten', async () => {
  expectOk(await a.control({ cmd: 'pattern.select', pattern: 'greenscreen' }));
  await singlePanel(a, 'greenscreen');
  await choose('Ansicht', 'spill');
  await until(async () => (await shares()).yellowRed > 40, 60_000, 'Spill gelb/rot')
    .catch(async (e) => { console.log('Anteile', await shares()); throw e; });
  await choose('Ansicht', 'key');
  await until(async () => { const s = await shares(); return s.magenta > 40 ? s : false; }, 60_000, 'Kanten magenta')
    .catch(async (e) => { console.log('Anteile', await shares()); throw e; });
});

test('Green Screen: Live-Key ersetzt den Screen durch den Hintergrund, Blau nur mit Blau', async () => {
  expectOk(await a.control({ cmd: 'pattern.select', pattern: 'greenscreen' }));
  await singlePanel(a, 'greenscreen');
  await choose('Ansicht', 'comp');
  await choose('Hintergrund', 'checker');
  const key = await until(async () => { const s = await shares(); return s.backdrop > s.n * 0.4 ? s : false; }, 60_000, 'Hintergrund ersetzt den Screen')
    .catch(async (e) => { console.log('Anteile', await shares()); throw e; });
  expect(key.green).toBeLessThan(key.n * 0.02);
  // a blue screen is no green screen: nothing is keyed out until the key colour is switched
  expectOk(await a.control({ cmd: 'pattern.select', pattern: 'bluescreen' }));
  await until(async () => { const s = await shares(); return s.backdrop < s.n * 0.05 ? s : false; }, 60_000, 'Bluescreen bei Grün-Key unberührt');
  await choose('Screen-Farbe', 'blue');
  await until(async () => (await shares()).backdrop > 0.3 * (await shares()).n, 60_000, 'Bluescreen ausgekeyt');
});

test('Green Screen: Kameravergleich sortiert, Quelle ohne Screen steht grau dabei', async () => {
  if ((await a.state()).sources.length < 2) await a.page.getByRole('button', { name: 'Testbild', exact: true }).click();
  const st = await until(async () => { const s = await a.state(); return s.sources.length >= 2 ? s : false; }, 30_000, 'zweite Testbild-Quelle');
  const [s1, s2] = st.sources;
  expectOk(await a.control({ cmd: 'pattern.select', source: s1.id, pattern: 'greenscreen' }));
  expectOk(await a.control({ cmd: 'pattern.select', source: s2.id, pattern: 'smpte75' }));
  await singlePanel(a, 'greenscreen');
  await choose('Ansicht', 'compare');
  await choose('Screen-Farbe', 'green');
  // row of the uneven screen in the "poor" colour, the bars without screen in grey
  const rows = () => a.page.evaluate(() => {
    const el = [...document.querySelectorAll<HTMLElement>('.panel')].find((p) => p.getBoundingClientRect().width > 4)!;
    const c = el.querySelector<HTMLCanvasElement>('canvas.overlay')!;
    const d = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data;
    let red = 0, grey = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 200) continue;
      if (d[i] > 220 && d[i + 1] < 140 && d[i + 2] < 140) red++;
      if (Math.abs(d[i] - 0x6b) < 8 && Math.abs(d[i + 1] - 0x70) < 8 && Math.abs(d[i + 2] - 0x78) < 8) grey++;
    }
    return { red, grey };
  });
  await until(async () => { const r = await rows(); return r.red > 20 && r.grey > 20 ? r : false; }, 60_000, 'rote und graue Zeile')
    .catch(async (e) => { console.log('Zeilen', await rows()); throw e; });
});

/** Pixels of the overlay canvas: translucent red (platform controls), green dashes (captions), dark dimming outside. */
const zonePixels = () => a.page.evaluate(() => {
  const el = [...document.querySelectorAll<HTMLElement>('.panel')].find((p) => p.getBoundingClientRect().width > 4)!;
  const c = el.querySelector<HTMLCanvasElement>('canvas.overlay')!;
  const d = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data;
  let red = 0, green = 0, dim = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] > 20 && d[i] > 200 && d[i + 1] < 120 && d[i + 2] < 120) red++;
    if (d[i + 3] > 200 && d[i + 1] > 200 && d[i] < 120 && d[i + 2] < 160) green++;
    if (d[i + 3] > 130 && d[i + 3] < 170 && d[i] < 10 && d[i + 1] < 10) dim++;
  }
  return { red, green, dim };
});

test('Safe-Zone 9:16 als eigener Overlay-Eintrag: Bedienelemente rot, Untertitelrahmen grün, Rest abgedunkelt', async () => {
  expectOk(await a.control({ cmd: 'pattern.select', pattern: 'smpte75' }));
  await singlePanel(a, 'picture');
  await choose('Overlay', 'zone916');
  const z = await until(async () => { const r = await zonePixels(); return r.red > 800 && r.green > 30 && r.dim > 5000 ? r : false; }, 60_000, 'Maske sichtbar')
    .catch(async (e) => { console.log('Pixel', await zonePixels()); throw e; });
  expect(z.red).toBeGreaterThan(800);
  // the entry is part of the scope menu under "Bild"
  const menu = await a.page.evaluate(() => [...document.querySelectorAll('select option')].map((o) => (o as HTMLOptionElement).value).filter((v) => v.startsWith('picture:')));
  expect(menu).toEqual(expect.arrayContaining(['picture:zone916', 'picture:zone45', 'picture:zone11', 'picture:thirds', 'picture:letterbox']));
});

test('Drittel-Raster und Letterbox zeichnen ihre Linien und Balken', async () => {
  expectOk(await a.control({ cmd: 'pattern.select', pattern: 'smpte75' }));
  await singlePanel(a, 'picture');
  await choose('Overlay', 'letterbox');
  await until(async () => (await a.page.evaluate(() => {
    const el = [...document.querySelectorAll<HTMLElement>('.panel')].find((p) => p.getBoundingClientRect().width > 4)!;
    const c = el.querySelector<HTMLCanvasElement>('canvas.overlay')!;
    const d = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data;
    let bars = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && d[i] < 10 && d[i + 1] < 10 && d[i + 2] < 10) bars++;
    return bars;
  })) > 2000, 60_000, 'Letterbox-Balken');
  await choose('Overlay', 'thirds');
  await until(async () => (await a.page.evaluate(() => {
    const el = [...document.querySelectorAll<HTMLElement>('.panel')].find((p) => p.getBoundingClientRect().width > 4)!;
    const c = el.querySelector<HTMLCanvasElement>('canvas.overlay')!;
    const d = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data;
    let lines = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 150 && d[i] > 200 && d[i + 1] > 200 && d[i + 2] > 200) lines++;
    return lines;
  })) > 500, 60_000, 'Drittel-Linien');
});

test('Bridge liefert die Handy-Seite und dieselbe Masken-Datei wie das Resolve-Werkzeug', async () => {
  const page = await fetch(`${a.base}/phone`, { headers: { 'accept-language': 'de' } });
  expect(page.status).toBe(200);
  const html = await page.text();
  expect(html).toContain('/safe-zones.json');
  expect(html).toContain('Handy-Vorschau');
  const zones = await (await fetch(`${a.base}/safe-zones.json`)).json();
  expect(zones).toEqual(JSON.parse(readFileSync(new URL('../public/safe-zones.json', import.meta.url), 'utf8')));
  // the app is local: /api/phone answers, and says that a loopback bridge is no phone target
  const info = await (await fetch(`${a.base}/api/phone?fmt=4:5`)).json();
  expect(info.lan).toBe(false);
  expect(info.urls).toEqual([]);
});

test('QR-Code im Panel: auf Loopback ein Hinweis, auf 0.0.0.0 ein Code mit der Adresse der Handy-Seite', async () => {
  expectOk(await a.control({ cmd: 'pattern.select', pattern: 'smpte75' }));
  await singlePanel(a, 'picture');
  await choose('Overlay', 'zone916');
  await a.page.locator('.phead .pop-trigger:not(.help-trigger) >> visible=true').first().click();
  await a.page.locator('.phead .popover:popover-open [data-phone-qr]').click();
  await expect(a.page.locator('.phead .popover:popover-open .phone-box .warn')).toContainText('0.0.0.0');
  await a.page.keyboard.press('Escape');

  const lan = Object.values(networkInterfaces()).some((l) => l?.some((x) => x.family === 'IPv4' && !x.internal));
  const b = await launchApp({ env: { LZS_HOST: '0.0.0.0' } });
  try {
    expectOk(await b.control({ cmd: 'pattern.select', pattern: 'smpte75' }));
    await singlePanel(b, 'picture');
    await b.page.locator('.phead .pop-trigger:not(.help-trigger) >> visible=true').first().click();
    await b.page.locator('.phead .popover:popover-open').getByRole('combobox', { name: 'Overlay', exact: true }).selectOption('zone45');
    await b.page.locator('.phead .popover:popover-open [data-phone-qr]').click();
    if (lan) {
      const qr = b.page.locator('.phead .popover:popover-open .phone-box [data-qr]');
      await expect(qr).toBeVisible({ timeout: 30_000 });
      expect(await qr.getAttribute('data-qr')).toMatch(/^http:\/\/\d+\.\d+\.\d+\.\d+:\d+\/phone\?fmt=4%3A5/);
      // the code is drawn: black and white modules
      const dark = await qr.locator('canvas').evaluate((c: HTMLCanvasElement) => { const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data; let k = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 20) k++; return k / (c.width * c.height); });
      expect(dark).toBeGreaterThan(0.2);
      expect(dark).toBeLessThan(0.7);
    } else await expect(b.page.locator('.phead .popover:popover-open .phone-box .warn')).toBeVisible({ timeout: 30_000 });
  } finally { await b.close(); }
});
