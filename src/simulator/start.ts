// The public web link must be usable even if starting a large WebGL scene
// terminates the browser tab. Keep the 3D game available by explicit choice.
import '../ui/tokens.css';
import { t } from '../i18n';
import { APP_URL, STANDALONE, asked3d, graphics, switchView, wantedView, launchMode } from './view';

const host = document.getElementById('sim')!;
const flat = () => import('./main');
const explicit = new URLSearchParams(location.search).get('view') === '3d';
const requested = wantedView() === '3d';
const chip = requested ? graphics() : 'none', compact = matchMedia('(pointer: coarse)').matches;
const mode = launchMode({
  requested, explicit, optedIn: asked3d(),
  publicWeb: !STANDALONE && location.hostname === 'larszu.github.io',
  chip, compact, quality: new URLSearchParams(location.search).get('quality'),
});

if (mode === '2d') await flat();
else {
  document.title = `${t('shplay.title')} · LZ Scopes`;
  // A clean navigation releases the animation loop, listeners, textures and
  // laptop iframe. Never reload the same failing scene on context loss.
  let leaving = false;
  function recover(error: unknown) {
    if (leaving) return;
    leaving = true;
    console.warn('3D simulator unavailable, opening exercises', error);
    const u = new URL(location.href);
    u.searchParams.set('view', '2d'); u.searchParams.delete('quality');
    location.replace(u.href);
  }
  host.addEventListener('webglcontextlost', e => {
    if (e.target instanceof HTMLCanvasElement && e.target.matches('canvas.view')) recover('WebGL context lost');
  }, true);
  try {
    const [{ startGame }, { openConcert, openFilm }, { appPage }] = await Promise.all([import('./game3d'), import('./line'), import('./laptop/page')]);
    const game = await startGame(host, { app: STANDALONE ? { html: appPage } : { url: APP_URL }, appUrl: APP_URL, flat: () => switchView('2d'), footage: openFilm, concert: openConcert, light: mode === 'light', qualitySwitch: chip === 'chip' && !compact, onFailure: recover });
    if (import.meta.env.DEV || new URLSearchParams(location.search).has('probe')) Object.assign(window, { game });
  } catch (e) { recover(e); }
}
