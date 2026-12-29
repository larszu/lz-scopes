import '../ui/tokens.css';
import { t } from '../i18n';
import { APP_URL, STANDALONE, graphics, launchMode } from './view';

const host = document.getElementById('sim')!;
const url = new URL(location.href);
const failed = url.searchParams.has('graphicsError');
const chip = failed ? 'none' : graphics();
const compact = matchMedia('(pointer: coarse)').matches;
const mode = launchMode({
  publicWeb: !STANDALONE && location.hostname === 'larszu.github.io',
  chip, compact, quality: url.searchParams.get('quality'),
});
document.title = `${t('shplay.title')} · LZ Scopes`;
if (mode === 'unsupported') {
  const panel = document.createElement('main');
  panel.style.cssText = 'max-width:34rem;margin:14vh auto;padding:2rem;font:1.15rem/1.6 system-ui';
  const heading = document.createElement('h1'), note = document.createElement('p');
  heading.textContent = t('shplay.title');
  note.textContent = t(failed ? 'shplay.graphicsError' : 'shplay.webgl');
  const retry = document.createElement('button'), back = document.createElement('a');
  retry.textContent = t('shplay.retry');
  retry.style.cssText = 'padding:.75rem;margin-right:1rem;font:inherit;cursor:pointer';
  retry.onclick = () => {
    url.searchParams.delete('graphicsError');
    url.searchParams.set('quality','light');
    location.replace(url.href);
  };
  back.href = APP_URL;
  back.textContent = 'LZ Scopes';
  panel.append(heading, note, retry, back);
  host.append(panel);
} else {
  let leaving = false;
  function recover(error: unknown) {
    if (leaving) return;
    leaving = true;
    console.warn('3D simulator unavailable', error);
    // Navigation disposes the renderer, audio, input listeners and laptop together.
    if (mode === 'light') url.searchParams.set('graphicsError','1');
    url.searchParams.set('quality','light');
    location.replace(url.href);
  }
  host.addEventListener('webglcontextlost', e => {
    if (e.target instanceof HTMLCanvasElement && e.target.matches('canvas.view')) recover('WebGL context lost');
  }, true);
  try {
    const [{ startGame }, { openConcert, openFilm }, { appPage }] = await Promise.all([import('./game3d'), import('./line'), import('./laptop/page')]);
    const game = await startGame(host, { app: STANDALONE ? { html: appPage } : { url: APP_URL }, appUrl: APP_URL, footage: openFilm, concert: openConcert, light: mode === 'light', qualitySwitch: chip === 'chip' && !compact, onFailure: recover });
    if (import.meta.env.DEV || new URLSearchParams(location.search).has('probe')) Object.assign(window, { game });
  } catch (e) { recover(e); }
}
