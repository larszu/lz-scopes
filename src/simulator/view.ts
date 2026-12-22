// Shading simulator: which of the two views the page shows, the game or the flat exercises.

/** Set by vite.simulator.config.ts for the single-file build. */
declare const __SIM_STANDALONE__: boolean | undefined;
export const STANDALONE = typeof __SIM_STANDALONE__ !== 'undefined' && __SIM_STANDALONE__;
export const APP_URL = STANDALONE ? 'https://larszu.github.io/lz-scopes/' : './index.html';

export type SimView = '2d' | '3d';
const KEY = 'lz-scopes.simulator.view';
/** The address decides (?view=2d, or an exercise after #), then the last choice, otherwise the game. */
export function wantedView(url: Pick<Location, 'search' | 'hash'> = location, saved?: string | null): SimView {
  const q = new URLSearchParams(url.search).get('view');
  if (q === '2d' || q === '3d') return q;
  if (url.hash.length > 1) return '2d';
  if (saved === undefined) try { saved = localStorage.getItem(KEY); } catch { saved = null; }
  return saved === '2d' ? '2d' : '3d';
}
/** Remembers the choice and starts the page again with it. */
export function switchView(v: SimView) {
  try { localStorage.setItem(KEY, v); } catch { /* private mode: the address carries it */ }
  const u = new URL(location.href); u.hash = ''; u.searchParams.set('view', v); location.href = u.href;
}
