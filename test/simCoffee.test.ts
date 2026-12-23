import { describe, expect, it } from 'vitest';
import { coffeeNext, deskBlocked, type CoffeeAction, type CoffeePhase } from '../src/simulator/coffee';

describe('free practice coffee state', () => {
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
