import { describe, expect, it } from 'vitest';
import { DEFAULT_GS, advice, analyseGs, chromaOf, keyExcess, matte, nominalKey, rankCameras, sanitizeGs, smoothstep, verdictOf } from '../src/greenscreen/core';
import { gsFrame } from '../src/greenscreen/scene';
import { rgbDecoder } from '../src/ycbcr';

const W = 320, H = 180;
const run = (kind: 'green' | 'blue', even: boolean, g = { ...DEFAULT_GS, kind }) => analyseGs(gsFrame(W, H, kind, even), W, H, rgbDecoder(255), '709', g);

describe('green screen numbers (#283)', () => {
  it('finds the key colour of a green screen and reports a hue near green', () => {
    const a = run('green', true)!;
    expect(a).not.toBeNull();
    expect(a.share).toBeGreaterThan(0.5);
    const nom = nominalKey('green', '709'), want = ((Math.atan2(nom.cr, nom.cb) * 180) / Math.PI + 360) % 360;
    expect(Math.abs(a.hue - want)).toBeLessThan(15);
    expect(a.sat).toBeGreaterThan(0.3);
  });
  it('an evenly lit screen is good, an unevenly lit one is not (stops from the median)', () => {
    const even = run('green', true)!, uneven = run('green', false)!;
    expect(even.verdict).toBe('good');
    expect(even.stopsMax).toBeLessThan(0.1);
    expect(even.score).toBeGreaterThan(90);
    expect(uneven.stopsMax).toBeGreaterThan(0.5);
    expect(uneven.verdict).toBe('poor');
    expect(uneven.stopsHi).toBeGreaterThan(0);
    expect(uneven.stopsLo).toBeLessThan(0);
    expect(uneven.score).toBeLessThan(even.score);
  });
  it('spill: key-channel excess on the subject is counted, and absent above a strict threshold', () => {
    const a = run('green', true)!;
    expect(a.spillShare).toBeGreaterThan(0.002);
    expect(a.spillMean).toBeGreaterThan(5);
    const none = analyseGs(gsFrame(W, H, 'green', true), W, H, rgbDecoder(255), '709', { ...DEFAULT_GS, spill: 0.4 })!;
    expect(none.spillShare).toBe(0);
  });
  it('edges: the matte has half-transparent pixels at the subject outline', () => {
    const a = run('green', true)!;
    expect(a.edgeShare).toBeGreaterThan(0);
    expect(a.edgeShare).toBeLessThan(0.5);
  });
  it('blue screens work the same way', () => {
    const a = run('blue', true)!;
    expect(a.kind).toBe('blue');
    expect(a.verdict).toBe('good');
    expect(a.spillShare).toBeGreaterThan(0.002);
    // the blue screen is not a green screen
    expect(analyseGs(gsFrame(W, H, 'blue', true), W, H, rgbDecoder(255), '709', DEFAULT_GS)).toBeNull();
  });
  it('a picture without the key colour gives no analysis', () => {
    const grey = new Uint8ClampedArray(W * H * 4).fill(120);
    expect(analyseGs(grey, W, H, rgbDecoder(255), '709', DEFAULT_GS)).toBeNull();
  });
  it('matte: 0 on the key colour, 1 far away, soft in between', () => {
    const key = { cb: -0.7, cr: -0.8 };
    expect(matte(key.cb, key.cr, key, 0.3, 0.25)).toBe(0);
    expect(matte(0.2, 0.3, key, 0.3, 0.25)).toBe(1);
    const m = matte(key.cb + 0.4, key.cr, key, 0.3, 0.25);
    expect(m).toBeGreaterThan(0);
    expect(m).toBeLessThan(1);
    expect(smoothstep(0, 1, 0.5)).toBeCloseTo(0.5, 6);
  });
  it('key excess and chroma maths', () => {
    expect(keyExcess([0.2, 0.7, 0.3], 'green')).toBeCloseTo(0.4, 6);
    expect(keyExcess([0.2, 0.7, 0.3], 'blue')).toBeCloseTo(-0.4, 6);
    expect(keyExcess([0.1, 0.2, 0.9], 'blue')).toBeCloseTo(0.7, 6);
    const c = chromaOf([0.5, 0.5, 0.5], '709');
    expect(c.cb).toBeCloseTo(0, 9);
    expect(c.cr).toBeCloseTo(0, 9);
  });
  it('verdict limits, ranking and advice', () => {
    expect(verdictOf(0.25)).toBe('good');
    expect(verdictOf(0.4)).toBe('fair');
    expect(verdictOf(0.9)).toBe('poor');
    const good = run('green', true), bad = run('green', false);
    expect(rankCameras([{ a: null }, { a: bad }, { a: good }]).map((r) => r.a)).toEqual([good, bad, null]);
    expect(advice(bad!)).toContain('uneven');
    expect(advice(good!)).not.toContain('uneven');
    expect(advice({ ...good!, spillShare: 0.2 })).toContain('spill');
    expect(advice({ ...good!, spillShare: 0, edgeShare: 0, leakShare: 0 })).toEqual(['ok']);
  });
  it('settings are clamped', () => {
    expect(sanitizeGs(undefined)).toEqual(DEFAULT_GS);
    expect(sanitizeGs({ kind: 'blue', tol: 9, soft: -1, spill: NaN })).toEqual({ kind: 'blue', tol: 1, soft: 0.02, spill: DEFAULT_GS.spill });
  });
});
