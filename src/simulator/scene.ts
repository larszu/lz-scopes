// Shading simulator: the scene both cameras look at, drawn by calculation (no foreign pictures, no
// DOM, test/simulator.test.ts). Values are linear light with BT.709 primaries, 1 = a perfect
// diffuse white under the nominal light. A stylised presenter stands next to a 24-field colour
// chart and an 18 % grey card; the "window" scene adds a window that is brighter than white.
//
// The chart fields are the published BabelColor averages (src/match/chartRef.ts), the layout is the
// `classic24` description (src/colormatch/charts.ts) with a gap around the fields.

import { chartReference } from '../match/chartRef';
import { bt709InverseOetf } from '../color';

export type SceneId = 'studio' | 'window';
export type RegionId = 'white' | 'black' | 'grey' | 'skin' | 'window';
/** x0, y0, x1, y1 as fractions of the picture */
export type Rect = [number, number, number, number];
type Lin = [number, number, number];

/** The scene is laid out on a 16 × 9 grid. */
const GW = 16, GH = 9;
const CHART = { x: 0.7, y: 0.75, w: 5.7, h: 3.8 };
const CELL_W = CHART.w / 6, CELL_H = CHART.h / 4, GAP = 0.09;
const CARD = { x: 1.75, y: 5.2, w: 3.6, h: 2.5 };
const WIN = { x: 13.0, y: 0.9, w: 2.4, h: 4.2 };

const lin = (r: number, g: number, b: number): Lin => [bt709InverseOetf(r), bt709InverseOetf(g), bt709InverseOetf(b)];
const scale = (a: Lin, f: number): Lin => [a[0] * f, a[1] * f, a[2] * f];
const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Chart fields in linear BT.709 (negative parts of colours outside the gamut are cut, as in the signal). */
export const CHART_LIN: Lin[] = chartReference({ gamut: '709', transfer: 'linear', hlgLw: 1000 }).patches
  .map((p) => (p as number[]).map((v) => Math.max(0, v)) as Lin);

export const GREY_CARD = 0.18;
const SKIN = lin(0.74, 0.57, 0.48), HAIR = lin(0.2, 0.15, 0.13), SHIRT = lin(0.24, 0.36, 0.45), JACKET = lin(0.17, 0.18, 0.21);
const LIP = lin(0.62, 0.36, 0.35), EYE_WHITE = lin(0.8, 0.79, 0.77), DARK: Lin = [0.012, 0.012, 0.012];

const ell = (x: number, y: number, cx: number, cy: number, rx: number, ry: number) => Math.hypot((x - cx) / rx, (y - cy) / ry);
const inBox = (x: number, y: number, b: { x: number; y: number; w: number; h: number }, pad = 0) =>
  x >= b.x - pad && x <= b.x + b.w + pad && y >= b.y - pad && y <= b.y + b.h + pad;

function background(x: number, y: number, id: SceneId): Lin {
  // studio wall: neutral-cool grey, two soft pools of light, darker floor edge
  const glow = Math.exp(-(((x - 10.2) / 4.6) ** 2) - ((y - 3.4) / 3.4) ** 2);
  const side = Math.exp(-(((x - 1.5) / 3.4) ** 2) - ((y - 0.5) / 5) ** 2);
  let c: Lin = scale([0.045, 0.056, 0.075], 0.55 + 1.5 * glow + 0.5 * side);
  const panel = Math.abs(((x + 0.4) % 2.6) - 1.3) > 1.27 ? 0.72 : 1; // joints of the wall panels
  c = scale(c, panel);
  if (y > 8.1) c = scale([0.03, 0.028, 0.027], 1 + 0.6 * glow);
  if (id === 'window' && inBox(x, y, WIN, 0.13)) {
    if (!inBox(x, y, WIN) || Math.abs(x - WIN.x - WIN.w / 2) < 0.06 || Math.abs(y - WIN.y - 2.1) < 0.06) return [0.1, 0.095, 0.09];
    return windowLight(x, y);
  }
  return c;
}

/** Sky with clouds: 1.1 … 1.7 times diffuse white, so it clips without the knee. */
function windowLight(x: number, y: number): Lin {
  const u = (x - WIN.x) / WIN.w, v = (y - WIN.y) / WIN.h;
  const cloud = 0.5 + 0.5 * Math.sin(5 * u + 3 * Math.sin(4 * v + 1)) * Math.cos(6 * v - 2 * u);
  const l = 1.12 + 0.58 * smooth(0.15, 0.9, cloud);
  return [l * 0.965, l * 0.99, l];
}

function person(x: number, y: number): Lin | null {
  const cx = 10.3, hx = x - cx;
  // key light from the left, soft falloff to the right
  const key = 1.06 - 0.3 * smooth(-0.2, 1.5, hx) + 0.03 * smooth(0.6, -1.2, hx);
  const face = ell(x, y, cx, 3.05, 1.28, 1.72);
  // eyes, brows, nose, mouth
  if (face < 1) {
    for (const s of [-1, 1]) {
      const ex = cx + s * 0.5;
      if (ell(x, y, ex, 2.86, 0.105, 0.115) < 1) return ell(x, y, ex - 0.035, 2.82, 0.03, 0.03) < 1 ? scale(EYE_WHITE, 1.1) : DARK;
      if (ell(x, y, ex, 2.87, 0.23, 0.13) < 1) return scale(EYE_WHITE, key);
      if (Math.abs(x - ex) < 0.3 && Math.abs(y - 2.52 - 0.35 * (x - ex) ** 2) < 0.05) return HAIR;
    }
    // a light smile: the mouth follows an arc that rises to the corners
    const mouth = 4.06 - 0.5 * hx * hx;
    if (Math.abs(hx) < 0.46 && Math.abs(y - mouth) < 0.085 * Math.sqrt(1 - (hx / 0.46) ** 2)) return scale(LIP, key * (Math.abs(y - mouth) < 0.014 ? 0.45 : 1));
    // fringe
    if (y < 1.98 + 0.34 * Math.sin(hx * 1.5 + 0.6)) return scale(HAIR, 1 + 0.5 * key * smooth(0.6, -0.9, hx));
    let s = scale(SKIN, key * (1 - 0.2 * smooth(0.78, 1, face)));
    const nose = ell(x, y, cx + 0.08, 3.38, 0.16, 0.3);
    if (nose < 1) s = scale(s, 1 - 0.12 * smooth(1, 0.5, nose) * (hx > 0.03 ? 1 : 0));
    return s;
  }
  if (ell(x, y, cx, 2.55, 1.5, 1.72) < 1 && y < 3.7) return scale(HAIR, 0.85 + 0.5 * smooth(0.4, -1.4, hx));
  for (const s of [-1, 1]) if (ell(x, y, cx + s * 1.3, 3.15, 0.2, 0.34) < 1) return scale(SKIN, key * 0.85);
  // neck, shirt, jacket
  const shoulder = 5.2 + 0.09 * hx * hx + Math.max(0, Math.abs(hx) - 2.1) ** 2 * 1.9;
  if (Math.abs(hx) < 0.68 && y > 4 && y < 5.5 + 0.55 * (1 - Math.abs(hx) / 0.68)) return scale(SKIN, key * (y < 4.95 ? 0.72 : 0.86));
  if (y > shoulder && Math.abs(hx) < 3.35) {
    const lapel = 0.95 - (y - 5.3) * 0.17;
    const shade = 0.75 + 0.4 * smooth(2.2, -2.4, hx);
    if (Math.abs(hx) < lapel) return scale(SHIRT, shade * (Math.abs(hx) < 0.035 ? 0.7 : 1));
    if (Math.abs(Math.abs(hx) - lapel) < 0.05) return scale(JACKET, 0.5);
    return scale(JACKET, shade * 1.25);
  }
  return null;
}

/** Linear light at one point of the grid. */
export function sceneAt(x: number, y: number, id: SceneId): Lin {
  if (inBox(x, y, CHART, 0.14)) {
    const cxi = Math.min(5, Math.max(0, Math.floor((x - CHART.x) / CELL_W))), cyi = Math.min(3, Math.max(0, Math.floor((y - CHART.y) / CELL_H)));
    const fx = x - CHART.x - cxi * CELL_W, fy = y - CHART.y - cyi * CELL_H;
    if (fx > GAP && fx < CELL_W - GAP && fy > GAP && fy < CELL_H - GAP) return CHART_LIN[cyi * 6 + cxi];
    return DARK;
  }
  if (inBox(x, y, CARD)) return [GREY_CARD, GREY_CARD, GREY_CARD];
  if (inBox(x, y, CARD, 0.05)) return [0.5, 0.5, 0.5];
  // stand of the cards
  if (Math.abs(x - 3.55) < 0.07 && y > 4.6) return [0.02, 0.02, 0.022];
  return person(x, y) ?? background(x, y, id);
}

export interface Scene { id: SceneId; w: number; h: number; /** linear RGB, 3 floats per pixel */ data: Float32Array }

/** Render the scene with 2 × 2 samples per pixel. */
export function renderScene(id: SceneId, w: number, h: number): Scene {
  const data = new Float32Array(w * h * 3), off = [0.25, 0.75];
  for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 3) {
    let r = 0, g = 0, b = 0;
    for (const dy of off) for (const dx of off) {
      const c = sceneAt(((x + dx) / w) * GW, ((y + dy) / h) * GH, id);
      r += c[0]; g += c[1]; b += c[2];
    }
    data[o] = r / 4; data[o + 1] = g / 4; data[o + 2] = b / 4;
  }
  return { id, w, h, data };
}

const rect = (x: number, y: number, w: number, h: number): Rect => [x / GW, y / GH, (x + w) / GW, (y + h) / GH];

/** Measuring area of one chart field (0 … 23), inside its edges. */
export function patchRect(i: number): Rect {
  const c = i % 6, r = Math.floor(i / 6), m = GAP + 0.08;
  return rect(CHART.x + c * CELL_W + m, CHART.y + r * CELL_H + m, CELL_W - 2 * m, CELL_H - 2 * m);
}

/** Measuring areas used by the exercises. */
export const REGIONS: Record<RegionId, Rect> = {
  white: patchRect(18),
  black: patchRect(23),
  grey: rect(CARD.x + 0.2, CARD.y + 0.2, CARD.w - 0.4, CARD.h - 0.4),
  skin: rect(9.42, 3.25, 0.6, 0.5),
  window: rect(WIN.x + 0.1, WIN.y + 0.1, WIN.w - 0.2, WIN.h - 0.2),
};
