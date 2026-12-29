'use strict';
const {compare,versionRE,saveVerified}=require('./updateManifest.cjs');
const {join,basename}=require('node:path');
const {mkdtemp,rename,rm}=require('node:fs/promises');
const {text}=require('./i18n.cjs');
async function post(route,body) {
  const r=await fetch('https://lizenz.zumpelars.de/api/downloads/'+route,{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(route==='resolve'?15000:900000),
    headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
  });
  if(!r.ok) throw Error(r.status===403?text('updateProtected'):'HTTP '+r.status);
  return r;
}
function selector(platform,arch,env){
  const base={produkt:'lz-scopes',komponente:'desktop'};
  if(platform==='darwin' && ['arm64','x64'].includes(arch))return {...base,system:'macos',arch:'universal',format:'dmg'};
  if(platform==='win32' && arch==='x64')return {...base,system:'windows',arch,format:env.PORTABLE_EXECUTABLE_FILE?'portable-exe':'exe'};
  if(platform==='linux' && ['arm64','x64'].includes(arch))return {...base,system:'linux',arch,format:env.APPIMAGE?'AppImage':'deb'};
}
async function check({app,shell,show,current,licence,read}){
  const sel=selector(process.platform,process.arch,process.env);
  if(!sel)return show(text('updatePackageManager'));
  const lizenz=read();
  if(!lizenz)return show(text('updateProtected'));
  const m=await (await post('resolve',{...sel,lizenz})).json();
  const ext=sel.format==='portable-exe'?'exe':sel.format;
  if(Object.keys(sel).some(k=>m[k]!==sel[k])||!versionRE.test(m.version)||
    !/^[a-f0-9]{64}$/.test(m.sha256)||!Number.isSafeInteger(m.groesse)||m.groesse<=0||m.groesse>2**31||
    !/^[a-zA-Z0-9][a-zA-Z0-9 ._-]+$/.test(m.name)||basename(m.name)!==m.name||!m.name.endsWith('.'+ext))throw Error('manifest');
  const allowed=()=>read()===lizenz && m.datum<=licence.zustand()?.lizenz?.updatesBis;
  if(!allowed())return show(text('updateProtected'));
  const cmp=compare(m.version,current);
  if(cmp<=0)return show(text('updateCurrent'),'LZ Scopes '+current);
  if(!await show(text('updateAvailable'),m.name+' · '+m.datum,text('updateDownload'))||!allowed())return;
  const dir=await mkdtemp(join(app.getPath('downloads'),'LZ-Scopes-'));
  const path=join(dir,m.name);
  try{
    const r=await post('paket',{...sel,lizenz,version:m.version,sha256:m.sha256});
    await saveVerified(r.body,{sha256:m.sha256,size:m.groesse},path+'.part',allowed);
    if(!allowed())throw Error('licence');
    await rename(path+'.part',path);
  }catch(e){await rm(dir,{recursive:true,force:true});throw e;}
  if(await show(text('updateVerified'),path+'\n'+text('updateManual'),text('updateReveal')))shell.showItemInFolder(path);
}
module.exports={check,selector};
