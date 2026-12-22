import { describe, expect, it } from 'vitest';
import { SPEED, Turner, cycle, pressed, stick, stride } from '../src/simulator/pilot';

describe('walking through the control room', () => {
  it('ignores a stick that does not rest exactly in the middle and reaches full speed at the edge', () => {
    expect(stick(0.1, -0.1)).toEqual([0, 0]);
    expect(stick(1, 0)[0]).toBeCloseTo(1);
    expect(stick(0.5, 0)[0]).toBeLessThan(0.25);
    const [x, y] = stick(1, 1);
    expect(Math.hypot(x, y)).toBeCloseTo(1);
  });
  it('is not faster on the diagonal', () => {
    expect(stride(1, 0, false, 1)).toEqual([SPEED.walk, 0]);
    expect(Math.hypot(...stride(1, 1, true, 1))).toBeCloseTo(SPEED.run);
    expect(stride(0.5, 0, false, 1)[0]).toBeCloseTo(SPEED.walk / 2);
  });
  it('goes round the usable controls in both directions', () => {
    const l = ['iris', 'whiteR', 'whiteB'] as const;
    expect(cycle(l, null, 1)).toBe('iris'); expect(cycle(l, null, -1)).toBe('whiteB');
    expect(cycle(l, 'whiteB', 1)).toBe('iris'); expect(cycle(l, 'iris', -1)).toBe('whiteB');
    expect(cycle([], null, 1)).toBeNull();
  });
  it('adds up small turns, starts anew with another control and stops at the end', () => {
    const t = new Turner();
    expect(t.add('whiteR', 128, 0.6)).toBeNull(); expect(t.add('whiteR', 128, 0.6)).toBe(129);
    expect(t.add('whiteB', 128, 0.9)).toBeNull();
    expect(t.add('iris', 254, 9)).toBe(255); expect(t.add('iris', 255, 9)).toBeNull();
  });
  it('reports a button once', () => { expect(pressed([true, true, false], [true, false, false])).toEqual([1]); });
});
