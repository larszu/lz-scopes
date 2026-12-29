// Manual, verified downloads only. No replacement or restart in a live session.
const { app, shell, ipcMain, dialog } = require('electron');
const { text } = require('./i18n.cjs');
const { key } = require('./update-key.json');
const { target, versionRE, compare, inspectManifest, eligible, saveVerified } = require('./updateManifest.cjs');
const { mkdtemp, rm, rename } = require('node:fs/promises');
const { join } = require('node:path');
const repo = 'larszu/lz-scopes';
const url = (version,name) => 'https://github.com/'+repo+'/releases/download/v'+version+'/'+name;
async function get(path, timeout = 15000) {
  const r = await fetch(path,{ signal:AbortSignal.timeout(timeout), headers:{ 'User-Agent':'LZ-Scopes-updates' } });
  if (!r.ok) throw Error('HTTP '+r.status);
  return r;
}
async function publicUpdatesAllowed() {
  const { OFFICIAL_PAID_BUILD } = await import('../server/officialPaidBuild.mjs');
  return !OFFICIAL_PAID_BUILD;
}
async function findRelease(id, until) {
  // Public GitHub manifests describe legacy packages, not protected commercial installers.
  // Even an entitled paid customer must never be downgraded through this legacy channel.
  if (!await publicUpdatesAllowed()) throw Error('protected update channel not configured');
  let latest;
  for (let page=1; ; page++) {
    const releases = await (await get('https://api.github.com/repos/'+repo+'/releases?per_page=50&page='+page)).json();
    const stable = releases.filter(r => !r.draft && !r.prerelease && r.tag_name.startsWith('v') && versionRE.test(r.tag_name.slice(1)))
      .sort((a,b) => compare(b.tag_name.slice(1),a.tag_name.slice(1)));
    for (const r of stable) {
      const version = r.tag_name.slice(1);
      const asset = r.assets.find(a => a.name === 'lz-scopes-update.json');
      if (!asset && latest) continue; // historical unsigned versions cannot be installed
      if (!asset || asset.size > 128000) throw Error('manifest');
      const envelope = await (await get(url(version,asset.name))).json();
      const m = inspectManifest(envelope,key,version,id);
      latest ??= m;
      if (eligible(m,until())) return { latest, selected:m };
    }
    if (releases.length < 50) return { latest };
  }
}
function setupUpdater(win, origin) {
  let busy = false;
  ipcMain.handle('lzs:updates', async event => {
    if (busy || win.isDestroyed() || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame ||
        new URL(event.senderFrame.url).origin !== origin) return;
    busy = true;
    const current = app.getVersion();
    const show = async (message, detail='', action) => (await dialog.showMessageBox(win, {
      title:'LZ Scopes '+current, message, detail,
      buttons:action ? [text('updateCancel'),action] : ['OK'], defaultId:0, cancelId:0,
    })).response === 1;
    try {
      if (!await publicUpdatesAllowed()) {
        if (!app.isPackaged || process.env.LZS_NO_UPDATE === '1' || process.env.LZS_USER_DATA) return await show(text('updateDisabled'));
        const licence = await import('../server/lizenz.mjs');
        const { lizenzText: read } = await import('../server/lizenzDatei.mjs');
        return await require('./protectedUpdates.cjs').check({app,shell,show,current,licence,read});
      }
      const id = target(process.platform,process.arch,process.env);
      if (!id) return await show(text('updatePackageManager'));
      if (!app.isPackaged || !key || process.env.LZS_NO_UPDATE === '1' || process.env.LZS_USER_DATA)
        return await show(text('updateDisabled'));
      const licence = await import('../server/lizenz.mjs');
      const until = () => {
        const s = licence.zustand();
        return licence.pflicht() && (s?.gueltig || s?.grund === 'updates-abgelaufen') ? s.lizenz.updatesBis : undefined;
      };
      const { latest, selected:m } = await findRelease(id,until);
      if (!latest) throw Error('manifest');
      const renewal = text('updateRenew');
      if (!m) return await show(renewal,latest.version+' · '+latest.date);
      const newer = compare(m.version,current) > 0;
      const title = latest !== m ? renewal : newer ? text('updateAvailable') : text('updateCurrent');
      const notes = 'LZ Scopes '+m.version+' · '+m.date+' · '+id+'\n\n'+m.notes;
      if (!await show(title, notes, newer ? text('updateDownload') : text('updateReinstall'))) return;
      const allowed = () => eligible(m,until());
      if (!allowed()) throw Error('licence');
      const dir = await mkdtemp(join(app.getPath('downloads'),'LZ-Scopes-'));
      const path = join(dir,m.file.name);
      try {
        const response = await get(url(m.version,m.file.name), 15*60000);
        await saveVerified(response.body,m.file,path+'.part',allowed);
        if (!allowed()) throw Error('licence');
        await rename(path+'.part',path);
      } catch (e) { await rm(dir,{recursive:true,force:true}); throw e; }
      if (await show(text('updateVerified'), path+'\n\n'+text('updateManual'),
        text('updateReveal')) && allowed()) shell.showItemInFolder(path);
    } catch (err) {
      if (!win.isDestroyed()) await show(err.cause?.code || err.name==='TimeoutError' ? text('updateOffline') :
        text('updateFailed'),String(err.message).slice(0,200));
    } finally { busy = false; }
  });
}
module.exports = { setupUpdater, findRelease, publicUpdatesAllowed };
