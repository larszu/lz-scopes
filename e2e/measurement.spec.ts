import { test, expect } from '@playwright/test';
import { addMenu, expectOk, launchApp, singlePanel, until } from './app';

test('Bildinfos und relative Punkte bleiben erhalten, Maske lässt sich zurücksetzen', async () => {
  const a = await launchApp();
  const { page } = a;
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  try {
    await addMenu(page,'Testbild');
    const src = await until(async () => (await a.state()).sources.find(s=>s.kind==='pattern' && s.status==='live'),15000,'Testbild');
    await singlePanel(a,'picture');
    expectOk(await a.control({cmd:'source.select',source:src.index}));
    const settings = page.locator('.phead .pop-trigger:not(.help-trigger)').first();
    await settings.click();
    const box = page.getByText('Technische Messwerte rechts einblenden',{exact:true});
    await box.click({timeout:5000});
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('lz-scopes.v1')!).panels[0]);
    expect((await saved()).probeInfo).toBe(false);
    await page.locator('[data-mask-edit]').first().click();
    const cv = page.locator('dialog.ledtool canvas.cam');
    const b = (await cv.boundingBox({timeout:5000}))!;
    await page.mouse.move(b.x+5,b.y+5);
    await page.mouse.down();
    await page.mouse.move(b.x+b.width*.5,b.y+b.height-5,{steps:6});
    await page.mouse.up();
    await page.getByRole('button',{name:'Auswahl anwenden'}).click({timeout:5000});
    const masked = () => page.evaluate(() => {
      const host = (window as any).lzs;
      return !!host.panelSource(host.panels[0]).qualifier;
    });
    expect(await masked()).toBe(true);
    for (let point=1;point<=9;point++) {
      expectOk(await a.control({cmd:'probe.set',panel:1,point,name:'P'+point,x:point/10,y:.4}));
    }
    const list = await a.control({cmd:'probe.list',panel:1});
    expectOk(list);
    expect(list.result).toHaveLength(9);
    expect((list.result as any[])[0].rgb).toHaveLength(3);
    expect((await saved()).probes[8]).toMatchObject({name:'P9',x:.9});
    expectOk(await a.control({cmd:'probe.delete',panel:1,point:1}));
    expect((await saved()).probes[0].name).toBe('P2');
    expectOk(await a.control({cmd:'roi.clear'}));
    expect(await masked()).toBe(false);
    expect((await a.control({cmd:'probe.list',panel:1})).result).toEqual([]);
    expect(errors).toEqual([]);
  } finally { await a.close(); }
});
