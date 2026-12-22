// Shading simulator: exercises, measurement and grading. No DOM; test/simulator.test.ts proves that
// every exercise can be solved with its own knobs and does not start solved.
//
// Everything is measured in the 8-bit picture the scopes show, with frameStats() of the shading
// assistant. Where an exercise repeats one of its steps (black, black balance, grey, white, knee) the
// tolerance is the one of GUIDE_TOL (docs/research/shading-ablauf.md); the others are chosen here.

import { bt709Oetf } from '../color';
import { applyChannel, channelPaint } from '../shading/model';
import { cbcr, frameStats, GUIDE_TOL, type FrameStats } from '../shading/guide';
import { hueDelta } from '../skinTone';
import {
  DAY, MATRIX, NEUTRAL, RANGE, REF_BLACK, clampControl, effectivePaint, exposure, type Bias, type CameraId, type CameraSetup, type ControlId, type Controls, type Light,
} from './camera';
import { REGIONS, patchRect, type Rect, type RegionId, type SceneId } from './scene';
import { LAMPS, SKIN_WHITE, STAGE_TIME, faceRect, skinAt, type Lamp } from './stage';

export type ScopeKind = 'wave' | 'parade' | 'vector';

// ------------------------------------------------------------------ measurement

const KR = 0.2126, KB = 0.0722;
const DECODE = (px: ArrayLike<number>, i: number): [number, number, number] => [px[i] / 255, px[i + 1] / 255, px[i + 2] / 255];

export function measureRect(px: ArrayLike<number>, w: number, h: number, r: Rect): FrameStats {
  const x0 = Math.ceil(r[0] * w), y0 = Math.ceil(r[1] * h);
  return frameStats(px, w, DECODE, KR, KB, [x0, y0, Math.max(x0 + 1, Math.floor(r[2] * w)), Math.max(y0 + 1, Math.floor(r[3] * h))])!;
}

export interface Measured {
  white: FrameStats; black: FrameStats; grey: FrameStats; skin: FrameStats;
  frame: FrameStats;
  /** Y′ difference between bright and less bright parts of the window (10th to 90th percentile) */
  windowRange: number;
  /** Cb/Cr of the 18 colour fields */
  colours: [number, number][];
  irisClosed: boolean;
}

export function measure(px: ArrayLike<number>, w: number, h: number, iris: number): Measured {
  const at = (id: RegionId) => measureRect(px, w, h, REGIONS[id]);
  return {
    white: at('white'), black: at('black'), grey: at('grey'), skin: at('skin'),
    frame: frameStats(px, w, DECODE, KR, KB, [0, 0, w, h])!,
    windowRange: rangeOf(px, w, h, REGIONS.window),
    colours: Array.from({ length: 18 }, (_, i) => cbcr(measureRect(px, w, h, patchRect(i)))),
    irisClosed: exposure(iris) === 0,
  };
}

function rangeOf(px: ArrayLike<number>, w: number, h: number, r: Rect): number {
  const v: number[] = [];
  for (let y = Math.ceil(r[1] * h); y < r[3] * h; y++) for (let x = Math.ceil(r[0] * w); x < r[2] * w; x++) {
    const c = DECODE(px, (y * w + x) * 4);
    v.push(KR * c[0] + (1 - KR - KB) * c[1] + KB * c[2]);
  }
  v.sort((a, b) => a - b);
  // the lowest tenth is the window bars, so the range starts above them
  return v[Math.floor(v.length * 0.92)] - v[Math.floor(v.length * 0.25)];
}

/** Hue (degrees) and saturation (share of the vectorscope's chroma scale) of a mean, as in src/skinTone.ts. */
export function hueSat(m: FrameStats): { hue: number; sat: number } {
  const [cb, cr] = cbcr(m);
  return { hue: (Math.atan2(cr, cb) * 180) / Math.PI, sat: Math.hypot(cb, cr) / 0.5 };
}

// ------------------------------------------------------------------ criteria

export type CriterionId =
  | 'irisClosed' | 'whiteLevel' | 'blackLevel' | 'blackR' | 'blackB' | 'greyR' | 'greyB'
  | 'clip' | 'windowRange'
  | 'mWhite' | 'mWhiteR' | 'mWhiteB' | 'mBlack' | 'mBlackR' | 'mBlackB' | 'mGrey' | 'mHue' | 'mSat' | 'mColours';

export type Unit = '%' | '°' | '';
export interface Criterion {
  id: CriterionId;
  unit: Unit;
  target: number;
  tol: number;
  /** 'both' = target ± tol, 'max' = at most, 'min' = at least */
  mode: 'both' | 'max' | 'min';
  read: (m: Measured, ref: Measured) => number;
}

const pc = (v: number) => v * 100;
const rg = (s: FrameStats) => pc(s.r - s.g), bg = (s: FrameStats) => pc(s.b - s.g);
const both = (id: CriterionId, target: number, tol: number, read: Criterion['read'], unit: Unit = '%'): Criterion => ({ id, unit, target, tol, mode: 'both', read });
const T = GUIDE_TOL;

export const CRITERIA: Record<CriterionId, Criterion> = {
  irisClosed: { id: 'irisClosed', unit: '', target: 1, tol: 0, mode: 'min', read: (m) => (m.irisClosed ? 1 : 0) },
  whiteLevel: both('whiteLevel', pc(T.white), pc(T.whiteWin), (m) => pc(m.white.y)),
  blackLevel: both('blackLevel', pc((T.blackLo + T.blackHi) / 2), pc((T.blackHi - T.blackLo) / 2), (m) => pc(m.grey.y)),
  blackR: both('blackR', 0, pc(T.blackBal), (m) => rg(m.grey)),
  blackB: both('blackB', 0, pc(T.blackBal), (m) => bg(m.grey)),
  greyR: both('greyR', 0, pc(T.neutral), (m) => rg(m.grey)),
  greyB: both('greyB', 0, pc(T.neutral), (m) => bg(m.grey)),
  clip: { id: 'clip', unit: '%', target: pc(T.clip), tol: 0, mode: 'max', read: (m) => pc(m.frame.clip) },
  windowRange: { id: 'windowRange', unit: '%', target: 2.5, tol: 0, mode: 'min', read: (m) => pc(m.windowRange) },
  // differences to camera 1
  mWhite: both('mWhite', 0, 2, (m, r) => pc(m.white.y - r.white.y)),
  mWhiteR: both('mWhiteR', 0, 1.5, (m, r) => rg(m.white) - rg(r.white)),
  mWhiteB: both('mWhiteB', 0, 1.5, (m, r) => bg(m.white) - bg(r.white)),
  mBlack: both('mBlack', 0, 1.5, (m, r) => pc(m.black.y - r.black.y)),
  mBlackR: both('mBlackR', 0, 1, (m, r) => rg(m.black) - rg(r.black)),
  mBlackB: both('mBlackB', 0, 1, (m, r) => bg(m.black) - bg(r.black)),
  mGrey: both('mGrey', 0, 1.5, (m, r) => pc(m.grey.y - r.grey.y)),
  mHue: both('mHue', 0, 2, (m, r) => hueDelta(hueSat(m.skin).hue, hueSat(r.skin).hue), '°'),
  mSat: both('mSat', 0, 1.5, (m, r) => pc(hueSat(m.skin).sat - hueSat(r.skin).sat)),
  mColours: { id: 'mColours', unit: '%', target: 3, tol: 0, mode: 'max', read: (m, r) => pc(m.colours.reduce((s, c, i) => s + Math.hypot(c[0] - r.colours[i][0], c[1] - r.colours[i][1]), 0) / m.colours.length / 0.5) },
};

export interface CriterionResult { c: Criterion; value: number; /** distance to the allowed range, 0 = inside */ miss: number; ok: boolean }
export interface Grade { results: CriterionResult[]; ok: number; solved: boolean; /** 0 … 100 */ score: number }

export function check(c: Criterion, value: number): CriterionResult {
  const d = value - c.target;
  const miss = Math.max(0, c.mode === 'both' ? Math.abs(d) - c.tol : c.mode === 'max' ? d : -d);
  return { c, value, miss, ok: miss <= 1e-9 };
}

/** Grade from the measured values: a criterion loses points linearly and is worth nothing 5 units off. */
export function grade(ids: readonly CriterionId[], m: Measured, ref: Measured): Grade {
  const results = ids.map((id) => check(CRITERIA[id], CRITERIA[id].read(m, ref)));
  const ok = results.filter((r) => r.ok).length, solved = ok === results.length;
  const points = results.reduce((s, r) => s + (r.ok ? 1 : 0.7 * Math.max(0, 1 - r.miss / 5)), 0) / results.length;
  return { results, ok, solved, score: solved ? 100 : Math.min(99, Math.round(points * 100)) };
}

/** 3 stars without a hint, 2 with one, 1 with more; none after the solution was shown. */
export const starsFor = (hints: number, solutionShown: boolean): number => (solutionShown ? 0 : hints === 0 ? 3 : hints === 1 ? 2 : 1);

// ------------------------------------------------------------------ exercises

export type LevelId = 'iris' | 'black' | 'white' | 'knee' | 'match' | 'skin' | 'full' | 'live' | 'follow';
export interface Exercise {
  id: LevelId | 'free';
  scene: SceneId;
  camera: CameraId;
  bias: Bias;
  start: Controls;
  /** knobs this exercise offers */
  controls: readonly ControlId[];
  solution: Controls;
  criteria: readonly CriterionId[];
  /** measuring area marked in picture and scope */
  focus: readonly RegionId[];
  scope: ScopeKind;
  /** start with the magnifier on */
  loupe?: boolean;
  /** trace of camera 1 under the one of camera 2 */
  ghost: boolean;
  /** knee of camera 1 */
  refKnee: number;
  hints: number;
}

const LEVEL_KNEE = 82;
/** A camera that is painted right except for `off`. */
const offBy = (off: Bias): Bias => ({ ...off, masterBlack: REF_BLACK + (off.masterBlack ?? 0) });
/** Knob positions that undo `off`, plus what else has to change. */
const undo = (off: Bias, extra: Partial<Controls> = {}): Controls => {
  const c = { ...NEUTRAL };
  for (const [k, v] of Object.entries(off) as [keyof Bias, number][]) c[k] = clampControl(k, NEUTRAL[k] - v);
  return { ...c, ...extra };
};

/**
 * Saturation and hue that bring the colour filters of a make closest to camera 1 (found by search in
 * the chart fields and the skin, checked by the test). A small rest always remains: two different
 * matrices cannot be made equal with one saturation and one hue control.
 */
export const MATRIX_TRIM: Record<CameraId, { saturation: number; hue: number }> = {
  A: { saturation: 0, hue: 0 },
  B: { saturation: -6, hue: 1 },
  C: { saturation: 10, hue: -1 },
};
const withTrim = (cam: CameraId, off: Bias, extra: Partial<Controls> = {}): Controls => {
  const c = undo(off, extra), t = MATRIX_TRIM[cam];
  return { ...c, saturation: clampControl('saturation', c.saturation + t.saturation), hue: clampControl('hue', c.hue + t.hue) };
};

const MATCH_BASE: ControlId[] = ['iris', 'masterBlack', 'blackR', 'blackB', 'whiteR', 'whiteB', 'masterGamma'];
const MATCH_CRIT: CriterionId[] = ['mBlack', 'mBlackR', 'mBlackB', 'mWhite', 'mWhiteR', 'mWhiteB', 'mGrey'];

const OFF_BLACK: Bias = { masterBlack: 36, blackR: 16, blackB: -13 };
const OFF_WHITE: Bias = { whiteR: 30, whiteB: -36 };
const OFF_MATCH: Bias = { masterBlack: 22, blackR: -14, blackB: 12, whiteR: -22, whiteB: 26, masterGamma: 26 };
const OFF_SKIN: Bias = { saturation: -34, hue: 11 };
const OFF_FULL: Bias = { masterBlack: -14, blackR: 15, blackB: 16, whiteR: 24, whiteB: -28, masterGamma: -24, saturation: 26, hue: -9 };

const base = { camera: 'A' as CameraId, bias: offBy({}), ghost: false, refKnee: 0, hints: 2 };

export const LEVELS: Exercise[] = [
  {
    ...base, id: 'iris', scene: 'studio', start: { ...NEUTRAL, iris: 108 }, controls: ['iris'], solution: { ...NEUTRAL },
    criteria: ['whiteLevel'], focus: ['white'], scope: 'wave',
  },
  {
    ...base, id: 'black', scene: 'studio', bias: offBy(OFF_BLACK), start: { ...NEUTRAL }, controls: ['iris', 'masterBlack', 'blackR', 'blackB'],
    solution: undo(OFF_BLACK, { iris: 0 }), criteria: ['irisClosed', 'blackLevel', 'blackR', 'blackB'], focus: ['grey'], scope: 'parade', hints: 3,
  },
  {
    ...base, id: 'white', scene: 'studio', bias: offBy(OFF_WHITE), start: { ...NEUTRAL }, controls: ['whiteR', 'whiteB'],
    solution: undo(OFF_WHITE), criteria: ['greyR', 'greyB'], focus: ['grey'], scope: 'parade',
  },
  {
    ...base, id: 'knee', scene: 'window', start: { ...NEUTRAL }, controls: ['iris', 'knee'], solution: { ...NEUTRAL, knee: LEVEL_KNEE },
    criteria: ['clip', 'windowRange', 'whiteLevel'], focus: ['window'], scope: 'wave', refKnee: LEVEL_KNEE,
  },
  {
    ...base, id: 'match', scene: 'studio', bias: offBy(OFF_MATCH), start: { ...NEUTRAL, iris: 138 }, controls: MATCH_BASE,
    solution: undo(OFF_MATCH), criteria: MATCH_CRIT, focus: ['black', 'grey', 'white'], scope: 'parade', ghost: true, hints: 3,
  },
  {
    ...base, id: 'skin', scene: 'studio', camera: 'B', bias: offBy(OFF_SKIN), start: { ...NEUTRAL }, controls: ['saturation', 'hue'],
    solution: withTrim('B', OFF_SKIN), criteria: ['mHue', 'mSat', 'mColours'], focus: ['skin'], scope: 'vector', loupe: true, ghost: true,
  },
  {
    ...base, id: 'full', scene: 'studio', camera: 'B', bias: offBy(OFF_FULL), start: { ...NEUTRAL, iris: 181 }, controls: [...MATCH_BASE, 'saturation', 'hue'],
    solution: withTrim('B', OFF_FULL), criteria: [...MATCH_CRIT, 'mHue', 'mSat', 'mColours'], focus: ['black', 'grey', 'white', 'skin'], scope: 'parade', ghost: true, hints: 3,
  },
  {
    ...base, id: 'live', scene: 'window', start: { ...NEUTRAL, knee: LEVEL_KNEE }, controls: ['iris', 'whiteR', 'whiteB'],
    solution: { ...NEUTRAL, knee: LEVEL_KNEE }, criteria: ['whiteLevel', 'greyR', 'greyB'], focus: ['grey', 'white'], scope: 'parade', refKnee: LEVEL_KNEE,
  },
  {
    // the measuring area is the face of the artist, it moves (RUNS.follow.focus)
    ...base, id: 'follow', scene: 'stage', start: { ...NEUTRAL, iris: 128, knee: LEVEL_KNEE }, controls: ['iris', 'whiteR', 'whiteB'],
    solution: { ...NEUTRAL, knee: LEVEL_KNEE }, criteria: [], focus: [], scope: 'wave', ghost: true, refKnee: LEVEL_KNEE,
  },
];
export const levelById = (id: string): Exercise | undefined => LEVELS.find((l) => l.id === id);

export const setupOf = (e: Exercise, controls: Controls, light: Light = DAY): CameraSetup => ({ controls, bias: e.bias, matrix: MATRIX[e.camera], light });

/** Free practice: camera B or C with every knob off by a random amount (seeded, so a test can repeat it). */
export function freeExercise(seed: number, camera: 'B' | 'C', scene: SceneId): Exercise {
  let s = seed >>> 0;
  const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
  /** between a third of `max` and `max`, either direction: every knob is visibly off */
  const off = (max: number) => Math.round((max / 3 + rnd() * max * (2 / 3)) * (rnd() < 0.5 ? -1 : 1));
  const o: Bias = { masterBlack: off(26), blackR: off(18), blackB: off(18), whiteR: off(34), whiteB: off(34), masterGamma: off(30), saturation: off(36), hue: off(12) };
  const refKnee = scene === 'window' ? LEVEL_KNEE : 0;
  return {
    ...base, id: 'free', scene, camera, bias: offBy(o), start: { ...NEUTRAL, iris: 160 + off(32) },
    controls: [...MATCH_BASE, 'knee', 'saturation', 'hue'], solution: withTrim(camera, o, { knee: refKnee }),
    criteria: [...MATCH_CRIT, 'mHue', 'mSat', 'mColours', ...(scene === 'window' ? ['clip' as const] : [])],
    focus: ['black', 'grey', 'white', 'skin'], scope: 'parade', ghost: true, refKnee, hints: 0,
  };
}

/** Knobs that differ between two positions, in panel order. */
export const changed = (from: Controls, to: Controls, ids: readonly ControlId[]): ControlId[] => ids.filter((c) => from[c] !== to[c]);

// ------------------------------------------------------------------ live exercises

export const LIVE = {
  /** seconds on air */
  duration: 45,
  /** white level ± and R′−G′/B′−G′ ± that count as "good on air" (wider than when matching at rest) */
  level: 5, neutral: 2,
  /** share of the time needed to pass, and for 2 and 3 stars */
  pass: 0.6, two: 0.75, three: 0.88,
} as const;

/** Clouds pass and the sun comes out: brightness in stops and a warm/cool shift. Starts at the nominal light. */
export function liveStops(t: number): number { return -0.65 * Math.sin((2 * Math.PI * t) / 30) + 0.2 * Math.sin((2 * Math.PI * t) / 13); }
export function liveWarmth(t: number): number { return 0.17 * Math.sin((2 * Math.PI * t) / 40); }
export function liveLight(t: number): Light {
  const e = Math.pow(2, liveStops(t)), w = liveWarmth(t);
  return [e * (1 + w), e, e * (1 - w)];
}

/** Knobs that answer the light at time t: iris against the brightness, white R/B against the colour. */
export function liveIdeal(t: number, from: Controls): Controls {
  const w = liveWarmth(t), g = 0.886;
  // gain that brings the lit grey card back to the level it has under the nominal light
  const v0 = bt709Oetf(0.18 * g), gain = (k: number) => Math.round(128 + ((v0 / bt709Oetf(0.18 * g * k)) - 1) * 256);
  return { ...from, iris: clampControl('iris', 160 - 32 * liveStops(t)), whiteR: clampControl('whiteR', gain(1 + w)), whiteB: clampControl('whiteB', gain(1 - w)) };
}

export function liveOk(m: Measured): { level: boolean; neutral: boolean } {
  return {
    level: Math.abs(pc(m.white.y) - pc(T.white)) <= LIVE.level,
    neutral: Math.abs(rg(m.grey)) <= LIVE.neutral && Math.abs(bg(m.grey)) <= LIVE.neutral,
  };
}
export const liveStars = (share: number): number => (share >= LIVE.three ? 3 : share >= LIVE.two ? 2 : share >= LIVE.pass ? 1 : 0);

// ------------------------------------------------------------------ followspot

export const FOLLOW = {
  duration: STAGE_TIME,
  /** level of the skin in %, ± what counts as good, and how far its colour may be from the target (share of the vectorscope radius in %) */
  skin: 50, level: 6, tone: 5,
} as const;
/** The skin as it should look: its colour in white light at the wanted level (R′G′B′ 0 … 1). */
const SKIN_GOAL = (() => {
  let lo = 0, hi = 8;
  const at = (k: number) => SKIN_WHITE.map((v) => bt709Oetf(v * k)), y = (c: number[]) => KR * c[0] + (1 - KR - KB) * c[1] + KB * c[2];
  for (let i = 0; i < 40; i++) { const k = (lo + hi) / 2; if (y(at(k)) < FOLLOW.skin / 100) lo = k; else hi = k; }
  return at(lo);
})();
const skinColour = (r: number, g: number, b: number) => cbcr({ r, g, b, y: KR * r + (1 - KR - KB) * g + KB * b } as FrameStats);

/** Code value 0 … 1 of one channel of the face behind camera 2. */
const faceCode = (light: number, c: Controls, i: 0 | 1 | 2) => applyChannel(bt709Oetf(light * exposure(c.iris)), channelPaint(effectivePaint(c, offBy({})), (['r', 'g', 'b'] as const)[i]));
/** Knobs that bring the face to the wanted level and colour at time t. */
export function followIdeal(t: number, from: Controls, lamps: readonly Lamp[] = LAMPS): Controls {
  const skin = skinAt(t, lamps), c = { ...from };
  const search = (id: ControlId, i: 0 | 1 | 2) => {
    let lo = RANGE[id].min, hi = RANGE[id].max;
    const value = (v: number) => faceCode(skin[i], { ...c, [id]: v }, i);
    while (hi - lo > 1) { const m = Math.round((lo + hi) / 2); if (value(m) < SKIN_GOAL[i]) lo = m; else hi = m; }
    c[id] = Math.abs(value(lo) - SKIN_GOAL[i]) < Math.abs(value(hi) - SKIN_GOAL[i]) ? lo : hi;
  };
  search('iris', 1); search('whiteR', 0); search('whiteB', 2);
  return c;
}
export function followOk(s: FrameStats): { level: boolean; neutral: boolean } {
  const [cb, cr] = cbcr(s), [gb, gr] = skinColour(SKIN_GOAL[0], SKIN_GOAL[1], SKIN_GOAL[2]);
  return { level: Math.abs(pc(s.y) - FOLLOW.skin) <= FOLLOW.level, neutral: pc(Math.hypot(cb - gb, cr - gr) / 0.5) <= FOLLOW.tone };
}

/**
 * Share of the time a player keeps the face in range, calculated from the light alone without a picture:
 * `play` gets the right knobs of this moment and the ones it had half a second ago.
 */
export function followShare(lamps: readonly Lamp[], start: Controls, play: (ideal: Controls, now: Controls) => Controls): number {
  let now = { ...start }, ok = 0, n = 0;
  for (let t = 0; t < FOLLOW.duration; t += 0.5, n++) {
    now = play(followIdeal(t, start, lamps), now);
    const skin = skinAt(t, lamps), [r, g, b] = ([0, 1, 2] as const).map((i) => faceCode(skin[i], now, i));
    const s = followOk({ r, g, b, y: KR * r + (1 - KR - KB) * g + KB * b } as FrameStats);
    if (s.level && s.neutral) ok++;
  }
  return ok / n;
}
/** A calm player: half a second late, one knob at a time, 12 steps per half second. */
export function calmPlayer(start: Controls): (ideal: Controls, now: Controls) => Controls {
  let late = { ...start };
  return (ideal, now) => {
    const target = late; late = ideal;
    const c = (['iris', 'whiteR', 'whiteB'] as const).reduce((a, b) => (Math.abs(target[b] - now[b]) > Math.abs(target[a] - now[a]) ? b : a));
    return { ...now, [c]: now[c] + Math.max(-12, Math.min(12, target[c] - now[c])) };
  };
}
/** Whether the exercise is worth points under this light: the knobs reach it, a calm player passes, doing nothing does not. */
export function followFair(lamps: readonly Lamp[]): boolean {
  const { start } = levelById('follow')!;
  return followShare(lamps, start, (ideal) => ideal) >= 0.95 && followShare(lamps, start, calmPlayer(start)) >= LIVE.pass && followShare(lamps, start, (_ideal, now) => now) < LIVE.pass;
}

/** What differs between the two exercises on air. */
export interface Run {
  duration: number;
  light: (t: number) => Light;
  ideal: (t: number, from: Controls) => Controls;
  ok: (px: ArrayLike<number>, w: number, h: number, c: Controls, t: number) => { level: boolean; neutral: boolean };
  /** measuring area that moves with the time */
  focus?: (t: number) => Rect;
}
/** The run on the stage under these lamps. */
export function followRun(lamps: readonly Lamp[]): Run {
  return { duration: FOLLOW.duration, light: () => DAY, ideal: (t, from) => followIdeal(t, from, lamps), ok: (px, w, h, _c, t) => followOk(measureRect(px, w, h, faceRect(t))), focus: faceRect };
}
export const RUNS: Partial<Record<Exercise['id'], Run>> = {
  live: { duration: LIVE.duration, light: liveLight, ideal: liveIdeal, ok: (px, w, h, c) => liveOk(measure(px, w, h, c.iris)) },
  follow: followRun(LAMPS),
};
