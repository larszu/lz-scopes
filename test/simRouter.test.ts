// The router panel of the shading simulator (src/simulator/devices/router.ts).
import { describe, expect, it } from 'vitest';
import { connect, light, newRouter, press, ready, refused } from '../src/simulator/devices/router';

const keys = (...k: string[]) => k.reduce(press, newRouter());

describe('router panel', () => {
  it('uses the original animated studio background by default and lets the operator route VT separately', () => {
    expect(newRouter().out.led).toBe('studioBg');
    const vt=keys('out:led','in:line1','take'); expect(vt.out.led).toBe('line1');
    expect(press(press(vt,'in:studioBg'),'take').out.led).toBe('studioBg');
  });
  it('switches with output, input, TAKE and not before', () => {
    const asked = keys('out:monitor', 'in:cam3');
    expect(asked.out.monitor).toBe('cam1');
    expect([light(asked, 'in:cam1'), light(asked, 'in:cam3'), light(asked, 'take')]).toEqual(['on', 'blink', 'blink']);
    const done = press(asked, 'take');
    expect(done.out.monitor).toBe('cam3');
    expect([done.ask.in, light(done, 'in:cam3'), light(done, 'take')]).toEqual([null, 'on', 'off']);
  });
  it('touches only the chosen output', () => {
    const before = newRouter(), after = keys('out:rec', 'in:clean', 'take');
    expect(after.out).toEqual({ ...before.out, rec: 'clean' });
  });
  it('choosing another output forgets the input that was asked for', () => {
    expect(keys('out:monitor', 'in:cam3', 'out:led').ask).toEqual({ out: 'led', in: null });
  });
  it('the input that is on already asks for nothing', () => {
    expect(ready(keys('out:monitor', 'in:cam3', 'in:cam1'))).toBe(false);
  });
  it('the line to the transmitter is locked until somebody unlocks it', () => {
    const locked = keys('out:tx', 'in:cam2');
    expect([refused(locked), press(locked, 'take').out.tx, connect(locked, 'tx', 'cam2')]).toEqual([true, 'pgm', locked]);
    expect(press(press(locked, 'lock'), 'take').out.tx).toBe('cam2');
  });
  it('unknown keys change nothing', () => { const r = newRouter(); for (const k of ['out:nix', 'in:', 'x', 'take', 'clear']) expect(press(r, k)).toBe(r); });
});
