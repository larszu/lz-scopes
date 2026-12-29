import { it, expect, vi } from 'vitest';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';

const req = createRequire(import.meta.url);
const { inspectManifest, eligible, formats, saveVerified, compare, target } = req('../electron/updateManifest.cjs');
const { findRelease } = req('../electron/updater.cjs');
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const key = publicKey.export({format:'der',type:'spki'}).toString('base64');
const bytes = Buffer.from('installer');
const hash = createHash('sha256').update(bytes).digest('hex');
const bundle = { product:'lz-scopes',channel:'stable',version:'1.10.0',date:'2026-12-01',notes:'changes',
  files:Object.entries(formats as Record<string,string[]>).map(([id,[p,s]])=>{
    const [os,arch,format] = id.split('/');
    return {os,arch,format,name:p+'1.10.0'+s,sha256:hash,size:bytes.length};
  }) };
function signed(data = bundle) {
  const payload = JSON.stringify(data);
  return { payload,signature:sign(null,Buffer.from(payload),privateKey).toString('base64') };
}
it('pins stable releases, dates and package names for all desktop targets', () => {
  for (const id of Object.keys(formats)) {
    const m = inspectManifest(signed(),key,'1.10.0',id);
    expect(eligible(m,'2026-12-01')).toBe(true);
    expect(eligible(m,'2026-11-30')).toBe(false);
    expect(eligible(m,undefined)).toBe(true);
    expect(()=>inspectManifest({ ...signed(),payload:'{}' },key,'1.10.0',id)).toThrow('signature');
    for (const patch of [{date:'2026-02-30'},{channel:'dev'},{product:'other'},{files:[]},{version:'1.10.1'},
      {files:bundle.files.map(f=>({...f,name:'../wrong'}))}])
      expect(()=>inspectManifest(signed({...bundle,...patch}),key,'1.10.0',id)).toThrow();
  }
  expect(target('darwin','arm64',{})).toBe('darwin/universal/dmg');
  expect(target('win32','x64',{PORTABLE_EXECUTABLE_FILE:'path'})).toBe('win32/x64/portable');
  expect(target('linux','arm64',{APPIMAGE:'path'})).toBe('linux/arm64/AppImage');
  expect(target('linux','arm64',{})).toBeNull();
  expect(compare('1.10.0','1.9.9')).toBeGreaterThan(0);
});
it('leaves no file after cancellation, changed entitlement or bad digest',async()=>{
  const dir = await mkdtemp(join(tmpdir(),'lzs-update-')), path = join(dir,'test');
  const file = bundle.files[0];
  try {
    for (const [stream,allowed] of [[Readable.from(['bad!!!!!!']),true],[Readable.from([bytes]),false],
      [Readable.from((async function*(){ yield bytes; throw Error('abort'); })()),true]] as const) {
      await expect(saveVerified(stream,file,path,()=>allowed)).rejects.toThrow();
      expect(await readdir(dir)).toEqual([]);
    }
    await saveVerified(Readable.from([bytes]),file,path,()=>true);
    expect(await readFile(path)).toEqual(bytes);
  } finally { await rm(dir,{recursive:true,force:true}); }
});
it('offline check never starts a download',async()=>{
  const fetch = vi.fn().mockRejectedValue(Error('offline'));
  vi.stubGlobal('fetch',fetch);
  try {
    await expect(findRelease('win32/x64/nsis',()=>undefined)).rejects.toThrow('offline');
    expect(fetch).toHaveBeenCalledTimes(1);
  } finally { vi.unstubAllGlobals(); }
});

it('routes paid packages to the licensed store, never using a public fallback',async()=>{
  const {check,selector}=req('../electron/protectedUpdates.cjs');
  expect(selector('darwin','arm64',{})).toMatchObject({system:'macos',arch:'universal',format:'dmg'});
  expect(selector('linux','arm64',{APPIMAGE:'a'}).format).toBe('AppImage');
  expect(selector('win32','x64',{PORTABLE_EXECUTABLE_FILE:'a'}).format).toBe('portable-exe');
  const fetch=vi.fn().mockResolvedValue({ok:false,status:403});
  vi.stubGlobal('fetch',fetch);
  try{
    await expect(check({read:()=> 'test',current:'1.0.0'})).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toBe('https://lizenz.zumpelars.de/api/downloads/resolve');
    expect(fetch.mock.calls[0][1]).toMatchObject({method:'POST',redirect:'error'});
  }finally{vi.unstubAllGlobals()}
});
