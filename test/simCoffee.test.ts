import { describe, expect, it } from 'vitest';
import { coffeeNext, deskBlocked, COFFEE_HOME, COFFEE_DESK, type CoffeeAction, type CoffeePhase } from '../src/simulator/coffee';

describe('free practice coffee state', () => {
  it('places the mug within the table and desk bounds, clear of the chart and laptop', () => {
    // Table radius 29 and cup-base radius 3.55 from the actual studio mesh.
    expect(Math.hypot(COFFEE_HOME[0]-1020, COFFEE_HOME[2]+392) + 3.55).toBeLessThan(29);
    // Front approach sees the coffee closer than the nearby chart (1005, -380).
    expect(Math.hypot(COFFEE_HOME[0] - 1035, COFFEE_HOME[2] + 338)).toBeLessThan(Math.hypot(1005-1035,-380+338));
    // RCP right edge 29; laptop at x=68 even in its future leftmost movable position.
    expect(COFFEE_DESK[0]-4.1).toBeGreaterThan(29);
    expect(COFFEE_DESK[0]+7.5).toBeLessThan(68 - 18 * Math.cos(0.34) - 12.5 * Math.sin(0.34));
  });
  it('only picks up, places, tips and resets in the expected order', () => {
    let p: CoffeePhase = 'home';
    p = coffeeNext(p,'tip',true); expect(p).toBe('home');
    p = coffeeNext(p,'pickup',true); expect(p).toBe('carried');
    p = coffeeNext(p,'tip',true); expect(p).toBe('carried');
    p = coffeeNext(p,'place',true); expect(p).toBe('desk');
    expect(coffeeNext(p,'pickup',true)).toBe('carried');
    p = coffeeNext(p,'tip',true); expect(p).toBe('spilled');
    expect(coffeeNext(p,'pickup',true)).toBe('spilled');
    p = coffeeNext(p,'reset',true); expect(p).toBe('home');
  });
  it('never enables a mission incident, including an old spill carried into a new mission', () => {
    for (const phase of ['home','carried','desk','spilled'] as const)
      for (const action of ['pickup','place','tip','reset'] as CoffeeAction[])
        expect(coffeeNext(phase,action,false)).toBe('home');
  });
  it('blocks only the two virtual shading desk controls while spilled', () => {
    for (const phase of ['home','carried','desk','spilled'] as const) {
      for (const id of ['rcp','router']) expect(deskBlocked(phase,id)).toBe(phase === 'spilled');
      for (const id of ['coffee','laptop','mixer','chart','cam1']) expect(deskBlocked(phase,id)).toBe(false);
    }
  });
});
