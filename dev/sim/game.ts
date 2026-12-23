// Work bench: the whole game next to the running dev server of LZ Scopes.
import '../../src/ui/tokens.css';
import { startGame } from '../../src/simulator/game3d';
import { openConcert, openFilm } from '../../src/simulator/line';
const game = await startGame(document.getElementById('sim')!, { app: { url: '/index.html' }, appUrl: '/index.html', flat: () => { location.href = '/simulator.html?view=2d'; }, footage: openFilm, concert: openConcert, light: new URLSearchParams(location.search).has('light') });
Object.assign(window, { game });
