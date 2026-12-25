import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { assertLicenceMode } from './scripts/licence-build-mode.mjs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

// Dev: UI on 4191, bridge (server/index.mjs --dev) on 4192.
const officialPaidBuild = assertLicenceMode();
export default defineConfig({
  plugins: [{ name: 'licence-build-mode', generateBundle() { this.emitFile({ type: 'asset', fileName: 'licence-build.json', source: JSON.stringify({ officialPaidBuild }) }); } }],
  // Relative asset paths: works at / (bridge, Electron) and under /lz-scopes/ (GitHub Pages).
  base: './',
  server: {
    port: 4191,
    strictPort: true,
    proxy: {
      '/stream': { target: 'ws://127.0.0.1:4192', ws: true },
      '/api': 'http://127.0.0.1:4192',
      '/out': { target: 'http://127.0.0.1:4192', ws: true },
      '/control': { target: 'ws://127.0.0.1:4192', ws: true },
      '/meter': { target: 'ws://127.0.0.1:4192', ws: true },
      '/clock': { target: 'ws://127.0.0.1:4192', ws: true },
    },
  },
  // two pages: the app and the shading simulator (src/simulator)
  build: { target: 'es2022', rollupOptions: { input: ['index.html', 'simulator.html'] } },
  // version for Settings → Über / Lizenzen (src/menu/pages.ts)
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
});
