// Shading simulator: what happens on the set, worked out from the time since the act began – the same every
// time, so that a mission can be repeated. No DOM, no three.js (test/simStudio.test.ts).

/** Seconds and who has the word: p = presenter, g = guest. The presenter greets the audience first. */
const TALK: readonly (readonly [number, 'greet' | 'p' | 'g' | 'pause'])[] = [[7, 'greet'], [4, 'p'], [11, 'g'], [0.8, 'pause'], [5, 'p'], [14, 'g'], [3, 'p'], [9, 'g'], [1, 'pause'], [6, 'p'], [12, 'g']];
const ROUND = TALK.slice(1).reduce((a, [s]) => a + s, 0);
export interface Turn { who: 'greet' | 'p' | 'g' | 'pause'; /** seconds since this turn began */ since: number }
export function turnAt(t: number): Turn {
  let x = Math.max(0, t);
  if (x < TALK[0][0]) return { who: 'greet', since: x };
  x = (x - TALK[0][0]) % ROUND;
  for (const [s, who] of TALK.slice(1)) { if (x < s) return { who, since: x }; x -= s; }
  return { who: 'p', since: 0 };
}
/** Small movements of a hand on the pan bar, in radians: [yaw, pitch]. */
export const sway = (t: number, seed: number): [number, number] => [0.0022 * Math.sin(t * 0.61 + seed) + 0.0012 * Math.sin(t * 1.43 + seed * 2.3), 0.0014 * Math.sin(t * 0.47 + seed * 1.7) + 0.0008 * Math.sin(t * 1.21 + seed)];
