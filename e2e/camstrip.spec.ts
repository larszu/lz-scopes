import { expect, test } from '@playwright/test';
import { type App, expectOk, lastCard, launchApp, singlePanel, until, waveLevels, addMenu } from './app';

// Cameras of a bridge input (#217): the bridge cuts the tiles out before scaling (one ffmpeg,
// `split` → crop,scale), the camera strip with keys and the control API, the overview with its
// lights against the reference, the compare view, the source level in the header (#262) and the
// grid of the split dialog. Input: the bridge's own test picture `test:ramp` (1920 × 1080,
// 0 → 100 % from left to right), so the top-right tile is the right half of the ramp.

// the tests build on each other (sources, cameras): a retry starts again from the first one
test.describe.configure({ mode: 'serial' });
let a: App;
test.beforeAll(async () => { a = await launchApp(); });
test.afterAll(async () => { await a?.close(); });

type Cam = { index: number; id: string; name: string; width: number; height: number; bridge: boolean; light: string | null };
type Cams = { active: string | null; view: string; follow: string; level: string; list: Cam[] };
const cams = async () => (await a.state() as unknown as { cameras: Cams }).cameras;

test('Bridge schneidet die Kacheln vor dem Skalieren, Leiste mit Tasten und Steuer-API', async () => {
  const { page } = a;
  // Initialise just the scope read below before feeding the renderer a second 1080p source.
  await singlePanel(a, 'wf-luma');
  await addMenu(page, 'RTSP / Netz');
  const url = (await lastCard(page)).locator('input.url');
  await url.fill('test:ramp');
  await url.press('Enter');
  const mv = await until(async () => (await a.state()).sources.find((x) => x.kind === 'stream' && x.status === 'live'), 60_000, 'Rampe live');
  expectOk(await a.control({ cmd: 'source.split', source: mv.id, layout: '2x2', inset: 0 }));

  // the strip shows four cameras; camera 2 by the control API
  await expect(page.locator('#cam-strip .cam-thumb')).toHaveCount(4);
  const sel = await a.control({ cmd: 'camera.select', camera: 2 });
  expectOk(sel);
  expect(sel.result).toMatchObject({ camera: 2, name: 'Kam 2' });
  // the tile picture from the bridge: 960 × 540 although the input is scaled to 960 (CPU crop: 480)
  const c2 = await until(async () => { const c = (await cams()).list[1]; return c.bridge && c.width === 960 ? c : false; }, 60_000, 'Kachelbild aus der Bridge');
  expect(c2.height).toBe(540);
  // the camera card says where the picture comes from (folded cards keep the chip in the DOM)
  await expect(page.locator('#source-list [data-cam-bridge]').first()).toContainText('in der Bridge geschnitten');
  await until(async () => {
    const v = await waveLevels(page, 'wf-luma', [0.1, 0.9]);
    return Math.abs(v[0] - 0.55) < 0.04 && Math.abs(v[1] - 0.95) < 0.04;
  }, 60_000, 'Kam 2 = rechte Hälfte der Rampe').catch(async (e) => {
    console.log('Pegel', await waveLevels(page, 'wf-luma', [0.1, 0.9]), JSON.stringify(await cams()), JSON.stringify((await a.state()).panels));
    throw e;
  });

  // keys: 3 = camera 3, → = next, → again wraps round to camera 1; ⇧1 still picks layout 1
  await page.locator('#grid').click({ position: { x: 5, y: 5 } }).catch(() => {});
  await page.keyboard.press('3');
  await until(async () => (await cams()).active === (await cams()).list[2].id, 10_000, 'Taste 3');
  await page.keyboard.press('ArrowRight');
  await until(async () => (await cams()).active === (await cams()).list[3].id, 10_000, 'Pfeil rechts');
  await page.keyboard.press('ArrowRight');
  await until(async () => (await cams()).active === (await cams()).list[0].id, 10_000, 'Pfeil rechts, rundum');
  await expect(page.locator('#cam-strip .cam-thumb.on')).toHaveAttribute('data-cam', (await cams()).list[0].id);
  expectOk(await a.control({ cmd: 'camera.next', dir: -1 }));
  await until(async () => (await cams()).active === (await cams()).list[3].id, 10_000, 'camera.next −1');
  // a click on a thumbnail
  await page.locator('#cam-strip .cam-thumb').nth(1).click();
  await until(async () => (await cams()).active === (await cams()).list[1].id, 10_000, 'Klick in der Leiste');
});

test('Übersicht mit Ampel gegen die Referenz, Vergleich als Geist', async () => {
  const { page } = a;
  const list = (await cams()).list;
  // reference = camera 1 (left half): camera 3 (bottom left) is the same picture, camera 2 the other half
  expectOk(await a.control({ cmd: 'setting', key: 'refSource', value: list[0].id }));
  expectOk(await a.control({ cmd: 'camera.view', view: 'overview' }));
  await expect(page.locator('#cam-overview')).toBeVisible();
  await expect(page.locator('#cam-overview .cam-card')).toHaveCount(4);
  // the overview asks the bridge for every camera's tile (one restart of ffmpeg): wait until the lights settle
  let seen: (string | null)[] = [];
  await until(async () => {
    seen = (await cams()).list.map((c) => c.light);
    return seen[1] === 'bad' && seen[2] === 'ok';
  }, 30_000, 'Ampeln').catch((e) => { console.log('Ampeln', seen, JSON.stringify(list)); throw e; });
  await expect(page.locator(`#cam-overview .cam-card[data-cam="${list[1].id}"] .cam-light`)).toHaveAttribute('data-light', 'bad');
  // a card makes its camera active and goes back to the single view
  await page.locator(`#cam-overview .cam-card[data-cam="${list[2].id}"]`).click();
  await until(async () => { const c = await cams(); return c.view === 'single' && c.active === list[2].id; }, 10_000, 'Karte gewählt');
  await expect(page.locator('#cam-overview')).toBeHidden();

  // compare: the ghost of the reference is on in the scopes, off again with the single view
  expectOk(await a.control({ cmd: 'camera.view', view: 'compare' }));
  const ghost = () => page.evaluate(() => (JSON.parse(localStorage.getItem('lz-scopes.v1') ?? '{}').panels as { ghost?: boolean }[])[0]?.ghost ?? false);
  await until(async () => (await ghost()) === true, 10_000, 'Geist an');
  await expect(page.locator('#cam-strip .seg button[aria-pressed="true"]', { hasText: 'Vergleich' })).toBeVisible();
  expectOk(await a.control({ cmd: 'camera.view', view: 'single' }));
  await until(async () => (await ghost()) === false, 10_000, 'Geist wieder aus');
});

test('Ebene Kamera/Eingang in der Kopfleiste (#262), Raster im Dialog', async () => {
  const { page } = a;
  const st = await a.state();
  const mvId = st.sources.find((x) => x.kind === 'stream')!.id, cam4 = st.sources.find((x) => x.name === 'Kam 4')!.id;
  // the values the panel head's source picker offers (it is a dropdown: open, read, close)
  const offered = async () => {
    await page.locator('.phead .picker-trigger').first().click();
    const items = page.locator('.picker-pop:popover-open .pk-item');
    await expect(items.first()).toBeVisible();
    const v = await items.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.value ?? ''));
    await page.keyboard.press('Escape');
    await expect(page.locator('.picker-pop:popover-open')).toHaveCount(0);
    return v;
  };
  expect(await offered()).toContain(mvId);
  // in the header from 1440 px on, in a narrower window (CI: xvfb) under ⋯
  const inBar = page.locator('#globals .level-seg button[data-level="camera"]');
  if (await inBar.isVisible()) await inBar.click();
  else {
    await page.locator('#bar-more .pop-trigger').click();
    await page.locator('#bar-more .popover .level-seg button[data-level="camera"]').click();
    await page.keyboard.press('Escape');
  }
  await expect(page.locator('#globals .level-seg button[data-level="camera"]')).toHaveAttribute('aria-pressed', 'true');
  // the multiviewer itself is no camera: gone from the panel's selection (the panel shows a camera)
  expect(await offered()).not.toContain(mvId);
  expectOk(await a.control({ cmd: 'sources.level', level: 'input' }));
  await expect(page.locator('#globals .level-seg button[data-level="input"]')).toHaveAttribute('aria-pressed', 'true');
  expect(await offered()).not.toContain(cam4);
  expectOk(await a.control({ cmd: 'sources.level', level: 'all' }));

  // split dialog: the ramp has no tile borders; a dragged line moves the tiles
  // "Split …" sits in the card's ⋯ menu
  await page.locator(`#source-list .src[data-idx="${st.sources.findIndex((x) => x.id === mvId)}"] .src-head .pop-trigger`).click();
  await page.locator('.src-menu:popover-open .camsplit-open').click();
  const dlg = page.locator('dialog.camsplit');
  await expect(dlg).toBeVisible();
  await dlg.locator('[data-find-seams]').click();
  await expect(dlg.locator('[data-seams]')).toContainText('Keine klaren Kachelgrenzen');
  const view = dlg.locator('canvas.camsplit-view');
  const box = (await view.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.25);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.25, { steps: 5 });
  await page.mouse.up();
  await expect(dlg.locator('[data-seams]')).toContainText('von Hand');
  await dlg.getByRole('button', { name: 'Kameras anlegen' }).click();
  // camera 2 starts at 60 % now: its tile picture from the bridge is 0.4 × 1920 = 768 wide
  expectOk(await a.control({ cmd: 'camera.select', camera: 2 }));
  await until(async () => { const c = (await cams()).list; return c.length === 4 && c[1].bridge && Math.abs(c[1].width - 768) <= 2 ? c : false; }, 60_000, 'Kachel 2 nach dem Ziehen').catch(async (e) => { console.log('C2', JSON.stringify((await cams()).list), JSON.stringify((await a.state()).panels)); throw e; });
});
