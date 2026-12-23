// Monitor positions in bottom-up pixels, with a separate lower display (UMD) for every source.
import type { InputId, Lamp, MixerState, RouterState, SourceId } from '../contract';
import { tallies } from '../devices/mixer';

export const WALL_WIDTH = 1280, WALL_HEIGHT = 720;
export type WallId = 'multi1' | 'multi2';
export interface WallTile { id: SourceId | InputId; x: number; y: number; w: number; h: number; label: string; umd: number }
const tile = (id: WallTile['id'], x: number, y: number, w: number, h: number, label: string): WallTile => ({ id, x, y, w, h, label, umd: w === 640 ? 32 : 22 });
/** The right-hand monitor shows the two actual mixer buses and every camera plus the production sources. */
export const WALL: Record<WallId, readonly WallTile[]> = {
  multi1: [tile('clean', 0, 360, 640, 360, 'CLEAN'), tile('aux', 640, 360, 640, 360, 'AUX'), tile('split', 0, 0, 640, 360, 'SHADING SPLIT'), tile('bars', 640, 0, 640, 360, 'BARS')],
  multi2: [tile('pvw', 0, 360, 640, 360, 'PREVIEW'), tile('pgm', 640, 360, 640, 360, 'PROGRAMME'),
    ...(['cam1', 'cam2', 'cam3', 'cam4'] as const).map((id, i) => tile(id, i * 320, 180, 320, 180, `CAM ${i + 1}`)),
    tile('lyrics', 0, 0, 320, 180, 'LYRICS'), tile('gfx', 320, 0, 320, 180, 'GRAPHICS'), tile('line1', 640, 0, 320, 180, 'VT / LINE 1'), tile('line2', 960, 0, 320, 180, 'LINE 2')],
};
/** Image rectangle in local normalized, bottom-up coordinates: contain 16:9 above the UMD. */
export function wallPicture(t: WallTile): [number, number, number, number] {
  const h = Math.min(t.h - t.umd, t.w * 9 / 16), w = h * 16 / 9;
  return [(t.w - w) / (2 * t.w), (t.umd + (t.h - t.umd - h) / 2) / t.h, w / t.w, h / t.h];
}
export function wallLamp(id: WallTile['id'], m: MixerState, r: Pick<RouterState, 'out'>): Lamp {
  if (id === 'pgm') return 'air';
  if (id === 'pvw') return 'preview';
  if (id === 'clean' || id === 'split') return 'off';
  return tallies(m, r)[id === 'aux' ? m.aux : id as SourceId] ?? 'off';
}
