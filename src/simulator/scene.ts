// Shading simulator: the scene both cameras look at. Values are linear light with BT.709 primaries,
// 1 = a perfect diffuse white under the nominal light. The picture is a render of the portrait set of
// the tutorial films (scripts/simulator3d/studio.py): a presenter next to a board and a card with a
// plain 50 % surface. The 24 chart fields and the 18 % grey card are put on these surfaces here, so
// their values are exact and only the light on them comes from the render. The "window" scene has a
// window that is brighter than white. No DOM (test/simulator.test.ts).
//
// The chart fields are the published BabelColor averages (src/match/chartRef.ts), the layout is the
// `classic24` description (src/colormatch/charts.ts) with a gap around the fields.

import { chartReference } from '../match/chartRef';
import plates from './assets/plates.json';

/** `stage` moves and is mixed in stage.ts, the other two are one picture each. */
export type SceneId = 'studio' | 'window' | 'stage';
export type RegionId = 'white' | 'black' | 'grey' | 'skin' | 'window';
/** x0, y0, x1, y1 as fractions of the picture */
export type Rect = [number, number, number, number];
type Lin = [number, number, number];

/** Size of the rendered pictures and their encoding: linear = RANGE · (code / 255) ^ GAMMA. */
export const PLATE_W = 640, PLATE_H = 360;
const PLATE_RANGE = 2, PLATE_GAMMA = 2.4, SURFACE = 0.5;
export const PLATE_LIN = Float32Array.from({ length: 256 }, (_, i) => PLATE_RANGE * (i / 255) ** PLATE_GAMMA);

const CHART = plates.chart as Rect, CARD = plates.card as Rect, WIN = plates.window as Rect;
const CELL_W = (CHART[2] - CHART[0]) / 6, CELL_H = (CHART[3] - CHART[1]) / 4;
/** Black joint around each field, as a fraction of the picture width and height. */
const GAP_X = 0.0035, GAP_Y = GAP_X * (16 / 9);

/** Chart fields in linear BT.709 (negative parts of colours outside the gamut are cut, as in the signal). */
export const CHART_LIN: Lin[] = chartReference({ gamut: '709', transfer: 'linear', hlgLw: 1000 }).patches
  .map((p) => (p as number[]).map((v) => Math.max(0, v)) as Lin);

export const GREY_CARD = 0.18;
const JOINT: Lin = [0.012, 0.012, 0.012], GREY: Lin = [GREY_CARD, GREY_CARD, GREY_CARD];

const inside = (x: number, y: number, r: Rect) => x >= r[0] && x < r[2] && y >= r[1] && y < r[3];

/** Reflectance of the chart or the grey card at one point of the picture, null = neither of them. */
export function surfaceAt(x: number, y: number): Lin | null {
  if (inside(x, y, CHART)) {
    const c = Math.min(5, Math.floor((x - CHART[0]) / CELL_W)), r = Math.min(3, Math.floor((y - CHART[1]) / CELL_H));
    const fx = x - CHART[0] - c * CELL_W, fy = y - CHART[1] - r * CELL_H;
    return fx > GAP_X && fx < CELL_W - GAP_X && fy > GAP_Y && fy < CELL_H - GAP_Y ? CHART_LIN[r * 6 + c] : JOINT;
  }
  return inside(x, y, CARD) ? GREY : null;
}

export interface Scene { id: SceneId; w: number; h: number; /** linear RGB, 3 floats per pixel */ data: Float32Array }

/**
 * Scene from a rendered picture (RGBA or RGB, 8 bit, PLATE_W × PLATE_H), averaged over `step` × `step`
 * pixels. Pixels on the chart and the card get their colour with 3 × 3 samples.
 */
export function makeScene(id: SceneId, plate: ArrayLike<number>, step = 1): Scene {
  const ch = plate.length / (PLATE_W * PLATE_H), w = PLATE_W / step, h = PLATE_H / step;
  if (ch !== 3 && ch !== 4) throw new Error(`plate ${id}: ${plate.length} values`);
  const lin = PLATE_LIN;
  const data = new Float32Array(w * h * 3), off = [1 / 6, 1 / 2, 5 / 6];
  for (let y = 0; y < PLATE_H; y++) for (let x = 0; x < PLATE_W; x++) {
    const i = (y * PLATE_W + x) * ch, o = (Math.floor(y / step) * w + Math.floor(x / step)) * 3;
    let r = 0, g = 0, b = 0, n = 0;
    const px = x / PLATE_W, py = y / PLATE_H;
    if (inside(px, py, near(CHART)) || inside(px, py, near(CARD))) {
      for (const dy of off) for (const dx of off) {
        const s = surfaceAt((x + dx) / PLATE_W, (y + dy) / PLATE_H);
        if (s) { r += s[0] / SURFACE; g += s[1] / SURFACE; b += s[2] / SURFACE; n++; }
      }
    }
    const rest = 9 - n, k = 1 / (9 * step * step);
    data[o] += lin[plate[i]] * (r + rest) * k; data[o + 1] += lin[plate[i + 1]] * (g + rest) * k; data[o + 2] += lin[plate[i + 2]] * (b + rest) * k;
  }
  return { id, w, h, data };
}
const near = (r: Rect): Rect => [r[0] - 1 / PLATE_W, r[1] - 1 / PLATE_H, r[2] + 1 / PLATE_W, r[3] + 1 / PLATE_H];

const inset = (r: Rect, mx: number, my: number): Rect => [r[0] + mx, r[1] + my, r[2] - mx, r[3] - my];

/** Measuring area of one chart field (0 … 23), inside its edges. */
export function patchRect(i: number): Rect {
  const x = CHART[0] + (i % 6) * CELL_W, y = CHART[1] + Math.floor(i / 6) * CELL_H;
  return inset([x, y, x + CELL_W, y + CELL_H], GAP_X + 0.005, GAP_Y + 0.009);
}

/** Measuring areas used by the exercises. */
export const REGIONS: Record<RegionId, Rect> = {
  white: patchRect(18),
  black: patchRect(23),
  grey: inset(CARD, 0.012, 0.02),
  skin: [0.425, 0.48, 0.465, 0.555], // cheek on the side of the key light
  window: inset(WIN, 0.006, 0.01),
};
