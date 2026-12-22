import { describe, expect, it } from 'vitest';
import { en } from '../src/i18n/en';
import { NEUTRAL, CONTROL_IDS, DAY, MATRIX, RANGE, clampControl, exposure, knee, referenceSetup, renderCamera, type Controls, type Light } from '../src/simulator/camera';
import {
  CRITERIA, FOLLOW, LEVELS, LIVE, RUNS, check, followIdeal, followOk, freeExercise, grade, levelById, liveIdeal, liveLight, liveOk, liveStars, measure, measureRect, setupOf, starsFor, type Exercise,
} from '../src/simulator/levels';
import { parseProgress, record } from '../src/simulator/progress';
import { CHART_LIN, GREY_CARD, REGIONS, patchRect, type Scene } from '../src/simulator/scene';
import { FULL_RANGE, vectorCounts, waveCounts } from '../src/simulator/scopes';
import table from '../src/simulator/assets/stage.json';
import { LAMPS, artistAt, faceRect, falloff, lampAt, lightAt, mixStage, plainPictures, poseAt, skinAt, spotAt, type Lamp } from '../src/simulator/stage';
import { loadScene } from './simulatorPlates';

const W = 320, H = 180;
type Still = 'studio' | 'window';
const scenes: Record<Still, Scene> = { studio: loadScene('studio', 2), window: loadScene('window', 2) };
const pictureOf = (e: Exercise, c: Controls, light: Light = DAY) => renderCamera(scenes[e.scene as Still], setupOf(e, c, light));
const measured = (e: Exercise, c: Controls, light?: Light) => measure(pictureOf(e, c, light), W, H, c.iris);
const refOf = (id: Exercise['scene'], k: number) => measure(renderCamera(scenes[id as Still], referenceSetup(k)), W, H, NEUTRAL.iris);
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
  const resting = LEVELS.filter((l) => !RUNS[l.id]);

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

describe('shading simulator: followspot on the concert stage', () => {
  const e = levelById('follow')!, pictures = plainPictures(), scene: Scene = { id: 'stage', w: 640, h: 360, data: new Float32Array(640 * 360 * 3) };
  const px = new Uint8ClampedArray(640 * 360 * 4), STEP = 0.5;
  /** The face at time t as the page measures it: mixed picture → camera → area on the face. */
  const face = (t: number, c: Controls) => measureRect(renderCamera(mixStage(pictures, t, scene), setupOf(e, c), px), 640, 360, faceRect(t));
  const share = (play: (ideal: Controls, now: Controls, t: number) => Controls) => {
    let now = { ...e.start }, ok = 0, n = 0;
    for (let t = 0; t < FOLLOW.duration; t += STEP, n++) {
      now = play(followIdeal(t, e.start), now, t);
      const r = followOk(face(t, now));
      if (r.level && r.neutral) ok++;
    }
    return ok / n;
  };

  it('does not start solved, doing nothing fails, one fixed position fails as well', () => {
    expect(followOk(face(0, e.start)).level).toBe(false);
    const idle = share((_i, now) => now), fixed = share(() => followIdeal(0, e.start));
    expect(liveStars(idle)).toBe(0);
    expect(liveStars(fixed)).toBe(0);
  }, 60_000);

  it('riding iris and white after the light passes with full stars', () => {
    expect(share((ideal) => ideal)).toBeGreaterThan(0.98);
    for (let t = 0; t <= FOLLOW.duration; t += STEP) {
      const c = followIdeal(t, e.start);
      expect(c.iris, `${t}`).toBeGreaterThan(110); expect(c.iris, `${t}`).toBeLessThan(250);
      for (const id of ['whiteR', 'whiteB'] as const) { expect(c[id], `${id} ${t}`).toBeGreaterThan(70); expect(c[id], `${id} ${t}`).toBeLessThan(186); }
    }
  }, 60_000);

  it('a calm player passes: 0.5 s late, one knob at a time, 12 steps per half second', () => {
    let late = { ...e.start };
    const s = share((ideal, now) => {
      const target = late; late = ideal;
      const next = { ...now }, c = (['iris', 'whiteR', 'whiteB'] as const).reduce((a, b) => (Math.abs(target[b] - now[b]) > Math.abs(target[a] - now[a]) ? b : a));
      next[c] = now[c] + Math.max(-12, Math.min(12, target[c] - now[c]));
      return next;
    });
    expect(liveStars(s)).toBeGreaterThan(0);
  }, 60_000);

  it('the artist leaves the followspot, stands in the hole and is caught again', () => {
    const y = (t: number) => { const [r, g, b] = skinAt(t); return 0.2126 * r + 0.7152 * g + 0.0722 * b; }, times = Array.from({ length: 451 }, (_, i) => i / 10);
    const gap = times.map((t) => Math.abs(artistAt(t) - spotAt(t)));
    expect(gap[0]).toBeCloseTo(0, 5);
    expect(Math.max(...gap)).toBeGreaterThan(0.8);
    expect(gap.at(-1)!).toBeLessThan(0.1);
    expect(y(0) / Math.min(...times.map(y))).toBeGreaterThan(2); // more than one stop
    // the face stays inside the picture
    for (const t of times) { const r = faceRect(t); expect(r[0], `${t}`).toBeGreaterThan(0.1); expect(r[2], `${t}`).toBeLessThan(0.9); expect(r[2] - r[0]).toBeGreaterThan(0.02); }
  });

  it('poses: shares add up to 1 and never jump', () => {
    let last = new Map(poseAt(0));
    for (let t = 0; t <= FOLLOW.duration; t += 1 / 60) {
      const p = new Map(poseAt(t));
      expect([...p.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
      const change = [...new Set([...p.keys(), ...last.keys()])].reduce((s, k) => s + Math.abs((p.get(k) ?? 0) - (last.get(k) ?? 0)), 0);
      expect(change, `${t.toFixed(2)}`).toBeLessThan(0.75);
      last = p;
    }
  });

  it('the followspot throws a circle on the scenery that comes after the artist and obeys the lamp', () => {
    const spot = new Uint8ClampedArray(2720 * 540 * 4).fill(150); spot.fill(233, 2720 * 360 * 4); // evenly grey, 6.4 m away
    const lit = { ...pictures, spot }, S = LAMPS.find((l) => l.use === 'followspot')!, rest = LAMPS.filter((l) => l !== S), dark: Scene = { ...scene, data: new Float32Array(scene.data.length) };
    /** What the followspot adds in rows without the face: middle and spread in pixels, sum of green. */
    const added = (t: number, l: Lamp) => {
      mixStage(lit, t, scene, [...rest, l]); mixStage(lit, t, dark, rest);
      let n = 0, m = 0, q = 0;
      for (let y = 200; y < 340; y += 4) for (let x = 0; x < 640; x++) { const v = scene.data[(y * 640 + x) * 3 + 1] - dark.data[(y * 640 + x) * 3 + 1]; n += v; m += v * x; q += v * x * x; }
      return { sum: n, at: m / n, wide: Math.sqrt(q / n - (m / n) ** 2) };
    };
    const middle = (t: number) => { const r = faceRect(t); return 320 * (r[0] + r[2]); };
    const times = Array.from({ length: 91 }, (_, i) => i / 2), gap = (t: number) => spotAt(t) - artistAt(t), behind = times.reduce((a, b) => (gap(b) < gap(a) ? b : a)), before = times.reduce((a, b) => (gap(b) > gap(a) ? b : a));
    const calm = added(0, S), off = calm.at - middle(0);
    expect(gap(behind)).toBeLessThan(-0.3); expect(added(behind, S).at - middle(behind)).toBeLessThan(off - 15);
    expect(gap(before)).toBeGreaterThan(0.3); expect(added(before, S).at - middle(before)).toBeGreaterThan(off + 15);
    expect(added(0, { ...S, level: S.level * 2 }).sum / calm.sum).toBeCloseTo(2, 3);
    expect(added(0, { ...S, beam: S.beam / 2, field: S.field / 2 }).wide).toBeLessThan(calm.wide * 0.8);
    expect(added(0, { ...S, pos: [S.pos[0] + 6, S.pos[1], S.pos[2]] }).at).toBeLessThan(calm.at - 40); // from the right it falls to the left
  });

  it('two poses that are mixed know the way from one to the other', () => {
    const { flow } = table, pairs = flow.pairs as Record<string, number[]>;
    for (let t = 0; t <= FOLLOW.duration; t += 1 / 60) { const p = poseAt(t); if (p.length > 1) expect(pairs[`${p[0][0]}-${p[1][0]}`], `${t.toFixed(2)}`).toHaveLength(flow.w * flow.h * 2); }
    for (const [k, v] of Object.entries(pairs)) expect(Math.max(...v.map(Math.abs)), k).toBeLessThanOrEqual(48); // half pixels, as far as mixStage looks
  });

  it('light comes from the lamp table: half at the beam edge, a tenth at the field edge, a lamp more adds up', () => {
    expect(falloff(0, 12, 24)).toBe(1); expect(falloff(6, 12, 24)).toBeCloseTo(0.5, 9); expect(falloff(12, 12, 24)).toBeCloseTo(0.1, 9);
    const l: Lamp = { id: 'X', use: 'front', kind: 'par', pos: [1, -6, 6], aim: [1, 0, 1.59], colour: [1, 1, 1], level: 0.5, beam: 14, field: 28 };
    expect(lampAt(l, l.aim)).toBeCloseTo(0.5, 9);
    const sum = (x: number, lamps: readonly Lamp[]) => lightAt(x, x, lamps).reduce((s, b) => s + b[1], 0);
    expect(sum(1, [...LAMPS, l]) - sum(1, LAMPS)).toBeCloseTo(0.5, 6);
    expect(LAMPS.filter((x) => x.use === 'followspot')).toHaveLength(1);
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
