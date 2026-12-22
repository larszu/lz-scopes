// Control loop of the lamp colour match (docs/research/lampen-abgleich.md): the desk sets the
// colour channels of a lamp, the camera or a light meter measures, until the lamp looks like the
// reference light.
//
// Nothing is assumed about the lamp. Every channel is lowered once and its effect on XYZ is
// measured; light adds up, so these columns are a linear model of the lamp. The model gives the
// next values, each new measurement corrects it (Broyden), which also absorbs dimmer curves.
// Every try is listed, the best one stays – also after a stop or an error.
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
export interface Attempt { n: number; kind: 'start' | 'probe' | 'try' | 'final'; values: LampValues; delta: Delta; best: boolean }

export type LampErrorCode = 'no-response' | 'dark' | 'clipped' | 'no-picture' | 'frozen';
export class LampError extends Error { constructor(public code: LampErrorCode) { super(code); } }
class Stopped extends Error {}

export interface LampMatchOptions {
  lamp: Lamp;
  measure: () => Promise<Xyz>;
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
}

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

export async function matchLamp(o: LampMatchOptions): Promise<LampMatchResult> {
  const clock = o.clock ?? realClock, tol = o.tol ?? 0.002, tolEv = o.tolEv ?? 0.1, maxTries = o.maxTries ?? 12;
  const ids = o.lamp.params, n = ids.length;
  const toValues = (x: number[]): LampValues => Object.fromEntries(ids.map((id, i) => [id, x[i]]));
  const check = () => { if (o.signal?.aborted) throw new Stopped(); };
  const read = async () => { check(); const c = await o.measure(); check(); return c; };
  const score = (d: Delta) => Math.hypot(d.duv / tol, o.level ? d.ev / tolEv : 0);
  const good = (d: Delta) => d.duv <= tol && (!o.level || Math.abs(d.ev) <= tolEv);
  /** largest change of X, Y or Z, relative to the brightness */
  const moved = (a: Xyz, b: Xyz) => Math.max(...a.map((v, i) => Math.abs(v - b[i]))) / Math.max(a[1], b[1], 1e-9);

  let latency: number | null = null, noise = 0.002, count = 0, written: number[] | null = null;
  let best: { x: number[]; c: Xyz; d: Delta } | null = null, before: Delta | null = null;
  const dead: string[] = [];

  /** waits until two readings in a row agree, at most 2 s; then the mean of three */
  const steady = async (): Promise<Xyz> => {
    if (o.settleMs !== undefined) return read();
    let a = await read();
    for (const t0 = clock.now(); clock.now() - t0 < 2000;) {
      await clock.sleep(60);
      const b = await read(), still = moved(a, b) < 3 * noise;
      a = b;
      if (still) break;
    }
    const all = [a];
    for (let i = 0; i < 2; i++) { await clock.sleep(40); all.push(await read()); }
    return a.map((_, i) => all.reduce((s, c) => s + c[i], 0) / all.length) as Xyz;
  };
  const write = async (x: number[]) => { await o.lamp.set(toValues(x)); written = x; };
  const go = async (x: number[]): Promise<Xyz> => {
    check();
    await write(x);
    await clock.sleep(o.settleMs ?? Math.ceil((latency ?? 800) * 1.2 + 40));
    return steady();
  };
  const note = (kind: Attempt['kind'], x: number[], c: Xyz) => {
    const d = deltaOf(c, o.target), isBest = !best || score(d) < score(best.d);
    if (isBest) best = { x, c, d };
    o.onAttempt?.({ n: ++count, kind, values: toValues(x), delta: d, best: isBest });
    return d;
  };
  const result = (stopped: boolean, d: Delta): LampMatchResult => {
    const x = best!.x, reached = good(d);
    return { values: toValues(x), delta: d, before: before ?? d, reached, stopped, dead,
      limits: reached || stopped ? [] : ids.filter((id, i) => !dead.includes(id) && (x[i] <= 0 || x[i] >= 100)), latencyMs: latency };
  };

  try {
    let x = ids.map((id) => round(clamp(o.start[id] ?? 70)));
    let c = await go(x);
    if (o.settleMs === undefined) {
      // spread of a still picture: smaller changes are not an effect of the lamp
      const list = [c];
      for (let i = 0; i < 4; i++) { await clock.sleep(40); list.push(await read()); }
      noise = Math.max(0.0015, ...list.map((s) => moved(s, c)));
    }
    before = note('start', x, c);

    const M = [0, 1, 2].map(() => ids.map(() => 0));
    if (!good(before)) {
      for (let k = 0; k < n; k++) {
        const y = [...x];
        y[k] = round(x[k] >= 20 ? x[k] - 15 : x[k] + 15);
        let cy: Xyz;
        if (latency === null && o.settleMs === undefined) {
          // first reaction = delay of desk, lamp and picture
          await write(y);
          const t0 = clock.now();
          while (clock.now() - t0 < 2500) {
            await clock.sleep(30);
            if (moved(await read(), c) > Math.max(0.01, 4 * noise)) { latency = clock.now() - t0; break; }
          }
          cy = await steady();
        } else cy = await go(y);
        if (moved(cy, c) <= Math.max(0.004, 2 * noise)) { dead.push(ids[k]); await write(x); await clock.sleep(o.settleMs ?? 200); continue; }
        for (let i = 0; i < 3; i++) M[i][k] = (cy[i] - c[i]) / (y[k] - x[k]);
        note('probe', y, cy);
      }
      if (dead.length === n) throw new LampError('no-response');

      let stale = 0;
      for (let t = 0; t < maxTries && stale < 3; t++) {
        const xn = solveModel(M, x, c, o.target, o.level);
        const step = xn.map((v, i) => v - x[i]), len = step.reduce((s, v) => s + v * v, 0);
        if (len < 0.0025) break;
        const cn = await go(xn), was = score(best!.d);
        const d = note('try', xn, cn);
        for (let i = 0; i < 3; i++) {
          const e = (cn[i] - c[i] - M[i].reduce((s, m, k) => s + m * step[k], 0)) / len;
          for (let k = 0; k < n; k++) if (!dead.includes(ids[k])) M[i][k] += e * step[k];
        }
        if (good(d)) break;
        stale = score(d) < was * 0.9 ? 0 : stale + 1;
        // go on from the best try, not from a step that made it worse
        x = best!.x; c = best!.c;
      }
    }
    // the best try is on the lamp at the end, and what it shows is measured once more
    if (written !== best!.x) { const final = await go(best!.x); const d = deltaOf(final, o.target); o.onAttempt?.({ n: ++count, kind: 'final', values: toValues(best!.x), delta: d, best: true }); return result(false, d); }
    return result(false, best!.d);
  } catch (e) {
    // never leave a probe step on the lamp
    if (best && written !== (best as { x: number[] }).x) await write((best as { x: number[] }).x).catch(() => {});
    if (e instanceof Stopped && best) return result(true, (best as { d: Delta }).d);
    if (e instanceof Stopped) return { values: { ...o.start }, delta: { duv: NaN, du: NaN, dv: NaN, ev: NaN }, before: { duv: NaN, du: NaN, dv: NaN, ev: NaN }, reached: false, stopped: true, dead, limits: [], latencyMs: latency };
    throw e;
  }
}
