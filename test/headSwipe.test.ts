import { describe, expect, it } from 'vitest';
import { swipeDir } from '../src/headSwipe';

describe('swipe on the panel head (#185)', () => {
  it('needs a long enough, mostly vertical pull', () => {
    expect(swipeDir(0, -40)).toBe('up');
    expect(swipeDir(10, 60)).toBe('down');
    expect(swipeDir(0, -20)).toBeNull();
    expect(swipeDir(60, -40)).toBeNull();
    expect(swipeDir(20, -40)).toBe('up');
  });
});
