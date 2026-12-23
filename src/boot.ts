// ?out=… pattern generator, ?view=… output window, ?widget=… embeddable view, ?simfeed=1 inside the shading simulator, otherwise the scope app.
import { t } from './i18n';
import { inSimulator, prepare } from './simFeed';

const q = new URLSearchParams(location.search);
// own images and logo (IndexedDB, #52) first, so ?out=img:… finds its pattern
if (q.has('out')) import('./userPatterns').then((u) => u.loadUserPatterns()).catch(() => {}).then(() => import('./output')).then((m) => m.runOutputWindow());
else if (q.has('view')) import('./outputView').then((m) => m.runOutputView());
// ?widget=… embeddable single view (#238, src/widget.ts)
else if (q.has('widget')) import('./widget').then((m) => m.runWidget());
else if ((window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()) {
  // iOS/iPadOS app (ios/, docs/ios.md): native set-up around the same web app
  import('./native/ios').then(async (n) => { await n.beforeApp(); await import('./main'); n.afterApp(); });
} else if (inSimulator()) { prepare(); import('./main').catch(bootFailed); } // the laptop in the shading simulator
else import('./main').catch(bootFailed);

/** The scope app failed to load (a chunk missing, an error while starting): say so instead of an empty window. */
function bootFailed(e: unknown) {
  console.error(e);
  const box = document.createElement('div');
  box.setAttribute('role', 'alert');
  box.className = 'boot-failed';
  box.style.cssText = 'position:fixed;inset:0;display:grid;place-content:center;justify-items:center;gap:12px;padding:24px;font:15px system-ui,sans-serif;color:#e9ecf1;background:#0b0c0e;text-align:center';
  const msg = document.createElement('p');
  msg.textContent = t('boot.failed');
  const detail = document.createElement('code');
  detail.textContent = e instanceof Error ? e.message : String(e);
  detail.style.cssText = 'opacity:.7;max-width:60ch;overflow-wrap:anywhere';
  const btn = document.createElement('button');
  btn.textContent = t('boot.reload');
  btn.style.cssText = 'font:inherit;padding:10px 20px;border-radius:10px;border:0;cursor:pointer';
  btn.onclick = () => location.reload();
  box.append(msg, detail, btn);
  document.body.append(box);
}
