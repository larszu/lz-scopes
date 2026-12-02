import { describe, expect, it } from 'vitest';
import {
  ampelOf, cropPixels, fitTiles, followCamera, gridEdges, guessLayout, insetFrac, layoutTiles, moveEdge, onLevel, sanitizeCamera,
  seamProfiles, stepCamera, swipeStep, tileSpec, type Frac,
} from '../src/cameras';
// @ts-expect-error plain JS module
import { cropPixels as bridgeCrop, parseTiles } from '../server/tiles.mjs';

/** A multiviewer test picture: tiles of different flat grey with noise, 2-px dark borders on the given edges. */
function multiviewer(w: number, h: number, xs: number[], ys: number[], seed = 1): Float32Array {
  let r = seed;
  const rnd = () => { r = (r * 16807) % 2147483647; return r / 2147483647; };
  const l = new Float32Array(w * h);
  const cut = (v: number[], p: number) => v.filter((e) => e <= p).length;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const tile = cut(xs, x / w) * 7 + cut(ys, y / h) * 3;
    let v = 0.25 + ((tile * 0.137) % 0.5) + (rnd() - 0.5) * 0.08 + 0.1 * Math.sin(x * 0.3 + y * 0.2);
    if (xs.some((e) => Math.abs(x - e * w) < 1.5) || ys.some((e) => Math.abs(y - e * h) < 1.5)) v = 0.05;
    l[y * w + x] = v;
  }
  return l;
}

/** 2 + 8: borders at x 0.5 everywhere, x 0.25/0.75 only in the bottom half, y 0.5 and 0.75 (bottom). */
function multiviewer2p8(w: number, h: number): Float32Array {
  const l = new Float32Array(w * h);
  const tileOf = (x: number, y: number) => (y < 0.5 ? (x < 0.5 ? 0 : 1) : 2 + Math.floor(x * 4) + (y < 0.75 ? 0 : 4));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const fx = x / w, fy = y / h;
    l[y * w + x] = 0.2 + ((tileOf(fx, fy) * 0.137) % 0.5) + 0.05 * Math.sin(x * 0.3 + y * 0.2);
    const line = Math.abs(fx - 0.5) * w < 1.5 || Math.abs(fy - 0.5) * h < 1.5 || (fy > 0.5 && (Math.abs(fx - 0.25) * w < 1.5 || Math.abs(fx - 0.75) * w < 1.5 || Math.abs(fy - 0.75) * h < 1.5));
    if (line) l[y * w + x] = 0.05;
  }
  return l;
}

describe('grid of the split dialog (#217)', () => {
  it('inner edges and moving one of them', () => {
    expect(gridEdges(layoutTiles('2+8'))).toEqual({ xs: [0.25, 0.5, 0.75], ys: [0.5, 0.75] });
    const moved = moveEdge(layoutTiles('2x2'), 'x', 0.5, 0.6);
    expect(moved.map((f) => f.map((v) => +v.toFixed(3)))).toEqual([[0, 0, 0.6, 0.5], [0.6, 0, 0.4, 0.5], [0, 0.5, 0.6, 0.5], [0.6, 0.5, 0.4, 0.5]]);
    // the tiles keep their minimum size
    expect(moveEdge(layoutTiles('2x2'), 'y', 0.5, 0.999)[0][3]).toBeCloseTo(0.96);
  });
  it('finds the seams of a 2×2 multiviewer and snaps a shifted grid onto them', () => {
    const w = 320, h = 180, pic = multiviewer(w, h, [0.53], [0.47]);
    const prof = seamProfiles(pic, w, h);
    const fit = fitTiles(layoutTiles('2x2'), prof);
    expect(fit.found).toBe(2);
    const { xs, ys } = gridEdges(fit.tiles);
    expect(Math.abs(xs[0] - 0.53)).toBeLessThan(0.01);
    expect(Math.abs(ys[0] - 0.47)).toBeLessThan(0.01);
  });
  it('guesses the layout from the picture', () => {
    const w = 320, h = 180;
    expect(guessLayout(multiviewer(w, h, [0.5], [0.5]), w, h).layout).toBe('2x2');
    expect(guessLayout(multiviewer(w, h, [1 / 3, 2 / 3], [1 / 3, 2 / 3]), w, h).layout).toBe('3x3');
    expect(guessLayout(multiviewer(w, h, [0.25, 0.5, 0.75], [0.25, 0.5, 0.75]), w, h).layout).toBe('4x4');
    // 2 + 8: the quarter lines only in the bottom half – not 4 × 4
    expect(guessLayout(multiviewer2p8(w, h), w, h).layout).toBe('2+8');
    // no seams: nothing fits well
    const flat = new Float32Array(w * h).fill(0.4);
    expect(fitTiles(layoutTiles('2x2'), seamProfiles(flat, w, h)).found).toBe(0);
  });
});

describe('tile pictures in the bridge (#217)', () => {
  it('the bridge crop is the crop of the page (border taken off the same way)', () => {
    const f: Frac = [0.5, 0, 0.5, 0.5];
    const spec = tileSpec(f, 0.1, 1920, 1080, 0, 0);
    expect(spec).toBe('0.52812:0.05:0.44375:0.4:0:0');
    const [t] = parseTiles(spec);
    const b = bridgeCrop(t.crop, 1920, 1080), p = cropPixels(f, 0.1, 1920, 1080);
    expect(Math.abs(b.x - p[0])).toBeLessThanOrEqual(1);
    expect(Math.abs(b.y - p[1])).toBeLessThanOrEqual(1);
    expect(Math.abs(b.w - p[2])).toBeLessThanOrEqual(2);
    expect(Math.abs(b.h - p[3])).toBeLessThanOrEqual(2);
    expect(insetFrac(f, 0, 1920, 1080)).toEqual(f);
    expect(tileSpec(f, 0, 1920, 1080, 480, 5)).toBe('0.5:0:0.5:0.5:480:5');
  });
  it('a saved camera keeps width, rate and switcher number', () => {
    expect(sanitizeCamera({ parent: 0, crop: [0, 0, 0.5, 0.5], inset: 0.1, width: 960, fps: 5, mixer: 3 })).toMatchObject({ width: 960, fps: 5, mixer: 3 });
    expect(sanitizeCamera({ parent: 0, crop: [0, 0, 0.5, 0.5], inset: 0, width: -1, fps: 'x' as unknown as number })).toEqual({ parent: 0, crop: [0, 0, 0.5, 0.5], inset: 0 });
  });
});

describe('active camera (#217)', () => {
  const cams = [{ id: 'a' }, { id: 'b', mixer: 5 }, { id: 'c' }];
  it('follows the switcher by switcher number, else by place', () => {
    const tally = new Map([[5, 'program'], [3, 'preview']] as const);
    expect(followCamera(cams, (n) => tally.get(n as 5 | 3), 'program')).toBe('b');
    expect(followCamera(cams, (n) => tally.get(n as 5 | 3), 'preview')).toBe('c');
    expect(followCamera(cams, (n) => tally.get(n as 5 | 3), 'off')).toBeNull();
    expect(followCamera(cams, () => 'off', 'program')).toBeNull();
  });
  it('steps round the end, swipes like a page', () => {
    const ids = cams.map((c) => c.id);
    expect(stepCamera(ids, 'c', 1)).toBe('a');
    expect(stepCamera(ids, 'a', -1)).toBe('c');
    expect(stepCamera(ids, 'x', 1)).toBe('a');
    expect(stepCamera([], 'a', 1)).toBeNull();
    expect(swipeStep(-120, 10, 200)).toBe(1);
    expect(swipeStep(120, 10, 200)).toBe(-1);
    expect(swipeStep(30, 0, 200)).toBe(0);
    expect(swipeStep(-120, 100, 200)).toBe(0);
    expect(swipeStep(-120, 0, 900)).toBe(0);
  });
  it('light against the reference', () => {
    expect(ampelOf(0.01, 1)).toBe('ok');
    expect(ampelOf(-0.03, 1)).toBe('warn');
    expect(ampelOf(0.01, 3)).toBe('warn');
    expect(ampelOf(0.08, 1)).toBe('bad');
    expect(ampelOf(0.01, 7)).toBe('bad');
    expect(ampelOf(null, null)).toBe('none');
  });
  it('source levels (#262)', () => {
    const tileCam = { isCamera: true, isSplitInput: false }, mv = { isCamera: false, isSplitInput: true }, direct = { isCamera: false, isSplitInput: false };
    expect([tileCam, mv, direct].map((s) => onLevel('camera', s))).toEqual([true, false, true]);
    expect([tileCam, mv, direct].map((s) => onLevel('input', s))).toEqual([false, true, true]);
    expect([tileCam, mv, direct].every((s) => onLevel('all', s))).toBe(true);
  });
});

describe('seams on a clean picture (#217)', () => {
  it('an 8-bit ramp has no seams: no layout fits, no line moves', () => {
    const w = 320, h = 180, ramp = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) ramp[y * w + x] = Math.round((x / (w - 1)) * 255) / 255;
    expect(guessLayout(ramp, w, h).score).toBeLessThan(1000);
    expect(fitTiles(layoutTiles('2x2'), seamProfiles(ramp, w, h)).found).toBe(0);
  });
});
