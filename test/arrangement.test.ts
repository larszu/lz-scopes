import { describe, expect, it } from 'vitest';
import { arrangement } from '../src/dock';

// "Custom" in the header (12/2026) is read off the arrangement: dragging a sash is no change,
// moving or stacking a panel is, and putting it back undoes it.
const leaf = (views: string[], size = 100) => ({ type: 'leaf', size, data: { views, activeView: views[0], id: String(size) } });
const branch = (...data: unknown[]) => ({ type: 'branch', data });
const dock = (root: unknown, orientation = 'HORIZONTAL') => ({ grid: { root, orientation, width: 1, height: 1 }, panels: {} });

describe('arrangement', () => {
  const base = dock(branch(leaf(['p0']), branch(leaf(['p1']), leaf(['p2']))));
  it('ignores sizes and the tab in front', () => {
    expect(arrangement(dock(branch(leaf(['p0'], 7), branch(leaf(['p1'], 8), leaf(['p2'], 9)))))).toBe(arrangement(base));
  });
  it('sees a swapped, a stacked and a closed panel, and the direction', () => {
    const all = [base, dock(branch(leaf(['p1']), branch(leaf(['p0']), leaf(['p2'])))), dock(branch(leaf(['p0']), leaf(['p1', 'p2']))),
      dock(branch(leaf(['p0']), leaf(['p1']))), dock((base.grid as { root: unknown }).root, 'VERTICAL'), { ...base, floatingGroups: [{ data: { views: ['p3'] } }] }].map(arrangement);
    expect(new Set(all).size).toBe(all.length);
  });
  it('copes with nothing', () => { expect(arrangement(null)).toBe(''); expect(arrangement({})).toBe(''); });
});
