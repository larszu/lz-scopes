import { expect, test, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT, freePort, until } from './app';

// A real 3D canvas test: coordinates are projected from the scene as in the
// normal device E2E tests. Probe is used only for positioning and observation.
interface Point { x: number; y: number; z: number; clone(): Point; project(cam: unknown): Point }
interface Probe {
  coffee: { phase: string; enabled: boolean; mug: { position: Point } };
  cam: { position: Point; quaternion: { toArray(): number[] } };
  player: { travelling: boolean; station: string | null; w: {x:number;z:number} };
  s: { studio: { chart: string }; hand: string; ccu: Record<string,{ controls: { iris:number } }>; router: unknown; mixer: unknown };
  regie: { screens: { shading: { material: { color: { r:number } } } } };
  devices: { keyPosition(key:string,point:Point):Point|null };
  put(x:number,z:number,yaw?:number):void; sit(id:string):void; stand():void;
}
let bridge:ChildProcess, base:string, config:string;
test.beforeAll(async()=>{ config=mkdtempSync(join(tmpdir(),'lzs-coffee-')); const port=await freePort(); bridge=spawn(process.execPath,[join(ROOT,'server','index.mjs'),'--port',String(port),'--config-dir',config],{cwd:ROOT,stdio:'ignore'});base=`http://127.0.0.1:${port}/`;await until(async()=>{try{return(await fetch(base)).ok}catch{return false}},30_000,'Bridge serves dist'); });
test.afterAll(()=>{bridge?.kill();if(config)rmSync(config,{recursive:true,force:true});});
test.describe.configure({timeout:300_000});
async function phase(page:Page, value:string) { await expect.poll(()=>page.evaluate(()=> (window as unknown as {game:Probe}).game.coffee.phase)).toBe(value); }
async function aim(page:Page, key?:string):Promise<[number,number]> {
  let xy:[number,number]=[0,0];
  for(let i=0;i<3;i++) {
    xy=await page.evaluate((id)=>{const g=(window as unknown as {game:Probe}).game; const p=id ? g.devices.keyPosition(id,g.cam.position.clone()) : g.coffee.mug.position.clone(); if(!p)throw new Error('Missing target');if(!id)p.y+=5;p.project(g.cam);const r=document.querySelector('canvas.view')!.getBoundingClientRect();return [r.left+(p.x+1)*r.width/2,r.top+(1-p.y)*r.height/2] as [number,number];},key);
    await page.mouse.move(...xy); await page.waitForTimeout(100);
  }
  return xy;
}
for (const viewport of [{width:1000,height:650},{width:1440,height:900}]) test(`Free practice: take coffee, carry, spill, virtual desk fails and resets (${viewport.width}×${viewport.height})`, async({browser})=>{
  const ctx=await browser.newContext({viewport,locale:'en-US'}); const page=await ctx.newPage();
  await page.goto(`${base}simulator.html?view=3d&probe`);
  await page.waitForFunction(()=>!!(window as unknown as {game?:Probe}).game,null,{timeout:150_000});
  await page.locator('[data-mission="free"]').click();
  await phase(page,'home');
  await page.evaluate(()=>{const g=(window as unknown as {game:Probe}).game;g.stand();g.put(1035,-338,0);});
  await page.keyboard.press('e'); await phase(page,'carried');
  expect(await page.evaluate(()=> (window as unknown as {game:Probe}).game.s.studio.chart)).toBe('mark');
  await page.evaluate(()=>{const g=(window as unknown as {game:Probe}).game;g.put(39,160,0);});
  await page.keyboard.press('e'); await phase(page,'desk');
  expect(await page.evaluate(()=> (window as unknown as {game:Probe}).game.player.station)).toBeNull();
  await page.evaluate(()=> (window as unknown as {game:Probe}).game.sit('shading'));
  await expect.poll(()=>page.evaluate(()=> (window as unknown as {game:Probe}).game.player.travelling)).toBe(false);
  const before=await page.evaluate(()=>{const g=(window as unknown as {game:Probe}).game;return {color:g.regie.screens.shading.material.color.r,hand:g.s.hand,ccu:JSON.stringify(g.s.ccu),router:JSON.stringify(g.s.router),mixer:JSON.stringify(g.s.mixer)};});
  const [x,y]=await aim(page); expect(x).toBeGreaterThan(0);expect(x).toBeLessThan(viewport.width);expect(y).toBeGreaterThan(0);expect(y).toBeLessThan(viewport.height);
  expect(await page.evaluate(([x,y])=>document.elementFromPoint(x,y)?.tagName,[x,y])).toBe('CANVAS');
  await page.mouse.down();await page.mouse.move(x+42,y,{steps:5});await page.mouse.up();
  await phase(page,'spilled'); await expect(page.locator('.coffee-notice')).toBeVisible();
  const failed=await page.evaluate(()=>{const g=(window as unknown as {game:Probe}).game;return {color:g.regie.screens.shading.material.color.r,ccu:JSON.stringify(g.s.ccu),router:JSON.stringify(g.s.router),mixer:JSON.stringify(g.s.mixer)};});
  expect(failed.color).toBe(0);expect(failed.ccu).toBe(before.ccu);expect(failed.router).toBe(before.router);expect(failed.mixer).toBe(before.mixer);
  const alternate=before.hand==='cam2'?'3':'2'; await page.keyboard.press(alternate);
  expect(await page.evaluate(()=> (window as unknown as {game:Probe}).game.s.hand)).toBe(before.hand);
  await page.locator('.coffee-notice button').click(); await phase(page,'home'); await expect(page.locator('.coffee-notice')).toBeHidden();
  expect(await page.evaluate(()=> (window as unknown as {game:Probe}).game.regie.screens.shading.material.color.r)).toBe(before.color);
  await page.keyboard.press(alternate); await expect.poll(()=>page.evaluate(()=> (window as unknown as {game:Probe}).game.s.hand)).toBe(`cam${alternate}`);
  await ctx.close();
});
