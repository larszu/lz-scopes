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
