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
/** What draws in 3D here: nothing, the processor (remote desktop, virtual machine) or a graphics chip. */
export function graphics(): 'none' | 'soft' | 'chip' {
  try {
    const g = document.createElement('canvas').getContext('webgl2'); if (!g) return 'none';
    const info = g.getExtension('WEBGL_debug_renderer_info'), name = String(g.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : g.RENDERER));
    g.getExtension('WEBGL_lose_context')?.loseContext();
    return drawsSlowly(name) ? 'soft' : 'chip';
  } catch { return 'none'; }
}
export const drawsSlowly = (renderer: string): boolean => /swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer);
/** Somebody asked for the game, now or the last time. */
export function asked3d(): boolean { try { return new URLSearchParams(location.search).get('view') === '3d' || localStorage.getItem(KEY) === '3d'; } catch { return false; } }
/** Remembers the choice and starts the page again with it. */
export function switchView(v: SimView) {
  try { localStorage.setItem(KEY, v); } catch { /* private mode: the address carries it */ }
  const u = new URL(location.href); u.hash = ''; u.searchParams.set('view', v); location.href = u.href;
}

/** Public Pages and touch devices start with exercises. A saved preference
 * cannot put them into a crash loop. The public link only enables full optics by explicit desktop GPU opt-in. */
export function launchMode(o: {
  requested: boolean; explicit: boolean; optedIn: boolean; publicWeb: boolean;
  chip: ReturnType<typeof graphics>; compact: boolean; quality?: string | null;
}): '2d' | 'light' | 'full' {
  if (!o.requested || o.chip === 'none') return '2d';
  if (o.explicit && o.chip === 'chip' && !o.compact && o.quality === 'full') return 'full';
  if (o.explicit && o.quality === 'light') return 'light';
  if (o.publicWeb || o.compact) return o.explicit ? 'light' : '2d';
  if (o.chip === 'soft') return o.optedIn ? 'light' : '2d';
  return 'full';
}
