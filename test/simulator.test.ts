import { describe, expect, it } from 'vitest';
import { en } from '../src/i18n/en';
import { NEUTRAL, CONTROL_IDS, DAY, MATRIX, RANGE, clampControl, exposure, knee, referenceSetup, renderCamera, type Controls, type Light } from '../src/simulator/camera';
import {
  CRITERIA, LEVELS, LIVE, check, freeExercise, grade, levelById, liveIdeal, liveLight, liveOk, liveStars, measure, setupOf, starsFor, type Exercise,
} from '../src/simulator/levels';
import { parseProgress, record } from '../src/simulator/progress';
import { CHART_LIN, GREY_CARD, REGIONS, patchRect, type SceneId } from '../src/simulator/scene';
import { FULL_RANGE, vectorCounts, waveCounts } from '../src/simulator/scopes';
import { loadScene } from './simulatorPlates';

const W = 320, H = 180;
const scenes = { studio: loadScene('studio', 2), window: loadScene('window', 2) };
const pictureOf = (e: Exercise, c: Controls, light: Light = DAY) => renderCamera(scenes[e.scene], setupOf(e, c, light));
const measured = (e: Exercise, c: Controls, light?: Light) => measure(pictureOf(e, c, light), W, H, c.iris);
const refOf = (id: SceneId, k: number) => measure(renderCamera(scenes[id], referenceSetup(k)), W, H, NEUTRAL.iris);
const gradeAt = (e: Exercise, c: Controls) => grade(e.criteria, measured(e, c), refOf(e.scene, e.refKnee));

describe('shading simulator: camera and scene', () => {
  it('nominal exposure puts the white field at 90 % and the grey card is neutral', () => {
    const m = refOf('studio', 0);
    expect(m.white.y).toBeGreaterThan(0.88);
    expect(m.white.y).toBeLessThan(0.92);
    expect(Math.abs(m.grey.r - m.grey.g)).toBeLessThan(0.002);
    expect(Math.abs(m.grey.b - m.grey.g)).toBeLessThan(0.002);
  });

  it('the rendered pictures carry the exact chart: every field has the ratio of its published value', () => {
    const s = scenes.studio, mean = (r: readonly number[]) => {
      const sum = [0, 0, 0]; let n = 0;
      for (let y = Math.ceil(r[1] * H); y < Math.floor(r[3] * H); y++) for (let x = Math.ceil(r[0] * W); x < Math.floor(r[2] * W); x++, n++) for (let c = 0; c < 3; c++) sum[c] += s.data[(y * W + x) * 3 + c];
      return sum.map((v) => v / n);
    };
    // light = field / reflectance: neutral on all grey fields and the card, even across the board
    const light = [18, 19, 20, 21, 22].map((i) => mean(patchRect(i)).map((v, c) => v / CHART_LIN[i][c]));
    light.push(mean(REGIONS.grey).map((v) => v / GREY_CARD));
    for (const l of light) { expect(l[1]).toBeGreaterThan(0.85); expect(l[1]).toBeLessThan(1.3); expect(Math.abs(l[0] / l[1] - 1)).toBeLessThan(0.02); expect(Math.abs(l[2] / l[1] - 1)).toBeLessThan(0.02); }
  });

  it('iris: closed = no light, one stop is 32 steps, always rising', () => {
    expect(exposure(0)).toBe(0);
    expect(exposure(192) / exposure(160)).toBeCloseTo(2, 6);
    for (let i = 1; i <= 255; i++) expect(exposure(i)).toBeGreaterThan(exposure(i - 1));
  });

  it('knee leaves everything below its point alone and keeps the order above it', () => {
    expect(knee(0.9, 100)).toBe(0.9);
    expect(knee(1.2, 0)).toBeCloseTo(1.2, 9);
    expect(knee(1.2, 80)).toBeLessThan(1);
    expect(knee(1.2, 100)).toBeGreaterThan(knee(1.1, 100));
  });

  it('white R acts on white, not on black; the matrices keep grey grey', () => {
    const a = refOf('studio', 0), e = levelById('white')!;
    const m = measure(renderCamera(scenes.studio, { ...referenceSetup(), controls: { ...NEUTRAL, whiteR: 158 } }), W, H, 160);
    const atWhite = m.white.r - a.white.r, atBlack = m.black.r - a.black.r;
    expect(atWhite).toBeGreaterThan(0.08);
    expect(atBlack).toBeLessThan(atWhite / 5);
    expect(e.controls).toEqual(['whiteR', 'whiteB']);
    for (const x of Object.values(MATRIX)) for (let r = 0; r < 3; r++) expect(x[r * 3] + x[r * 3 + 1] + x[r * 3 + 2]).toBeCloseTo(1, 9);
  });

  it('knob values stay inside their range', () => {
    for (const c of CONTROL_IDS) { expect(clampControl(c, 1e6)).toBe(RANGE[c].max); expect(clampControl(c, -1e6)).toBe(RANGE[c].min); }
  });
});

describe('shading simulator: exercises', () => {
  const resting = LEVELS.filter((l) => l.id !== 'live');

  it.each(resting.map((l) => [l.id, l] as const))('%s: starts unsolved, its solution solves it with its own knobs only', (_id, e) => {
    expect(gradeAt(e, e.start).solved).toBe(false);
    const g = gradeAt(e, e.solution);
    expect(g.results.filter((r) => !r.ok).map((r) => `${r.c.id} ${r.value}`)).toEqual([]);
    expect(g.score).toBe(100);
    // nothing outside the offered knobs has to move, and every knob position can be reached
    for (const c of CONTROL_IDS) {
      if (!e.controls.includes(c)) expect(e.solution[c], c).toBe(e.start[c]);
      expect(clampControl(c, e.solution[c])).toBe(e.solution[c]);
    }
  });

  it.each(resting.map((l) => [l.id, l] as const))('%s: a player who is two steps off still passes, half the way does not', (_id, e) => {
    const near = { ...e.solution }, half = { ...e.start };
    for (const c of e.controls) {
      if (e.solution[c] === e.start[c]) continue;
      const step = c === 'hue' || c === 'iris' || c === 'blackR' || c === 'blackB' ? 1 : 2;
      near[c] = clampControl(c, e.solution[c] + step);
      half[c] = Math.round((e.start[c] + e.solution[c]) / 2);
    }
    if (e.id === 'black') near.iris = 0;
    expect(gradeAt(e, near).results.filter((r) => !r.ok).map((r) => `${r.c.id} ${r.value}`)).toEqual([]);
    expect(gradeAt(e, half).solved).toBe(false);
  });

  it('knee: closing the iris instead does not count, nor does a flat window', () => {
    const e = levelById('knee')!;
    expect(gradeAt(e, { ...e.start, iris: 136 }).solved).toBe(false);
    const flat = gradeAt(e, { ...e.start, knee: 100 });
    expect(flat.results.find((r) => r.c.id === 'windowRange')!.ok).toBe(false);
  });

  it('black: cutting everything off at 0 does not count', () => {
    const e = levelById('black')!;
    expect(gradeAt(e, { ...e.solution, masterBlack: 0 }).solved).toBe(false);
  });

  it('free practice: 24 random errors per make start unsolved and can be solved', () => {
    for (const cam of ['B', 'C'] as const) for (let seed = 1; seed <= 24; seed++) {
      const e = freeExercise(seed * 7919, cam, seed % 2 ? 'studio' : 'window');
      expect(gradeAt(e, e.start).solved, `${cam} ${seed}`).toBe(false);
      expect(gradeAt(e, e.solution).results.filter((r) => !r.ok).map((r) => `${cam} ${seed} ${r.c.id} ${r.value}`)).toEqual([]);
    }
    expect(freeExercise(5, 'B', 'studio')).toEqual(freeExercise(5, 'B', 'studio'));
  }, 60_000);

  it('grading: tolerance, limits, points and stars', () => {
    expect(check(CRITERIA.whiteLevel, 93).ok).toBe(true);
    expect(check(CRITERIA.whiteLevel, 94)).toMatchObject({ ok: false, miss: 1 });
    expect(check(CRITERIA.clip, 0.1).ok).toBe(true);
    expect(check(CRITERIA.windowRange, 1).ok).toBe(false);
    const e = levelById('full')!;
    expect(gradeAt(e, e.start).score).toBeLessThan(gradeAt(e, { ...e.solution, saturation: 128 }).score);
    expect([starsFor(0, false), starsFor(1, false), starsFor(3, false), starsFor(0, true)]).toEqual([3, 2, 1, 0]);
  });

  it('every exercise has its texts, one per hint', () => {
    for (const l of LEVELS) for (const s of ['name', 'story', 'goal', 'learn', ...Array.from({ length: l.hints }, (_, i) => `h${i + 1}`)]) expect(en, `${l.id}.${s}`).toHaveProperty([`shsim.l.${l.id}.${s}`]);
    for (const l of LEVELS) expect(en).not.toHaveProperty([`shsim.l.${l.id}.h${l.hints + 1}`]);
    for (const c of Object.keys(CRITERIA)) expect(en).toHaveProperty([`shsim.crit.${c}`]);
    for (const c of CONTROL_IDS) for (const k of ['ctl', 'ctlTitle', 'why']) expect(en).toHaveProperty([`shsim.${k}.${c}`]);
  });
});

describe('shading simulator: on air', () => {
  const e = levelById('live')!;
  /** Share of the time in tolerance; `play` gets the ideal position and returns where the knobs are. */
  const share = (play: (ideal: Controls, now: Controls) => Controls) => {
    let now = { ...e.start }, ok = 0, n = 0;
    for (let t = 0; t < LIVE.duration; t += 0.5, n++) {
      now = play(liveIdeal(t, e.start), now);
      const r = liveOk(measured(e, now, liveLight(t)));
      if (r.level && r.neutral) ok++;
    }
    return ok / n;
  };

  it('following the light passes with full stars, doing nothing fails', () => {
    expect(share((ideal) => ideal)).toBeGreaterThan(0.98);
    const idle = share((_i, now) => now);
    expect(idle).toBeLessThan(LIVE.pass);
    expect(liveStars(idle)).toBe(0);
  }, 60_000);

  it('a calm player passes: 0.5 s late, one knob at a time, 10 steps per half second', () => {
    let late = { ...e.start };
    const s = share((ideal, now) => {
      const target = late; late = ideal;
      const next = { ...now }, ids = ['iris', 'whiteR', 'whiteB'] as const;
      // the knob that is furthest off
      const c = [...ids].sort((a, b) => Math.abs(target[b] - now[b]) - Math.abs(target[a] - now[a]))[0];
      next[c] = now[c] + Math.max(-10, Math.min(10, target[c] - now[c]));
      return next;
    });
    expect(liveStars(s)).toBeGreaterThan(0);
  }, 60_000);

  it('starts and stays inside the range of the knobs', () => {
    expect(liveLight(0)).toEqual([1, 1, 1]);
    for (let t = 0; t <= LIVE.duration; t++) { const c = liveIdeal(t, e.start); expect(c.iris).toBeGreaterThan(100); expect(c.iris).toBeLessThan(220); }
  });
});

describe('shading simulator: scopes and progress', () => {
  it('waveform: every pixel is counted once at the height of its level', () => {
    const px = new Uint8ClampedArray(W * H * 4).fill(255);
    for (let i = 0; i < px.length; i += 4) px[i] = px[i + 1] = px[i + 2] = 128;
    const c = waveCounts(px, W, H, 'y', 80, 112, FULL_RANGE);
    expect(c.reduce((a, b) => a + b, 0)).toBe(W * H);
    const row = c.findIndex((v) => v > 0) / 80;
    expect(Math.floor(row)).toBe(Math.floor(FULL_RANGE[1] - 128 / 2.55));
  });

  it('vectorscope: grey in the centre, red up and left, only the asked area', () => {
    const px = new Uint8ClampedArray([255, 0, 0, 255, 90, 90, 90, 255]);
    const n = 100, hits = (a: Uint32Array) => [...a.keys()].filter((i) => a[i]).map((i) => [i % n, Math.floor(i / n)]);
    expect(hits(vectorCounts(px, 2, 1, n, 0.52, [0.5, 0, 1, 1]))).toEqual([[50, 50]]);
    const [[x, y]] = hits(vectorCounts(px, 2, 1, n, 0.52, [0, 0, 0.5, 1]));
    expect(x).toBeLessThan(50); expect(y).toBeLessThan(5);
    expect(REGIONS.skin[0]).toBeLessThan(REGIONS.skin[2]);
  });

  it('progress keeps the best result and survives damaged storage', () => {
    const p = record(record({}, 'iris', { stars: 2, score: 100 }), 'iris', { stars: 1, score: 100 });
    expect(p.iris).toEqual({ stars: 2, score: 100 });
    expect(parseProgress(JSON.stringify({ v: 1, levels: { ...p, other: { stars: 3, score: 1 }, knee: 'x' } }))).toEqual(p);
    expect(parseProgress('{broken')).toEqual({});
    expect(parseProgress(null)).toEqual({});
  });
});
