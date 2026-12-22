import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

// The shading simulator as one file that also runs from file:// (npm run build:simulator):
// dist-simulator/shading-simulator.html, scripts, styles, fonts and logo inside, no requests.

const OUT = 'dist-simulator';

/** Put the one script and the one style sheet of the build into the page. There is nothing to preload, Vite's placeholder for it goes. */
function inlinePage(): Plugin {
  return {
    name: 'inline-simulator', enforce: 'post',
    generateBundle(_o, bundle) {
      const page = bundle['simulator.html'];
      if (page?.type !== 'asset') throw new Error('simulator.html missing in the bundle');
      let html = String(page.source);
      const icon = readFileSync('public/icons/lzm_favicon_48.png').toString('base64');
      html = html.replace(/href="[^"]*lzm_favicon_48\.png"/, () => `href="data:image/png;base64,${icon}"`)
        .replace('./about.html', 'https://larszu.github.io/lz-scopes/about.html')
        .replace(/\s*<script type="module"[^>]*><\/script>/g, '').replace(/\s*<link rel="(?:stylesheet|modulepreload)"[^>]*>/g, '');
      for (const [name, f] of Object.entries(bundle)) {
        if (name === 'simulator.html') continue;
        if (f.type === 'chunk') html = html.replace('</body>', () => `<script type="module">${f.code.replace(/__VITE_PRELOAD__\w*/g, 'void 0').replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--')}</script>\n  </body>`);
        else if (name.endsWith('.css')) html = html.replace('</head>', () => `<style>${String(f.source)}</style>\n  </head>`);
        else throw new Error(`${name} is not inlined`);
        delete bundle[name];
      }
      delete bundle['simulator.html'];
      this.emitFile({ type: 'asset', fileName: 'shading-simulator.html', source: html });
    },
  };
}

export default defineConfig({
  base: './',
  publicDir: false,
  plugins: [inlinePage()],
  define: { __SIM_STANDALONE__: 'true' },
  build: { target: 'es2022', outDir: OUT, assetsInlineLimit: 10_000_000, cssCodeSplit: false, modulePreload: false, chunkSizeWarningLimit: 20_000, rollupOptions: { input: 'simulator.html', output: { codeSplitting: false } } },
});
