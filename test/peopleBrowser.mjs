// Offline browser acceptance for #414. Every request is fulfilled in memory
// or blocked in a throwaway browser context. No HTTP server or real device.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import { basename } from 'node:path';

const sprites = execFileSync('python3', ['-B', 'test/peopleReplay.py', '--sprites'], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
const bundle = await build({
  entryPoints: ['test/peopleBrowser.ts'], outfile: 'accept.js', write: false, bundle: true, format: 'iife', platform: 'browser',
  loader: { '.woff2': 'dataurl' },
  plugins: [{ name: 'unused-worklet-urls', setup(b) {
    b.onResolve({ filter: /[?]worker&url$/ }, args => ({ path: args.path, namespace: 'silent' }));
    b.onLoad({ filter: /.*/, namespace: 'silent' }, () => ({ contents: 'export default ""' }));
  } }],
});
const files = new Map([
  ['/', { contentType: 'text/html', body: `<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; font-src data:; img-src data:; connect-src 'self'">
<title>Offline #414</title><link rel="icon" href="data:,"><link rel="stylesheet" href="accept.css">
<body style="background:#15202b;color:white"><output>Running</output><div id="pictures"></div>
<script src="assets.js"></script><script src="accept.js"></script>` }],
  ['/assets.js', { contentType: 'text/javascript', body: 'window.sprites=' + sprites + ';' }],
]);
for (const file of bundle.outputFiles) files.set('/' + basename(file.path), {
  contentType: file.path.endsWith('.css') ? 'text/css' : 'text/javascript', body: file.text,
});
for (const name of ['vision_wasm_internal', 'vision_wasm_nosimd_internal']) {
  for (const ext of ['js', 'wasm']) {
    const path = '/mediapipe/' + name + '.' + ext;
    files.set(path, { path: 'public' + path, contentType: ext === 'js' ? 'text/javascript' : 'application/wasm' });
  }
}
files.set('/models/blaze_face_short_range.tflite', { path: 'public/models/blaze_face_short_range.tflite' });
const origin = 'https://localhost';
const browser = await chromium.launch({ channel: 'chrome', headless: !process.argv.includes('--headed') });
try {
  const page = await browser.newPage({ offline: true, serviceWorkers: 'block' });
  let blocked = 0;
  await page.context().route('**/*', route => {
    const url = new URL(route.request().url());
    const file = url.origin === origin && files.get(url.pathname);
    if (file) return route.fulfill(file);
    blocked++;
    return route.abort();
  });
  page.on('pageerror', e => console.error(e.message.slice(0, 180)));
  await page.goto(origin);
  await page.waitForFunction(() => document.querySelector('output').textContent !== 'Running', null, { timeout: 60000 });
  const result = await page.locator('output').textContent();
  if (!result.startsWith('{') || blocked) throw Error(result + ', blocked=' + blocked);
  console.log({ ...JSON.parse(result), chrome: browser.version(), blocked });
} finally { await browser.close(); }
