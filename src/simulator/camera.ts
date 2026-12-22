// Shading simulator: a camera as arithmetic – scene light → iris → BT.709 curve → the paint model of
// Touch Shading (src/shading/model.ts) → knee → 8 bit. No DOM (test/simulator.test.ts).
//
// A camera differs from the reference in two ways: `matrix`, how its colour filters see the scene
// (linear, rows add up to 1 so grey stays grey), and `bias`, how far its paint is off when the knobs
// stand at the centre. Both are chosen, no real camera is modelled.

import { bt709Oetf } from '../color';
import { FIELDS, applyChannel, channelPaint, type Paint, type PaintField } from '../shading/model';
import type { Scene } from './scene';

/** Knobs of the control panel, bus scale 0 … 255 as in src/shading/model.ts; the knee runs 0 … 100. */
export const CONTROL_IDS = ['iris', 'masterBlack', 'blackR', 'blackB', 'whiteR', 'whiteB', 'masterGamma', 'knee', 'saturation', 'hue'] as const;
export type ControlId = (typeof CONTROL_IDS)[number];
export type Controls = Record<ControlId, number>;

/** Iris value of the nominal exposure (white field of the chart at about 90 %). */
export const IRIS_NOMINAL = 160;
export const RANGE: Record<ControlId, { min: number; max: number; centre: number }> = {
  iris: { min: 0, max: 255, centre: IRIS_NOMINAL },
  knee: { min: 0, max: 100, centre: 0 },
  ...(Object.fromEntries((['masterBlack', 'blackR', 'blackB', 'whiteR', 'whiteB', 'masterGamma', 'saturation'] as const).map((f) => [f, { min: FIELDS[f].min, max: FIELDS[f].max, centre: FIELDS[f].centre }])) as Record<'masterBlack' | 'blackR' | 'blackB' | 'whiteR' | 'whiteB' | 'masterGamma' | 'saturation', { min: number; max: number; centre: number }>),
  hue: { min: -45, max: 45, centre: 0 },
};
export const NEUTRAL: Controls = Object.fromEntries(CONTROL_IDS.map((c) => [c, RANGE[c].centre])) as Controls;
export const clampControl = (c: ControlId, v: number) => Math.max(RANGE[c].min, Math.min(RANGE[c].max, Math.round(v)));

/** Offsets against the centre of the knobs. */
export type Bias = Partial<Record<Exclude<ControlId, 'iris' | 'knee'>, number>>;

export type CameraId = 'A' | 'B' | 'C';
export type M3 = readonly [number, number, number, number, number, number, number, number, number];
/** Colour filters of the makes, chosen: B a little more colourful with cooler greens, C flatter. */
export const MATRIX: Record<CameraId, M3> = {
  A: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  B: [1.05, -0.05, 0, -0.02, 1.04, -0.02, 0.01, -0.06, 1.05],
  C: [0.94, 0.05, 0.01, 0.03, 0.95, 0.02, 0.01, 0.05, 0.94],
};
/** The reference camera: neutral, black slightly above 0 (guide.ts GUIDE_TOL.blackLo … blackHi). */
export const REF_BLACK = 10;

/** Light on the scene: factor per channel (linear), 1 = nominal. */
export type Light = readonly [number, number, number];
export const DAY: Light = [1, 1, 1];

/** Exposure factor of the iris: 32 steps per stop, nominal at 160, closed at 0 (below 32 it shuts fast). */
export function exposure(iris: number): number {
  if (iris <= 0) return 0;
  const shut = iris < 32 ? (iris / 32) ** 2 : 1;
  return 0.886 * Math.pow(2, (iris - IRIS_NOMINAL) / 32) * shut;
}

export const KNEE_POINT = 0.92;
/** Knee: above the knee point the slope drops, from 1 (0) down to 0.05 (100). */
export function knee(v: number, amount: number): number {
  return v <= KNEE_POINT ? v : KNEE_POINT + (v - KNEE_POINT) * (1 - 0.0095 * amount);
}

/** Effective paint of a camera: knobs plus its own offsets. */
export function effectivePaint(c: Controls, bias: Bias): Paint {
  const p: Paint = {};
  for (const f of ['masterBlack', 'blackR', 'blackB', 'whiteR', 'whiteB', 'masterGamma', 'saturation', 'hue'] as const) p[f as PaintField] = c[f] + (bias[f] ?? 0);
  return p;
}

const KR = 0.2126, KB = 0.0722, KG = 1 - KR - KB;
const LUT_N = 8192, LUT_MAX = 2.5;

/** ±1 code of fixed pattern noise, so that a flat field is a thin band on the scope and not one line. */
const NOISE = (() => {
  const n = new Float32Array(4099);
  let s = 0x2f6e2b1;
  for (let i = 0; i < n.length; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; n[i] = (s / 2 ** 32 - 0.5) * 1.6; }
  return n;
})();

export interface CameraSetup { controls: Controls; bias: Bias; matrix: M3; light: Light }

/** Picture of one camera: RGBA, 8 bit full range (0 = 0 %, 255 = 100 %). */
export function renderCamera(scene: Scene, cam: CameraSetup, out: Uint8ClampedArray = new Uint8ClampedArray(scene.w * scene.h * 4)): Uint8ClampedArray {
  const { controls, light, matrix: m } = cam, paint = effectivePaint(controls, cam.bias);
  const e = exposure(controls.iris), k = LUT_N / LUT_MAX;
  const lut = (['r', 'g', 'b'] as const).map((ch) => {
    const cp = channelPaint(paint, ch), t = new Float32Array(LUT_N + 1);
    for (let i = 0; i <= LUT_N; i++) t[i] = knee(applyChannel(bt709Oetf((i / k) * e), cp), controls.knee);
    return t;
  });
  const [lr, lg, lb] = lut, d = scene.data;
  const sat = (paint.saturation ?? 128) / 128, hue = ((paint.hue ?? 0) * Math.PI) / 180;
  const c = Math.cos(hue) * sat, s = Math.sin(hue) * sat, colour = sat !== 1 || hue !== 0;
  const at = (v: number) => (v <= 0 ? 0 : v >= LUT_MAX ? LUT_N : (v * k + 0.5) | 0);
  for (let i = 0, o = 0; o < out.length; i += 3, o += 4) {
    const x = d[i] * light[0], y = d[i + 1] * light[1], z = d[i + 2] * light[2];
    let r = lr[at(m[0] * x + m[1] * y + m[2] * z)], g = lg[at(m[3] * x + m[4] * y + m[5] * z)], b = lb[at(m[6] * x + m[7] * y + m[8] * z)];
    if (colour) {
      // Cb/Cr scaled and turned as in model.ts applyPaint(), BT.709 weights
      const l = KR * r + KG * g + KB * b, cb = (b - l) / (2 * (1 - KB)), cr = (r - l) / (2 * (1 - KR));
      r = l + 2 * (1 - KR) * (cb * s + cr * c); b = l + 2 * (1 - KB) * (cb * c - cr * s); g = (l - KR * r - KB * b) / KG;
    }
    out[o] = r * 255 + NOISE[(i * 7 + 1) % 4099]; out[o + 1] = g * 255 + NOISE[(i * 7 + 1) % 4099]; out[o + 2] = b * 255 + NOISE[(i * 7 + 1) % 4099];
    out[o + 3] = 255;
  }
  return out;
}

/** The reference camera (camera 1), always painted correctly. */
export const referenceSetup = (kneeAmount = 0): CameraSetup => ({
  controls: { ...NEUTRAL, knee: kneeAmount }, bias: { masterBlack: REF_BLACK }, matrix: MATRIX.A, light: DAY,
});
