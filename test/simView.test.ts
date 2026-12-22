import { describe, expect, it } from 'vitest';
import { wantedView } from '../src/simulator/view';

// Which of its two views the page of the shading simulator opens.
const at = (search = '', hash = '') => ({ search, hash });
describe('view of the simulator page', () => {
  it('is the game unless somebody chose the flat exercises', () => {
    expect(wantedView(at(), null)).toBe('3d'); expect(wantedView(at(), '2d')).toBe('2d'); expect(wantedView(at(), 'nonsense')).toBe('3d');
  });
  it('follows the address before the last choice', () => {
    expect(wantedView(at('?view=2d'), '3d')).toBe('2d'); expect(wantedView(at('?view=3d'), '2d')).toBe('3d');
  });
  it('opens a link to an exercise in the flat view', () => {
    expect(wantedView(at('', '#match'), '3d')).toBe('2d'); expect(wantedView(at('?view=3d', '#match'), null)).toBe('3d');
  });
});
