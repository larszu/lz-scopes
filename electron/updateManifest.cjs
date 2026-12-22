'use strict';
const { createPublicKey, verify, createHash } = require('node:crypto');
const { open, rm } = require('node:fs/promises');
const { pipeline } = require('node:stream/promises');
const versionRE = /^(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})$/;
const formats = {
  'darwin/universal/dmg': ['LZ.Scopes-', '-universal.dmg'],
  'win32/x64/nsis': ['LZ.Scopes-', '-x64.exe'],
  'win32/x64/portable': ['LZ.Scopes-', '-portable.exe'],
  'linux/x64/AppImage': ['lz-scopes-', '-x86_64.AppImage'],
  'linux/arm64/AppImage': ['lz-scopes-', '-arm64.AppImage'],
};
function target(os, arch, env) {
  if (os === 'darwin' && ['arm64','x64'].includes(arch)) return 'darwin/universal/dmg';
  if (os === 'win32' && arch === 'x64') return env.PORTABLE_EXECUTABLE_FILE ? 'win32/x64/portable' : 'win32/x64/nsis';
  if (os === 'linux' && env.APPIMAGE && ['arm64','x64'].includes(arch)) return 'linux/' + arch + '/AppImage';
  return null;
}
function compare(a,b) {
  if (![a,b].every(v => versionRE.test(v))) throw Error('version');
  const parts = b.split('.');
  return a.split('.').reduce((result,n,i) => result || Number(n) - Number(parts[i]), 0);
}
function publicKey(base64) {
  const key = createPublicKey({ key: Buffer.from(base64,'base64'), format: 'der', type: 'spki' }); // lang-ok: DER encoding
  if (key.asymmetricKeyType !== 'ed25519') throw Error('key');
  return key;
}
function inspectManifest({ payload, signature }, key, version, id) {
  if (typeof payload !== 'string' || payload.length > 65000 || typeof signature !== 'string' ||
      !verify(null, Buffer.from(payload), publicKey(key), Buffer.from(signature,'base64'))) throw Error('signature');
  const m = JSON.parse(payload);
  const format = formats[id];
  if (!format || m.product !== 'lz-scopes' || m.channel !== 'stable' || !versionRE.test(version) ||
      m.version !== version || !/^\d{4}-\d\d-\d\d$/.test(m.date) || !Number.isFinite(Date.parse(m.date)) ||
      new Date(m.date).toISOString().slice(0,10) !== m.date || typeof m.notes !== 'string') throw Error('manifest');
  const matches = m.files.filter(f => [f.os,f.arch,f.format].join('/') === id);
  const file = matches[0];
  if (matches.length !== 1 || file.name !== format[0]+version+format[1] ||
      !/^[a-f0-9]{64}$/.test(file.sha256) || !Number.isSafeInteger(file.size) || file.size < 1 || file.size > 2**31)
    throw Error('package');
  return { version, date: m.date, notes: m.notes, file };
}
const eligible = (m, until) => !until || m.date <= until;
async function saveVerified(stream, file, path, permitted) {
  let total = 0;
  const hash = createHash('sha256');
  const handle = await open(path, 'wx', 0o600);
  const out = handle.createWriteStream();
  try {
    await pipeline(stream, async function* (input) {
      for await (const chunk of input) {
        total += chunk.length;
        if (total > file.size) throw Error('size');
        hash.update(chunk);
        yield chunk;
      }
    }, out);
    if (total !== file.size || hash.digest('hex') !== file.sha256) throw Error('integrity');
    if (!permitted()) throw Error('licence');
  } catch (e) {
    await handle.close();
    await rm(path, { force: true });
    throw e;
  }
}
module.exports = { formats, target, versionRE, compare, publicKey, inspectManifest, eligible, saveVerified };
