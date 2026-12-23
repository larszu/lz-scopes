import { readFileSync } from 'node:fs';
import { build, defineConfig, type Plugin, type Rollup } from 'vite';

// The shading simulator as one file that also runs from file:// (npm run build:simulator):
// dist-simulator/shading-simulator.html, scripts, styles, pictures, fonts and the whole LZ Scopes for the
// laptop inside, no requests.

import { assertLicenceMode } from './scripts/licence-build-mode.mjs';
// Standalone simulator is a public learning asset, not a commercial desktop package.
if (assertLicenceMode()) throw Error('Build the public standalone simulator in a separate legacy checkout.');
const OUT = 'dist-simulator', pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
const icon = () => `data:image/svg+xml;base64,${readFileSync('public/icons/favicon.svg').toString('base64')}`;

/** One page of the bundle with its script and style sheet inside. There is nothing to preload, Vite's placeholder for it goes. */
function onePage(bundle: Rollup.OutputBundle, page: string, unused: RegExp | null = null): string {
  const p = bundle[page];
  if (p?.type !== 'asset') throw new Error(`${page} missing in the bundle`);
  let html = String(p.source).replace(/\s*<script type="module"[^>]*><\/script>/g, '').replace(/\s*<link rel="(?:stylesheet|modulepreload)"[^>]*>/g, '');
  for (const [name, f] of Object.entries(bundle)) {
    if (name === page) continue;
    if (f.type === 'chunk' && f.isEntry) html = html.replace('</body>', () => `<script type="module">${f.code.replace(/__VITE_PRELOAD__\w*/g, 'void 0').replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--')}</script>\n  </body>`);
    else if (name.endsWith('.css')) html = html.replace('</head>', () => `<style>${String((f as Rollup.OutputAsset).source)}</style>\n  </head>`);
    else if (!unused?.test(name)) throw new Error(`${name} is not inlined`);
  }
  return html;
}
const single = { target: 'es2022', assetsInlineLimit: 40_000_000, cssCodeSplit: false, modulePreload: false, chunkSizeWarningLimit: 60_000 } as const;

/** LZ Scopes as a page of text. The laptop is fed by the game: worker and worklets belong to the bridge and to live sound. */
async function scopesPage(): Promise<string> {
  const r = await build({
    configFile: false, base: './', publicDir: false, logLevel: 'warn', define: { __APP_VERSION__: JSON.stringify(pkg.version) },
    build: { ...single, write: false, rollupOptions: { input: 'index.html', output: { codeSplitting: false } } },
  }) as Rollup.RollupOutput;
  return onePage(Object.fromEntries(r.output.map((o) => [o.fileName, o])), 'index.html', /(frameWorker|\.worklet|worklet)[^/]*\.js$/)
    .replace(/\s*<link rel="(?:icon|apple-touch-icon|canonical|manifest)"[^>]*>/g, '').replace(/\s*<meta (?:property|name)="(?:og|twitter):[^>]*>/g, '').replace(/\s*<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '')
    .replace('<head>', '<head><script>window.__lzSimFeed = true</script>');
}

function inlinePage(): Plugin {
  return {
    name: 'inline-simulator', enforce: 'post',
    async load(id) { return id.replace(/\\/g, '/').endsWith('/src/simulator/laptop/page.ts') ? `const page = ${JSON.stringify(await scopesPage()).replace(/\u2028|\u2029/g, '')}; export const appPage = async () => page;` : null; },
    generateBundle(_o, bundle) {
      const html = onePage(bundle, 'simulator.html').replace(/href="[^"]*favicon\.svg"/, () => `href="${icon()}"`).replace('./about.html', 'https://larszu.github.io/lz-scopes/about.html');
      for (const name of Object.keys(bundle)) delete bundle[name];
      this.emitFile({ type: 'asset', fileName: 'shading-simulator.html', source: html });
    },
  };
}

export default defineConfig({
  base: './',
  publicDir: false,
  plugins: [inlinePage()],
  define: { __SIM_STANDALONE__: 'true' },
  build: { ...single, outDir: OUT, rollupOptions: { input: 'simulator.html', output: { codeSplitting: false } } },
});
