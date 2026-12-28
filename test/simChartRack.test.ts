import { expect, test } from 'vitest';
import type { StudioState } from '../src/simulator/contract';
import { held, mounted, patterns, put, reflectance, take } from '../src/simulator/studio/charts';

test('a swap keeps the old chart on air until exchange, then returns it to its slot', () => {
  const s = { chart: 'mark' } as StudioState;
  for (const kind of ['grey','steps','colour'] as const) {
    const old = mounted(s);
    take(s, kind);
    take(s, 'colour');
    expect([mounted(s), held(s)]).toEqual([old, kind]);
    put(s, 'mark');
    expect([mounted(s), held(s)]).toEqual([kind, old]);
    put(s, 'home');
    expect([mounted(s), held(s)]).toEqual([kind, undefined]);
    expect(patterns.filter(x => x !== mounted(s) && x !== held(s))).toHaveLength(2);
  }
  take(s, 'colour');
  put(s, 'home');
  expect(s.chart).toBe('home');
  take(s, 'grey');
  put(s, 'mark');
  expect(mounted(s)).toBe('grey');
});
test('neutral 18% and six distinct descending neutral reflectances reach the chart mesh', () => {
  const ramp = Array.from({length:6}, (_, i) => reflectance('steps', i));
  expect(ramp.every(([r,g,b], i) => r === g && g === b && (!i || r < ramp[i-1][0]))).toBe(true);
  expect(reflectance('grey', 0)).toEqual([0.18,0.18,0.18]);
  expect(new Set(reflectance('colour', 0)).size).toBeGreaterThan(1);
});
