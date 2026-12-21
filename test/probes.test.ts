import { describe, expect, it } from 'vitest';
import { MAX_EXTRA_PROBES, addProbe, nearestProbe } from '../src/probes';

describe('several measuring points (#305)', () => {
  it('adds up to 8 extra points, no duplicates', () => {
    let l: { x: number; y: number }[] = [];
    for (let i = 0; i < 12; i++) l = addProbe(l, { x: i, y: 0 });
    expect(l).toHaveLength(MAX_EXTRA_PROBES);
    expect(addProbe(l, { x: 0, y: 0 })).toBe(l);
  });
  it('finds the nearest point within the radius only', () => {
    const l = [{ x: 10, y: 10 }, { x: 40, y: 10 }];
    expect(nearestProbe(l, 38, 12, 5)).toBe(1);
    expect(nearestProbe(l, 25, 10, 5)).toBe(-1);
  });
});

import { pixelProbes } from '../src/probes';
it('scales layout coordinates and clips a point at the bottom right', () => {
  const pts = [{ x: .25, y: .5, name: 'Grey' }, { x: 1, y: 1 }];
  expect(pixelProbes(pts, 1920, 1080)[0]).toEqual({ x: 480, y: 540, name: 'Grey' });
  expect(pixelProbes(pts, 960, 540)[1]).toMatchObject({ x: 959, y: 539 });
});
