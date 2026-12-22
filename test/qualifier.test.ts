import { expect, it } from 'vitest';
import { accepts, type Qualifier } from '../src/qualifier';
import { computeStats } from '../src/sources';
import { DEFAULT_QC, evaluate } from '../src/qclog';

const mask: Qualifier = { hue: [.95, .05], luma: [.1,.35], saturation: [.6,1], shape: 'rect', points: [[0,0],[.5,1]] };
it('intersects a hue across red, saturation and luma with all mask shapes', () => {
  const px = new Uint8Array([255,0,0,0, 0,255,0,85, 255,0,0,170, 128,128,128,255]);
  const count = (q?: Qualifier) => computeStats(px, 4, 1, 1, 255, .2126, .0722, null, undefined, undefined, undefined, q).samples;
  expect(count(mask)).toBe(1);
  expect(count({ ...mask, shape: 'ellipse' })).toBe(1);
  expect(count({ ...mask, shape: 'free', points: [[0,0],[.5,.5],[0,1]] })).toBe(1);
  expect(accepts(mask,.25,.5,.5,.5,.5,.2)).toBe(false);
  expect(count()).toBe(4);
});
it('measures a 16-bit alpha ramp, hard cuts and illegal levels separately', () => {
  const ramp = (a: number[]) => computeStats(a.flatMap(v => [0,0,0,v]), a.length, 1, 1, 65535, .2126, .0722);
  const stats = ramp([0,21845,43690,65535]);
  expect(stats.alpha?.partial).toBe(.5);
  for (const i of [0,85,170,255]) expect(stats.alpha?.hist[i]).toBe(1);
  expect(ramp([0,65535]).alpha?.partial).toBe(0);
  const result = evaluate({ stats: ramp([-1,65536]), r103: null, peakDb: null, unchangedMs: 0, freezeApplies: false, signal: null }, DEFAULT_QC);
  expect(result.alphaRange.on).toBe(true);
  expect(result.alphaEdge.on).toBe(false);
});
