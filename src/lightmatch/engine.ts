// Control loop of the lamp colour match (docs/research/lampen-abgleich.md): the desk sets the
// colour channels of a lamp, the camera or a light meter measures, until the lamp looks like the
// reference light.
//
// Nothing is assumed about the lamp. It goes dark once and comes back: that shows whether it
// follows the desk at all, how long desk, lamp and picture take (delay, fade time) and how much
// other light is on the surface. A lamp clearly brighter than the reference goes darker first:
// where this camera clips or compresses nobody knows, only that the reference was fine. Then every
// channel is lowered once and its effect on XYZ is measured; light adds up, so these columns are a
// linear model of the lamp, and together they tell its dimmer curve. The model gives the next
// values, at the brightness of the reference as far as the lamp goes, and each new measurement
// corrects it (Broyden). Every try is listed, the best one stays – also after a stop or an error.
//
// "Matched" is never said on trust. The lamp must have gone dark and come back. The same values must
// show the same colour twice, a single channel must move the colour one way only, and a lamp that
// looks right from the start is tinted for a moment: a camera that regulates by itself fails one of
// these. With brightness, the lamp gets brighter for a moment and the picture has to follow. The last
// try is measured once more, and the lamp goes dark once more: other light that came up meanwhile is
// not part of the match. test/lightmatch.test.ts throws random stages at it.
//
// Pure apart from the injected lamp, measurement and clock (test/lightmatch.test.ts).

import { solve, type Clock, realClock } from '../colormatch/engine';
import { xyToUvPrime } from '../opple/lightScience';

export type Xyz = [number, number, number];
export type LampValues = Record<string, number>;
export interface Lamp {
  params: string[];
  /** the one of `params` that dims all the others */
  master?: string;
  /** `keep`: the values that are to stay should the run end here, however that happens */
  set(v: LampValues, keep: LampValues): Promise<void>;
}

export interface Delta {
  /** Δu′v′ (CIE 1976) to the target */
  duv: number; du: number; dv: number;
  /** brightness against the target in EV */
  ev: number;
}
/** `dark`: the lamp switched off for a moment, no colour to compare */
export interface Attempt { n: number; kind: 'dark' | 'start' | 'probe' | 'try' | 'final'; values: LampValues; delta: Delta; best: boolean }

export type LampErrorCode = 'no-response' | 'dark' | 'clipped' | 'bright' | 'no-picture' | 'frozen' | 'stray' | 'unsteady';
/** `value`: share of other light (0…1) with 'stray', how many times too bright with 'clipped' */
export class LampError extends Error { constructor(public code: LampErrorCode, public value?: number) { super(code); } }
class Stopped extends Error {}

export interface LampMatchOptions {
  lamp: Lamp;
  /** a reading of a picture that was not read before; `anyLevel`: too dark or too bright is an answer, not an error */
  measure: (anyLevel?: boolean) => Promise<Xyz>;
  target: Xyz;
  /** match the brightness too */
  level: boolean;
  start: LampValues;
  /** Δu′v′ that counts as matched (default 0.002) */
  tol?: number;
  /** EV that counts as matched when `level` (default 0.1) */
  tolEv?: number;
  maxTries?: number;
  /** fixed wait after a write, for slow meters; otherwise the delay of lamp and picture is measured */
  settleMs?: number;
  clock?: Clock;
  signal?: AbortSignal;
  onAttempt?: (a: Attempt) => void;
}
export interface LampMatchResult {
  values: LampValues;
  delta: Delta;
  before: Delta;
  reached: boolean;
  stopped: boolean;
  /** channels that changed nothing (wrong attribute name, not on this lamp) */
  dead: string[];
  /** channels at 0 or 100 % although the target was not reached: outside the lamp's colour range */
  limits: string[];
  /** how far the widest colour channel is open, 0…100 % */
  open: number;
  /** the lamp gives nearly all it has: only a shorter distance makes it brighter */
  full: boolean;
  latencyMs: number | null;
  /** fade time of desk and lamp after the first reaction */
  settleMs: number;
  /** share of other light on the surface, 0…1; null: could not be told */
  stray: number | null;
  /** Δu′v′ the lamp is off if that other light was not there yet when the reference was measured; null as above */
  shift: number | null;
}

/** the desk gets this long for a first visible reaction */
const REACT_MS = 4000;
/** Light on or off changes the brightness by at least this share. Flicker and noise stay below. */
const REACTS = 0.1;
/** swings more than this: the picture is still on its way, or nothing can be measured in it */
const RESTLESS = 0.12;
/** a camera picture below this shows no lamp (about 7 % signal) */
const DARK = 0.015;
/** … and below this (about 38 % signal) cameras may hold their white balance */
const DIM = 0.1;
/** Δu′v′ of start values that an earlier match may have left */
const KEPT = 0.02;
/** Δu′v′ of start values that could look this good only because the camera got used to them */
const NEAR = 0.05;
/** more other light than this: the lamp is not what is being measured */
const STRAY_MAX = 1 / 3;
/** a lamp this much brighter than the reference is dimmed before it is measured */
const HEADROOM = 1.2;
/** EV that weigh as much as Δu′v′ 0.001 when the brightness is to match */
const EV_SIGMA = 0.3;
/** tries without progress before it gives up */
const STALE = 6;
/** steepest dimmer curve as an exponent, seen through a camera that makes it steeper still */
const STEEP = 6;
/** up to this many times the tolerance a result is called nearly matched, and has to be proved */
const CLOSE = 3;
/** XYZ of a neutral white (D65) */
const WHITE: Xyz = [0.95, 1, 1.09];

const uv = (c: number[]) => { const s = c[0] + c[1] + c[2]; return s > 0 ? xyToUvPrime(c[0] / s, c[1] / s) : [0, 0] as [number, number]; };

export function deltaOf(c: Xyz, target: Xyz): Delta {
  const a = uv(c), b = uv(target), du = a[0] - b[0], dv = a[1] - b[1];
  return { duv: Math.hypot(du, dv), du, dv, ev: c[1] > 0 && target[1] > 0 ? Math.log2(c[1] / target[1]) : NaN };
}

const clamp = (v: number) => Math.max(0, Math.min(100, v));
const round = (v: number) => Math.round(v * 100) / 100;

/** XYZ(x) = c0 + M·(x − x0): light adds up. A `master` dims all of it, its column in M is empty. */
const modelAt = (M: number[][], x0: number[], c0: Xyz, x: number[], master: number) => {
  const f = master < 0 ? 1 : x[master] / x0[master];
  return c0.map((v, i) => f * (v + M[i].reduce((s, m, k) => s + m * (x[k] - x0[k]), 0))) as Xyz;
};

/**
 * Best channel values on this model, inside 0…100: colour first, then the brightness `y` (`ySigma`:
 * how many EV weigh as much as Δu′v′ 0.001); more channels than needed stay close to where they are.
 */
export function solveModel(M: number[][], x0: number[], c0: Xyz, target: Xyz, y: number, ySigma: number, master = -1): number[] {
  const res = (x: number[]) => {
    const c = modelAt(M, x0, c0, x, master).map((v) => Math.max(1e-9, v)) as Xyz;
    // next to nothing has any colour: no way to get there
    if (c[1] < 0.05 * Math.min(c0[1], y)) return [Infinity];
    const a = uv(c), b = uv(target);
    return [(a[0] - b[0]) / 0.001, (a[1] - b[1]) / 0.001, Math.log2(c[1] / y) / ySigma, ...x.map((v, k) => (v - x0[k]) / 200)];
  };
  const cost = (r: number[]) => r.reduce((s, v) => s + v * v, 0);
  let x = [...x0], r = res(x), c = cost(r), lambda = 1e-3;
  for (let it = 0; it < 80 && lambda < 1e8; it++) {
    const J = x.map((v, k) => { const h = v > 50 ? -0.01 : 0.01, y = [...x]; y[k] += h; return res(y).map((q, i) => (q - r[i]) / h); });
    const g = J.map((col) => col.reduce((s, v, i) => s + v * r[i], 0));
    // a channel at its end stop that wants to go further is held there
    const free = x.map((_, k) => k).filter((k) => !((x[k] <= 0 && g[k] > 0) || (x[k] >= 100 && g[k] < 0)));
    if (!free.length) break;
    const A = free.map((a) => free.map((b) => J[a].reduce((s, v, i) => s + v * J[b][i], 0) * (a === b ? 1 + lambda : 1)));
    const d = solve(A, free.map((k) => -g[k]));
    if (!d) { lambda *= 10; continue; }
    const xn = [...x];
    free.forEach((k, i) => { xn[k] = clamp(x[k] + d[i]); });
    const rn = res(xn), cn = cost(rn);
    if (cn < c) { const done = c - cn < 1e-9 * (1 + c); x = xn; r = rn; c = cn; lambda = Math.max(1e-9, lambda / 5); if (done) break; }
    else lambda *= 8;
  }
  return x;
}

/**
 * Dimmer curve as a power law: with the right exponent the light of the channels, extrapolated from
 * what each probe `[from, to, light taken away]` did, adds up to all the light there is. Null when no
 * exponent does that: these channels do not add light. `steep`: a camera with its Rec. 709 curve makes
 * every dimmer look steeper than it is.
 */
export function curveOf(probes: [number, number, number][], all: number, steep = 3.2): number | null {
  const sum = (g: number) => probes.reduce((s, [a, b, d]) => s + (a > 0 ? d / (1 - (b / a) ** g) : 0), 0);
  let lo = 0.6, hi = steep;
  if (!(sum(lo) > all && sum(hi) < all)) return null;
  for (let i = 0; i < 24; i++) { const g = (lo + hi) / 2; if (sum(g) > all) lo = g; else hi = g; }
  return lo;
}

const mean = (l: Xyz[]): Xyz => [0, 1, 2].map((i) => l.reduce((s, c) => s + c[i], 0) / l.length) as Xyz;
/**
 * Largest change of X, Y or Z, each relative to itself, but at least to Y: blue light on a camera
 * balanced on tungsten has three times as much Z as Y. What happens in the dark counts little.
 */
const moved = (a: Xyz, b: Xyz) => Math.max(...a.map((v, i) => Math.abs(v - b[i]) / Math.max(v, b[i], a[1], b[1], 2 * DARK)));
/** change of the brightness alone: light on or off, not a camera that shifts the colour meanwhile */
const switched = (a: Xyz, b: Xyz) => Math.abs(a[1] - b[1]) / Math.max(a[1], b[1], 2 * DARK);
/** how far single pictures swing around their trend, peak to peak; a slow drift must not pass for noise */
function swing(l: Xyz[]): number {
  if (l.length < 3) return 0.0015;
  const m = mean(l), mid = (l.length - 1) / 2, q = l.reduce((s, _, i) => s + (i - mid) ** 2, 0);
  const slope = m.map((v, k) => l.reduce((s, c, i) => s + (i - mid) * (c[k] - v), 0) / q);
  return Math.max(0.0015, 2 * Math.max(...l.map((c, i) => moved(c, m.map((v, k) => v + slope[k] * (i - mid)) as Xyz))));
}
/** the same for the colour alone, as Δu′v′: a camera that regulates its exposure must not pass for colour noise */
function hueSwing(l: Xyz[]): number {
  const q = l.map(uv), m = [0, 1].map((k) => q.reduce((s, c) => s + c[k], 0) / q.length);
  return 2 * Math.max(...q.map((c) => Math.hypot(c[0] - m[0], c[1] - m[1])));
}
const clipped = (e: unknown) => e instanceof LampError && e.code === 'clipped', unlit = (e: unknown) => e instanceof LampError && e.code === 'dark';
const NO_DELTA: Delta = { duv: NaN, du: NaN, dv: NaN, ev: NaN };

/** `x`: how far the channels are open, 0…100 % – with a desk that counts in CMY 100 minus its value */
interface Try { x: number[]; c: Xyz; d: Delta }

export async function matchLamp(o: LampMatchOptions): Promise<LampMatchResult> {
  const clock = o.clock ?? realClock, tol = o.tol ?? 0.002, tolEv = o.tolEv ?? 0.1, slow = o.settleMs;
  const ids = o.lamp.params, n = ids.length, master = ids.indexOf(o.lamp.master ?? '');
  /** the master dimmer once it has shown that it does something, else −1; `dimmed`: it has switched the lamp off */
  let dims = -1, dimmed = false;
  /** 0 % is dark; false: the desk counts the colours in CMY. The dimmer always counts upwards. */
  let up = true;
  const flip = (x: number[]) => x.map((v, k) => (k === master ? v : round(100 - v)));
  const toValues = (x: number[]): LampValues => { const v = up ? x : flip(x); return Object.fromEntries(ids.map((id, i) => [id, v[i]])); };
  const check = () => { if (o.signal?.aborted) throw new Stopped(); };
  // Stop takes effect at once, also in the middle of a long reading of a meter
  const halt = new Promise<never>((_, no) => { o.signal?.addEventListener('abort', () => no(new Stopped()), { once: true }); });
  halt.catch(() => {});
  const nap = (ms: number) => Promise.race([clock.sleep(ms), halt]);
  let readAt = -Infinity;
  const read = async (anyLevel = false) => {
    check();
    // a source that answers at once must neither spin nor block the page
    if (clock.now() - readAt < 15) await nap(15);
    readAt = clock.now();
    const c = await Promise.race([o.measure(anyLevel), halt]);
    check();
    return c;
  };
  // weighs like the solver: a lamp too weak for the reference keeps the right colour
  const score = (d: Delta) => Math.hypot(d.duv / 0.001, o.level ? d.ev / EV_SIGMA : 0);
  const good = (d: Delta) => d.duv <= tol && (!o.level || Math.abs(d.ev) <= tolEv);
  /** how many times brighter than allowed; a light meter does not clip */
  const top = HEADROOM * Math.max(...o.target.map((v, i) => v / WHITE[i]));
  const over = (c: Xyz) => (slow === undefined ? Math.max(...c.map((v, i) => v / WHITE[i])) / top : 0);

  let latency: number | null = null, settle = 0, hold = slow ?? 0, noise = 0.002, hue = 0, count = 0, written: number[] | null = null;
  let best: Try | null = null, before: Delta | null = null;
  /** the picture without the lamp */
  let night: Xyz | null = null;
  /** `latency` is that of a command that certainly arrived; `late`: that of the colours, when they answer after the dimmer */
  let sure = false, late = 0;
  /**
   * Other light is in every picture, in that of the reference too. What has to look the same is what
   * is left without it: a lamp that is weaker than the reference would otherwise make up for it.
   */
  const alone = (c: Xyz, dark = night) => (dark ? c.map((v, i) => Math.max(1e-6, v - dark[i])) as Xyz : c);
  const gap = (c: Xyz) => deltaOf(alone(c), alone(o.target));
  const start = ids.map((id) => round(clamp(o.start[id] ?? 70))), black = ids.map(() => 0), dead: string[] = [];
  /** Off, by the dimmer if there is one: with CMY and a fade the colours at 0 % would open before it is closed. */
  const off = () => (master < 0 ? black : x.map((v, k) => (k === master ? 0 : v)));
  /** smallest change between two means that is more than noise: relative, and as Δu′v′ */
  const seen = () => Math.max(0.004, 0.5 * noise), same = () => Math.max(0.003, Math.min(0.006, 0.4 * hue));
  /** what the lamp gets back when the run ends now: never dark, never a probe step */
  const keep = () => (best as Try | null)?.x ?? (up ? start : flip(start));
  const write = async (x: number[]) => { check(); written = x; await o.lamp.set(toValues(x), toValues(keep())); };

  /**
   * Mean of the picture once it stands still: two groups of pictures agree, at most 2 s more. Six
   * pictures; the more it flickers or grains the longer, 1.2 s from 2 % on. A slow meter reads once.
   */
  const rest = async (): Promise<Xyz> => {
    if (slow !== undefined) return read();
    const list: Xyz[] = [], span = Math.min(1200, (noise - 0.004) * 75_000);
    for (const t0 = clock.now(); list.length < 6 || clock.now() - t0 < span;) list.push(await read());
    for (const g = list.length >> 1, t0 = clock.now(); ;) {
      const a = mean(list.slice(-g)), b = mean(list.slice(-2 * g, -g));
      if (moved(a, b) < Math.max(0.003, 0.5 * noise) || clock.now() - t0 > 2000) return mean([a, b]);
      list.push(await read());
    }
  };

  /**
   * Sends `x` and watches the picture through its first reaction until it stands still: gives the
   * delay and the fade time of the whole chain. Null when nothing happens; after half of the time
   * the values are sent once more, UDP can lose a packet. A fade from far too bright stays white for
   * a while, so there it gets twice the time. `brighter`: only more light is a reaction, less is the
   * end of the fade before.
   */
  const watch = async (x: number[], from: Xyz, brighter = false): Promise<Xyz | null> => {
    await write(x);
    const t0 = clock.now(), limit = Math.max(over(from) > 1 ? 2 * REACT_MS : REACT_MS, 1.5 * (latency ?? 0));
    let again = false;
    const waited = async (t: number) => { if (!again && t > REACT_MS / 2) { again = true; await write(x); } };
    if (slow !== undefined) {
      for (;;) {
        await nap(slow);
        let at = clock.now() - t0, c = await read(true);
        if (switched(c, from) <= REACTS || (brighter && c[1] < from[1])) {
          if (again && clock.now() - t0 > REACT_MS) return null;
          await waited(Math.max(at, REACT_MS / 2 + 1));
          continue;
        }
        // it follows: read on until two readings agree, and give every later step that much time; noise alone may not stretch it
        for (const first = at; ;) {
          const t = clock.now() - t0, b = await read(true), bright = Math.max(from[1], c[1], b[1]);
          if (b.every((v, i) => Math.abs(v - c[i]) < 0.01 * Math.max(v, bright)) || t > 15_000) { hold = Math.max(hold, Math.min(at, first + 6000)); return b; }
          c = b; at = t;
        }
      }
    }
    const list: { t: number; c: Xyz }[] = [];
    let react: number | null = null;
    for (;;) {
      const c = await read(true), t = clock.now() - t0;
      if (react === null) {
        if (switched(c, from) <= Math.max(REACTS, 2 * noise) || (brighter && c[1] < from[1])) {
          if (t > limit) return null;
          await waited(t);
          continue;
        }
        react = t;
      }
      list.push({ t, c });
      // still: the last quarter of a second shows the same as the one before
      const win = Math.max(240, (3.2 * (t - react)) / Math.max(1, list.length - 1));
      const a = list.filter((s) => s.t > t - win).map((s) => s.c), b = list.filter((s) => s.t <= t - win && s.t > t - 2 * win).map((s) => s.c);
      if (t - react < 10_000 && (a.length < 3 || b.length < 3 || moved(mean(a), mean(b)) > Math.max(0.015 * moved(mean(a), from), noise))) continue;
      const end = mean([...a, ...b]), D = Math.max(0.02 * moved(end, from), 3 * noise);
      // The slowest answer counts: a dimmer can be later than the colours. After a repetition nobody
      // knows which of the two commands it was.
      if (!again) { latency = sure ? Math.max(latency ?? 0, react) : react; sure = true; }
      else if (!sure) latency = Math.min(latency ?? Infinity, react);
      settle = Math.max(settle, (list.filter((s) => moved(s.c, end) > D).at(-1)?.t ?? react) - react);
      return end;
    }
  };

  /**
   * The picture and how much it swings. Too much: something in it is changing yet, or nothing can be
   * measured in it. Of a dark picture nothing can be told.
   */
  const listen = async (pictures: number, ms: number): Promise<Xyz> => {
    for (const t1 = clock.now(); ;) {
      const l: Xyz[] = [];
      for (const t0 = clock.now(); l.length < (slow === undefined ? pictures : 1) || clock.now() - t0 < ms;) l.push(await read(true));
      const c = mean(l), s = c[1] > DARK ? swing(l) : noise;
      if (s < RESTLESS) { noise = s; if (c[1] > DARK && l.length > 2) hue = hueSwing(l); return c; }
      if (clock.now() - t1 > 10_000) throw new LampError('unsteady');
    }
  };

  /** ms from a command until the picture shows it completely */
  const wait = () => (slow !== undefined ? hold : Math.max(latency ?? 800, late) * 1.2 + 40 + settle * 1.1);

  /**
   * Sends `x` and measures after the time this chain takes. `expect`: size of the change that must
   * show; less than a quarter of it → more time and the values once more. `single`: only one channel
   * was moved, so the colour goes one way – if it comes back while the lamp stands, the camera
   * regulates by itself. `via`: the channel before goes back at the same time, so a way round by the
   * colour of the start values is the lamp's own.
   */
  const go = async (x: number[], from: Xyz, expect: number, single = false, via?: Xyz): Promise<Xyz> => {
    for (let turn = 0; ; turn++) {
      await write(x);
      let peak = 0;
      if (slow !== undefined) await nap(wait() + turn * 1000);
      else {
        const last: Xyz[] = [];
        for (const t0 = clock.now(); clock.now() - t0 < wait() + turn * 1000;) {
          last.push(await read(true));
          if (last.length >= 3) peak = Math.max(peak, deltaOf(mean(last.slice(-3)), from).duv);
        }
      }
      const c = await rest(), visible = seen();
      if (single && peak > Math.max(0.006, via ? 1.15 * deltaOf(via, from).duv : 0) && deltaOf(c, from).duv < 0.8 * peak - 0.12 * noise) throw new LampError('unsteady');
      if (turn || moved(c, from) > Math.max(visible, 0.25 * expect) || (expect > 0 && expect <= 2 * visible)) return c;
    }
  };

  /** A probe that happens to have the right colour is no try: it is far too dark, and every real try would count as worse. */
  const note = (kind: Attempt['kind'], x: number[], c: Xyz) => {
    const d = kind === 'dark' ? NO_DELTA : gap(c), isBest = kind !== 'dark' && kind !== 'probe' && (!best || best.x === x || score(d) < score(best.d));
    if (isBest) best = { x, c, d };
    o.onAttempt?.({ n: ++count, kind, values: toValues(x), delta: d, best: isBest });
    return d;
  };
  const result = (stopped: boolean, x: number[], d: Delta): LampMatchResult => {
    const reached = !stopped && good(d), scaled = dims >= 0 && adds;
    // with the dimmer one colour is always at 100 %, on purpose: that is no end stop
    const stuck = (v: number, k: number) => k !== dims && (v <= 0 || (v >= 100 && !scaled));
    return { values: toValues(x), delta: d, before: before ?? d, reached, stopped, dead, open: Math.max(...x.filter((_, k) => k !== master)), full: (dims < 0 ? Math.max(...x) : x[dims]) >= 95,
      limits: reached || stopped ? [] : ids.filter((id, i) => !dead.includes(id) && stuck(x[i], i)), latencyMs: latency, settleMs: slow === undefined ? settle : 0,
      stray: night && best ? night[1] / best.c[1] : null, shift: night && deltaOf(alone(o.target), o.target).duv };
  };

  let x = start, c: Xyz = [0, 0, 0], last = c, M: number[][] = [], learned = 0, strong = 0, gamma = ids.map(() => 1), adds = false;
  /** the light of a channel at `v` in units of its full light, and back */
  const light = (v: number, k: number) => 100 * (v / 100) ** gamma[k], value = (u: number, k: number) => round(clamp(100 * (u / 100) ** (1 / gamma[k])));
  /** whether the lamp shall get as bright as the reference; with a meter and colour alone any brightness will do */
  const bright = o.level || slow === undefined;
  /** `dark`: the picture without the lamp, `lit`: with it. A little blue light can be most of the blue there is. */
  const others = (dark: Xyz, lit: Xyz, goal = bright) => {
    night = dark;
    const part = dark.map((v, i) => v / Math.max(lit[i], goal ? o.target[i] : 0)), most = Math.max(...part);
    if (part[1] > STRAY_MAX || most > 2 * STRAY_MAX) throw new LampError('stray', most);
  };

  /**
   * Off, then the start values: the two strongest changes there are. Shows whether the lamp follows
   * the desk, how long that takes, how much other light there is and which way is up – with a desk
   * that counts in CMY, 0 % is the bright end. A lamp that was dark before cannot go dark, so it is
   * switched on first. Gives the picture with the start values.
   *
   * With a dimmer among the channels this says nothing about the colours: learn() finds out.
   */
  const meet = async (now: Xyz): Promise<Xyz> => {
    let base = now;
    for (let turn = 0; ; turn++) {
      let heard = false;
      const was = base;
      if (turn || slow !== undefined || base[1] > DARK) {
        let b = await watch(up ? off() : black, base);
        dimmed = !!b && up && master >= 0;
        // a dimmer that does nothing: everything at 0 %
        if (!b && up && master >= 0) b = await watch(black, base);
        // colours that open while the dimmer closes are a flash, not the dark picture yet
        else if (dimmed && b![1] > base[1]) { await listen(5, 3000); b = await listen(5, 0); }
        heard = !!b; base = b ?? await read(true);
        note('dark', written!, base);
      }
      const lit = await watch(x, base, heard && base[1] < was[1]);
      if (!lit || (turn && !heard)) {
        // overexposed at 0 % and at the start values: perhaps CMY and a very bright lamp. Then the other end is dark.
        if (!up || !await blinded()) throw new LampError('no-response');
        up = false; x = flip(start); base = await read(true);
        continue;
      }
      // no answer to "off", and now it gets darker: CMY and the lamp was open – or the picture is so
      // late that this is the answer to "off". Then it changes once more.
      if (!heard && slow === undefined && lit[1] < base[1]) for (const t0 = clock.now(); clock.now() - t0 < REACT_MS + 1000;) if (switched(await read(true), lit) > Math.max(REACTS, 2 * noise)) throw new LampError('unsteady');
      if (heard || slow !== undefined) {
        if (base[1] <= lit[1]) { others(base, lit); return lit; }
        if (!up) throw new LampError('unsteady');
        up = false;
        // CMY: start from the open side, unless these values come from an earlier match and are close
        if (gap(lit).duv <= KEPT) { x = flip(start); return lit; }
        return await watch(x = [...start], lit) ?? lit;
      }
      base = lit;
    }
  };

  /** nothing but white in the picture: no change of the lamp would show */
  const blinded = async () => { try { await read(); } catch (e) { if (clipped(e)) return true; if (!(e instanceof LampError)) throw e; } return false; };

  /** Sends `x`; ms until the picture changes, null when it does not. */
  const reacts = async (x: number[], from: Xyz) => {
    await write(x);
    for (const t0 = clock.now(); clock.now() - t0 < 2000;) if (moved(await read(true), from) > Math.max(0.02, 2 * noise)) return clock.now() - t0;
    return null;
  };

  /** Colour of the start values, effect of every channel, and the proof that the camera holds still. */
  const learn = async (): Promise<void> => {
    await read();
    if (slow === undefined) await listen(6, 500);
    c = last = await rest();
    if (over(c) > 1) throw new LampError('clipped', over(c));
    before ??= note('start', x, c);
    dead.length = 0;
    const probes: ({ v: number; c: Xyz } | null)[] = [];
    let most = { k: 0, duv: 0, by: 0 };
    for (let k = 0; k < n; k++) {
      // darker cannot overexpose; brighter only when taking away shows nothing, and then a little
      // first: fifteen points of blue are a lot for a camera balanced on tungsten
      // The dimmer may be dark well above 0 %, so it takes smaller steps when that happens.
      const y = [...x], less = k === master ? [-0.75, -0.3, -0.12].map((p) => Math.max(-15, p * x[k])) : [-Math.min(15, 0.75 * x[k])];
      const steps = x[k] >= 12 ? less : [...(x[k] >= 1 ? less : [1]), 4, 15];
      let shows = false;
      for (const by of steps) {
        y[k] = round(x[k] + by);
        if (!late && slow === undefined && k !== master) late = await reacts(y, last) ?? latency ?? 800;
        // the dimmer changes the share of other light, and with it the colour, any way it likes
        try { last = await go(y, last, 0, k !== master, k ? c : undefined); }
        catch (e) { if (!unlit(e) || by === steps.at(-1)) throw e; last = await read(true); continue; }
        // the change against the start values, not against the probe before
        if ((shows = moved(last, c) > seen())) break;
      }
      probes.push(shows ? { v: y[k], c: last } : null);
      if (!shows) { dead.push(ids[k]); continue; }
      const { duv } = deltaOf(last, c);
      if (duv > most.duv) most = { k, duv, by: y[k] - x[k] };
      note('probe', y, last);
    }
    if (dead.length === n) throw new LampError('no-response');
    // Less of the colours gave more light: CMY, which the dimmer has hidden so far. These probes went
    // brighter, perhaps into the knee of the camera, so once more the other way.
    if (up && master >= 0 && probes.reduce((s, p, k) => s + (p && k !== master ? (p.c[1] - c[1]) * Math.sign(x[k] - p.v) : 0), 0) > 0) {
      const was = x, b = best as Try | null;
      up = false; x = flip(x);
      if (b) best = { ...b, x: b.x === was ? x : flip(b.x) };
      last = await go(x, last, moved(last, c));
      return learn();
    }
    // brighter or darker, but always the same colour: the camera makes up for it
    if (most.duv < 0.003) throw new LampError('unsteady');

    // CMY has not been dark yet. Without a dark lamp nothing proves that it is this lamp that is measured.
    if (!night) {
      const dark = await watch(black, last);
      if (!dark) throw new LampError('no-response');
      note('dark', black, dark);
      others(last = dark, c);
    }
    const curve = (own: (k: number) => boolean, steep?: number) => curveOf(probes.flatMap((p, k) => (p && own(k) ? [[x[k], p.v, c[1] - p.c[1]] as [number, number, number]] : [])), c[1] - night![1], steep);
    const colours = curve((k) => k !== master), whole = curve((k) => k === master, STEEP);
    adds = !!colours;
    dims = probes[master] ? master : -1;
    gamma = ids.map((_, k) => (k === master ? whole : colours) ?? 1);
    M = [0, 1, 2].map((i) => probes.map((p, k) => (p && k !== dims ? (p.c[i] - c[i]) / (light(p.v, k) - light(x[k], k)) : 0)));
    // the same values must show the same colour again
    let back = await go(x, last, moved(last, c));
    // a meter reads once: one stray reading is no drift
    if (slow !== undefined && deltaOf(back, c).duv > same()) { back = mean([back, await rest(), await rest()]); c = mean([c, await rest()]); }
    const drift = deltaOf(back, c);
    if (drift.duv > same() || (o.level && Math.abs(drift.ev) > 0.1)) throw new LampError('unsteady');
    c = last = mean([c, back]);

    learned = c[1]; strong = most.k;
    // It looked right without having been touched. That is what a camera shows that has already got
    // used to this lamp. If it looks matched already, nothing else would find out, and some cameras
    // wait for many seconds.
    if (gap(c).duv < NEAR) await tint(Math.abs(most.by) * Math.min(4, 0.04 / most.duv), gap(c).duv < 1.5 * tol ? 10_000 : 3000);
  };
  /**
   * Tints the lamp by `by` points of its strongest channel for `ms`. The tint must show, at least
   * `share` of what the model expects, and it must stay.
   */
  const tint = async (by: number, ms = 3000, share = 0.4) => {
    const k = strong, y = [...x], less = round(clamp(x[k] - by)), more = round(clamp(x[k] + by));
    let should = c;
    const to = async (v: number, single: boolean) => { y[k] = v; should = tinted(v); return go(y, last, moved(should, last), single); };
    // darker cannot overexpose; coming back from an overexposed picture the colour goes two ways
    if (x[k] - less > 0.6 * by) last = await to(less, true);
    else try { last = await to(more, true); } catch (e) { if (!clipped(e)) throw e; last = await to(less, false); }
    const shown = last;
    last = await linger(ms);
    if (deltaOf(shown, c).duv < Math.max(0.008, share * deltaOf(should, c).duv) || deltaOf(last, shown).duv > same()) throw new LampError('unsteady');
  };
  /** the picture the model expects with the strongest channel at `v` */
  const tinted = (v: number) => c.map((q, i) => Math.max(1e-6, q + M[i][strong] * (light(v, strong) - light(x[strong], strong)))) as Xyz;
  /**
   * Many cameras hold their white balance in the dark. If the lamp was dark when the camera was put to
   * the test and is bright now, once more. After all the steps the model only says roughly what to expect.
   */
  const awake = async () => {
    if (learned > DIM || c[1] < 2 * learned) return;
    let by = 5;
    const shows = () => Math.max(...[-by, by].map((d) => deltaOf(tinted(clamp(x[strong] + d)), c).duv));
    while (by < 40 && shows() < 0.05) by *= 1.5;
    if (shows() < 0.012) return;
    await tint(by, 3000, 0);
    c = last = await go(x, last, moved(last, c));
  };
  /** what the picture shows after a time in which nothing was sent */
  const linger = async (ms = 3000) => { for (const t0 = clock.now(); clock.now() - t0 < ms;) await read(true); return rest(); };

  /** Model, try, measure, correct – until a value holds in a second measurement or nothing gets better. */
  const approach = async (tries: number): Promise<Delta> => {
    // after a picture nothing could be measured in: which part of the step to go, with a dimmer of its light
    let d = gap(c), stale = 0, part = 1;
    for (let t = 0; ; t++) {
      if (good(d) && best!.x === x) {
        // what counts is what the picture shows when nothing moves any more
        if (written !== x) await go(x, last, moved(last, c));
        c = last = mean([await rest(), await rest()]);
        d = note('final', x, c);
        if (good(d)) return d;
      }
      if (t >= tries || stale >= STALE) break;
      const u = x.map(light), lamp = alone(c), goal = alone(o.target);
      const un = solveModel(M, u, lamp, goal, bright ? goal[1] : lamp[1], o.level ? EV_SIGMA : 0.5, dims).map((v, k) => (dims < 0 ? u[k] + part * (v - u[k]) : v));
      // the dimmer sets the brightness, the colours stay as far open as they go: a preset of them gives the full light
      // – unless one of them takes light away, like a colour temperature filter: it does not scale
      if (dims >= 0 && adds && M[1].every((m) => m > -0.05 * Math.max(...M[1]))) { const room = 100 / Math.max(...un.filter((_, k) => k !== dims)); un.forEach((v, k) => { un[k] = k === dims ? v / room : v * room; }); }
      if (dims >= 0) un[dims] *= part;
      const xn = un.map(value), at = xn.map(light), f = dims < 0 ? 1 : at[dims] / u[dims], step = at.map((v, k) => (k === dims ? 0 : v - u[k])), len = step.reduce((s, v) => s + v * v, 0);
      const want = modelAt(M, u, lamp, at, dims);
      // the model sees nothing better, for example because a channel is at its end stop
      if (xn.every((v, k) => Math.abs(v - x[k]) < 0.03) || (t && part === 1 && score(deltaOf(want, goal)) > 0.85 * score(d))) break;
      const shows = written === x ? c : last, was = score(best!.d);
      let cn: Xyz;
      try { cn = await go(xn, shows, moved(want.map((v, i) => Math.max(0, v) + (night?.[i] ?? 0)) as Xyz, shows)); }
      // Overexposed, or too dark to be measured: half the way. With a dimmer the whole way for the
      // colours, but darker or brighter: half-way it may be open already and the colour not yet there.
      catch (e) {
        if (!(clipped(e) || unlit(e)) || part < 0.2 || part > 5) throw e;
        part *= unlit(e) && dims >= 0 ? 2 : 0.5; last = await read(true);
        continue;
      }
      part = 1;
      d = note('try', xn, cn); last = cn;
      // `off`: how far the dimmer missed. That is not the fault of the colours; it corrects the curve
      // of the dimmer, if the step was mostly its own.
      const got = alone(cn), by = dims < 0 ? 0 : Math.log(xn[dims] / x[dims]), off = dims >= 0 && Math.abs(xn[dims] - x[dims]) > 0.05 ? got[1] / Math.max(1e-6, want[1]) : 1;
      // the smaller the step of the colours, the more of the rest is noise
      M = M.map((row, i) => row.map((m, k) => (dead.includes(ids[k]) ? m : m + (((got[i] / off - want[i]) / f / (len + 1)) * step[k]))));
      if (best!.x === xn) M = M.map((row) => row.map((m) => m * f * off));
      if (off !== 1 && len < 100 && Math.abs(by) > 0.1) gamma[dims] = Math.max(0.4, Math.min(10, gamma[dims] + Math.log(off) / by));
      stale = score(d) < was * 0.9 ? 0 : stale + 1;
      // go on from the best try, not from a step that made it worse
      x = best!.x; c = best!.c; d = best!.d;
    }
    // the best try is on the lamp at the end, and what it shows is measured once more
    if (written !== best!.x) { x = best!.x; c = last = await go(x, last, moved(last, best!.c)); d = note('final', x, c); }
    return d;
  };

  /**
   * Another brightness for three seconds, as different as possible: an automatic exposure takes that
   * back. Brighter if there is any room at all: with a weak lamp such a camera has opened up all the
   * way, and from that end stop it only regulates brighter light. Not up to where cameras start to
   * compress (82 % signal): that would look like one that regulates.
   */
  const follows = async () => {
    const all = x.map((v, k) => (dims < 0 || k === dims ? light(v, k) : 0)), room = Math.min(1.6, 100 / Math.max(...all), 0.62 / Math.max(...c.map((v, i) => v / WHITE[i])));
    let size = 0;
    const by = (f: number) => { size = Math.abs(1 - f) / Math.max(1, f); return x.map((v, k) => (all[k] ? value(all[k] * f, k) : v)); };
    let shown: Xyz;
    try { shown = await go(by(room - 1 > Math.max(0.04, 8 * seen()) ? room : 1 / 1.6), last, 0.04); }
    catch (e) { if (!clipped(e)) throw e; shown = await go(by(1 / 1.6), await read(true), 0.04); }
    last = await linger();
    const back = await go(x, last, moved(last, c));
    if (switched(shown, c) < size / 2 || switched(last, shown) > size / 4 || switched(back, c) > size / 4) throw new LampError('unsteady');
    c = last = back;
  };

  /** Off once more: is the other light still what it was? What counts is what it does to the lamp. */
  const recheck = async () => {
    const first = alone(c), dark = await watch(dims < 0 ? black : off(), c);
    if (dark) note('dark', written!, dark);
    if (!dark || !await watch(x, dark, true)) throw new LampError('no-response');
    if (deltaOf(alone(c, dark), first).duv > tol || (o.level && Math.abs(Math.log2(alone(c, dark)[1] / first[1])) > tolEv)) throw new LampError('unsteady');
    night = dark;
    // a meter reads once: that alone must not outweigh the mean from before, the light has not changed
    c = last = slow === undefined ? await rest() : mean([c, await rest()]);
  };

  try {
    // nothing is sent before there is a picture that moves and stands still
    const now = await listen(5, 0);
    let lit = await meet(now).catch(async (e) => {
      // A slow fade can look as if it stood still half-way, and all that follows is taken for something
      // else. So whoever has reacted at all gets a second chance, after a pause.
      if (!(e instanceof LampError) || latency === null) throw e;
      up = true; x = start; latency = null; settle = 0;
      await listen(5, 3000);
      // nothing now, but something before: what moves in the picture does not follow the desk
      return meet(await listen(5, 0)).catch((q) => { throw q instanceof LampError && q.code === 'no-response' ? e : q; });
    });
    // A coloured lamp overexposes one channel of the camera long before it is too bright, blue LEDs
    // on a camera balanced on tungsten for example: darker, and once more from there.
    for (let i = 0, stuck = 0, step = 0; ; i++) {
      let by = 0.7;
      try { if (over(lit) > 1) throw new LampError('clipped', over(lit)); await learn(); break; }
      catch (e) {
        const dark = unlit(e) && i > 0;
        // however it is dimmed, it is too bright or too dark
        if (dark && i >= 14) throw new LampError('bright');
        if (!(clipped(e) || dark) || i >= 14 || stuck > 4) throw e;
        // dimming did not show: nothing but white in the picture, so nobody knows how much is too much
        by = stuck ? 0.5 : Math.max(0.5, Math.min(0.9, 1 / ((e as LampError).value ?? 1 / 0.7)));
        // dimmed too far: half of that back, and from then on only half steps
        if (dark || step) { step = step ? step / 2 : 0.5; by = dark ? 2 ** step : 0.5 ** step; }
      }
      const lost = await read(true);
      // with a dimmer that works the colours stay as far open as they are
      x = x.map((v, k) => (dimmed && k !== master ? v : round(clamp(v * by))));
      await write(x);
      await nap(wait());
      lit = await read(true);
      // nothing yet: rather wait than dim once more on top of a command that is still on its way
      if (slow === undefined) for (const t0 = clock.now(); clock.now() - t0 < 1500 && switched(lit, lost) <= 0.05;) lit = await read(true);
      stuck = switched(lit, lost) > 0.05 ? 0 : stuck + 1;
    }
    note('start', x, c);
    let d = await approach(o.maxTries ?? 12);
    others(night!, c, false);
    if (slow === undefined && good(d)) {
      await awake();
      // for the colour alone the exposure only matters when it takes other light off correctly
      if (o.level || Math.max(deltaOf(alone(c), c).duv, deltaOf(alone(o.target), o.target).duv) > tol / 2) await follows();
    }
    // "The colour is right, but too dark" and "nearly" are claims as well: whatever comes this close is
    // proved once more. So is a correction after the last dark moment: it may be for light that came on since.
    for (let turn = 0; d.duv <= CLOSE * tol; turn++) {
      const was = good(d);
      await recheck();
      d = note('final', x, c);
      if (good(d) || !was || turn === 2) break;
      d = await approach(6);
    }
    return result(false, best!.x, d);
  } catch (e) {
    // also sent when these values should be there already: that packet may be the one that got lost
    const last = keep();
    let failed: unknown = null;
    if (written) await o.lamp.set(toValues(last), toValues(last)).catch((q) => { failed = q; });
    // overexposed, however far it was dimmed
    if (clipped(e)) throw new LampError('bright');
    if (!(e instanceof Stopped)) throw e;
    if (failed) throw failed;
    return result(true, last, (best as Try | null)?.d ?? NO_DELTA);
  }
}
