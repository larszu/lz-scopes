// Control loop of the lamp colour match (docs/research/lampen-abgleich.md): the desk sets the
// colour channels of a lamp, the camera or a light meter measures, until the lamp looks like the
// reference light.
//
// Nothing is assumed about the lamp. It goes dark once and comes back: that shows whether it
// follows the desk at all, how long desk, lamp and picture take (delay, fade time) and how much
// other light is on the surface. Then every channel is lowered once and its effect on XYZ is
// measured; light adds up, so these columns are a linear model of the lamp. The model gives the
// next values, each new measurement corrects it (Broyden), which also absorbs dimmer curves. When
// a channel of the camera overexposes, the lamp goes darker and is measured again from there.
// Every try is listed, the best one stays – also after a stop or an error.
//
// "Matched" is never said on trust. The lamp must have gone dark and come back. The same values must
// show the same colour twice, a single channel must move the colour one way only, and a lamp that
// looks right from the start is tinted for a moment: a camera that regulates by itself fails one of
// these. The last try is measured once more. test/lightmatch.test.ts throws random stages at it.
//
// Pure apart from the injected lamp, measurement and clock (test/lightmatch.test.ts).

import { solve, type Clock, realClock } from '../colormatch/engine';
import { xyToUvPrime } from '../opple/lightScience';

export type Xyz = [number, number, number];
export type LampValues = Record<string, number>;
export interface Lamp { params: string[]; set(v: LampValues): Promise<void> }

export interface Delta {
  /** Δu′v′ (CIE 1976) to the target */
  duv: number; du: number; dv: number;
  /** brightness against the target in EV */
  ev: number;
}
/** `dark`: the lamp switched off for a moment, no colour to compare */
export interface Attempt { n: number; kind: 'dark' | 'start' | 'probe' | 'try' | 'final'; values: LampValues; delta: Delta; best: boolean }

export type LampErrorCode = 'no-response' | 'dark' | 'clipped' | 'no-picture' | 'frozen' | 'stray' | 'unsteady';
/** `value`: share of other light (0…1) with 'stray' */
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
  latencyMs: number | null;
  /** fade time of desk and lamp after the first reaction */
  settleMs: number;
  /** share of other light on the surface, 0…1; null: could not be told */
  stray: number | null;
}

/** the desk gets this long for a first visible reaction */
const REACT_MS = 4000;
/** Light on or off changes the brightness by at least this share. Flicker and noise stay below. */
const REACTS = 0.1;
/** swings more than this: the picture is still on its way, or nothing can be measured in it */
const RESTLESS = 0.12;
/** a camera picture below this shows no lamp (about 7 % signal) */
const DARK = 0.015;
/** Δu′v′ of start values that an earlier match may have left */
const KEPT = 0.02;
/** Δu′v′ of start values that could look this good only because the camera got used to them */
const NEAR = 0.05;
/** more other light than this: the lamp is not what is being measured */
const STRAY_MAX = 1 / 3;

const uv = (c: number[]) => { const s = c[0] + c[1] + c[2]; return s > 0 ? xyToUvPrime(c[0] / s, c[1] / s) : [0, 0] as [number, number]; };

export function deltaOf(c: Xyz, target: Xyz): Delta {
  const a = uv(c), b = uv(target), du = a[0] - b[0], dv = a[1] - b[1];
  return { duv: Math.hypot(du, dv), du, dv, ev: c[1] > 0 && target[1] > 0 ? Math.log2(c[1] / target[1]) : NaN };
}

const clamp = (v: number) => Math.max(0, Math.min(100, v));
const round = (v: number) => Math.round(v * 100) / 100;

/**
 * Best channel values on the linear model XYZ(x) = c0 + M·(x − x0), inside 0…100 %: colour first;
 * brightness exactly when `level`, else only loosely held so the lamp does not go dark; more
 * channels than needed stay close to where they are.
 */
export function solveModel(M: number[][], x0: number[], c0: Xyz, target: Xyz, level: boolean): number[] {
  const yRef = level ? target[1] : c0[1], ySigma = level ? 0.02 : 0.5;
  const res = (x: number[]) => {
    const c = c0.map((v, i) => Math.max(1e-9, v + M[i].reduce((s, m, k) => s + m * (x[k] - x0[k]), 0))) as Xyz;
    const a = uv(c), b = uv(target);
    return [(a[0] - b[0]) / 0.001, (a[1] - b[1]) / 0.001, Math.log2(c[1] / yRef) / ySigma, ...x.map((v, k) => (v - x0[k]) / 200)];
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
  return x.map(round);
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
const clipped = (e: unknown) => e instanceof LampError && e.code === 'clipped';
const NO_DELTA: Delta = { duv: NaN, du: NaN, dv: NaN, ev: NaN };

export async function matchLamp(o: LampMatchOptions): Promise<LampMatchResult> {
  const clock = o.clock ?? realClock, tol = o.tol ?? 0.002, tolEv = o.tolEv ?? 0.1, maxTries = o.maxTries ?? 12, slow = o.settleMs;
  const ids = o.lamp.params, n = ids.length;
  const toValues = (x: number[]): LampValues => Object.fromEntries(ids.map((id, i) => [id, x[i]]));
  const check = () => { if (o.signal?.aborted) throw new Stopped(); };
  let readAt = -Infinity;
  const read = async (anyLevel = false) => {
    check();
    // a source that answers at once must neither spin nor block the page
    if (clock.now() - readAt < 15) await clock.sleep(15);
    readAt = clock.now();
    const c = await o.measure(anyLevel);
    check();
    return c;
  };
  const score = (d: Delta) => Math.hypot(d.duv / tol, o.level ? d.ev / tolEv : 0);
  const good = (d: Delta) => d.duv <= tol && (!o.level || Math.abs(d.ev) <= tolEv);

  let latency: number | null = null, settle = 0, noise = 0.002, stray: number | null = null, count = 0, written: number[] | null = null;
  let best: { x: number[]; c: Xyz; d: Delta } | null = null, before: Delta | null = null;
  const start = ids.map((id) => round(clamp(o.start[id] ?? 70))), dead: string[] = [];
  /** smallest change between two means that is more than noise: relative, and as Δu′v′ */
  const seen = () => Math.max(0.004, 0.5 * noise), same = () => Math.max(0.003, 0.08 * noise);
  const write = async (x: number[]) => { check(); written = x; await o.lamp.set(toValues(x)); };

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
   * the values are sent once more, UDP can lose a packet.
   */
  const watch = async (x: number[], from: Xyz): Promise<Xyz | null> => {
    await write(x);
    if (slow !== undefined) {
      for (let turn = 0; turn < 2; turn++) {
        if (turn) await write(x);
        await clock.sleep(slow);
        const c = await read(true);
        if (switched(c, from) > REACTS) return c;
      }
      return null;
    }
    const t0 = clock.now(), list: { t: number; c: Xyz }[] = [];
    let react: number | null = null, again = false;
    for (;;) {
      const c = await read(true), t = clock.now() - t0;
      if (react === null) {
        if (switched(c, from) <= Math.max(REACTS, 2 * noise)) {
          if (t > REACT_MS) return null;
          if (!again && t > REACT_MS / 2) { again = true; await write(x); }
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
      latency = Math.min(latency ?? Infinity, react);
      settle = Math.max(settle, (list.filter((s) => moved(s.c, end) > D).at(-1)?.t ?? react) - react);
      return end;
    }
  };

  /** How much the still picture swings. Too much: it is on its way yet, or nothing can be measured in it. */
  const listen = async () => {
    if (slow !== undefined) return;
    for (const t1 = clock.now(); ;) {
      const l: Xyz[] = [];
      for (const t0 = clock.now(); l.length < 6 || clock.now() - t0 < 500;) l.push(await read(true));
      noise = swing(l);
      if (noise < RESTLESS) return;
      if (clock.now() - t1 > 10_000) throw new LampError('unsteady');
    }
  };

  /** ms from a command until the picture shows it completely */
  const wait = () => (latency ?? 800) * 1.2 + 40 + settle * 1.1;

  /**
   * Sends `x` and measures after the time this chain takes. `expect`: size of the change that must
   * show; less than a quarter of it → more time and the values once more. `single`: only one channel
   * was moved, so the colour goes one way – if it comes back while the lamp stands, the camera
   * regulates by itself.
   */
  const go = async (x: number[], from: Xyz, expect: number, single = false): Promise<Xyz> => {
    for (let turn = 0; ; turn++) {
      await write(x);
      let peak = 0;
      if (slow !== undefined) await clock.sleep(slow);
      else {
        const last: Xyz[] = [];
        for (const t0 = clock.now(); clock.now() - t0 < wait() + turn * 1000;) {
          last.push(await read(true));
          if (last.length >= 3) peak = Math.max(peak, deltaOf(mean(last.slice(-3)), from).duv);
        }
      }
      const c = await rest(), visible = seen();
      if (single && peak > 0.006 && deltaOf(c, from).duv < 0.8 * peak - 0.12 * noise) throw new LampError('unsteady');
      if (turn || moved(c, from) > Math.max(visible, 0.25 * expect) || (expect > 0 && expect <= 2 * visible)) return c;
    }
  };

  const note = (kind: Attempt['kind'], x: number[], c: Xyz) => {
    const d = kind === 'dark' ? NO_DELTA : deltaOf(c, o.target), isBest = kind !== 'dark' && (!best || best.x === x || score(d) < score(best.d));
    if (isBest) best = { x, c, d };
    o.onAttempt?.({ n: ++count, kind, values: toValues(x), delta: d, best: isBest });
    return d;
  };
  const result = (stopped: boolean, x: number[], d: Delta): LampMatchResult => {
    const reached = good(d);
    return { values: toValues(x), delta: d, before: before ?? d, reached, stopped, dead,
      limits: reached || stopped ? [] : ids.filter((id, i) => !dead.includes(id) && (x[i] <= 0 || x[i] >= 100)), latencyMs: latency, settleMs: settle, stray };
  };

  let x = start, c: Xyz = [0, 0, 0], last = c, M: number[][] = [];
  /** `dark`: the picture with the lamp off, `light`: with the start values */
  const others = (dark: Xyz, light: Xyz) => { stray = dark[1] / light[1]; if (stray > STRAY_MAX) throw new LampError('stray', stray); };

  /**
   * Off, then the start values: the two strongest changes there are. Shows whether the lamp follows
   * the desk, how long that takes, how much other light there is and which way is up – with a desk
   * that counts in CMY, 0 % is the bright end. A lamp that was dark before cannot go dark, so it is
   * switched on first.
   */
  const meet = async (now: Xyz): Promise<{ up: boolean; lit: Xyz }> => {
    const off = ids.map(() => 0);
    let base = now;
    for (let round = 0; ; round++) {
      let heard = false;
      if (round || slow !== undefined || base[1] > DARK) { const b = await watch(off, base); heard = !!b; base = b ?? await read(true); note('dark', off, base); }
      const lit = await watch(x, base);
      if (!lit || (round && !heard)) throw new LampError('no-response');
      // no answer to "off", and now it gets darker: CMY and the lamp was open – or the picture is so
      // late that this is the answer to "off". Then it changes once more.
      if (!heard && slow === undefined && lit[1] < base[1]) for (const t0 = clock.now(); clock.now() - t0 < REACT_MS + 1000;) if (switched(await read(true), lit) > Math.max(REACTS, 2 * noise)) throw new LampError('unsteady');
      if (heard || slow !== undefined) return { up: base[1] <= lit[1], lit: base[1] <= lit[1] ? (others(base, lit), lit) : lit };
      base = lit;
    }
  };

  /** Colour of the start values, effect of every channel, and the proof that the camera holds still. */
  const learn = async (up: boolean, lit: Xyz) => {
    await read();
    await listen();
    c = last = await rest();
    before ??= note('start', x, c);
    M = [0, 1, 2].map(() => ids.map(() => 0));
    dead.length = 0;
    let most = { k: 0, duv: 0, by: 0 };
    for (let k = 0; k < n; k++) {
      // darker cannot overexpose; brighter only when there is too little to take away
      const light = up ? x[k] : 100 - x[k], y = [...x];
      let shows = false;
      for (const by of light >= 12 ? [-Math.min(15, 0.75 * light)] : light >= 3 ? [-0.75 * light, 15] : [15]) {
        y[k] = round(x[k] + (up ? by : -by));
        last = await go(y, last, 0, true);
        // the change against the start values, not against the probe before
        if ((shows = moved(last, c) > seen())) break;
      }
      if (!shows) { dead.push(ids[k]); continue; }
      for (let i = 0; i < 3; i++) M[i][k] = (last[i] - c[i]) / (y[k] - x[k]);
      const { duv } = deltaOf(last, c);
      if (duv > most.duv) most = { k, duv, by: y[k] - x[k] };
      note('probe', y, last);
    }
    if (dead.length === n) throw new LampError('no-response');
    // brighter or darker, but always the same colour: the camera makes up for it
    if (most.duv < 0.003) throw new LampError('unsteady');

    // CMY: dark is at the other end of the channels. Without a dark lamp nothing proves that it is
    // this lamp that is measured.
    if (stray === null) {
      const end = M[1].map((m) => (m < 0 ? 100 : 0)), dark = await watch(end, last);
      if (!dark) throw new LampError('no-response');
      note('dark', end, dark);
      others(last = dark, lit);
    }
    // the same values must show the same colour again
    const back = await go(x, last, moved(last, c)), drift = deltaOf(back, c);
    if (drift.duv > same() || (o.level && Math.abs(drift.ev) > 0.1)) throw new LampError('unsteady');
    c = last = mean([c, back]);

    // It looked right without having been touched. That is what a camera shows that has already got
    // used to this lamp: tint the lamp for three seconds. The tint must show, and it must stay.
    if (deltaOf(c, o.target).duv < NEAR) {
      const by = most.by * Math.min(4, 0.04 / most.duv), y = [...x], far = (v: number) => Math.abs(v - x[most.k]);
      const sides = [by, -by].map((v) => round(clamp(x[most.k] + v))).sort((p, q) => far(q) - far(p));
      let should = c;
      const tint = async (v: number) => { y[most.k] = v; should = c.map((q, i) => Math.max(1e-6, q + M[i][most.k] * (v - x[most.k]))) as Xyz; return go(y, c, moved(should, c), true); };
      try { last = await tint(sides[0]); } catch (e) { if (!clipped(e)) throw e; last = await tint(sides[1]); }
      const tinted = last;
      for (const t0 = clock.now(); clock.now() - t0 < 3000;) await read(true);
      last = await rest();
      if (deltaOf(tinted, c).duv < Math.max(0.008, 0.4 * deltaOf(should, c).duv) || deltaOf(last, tinted).duv > same()) throw new LampError('unsteady');
    }
  };

  try {
    // nothing is sent before there is a picture that moves
    const first = [await read(true)];
    if (slow === undefined) for (let i = 0; i < 4; i++) first.push(await read(true));
    if (mean(first)[1] > DARK) noise = swing(first);
    const met = await meet(mean(first)), { up } = met;
    let { lit } = met;
    // CMY: start from the open side, unless these values come from an earlier match and are close
    if (!up && deltaOf(lit, o.target).duv > KEPT) { x = start.map((v) => 100 - v); lit = await watch(x, lit) ?? lit; }
    // A coloured lamp overexposes one channel of the camera long before it is too bright, blue LEDs
    // on a camera balanced on tungsten for example: darker, and once more from there.
    for (let i = 0; ; i++) {
      try { await learn(up, lit); break; } catch (e) { if (!clipped(e) || i >= 6) throw e; }
      x = x.map((v) => round(up ? v * 0.7 : 100 - (100 - v) * 0.7));
      const bright = await read(true);
      for (let turn = 0; turn < 2; turn++) {
        await write(x);
        await clock.sleep(slow ?? wait());
        if (switched(await read(true), bright) > 0.05) break;
      }
    }
    let d = note('start', x, c), stale = 0, reach = 1;
    for (let t = 0; ; t++) {
      if (good(d) && best!.x === x) {
        // what counts is what the picture shows when nothing moves any more
        if (written !== x) await go(x, last, moved(last, c));
        c = mean([await rest(), await rest()]);
        d = note('final', x, c);
        if (good(d)) return result(false, x, d);
      }
      if (t >= maxTries || stale >= 3) break;
      const xn = solveModel(M, x, c, o.target, o.level).map((v, i) => round(x[i] + reach * (v - x[i])));
      const step = xn.map((v, i) => v - x[i]), len = step.reduce((s, v) => s + v * v, 0);
      if (len < 0.0025) break;
      const want = [0, 1, 2].map((i) => M[i].reduce((s, m, k) => s + m * step[k], 0));
      const shows = written === x ? c : last, was = score(best!.d);
      let cn: Xyz;
      try { cn = await go(xn, shows, moved(c.map((v, i) => Math.max(0, v + want[i])) as Xyz, shows)); }
      // overexposed: half the way
      catch (e) { if (!clipped(e) || reach < 0.2) throw e; reach /= 2; last = await read(true); continue; }
      reach = 1;
      d = note('try', xn, cn); last = cn;
      for (let i = 0; i < 3; i++) {
        const e = (cn[i] - c[i] - want[i]) / len;
        for (let k = 0; k < n; k++) if (!dead.includes(ids[k])) M[i][k] += e * step[k];
      }
      stale = score(d) < was * 0.9 ? 0 : stale + 1;
      // go on from the best try, not from a step that made it worse
      x = best!.x; c = best!.c; d = best!.d;
    }
    // the best try is on the lamp at the end, and what it shows is measured once more
    if (written !== best!.x) { const cn = await go(best!.x, last, moved(last, best!.c)); d = note('final', best!.x, cn); }
    return result(false, best!.x, d);
  } catch (e) {
    // never leave the lamp dark or on a probe step
    const keep = (best as { x: number[]; d: Delta } | null) ?? { x: start, d: NO_DELTA };
    if (written && written !== keep.x) await o.lamp.set(toValues(keep.x)).catch(() => {});
    if (e instanceof Stopped) return result(true, keep.x, keep.d);
    throw e;
  }
}
