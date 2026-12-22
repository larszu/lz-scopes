// Shading simulator, entry of simulator.html: the game in the studio, or the flat exercises where the
// browser has no WebGL 2 or somebody prefers them. Without a graphics chip the game only starts when asked for.

import '../ui/tokens.css';
import { t } from '../i18n';
import { APP_URL, STANDALONE, asked3d, graphics, switchView, wantedView } from './view';

const flat = () => import('./main');

const chip = wantedView() === '3d' ? graphics() : 'none';
if (chip === 'chip' || (chip === 'soft' && asked3d())) {
  document.title = `${t('shplay.title')} · LZ Scopes`;
  try {
    const [{ startGame }, { openConcert, openFilm }, { appPage }] = await Promise.all([import('./game3d'), import('./line'), import('./laptop/page')]);
    const game = await startGame(document.getElementById('sim')!, { app: STANDALONE ? { html: appPage } : { url: APP_URL }, appUrl: APP_URL, flat: () => switchView('2d'), footage: openFilm, concert: openConcert, light: chip === 'soft' });
    // the page tests look into the game from outside
    if (import.meta.env.DEV || new URLSearchParams(location.search).has('probe')) Object.assign(window, { game });
  } catch (e) {
    console.warn('the game cannot start:', e);
    document.getElementById('sim')!.replaceChildren();
    await flat();
  }
} else await flat();
