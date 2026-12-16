// RIST test sender (#304): ffmpeg's own test picture as MPEG-TS over rist:// to the app.
//
//   node scripts/rist-test-sender.mjs [rist://127.0.0.1:8193] [--secret passphrase] [--profile main|simple]
//
// Needs an ffmpeg built with --enable-librist (the shipped build does not have it yet, so point
// FFMPEG to one, e.g. a system build). In LZ Scopes add "RTSP / Netz" with rist://@:8193?listen=1 (the
// receiver listens); a real counterpart is still open. The password is only used here and on the
// command line of that receiver address, never written anywhere by this script.

import { spawn, spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const target = args.find((a) => /^rist:\/\//i.test(a)) ?? 'rist://127.0.0.1:8193';
const profile = opt('profile', 'main');
const secret = opt('secret', '');
const ffmpeg = process.env.FFMPEG || 'ffmpeg';

const protos = spawnSync(ffmpeg, ['-hide_banner', '-protocols'], { encoding: 'utf8' });
if (protos.error || !/^\s*rist\s*$/m.test(protos.stdout ?? '')) {
  console.error(`${ffmpeg} has no rist:// protocol (needs --enable-librist). Set FFMPEG to an ffmpeg that has it.`);
  process.exit(2);
}
const url = new URL(target.replace(/^rist:/i, 'http:'));
url.searchParams.set('rist_profile', profile);
if (secret) { url.searchParams.set('secret', secret); url.searchParams.set('encryption_type', '128'); }
const out = url.toString().replace(/^http:/, 'rist:');

const p = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'warning', '-re',
  '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=48000',
  '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'zerolatency', '-pix_fmt', 'yuv420p', '-g', '25', '-c:a', 'aac', '-f', 'mpegts', out], { stdio: 'inherit' });
process.on('SIGINT', () => p.kill('SIGINT'));
p.on('exit', (code) => process.exit(code ?? 0));
