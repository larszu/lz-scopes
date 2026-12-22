// The verification key is pinned in the installed app. Only the publish job needs the signing key.
import { readFileSync, writeFileSync } from 'node:fs';
import { sign, createPrivateKey } from 'node:crypto';
import { RELEASE_DATUM } from '../server/lizenz.mjs';
import manifest from '../electron/updateManifest.cjs';
const { formats, inspectManifest, publicKey } = manifest;
const key = process.env.LZS_UPDATE_PUBLIC_KEY?.trim();
if (process.argv[2] === 'pin') {
  if (key) {
    publicKey(key);
    writeFileSync(new URL('../electron/update-key.json', import.meta.url), JSON.stringify({ key })+'\n');
  }
} else if (key || process.env.LZS_UPDATE_SIGNING_KEY) {
  if (!key || !process.env.LZS_UPDATE_SIGNING_KEY) throw Error('Missing update key');
  const release = JSON.parse(readFileSync(0,'utf8'));
  const version = release.tagName.slice(1);
  if (!release.isDraft || release.isPrerelease || release.tagName !== process.env.GITHUB_REF_NAME) throw Error('Expected stable draft');
  const files = Object.entries(formats).map(([id,[prefix,suffix]]) => {
    const [os,arch,format] = id.split('/');
    const name = prefix+version+suffix;
    const asset = release.assets.find(f => f.name === name);
    if (!asset?.digest?.startsWith('sha256:')) throw Error('Missing GitHub digest: ' + name);
    return { os,arch,format,name,size:asset.size,sha256:asset.digest.slice(7) };
  });
  const payload = JSON.stringify({ product:'lz-scopes',channel:'stable',version,date:RELEASE_DATUM,
    notes:(release.body || '').slice(0,5000),files });
  const privateKey = createPrivateKey({ key:Buffer.from(process.env.LZS_UPDATE_SIGNING_KEY,'base64'), format:'der',type:'pkcs8' });
  const envelope = { payload, signature:sign(null,Buffer.from(payload),privateKey).toString('base64') };
  for (const id of Object.keys(formats)) inspectManifest(envelope,key,version,id);
  writeFileSync('lz-scopes-update.json',JSON.stringify(envelope));
}
