/** Set by vite.simulator.config.ts for the single-file build. */
declare const __SIM_STANDALONE__: boolean | undefined;
export const STANDALONE = typeof __SIM_STANDALONE__ !== 'undefined' && __SIM_STANDALONE__;
export const APP_URL = STANDALONE ? 'https://larszu.github.io/lz-scopes/' : './index.html';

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

/** Software, touch and public links default to the lighter 3D renderer. */
export function launchMode(o: {
  publicWeb: boolean; chip: ReturnType<typeof graphics>; compact: boolean; quality?: string | null;
}): 'unsupported' | 'light' | 'full' {
  if (o.chip === 'none') return 'unsupported';
  if (o.chip === 'soft' || o.compact || o.quality === 'light') return 'light';
  return o.publicWeb && o.quality !== 'full' ? 'light' : 'full';
}
