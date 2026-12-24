import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
const { extractFile,listPackage }=createRequire(import.meta.url)('@electron/asar');
const [app,version,date]=process.argv.slice(2);
if(!app||!version||!date)throw Error('Expected app, immutable version and date');
const run=(bin,args)=>execFileSync(bin,args,{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const req='anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.13] exists and certificate leaf[subject.OU] = "2BNUJ32453"';
run('/usr/bin/codesign',['--verify','--deep','--strict',`-R=${req}`,app]);run('/usr/bin/xcrun',['stapler','validate',app]);run('/usr/sbin/spctl',['--assess','--type','execute',app]);
const bin=run('/usr/libexec/PlistBuddy',['-c','Print:CFBundleExecutable',join(app,'Contents','Info.plist')]);
if(bin.includes('/'))throw Error('Bad bundle executable');
const universal=p=>{const a=run('/usr/bin/lipo',['-archs',p]).split(/\s+/);if(!a.includes('arm64')||!a.includes('x86_64'))throw Error('Missing universal slice');};
universal(join(app,'Contents','MacOS',bin));
const res=join(app,'Contents','Resources'); universal(join(res,'ffmpeg','ffmpeg')); universal(join(res,'ffmpeg','ffprobe')); universal(join(res,'app.asar.unpacked','helpers','bin','lz-decklink')); universal(join(res,'app.asar.unpacked','helpers','bin','lz-aja'));
const covered=[];
for(const name of readdirSync(res).filter(n=>/^app(?:-x64|-arm64)?\.asar$/.test(n))){const f=join(res,name);const names=listPackage(f).map(n=>n.replace(/^\//,'')); if(!names.includes('dist/licence-build.json'))continue; const bytes=n=>extractFile(f,n).toString('utf8'); if(JSON.parse(bytes('dist/licence-build.json')).officialPaidBuild!==true||JSON.parse(bytes('package.json')).version!==version)throw Error('Wrong renderer/channel/version'); if(!bytes('server/officialPaidBuild.mjs').includes('OFFICIAL_PAID_BUILD = true')||!bytes('server/lizenz.mjs').includes(`RELEASE_DATUM = '${date}'`)||!bytes('server/lizenz.mjs').includes('lz-2027-a')||!bytes('electron/updater.cjs').includes('return !OFFICIAL_PAID_BUILD')||!bytes('electron/main.cjs').includes("app.setPath('userData', process.env.LZS_USER_DATA)"))throw Error('Missing protected native licence/update/profile guard'); if(!names.includes('electron/camera-bridge.cjs'))throw Error('Bridge missing');covered.push(name);}
if(!(covered.includes('app.asar')||(covered.includes('app-x64.asar')&&covered.includes('app-arm64.asar'))))throw Error('No paid package for both architectures');
console.log('Verified universal genuine Developer ID, notarized, protected app, FFmpeg and capture helpers');
