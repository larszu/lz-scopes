import { describe, expect, it } from 'vitest';
import { CAMS } from '../src/simulator/contract';
import { crewPractice } from '../src/simulator/crew/practice';
import { chooseLocalVoice } from '../src/simulator/crew/voice';
describe('optional seeded camera crew training',()=>{
  it('disabled by default; seeded fault only after eight seconds; only correct camera restores lens',()=>{
    const a=crewPractice(123),b=crewPractice(123);
    expect(a.tick(100)).toBeNull();
    a.enable(true);b.enable(true);expect(a.tick(7.99)).toBeNull();const f=a.tick(.02)!;
    expect(f).toEqual(b.tick(8)); expect(a.focus(f.cam,500)).toBe(150);
    const other=CAMS.find(c=>c!==f.cam)!;expect(a.focus(other,500)).toBe(500);
    expect(a.correct(other)).toBe(false);expect(a.focus(f.cam,500)).toBe(150);
    expect(a.correct(f.cam)).toBe(true);expect(a.focus(f.cam,500)).toBe(500);expect(a.tick(34)).toBeNull();
    expect(a.tick(21)).not.toBeNull();a.enable(false);expect(a.incident).toBeNull();expect(a.tick(100)).toBeNull();a.enable(true);expect(a.tick(8)).toEqual(f);
  });
  it('reset clears faults without changing nominal focus or generating a required mission failure',()=>{
    const a=crewPractice(2);a.enable(true);const f=a.tick(8)!;a.reset();expect(a.focus(f.cam,300)).toBe(300);expect(a.enabled).toBe(false);
  });
});
describe('local-only crew speech selection',()=>{
  const remote={lang:'de-DE',localService:false}, local={lang:'de-AT',localService:true}, english={lang:'en-US',localService:true};
  it('never chooses a remote system voice even if that is the exact language',()=>{
    expect(chooseLocalVoice([remote,local,english],'de-DE')).toBe(local);
    expect(chooseLocalVoice([remote,english],'de-DE')).toBeUndefined();
    expect(chooseLocalVoice([remote,local,english],'en')).toBe(english);
  });
});

describe('optional cable incidents', () => {
  function next(seed: number) {
    const crew = crewPractice(seed);
    crew.enable(true);
    const first = crew.tick(8)!;
    expect(first.kind).toBe('focus');
    expect(crew.correct(first.cam, 'cable')).toBe(false);
    expect(crew.correct(first.cam, 'focus')).toBe(true);
    return crew;
  }

  it('uses the seed for the delay and staffed pedestal, never the crane', () => {
    const choices = new Set<string>();
    for (let seed = 1; seed <= 25; seed++) {
      const a = next(seed), b = next(seed);
      let at = 0;
      while (!a.incident && at < 56) {
        expect(a.tick(.5)).toEqual(b.tick(.5));
        expect(a.motion).toEqual(b.motion);
        at += .5;
      }
      expect(at).toBeGreaterThanOrEqual(35);
      expect(at).toBeLessThanOrEqual(55);
      expect(a.incident?.kind).toBe('cable');
      choices.add(a.incident!.cam);
    }
    expect([...choices].sort()).toEqual(['cam1', 'cam2', 'cam3']);
  });

  it('yields to the player, stops until released on the right channel and returns without any focus change', () => {
    const crew = next(23000);
    expect(crew.tick(60, () => false)).toBeNull();
    expect(crew.motion?.cm).toBe(0);
    crew.tick(1);
    expect(crew.motion?.cm).toBeCloseTo(17);
    const snag = crew.tick(1)!;
    expect(snag.kind).toBe('cable');
    expect(crew.motion).toEqual({ cam: snag.cam, cm: 34, caught: true });
    expect(crew.focus(snag.cam, 480)).toBe(480);
    expect(crew.correct(snag.cam, 'status')).toBe(false);
    expect(crew.correct(snag.cam, 'focus')).toBe(false);
    expect(crew.correct('cam4', 'cable')).toBe(false);
    expect(crew.tick(200)).toBeNull();
    expect(crew.motion?.cm).toBe(34);
    expect(crew.correct(snag.cam, 'cable')).toBe(true);
    expect(crew.motion?.caught).toBe(false);
    crew.tick(1, () => false);
    expect(crew.motion?.cm).toBe(34);
    expect(crew.tick(100, () => true, 1)).toBeNull();
    expect(crew.motion?.cm).toBe(58);
    crew.tick(4);
    expect(crew.motion).toBeNull();
    expect(crew.tick(55)?.kind).toBe('focus');
  });

  it('limits physical movement on a slow renderer and cancels outstanding events on disable', () => {
    const crew = next(2);
    crew.tick(55, () => true, .1);
    expect(crew.motion!.cm).toBeGreaterThan(0);
    expect(crew.motion!.cm).toBeLessThan(1);
    expect(crew.incident).toBeNull();
    crew.tick(2);
    expect(crew.incident?.kind).toBe('cable');
    crew.enable(false);
    expect(crew.incident).toBeNull();
    expect(crew.motion).toBeNull();
    expect(crew.tick(900)).toBeNull();
  });
});
