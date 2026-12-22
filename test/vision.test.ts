import { describe, expect, it } from 'vitest';
import {
  MIXER_KEYS, ROUTER_KEYS, arrives, cut, keyAt, lamps, live, measured, newMixer, newRouter, onAir, over, patch, prepare, pressMixer, pressRouter, run, take,
} from '../src/simulator/vision';

describe('Bildmischer', () => {
  it('cuts: program and preview swap', () => {
    const m = cut(newMixer());
    expect([m.pgm, m.pvw]).toEqual(['cam2', 'cam1']);
    expect(m.going).toBeNull();
  });

  it('dissolves over the transition time and only then lets the old source go', () => {
    let m = take({ ...newMixer(), rate: 2 });
    expect(m.pgm).toBe('cam2');
    expect(live(m, 'cam1')).toBe(true); // still on air while it dissolves
    expect(over(m)).toBe(0);
    m = run(m, 1);
    expect(over(m)).toBe(0.5);
    m = run(m, 1.5);
    expect(m.going).toBeNull();
    expect(live(m, 'cam1')).toBe(false);
  });

  it('a hard transition takes without a dissolve', () => {
    const m = take({ ...newMixer(), trans: 'cut' });
    expect(m.going).toBeNull();
    expect(m.pgm).toBe('cam2');
  });

  it('does not prepare what is already on air', () => {
    const m = newMixer();
    expect(prepare(m, 'cam1')).toBe(m);
    expect(prepare(m, 'bars').pvw).toBe('bars');
  });

  it('the program row puts a source on air at once and keeps the busses apart', () => {
    const m = onAir(newMixer(), 'cam2');
    expect(m.pgm).toBe('cam2');
    expect(m.pvw).toBe('cam1');
    expect(onAir(m, 'cam2')).toBe(m);
  });

  it('lamps: red on air, green on preview, during a dissolve both red', () => {
    const m = take(newMixer());
    const l = lamps(m);
    expect(l.cam1).toBe('air');
    expect(l.cam2).toBe('air');
    expect(l.bars).toBe('off');
    // when the dissolve is through, the old program sits on preview
    expect(lamps(run(m, 99)).cam1).toBe('preview');
  });

  it('keys of the panel do what their row says', () => {
    let m = newMixer();
    m = pressMixer(m, 'pvw:bars');
    expect(m.pvw).toBe('bars');
    m = pressMixer(m, 'fn:trans');
    expect(m.trans).toBe('cut');
    m = pressMixer(m, 'fn:cut');
    expect(m.pgm).toBe('bars');
    expect(pressMixer(m, 'fn:nothing')).toBe(m);
  });
});

describe('Kreuzschiene', () => {
  it('patches a destination and leaves the others alone', () => {
    const r = patch(newRouter(), 'scope', 'cam1');
    expect(r.scope).toBe('cam1');
    expect(r.mon).toBe(newRouter().mon);
    expect(patch(r, 'scope', 'cam1')).toBe(r);
  });

  it('a bus brings what the mixer has on it', () => {
    const m = newMixer(), r = patch(newRouter(), 'rec', 'pvw');
    expect(arrives(r, m, 'rec')).toBe('cam2');
    expect(arrives(patch(r, 'rec', 'pgm'), m, 'rec')).toBe('cam1');
  });

  it('the instruments measure what is patched to them, the program bus included', () => {
    const m = newMixer();
    expect(measured(patch(newRouter(), 'scope', 'cam1'), m)).toBe('cam1');
    expect(measured(patch(newRouter(), 'scope', 'split'), m)).toBe('split');
    expect(measured(patch(newRouter(), 'scope', 'pgm'), m)).toBe('cam1');
    expect(measured(patch(newRouter(), 'scope', 'pgm'), cut(m))).toBe('cam2');
    // colour bars and black carry no picture: the played camera stays on the instruments
    expect(measured(patch(newRouter(), 'scope', 'pgm'), onAir(m, 'black'))).toBe('cam2');
  });

  it('a press on a crosspoint patches it, a key of something else does not', () => {
    expect(pressRouter(newRouter(), 'mon:cam1').mon).toBe('cam1');
    const r = newRouter();
    expect(pressRouter(r, 'nowhere:cam1')).toBe(r);
  });
});

describe('Tasten auf den Blenden', () => {
  it('every key lies inside its panel and none covers another', () => {
    for (const keys of [MIXER_KEYS, ROUTER_KEYS]) {
      for (const a of keys) {
        expect(a.x).toBeGreaterThanOrEqual(0);
        expect(a.y).toBeGreaterThanOrEqual(0);
        expect(a.x + a.w).toBeLessThanOrEqual(1);
        expect(a.y + a.h).toBeLessThanOrEqual(1);
        for (const b of keys) {
          if (a === b) continue;
          const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
          expect(apart, `${a.id} / ${b.id}`).toBe(true);
        }
      }
    }
  });

  it('finds the key under a place on the panel, and nothing between them', () => {
    const first = MIXER_KEYS[0];
    expect(keyAt(MIXER_KEYS, first.x + first.w / 2, first.y + first.h / 2)).toBe(first.id);
    expect(keyAt(MIXER_KEYS, 0.5, 0.995)).toBeNull();
    const rk = ROUTER_KEYS[7];
    expect(keyAt(ROUTER_KEYS, rk.x + 0.01, rk.y + 0.01)).toBe(rk.id);
    expect(keyAt(ROUTER_KEYS, 0.02, 0.5)).toBeNull();
  });
});
