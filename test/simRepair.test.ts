import { expect, test } from 'vitest';
import { cableRepair } from '../src/simulator/player/repair';

test('cable repair takes 1.6 seconds even at two frames per second', () => {
  const repair = cableRepair(500);
  for (const ms of [1000, 1500, 2000, 2099]) expect(repair.progress(ms, true)).toBe((ms - 500) / 1600);
  expect(repair.progress(2100, true)).toBe(1);
  expect(repair.progress(3200, true)).toBe(1);
});

test('a pause and a hidden tab without frames cannot complete the repair', () => {
  const repair = cableRepair(100);
  expect(repair.progress(900, true)).toBe(0.5);
  expect(repair.progress(1000, false)).toBe(0.5);
  expect(repair.progress(5000, true)).toBe(0.5);
  repair.suspend();
  expect(repair.progress(25000, true)).toBe(0.5);
  expect(repair.progress(25800, true)).toBe(1);
});
