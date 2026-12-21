import { test,expect } from '@playwright/test';
import { launchApp,expectOk,ROOT,singlePanel } from './app';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

test('NDI outputs are independent and a colour mask never dims the clean output',async()=>{
  test.skip(process.platform==='win32','The helper stand-in uses a Unix shebang.');
  const a=await launchApp({env:{ LZS_NDI_HELPER:join(ROOT,'test/fixtures/fake-ndi-out.mjs') }});
  try {
    await singlePanel(a,'picture');
    const sample=(name:string)=>{
      try { return JSON.parse(readFileSync(join(a.profile,name+'.json'),'utf8')); }
      catch { return {frame:0,avg:0}; }
    };
    for(const slot of ['clean','scopes']) expectOk(await a.control({cmd:'ndi.start',slot}));
    // SwiftShader starts two additional WebGL contexts on the Linux runners.
    for (const name of ['LZ Clean', 'LZ Scopes']) {
      await expect.poll(() => sample(name), { timeout: 45000, message: name }).toMatchObject({
        frame: expect.any(Number), avg: expect.any(Number), width: 1280,
      });
      await expect.poll(() => sample(name).avg, { timeout: 15000, message: name }).toBeGreaterThan(5);
    }
    const before=sample('LZ Clean');
    await a.page.evaluate(()=>{
      const host=(window as any).lzs;
      host.panelSource(host.panels[0]).qualifier={shape:'rect',points:[[0,0],[.01,.01]],luma:[0,1],hue:[0,1],saturation:[0,1]};
    });
    await expect.poll(()=>sample('LZ Clean').frame,{timeout:20000}).toBeGreaterThan(before.frame+4);
    await expect.poll(()=>sample('LZ Scopes').avg,{timeout:20000}).toBeLessThan(before.avg*.75);
    expect(sample('LZ Clean').avg).toBeCloseTo(before.avg,0);
    expectOk(await a.control({cmd:'ndi.stop',slot:'clean'}));
    const at=sample('LZ Scopes').frame;
    await expect.poll(()=>sample('LZ Scopes').frame,{timeout:5000}).toBeGreaterThan(at);
    expectOk(await a.control({cmd:'ndi.stop',slot:'scopes'}));
  } finally { await a.close(); }
});
