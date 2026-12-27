// Real Electron navigation smoke on an isolated profile, including a busy first port.
// On a disposable native Windows CI runner, optionally verify the actual NSIS-installed bytes.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:net';
import { mkdtemp, mkdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { _electron as electron } from '@playwright/test';
const args = process.argv.slice(2);
assert.ok(args.length === 0 || (args.length === 2 && ['--executable', '--installer'].includes(args[0])), 'usage: desktop-start-smoke.mjs [--executable path | --installer path]');
const root = await mkdtemp(join(tmpdir(), 'lz-scopes-start-smoke-'));
let executable = args[0] === '--executable' ? resolve(args[1]) : undefined;
const installed = args[0] === '--installer';
const digest = async p => createHash('sha256').update(await readFile(p)).digest('hex');
function killChild(p) {
  if (!p?.pid || p.exitCode !== null || p.signalCode !== null) return;
  if (process.platform === 'win32') {
    try { execFileSync('taskkill.exe', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore', timeout: 10000 }); } catch { p.kill(); }
  } else p.kill();
}
async function runInstaller(path, target) {
  const env = { ...process.env, LZS_USER_DATA: join(root,'nsis-profile'), LZS_RECORD_DEFAULT: join(root,'nsis-records'), LZS_HOST: '127.0.0.1', LZS_PORT: '41999', LZS_HIDDEN: '1', LZS_PTP_MONITOR: '0', LZS_MEDIA_FILE: '', LZS_NMOS_PORT: '0', LZS_NMOS_REGISTRY: '' };
  delete env.LZS_CONTROL_TOKEN;
  await mkdir(env.LZS_RECORD_DEFAULT, { recursive: true });
  assert.ok(!/\s/.test(target), 'NSIS /D must be last and unquoted, use a CI temp path without spaces');
  const p = spawn(path, ['/S', `/D=${target}`], { env, windowsHide: true, stdio: 'inherit' });
  let timer;
  try { const code = await Promise.race([new Promise((res,rej) => { p.once('error',rej); p.once('exit',res); }), new Promise((_,rej) => { timer = setTimeout(()=>rej(Error('NSIS install timeout')),120000); })]); assert.equal(code,0,'NSIS silent install failed'); }
  finally {clearTimeout(timer);killChild(p);}
}
async function freePort(busy) {
  const server = createServer();
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
  const port = server.address().port;
  if (!busy) await new Promise(r=>server.close(r));
  return {server,port};
}
async function smoke(busy) {
  let app; let portBlock; const dir = join(root,busy?'busy':'normal');
  await mkdir(join(dir,'records'),{recursive:true});
  try {
    portBlock = await freePort(busy);
    // Do not inherit input files, token, NMOS or other network/device setup from the operator.
    const env = { ...process.env, LZS_HOST:'127.0.0.1',LZS_PORT:String(portBlock.port),LZS_USER_DATA:join(dir,'profile'),LZS_RECORD_DEFAULT:join(dir,'records'),LZS_MEDIA_FILE:'',LZS_NMOS_PORT:'0',LZS_NMOS_REGISTRY:'',LZS_HIDDEN:'1',LZS_LANG:'en',LZS_PTP_MONITOR:'0' };
    delete env.LZS_CONTROL_TOKEN;
    app = await electron.launch({executablePath:executable,args:executable?[]:[resolve('.')],env,cwd:resolve('.'),timeout:60000});
    const page = await app.firstWindow({timeout:60000});
    const deadline = Date.now()+60000; let good = false; let origin;
    while (Date.now()<deadline) {
      const url = page.url();
      if (/^http:\/\/127\.0\.0\.1:\d+\/?$/.test(url)) {
        origin = new URL(url).origin;
        try {
          const response = await fetch(origin+'/api/control',{signal:AbortSignal.timeout(2000)});
          if (response.ok && (await response.json()).connected === true) {good=true;break;}
        } catch { /* wait for renderer, not simply server listening */ }
      }
      await sleep(250);
    }
    assert.ok(good,'real desktop renderer did not connect to its local bridge');
    const actual = Number(new URL(origin).port);
    if (busy) assert.notEqual(actual,portBlock.port,'busy port not avoided');
    else assert.equal(actual,portBlock.port,'unexpected port fallback');
    const http = await fetch(origin,{signal:AbortSignal.timeout(2000)}); assert.equal(http.status,200); assert.match(await http.text(),/<html/i);
    if (installed) {const health=await (await fetch(origin+'/api/health',{signal:AbortSignal.timeout(5000)})).json();assert.ok(health.ok);assert.equal(health.ffmpeg?.origin,'bundled');assert.ok(health.ffmpeg?.srt);}
    console.log(`real Electron: ${busy?'occupied port':'normal port'} ${portBlock.port} -> ${actual}, HTTP 200, renderer connected`);
  } finally {
    if (app) {let timer; const p=app.process(); try {await Promise.race([app.close(),new Promise((_,rej)=>{timer=setTimeout(()=>rej(Error('desktop close timeout')),10000);})]);} finally {clearTimeout(timer);killChild(p);}}
    if (portBlock?.server.listening) await new Promise(r=>portBlock.server.close(r));
  }
}
try {
  if (installed) {
    assert.equal(process.platform,'win32','native Windows installer smoke only');
    assert.equal(process.env.GITHUB_ACTIONS,'true','installer smoke is restricted to disposable CI runners');
    const target=join(root,'installed');await runInstaller(resolve(args[1]),target);
    executable=join(target,'LZ Scopes.exe');await stat(executable);
    const original=resolve('release','win-unpacked');
    assert.equal(await digest(executable),await digest(join(original,'LZ Scopes.exe')),'installed exe differs from packaged app');
    assert.equal(await digest(join(target,'resources','app.asar')),await digest(join(original,'resources','app.asar')),'installed asar differs from packaged app');
    console.log('NSIS installed exe and asar match the packaged bytes');
  }
  await smoke(false); await smoke(true);
} finally {await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
