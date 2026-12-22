// The vision mixer of the shading simulator (src/simulator/devices/mixer.ts).
import { describe, expect, it } from 'vitest';
import { auto, bar, cut, fadeToBlack, keyAuto, keyCut, newMixer, picture, prepare, punch, setRate, step, tallies, toggleNext } from '../src/simulator/devices/mixer';
import { connect, newRouter, press } from '../src/simulator/devices/router';
import type { MixerState } from '../src/simulator/contract';

const run = (m: MixerState, seconds: number, dt = 0.02) => { for (let t = 0; t < seconds - 1e-9; t += dt) m = step(m, dt); return m; };
const r = newRouter();

describe('vision mixer', () => {
  it('cuts: programme and preview change places', () => {
    const m = cut(newMixer());
    expect([m.pgm, m.pvw, m.pos]).toEqual(['cam2', 'cam1', 0]);
  });
  it('a hot cut on the programme row leaves the preview alone', () => {
    const m = punch(newMixer(), 'line1');
    expect([m.pgm, m.pvw]).toEqual(['line1', 'cam2']);
  });
  it('AUTO takes the chosen number of frames and then changes places', () => {
    const half = run(auto(newMixer()), 0.5);
    expect(half.pos).toBeCloseTo(0.5, 1);
    expect([half.pgm, half.pvw]).toEqual(['cam1', 'cam2']);
    const done = run(half, 0.6);
    expect([done.pgm, done.pvw, done.pos, done.auto]).toEqual(['cam2', 'cam1', 0, false]);
    const slow = run(auto(setRate(newMixer(), 50)), 1);
    expect(slow.pos).toBeCloseTo(0.5, 1);
  });
  it('T-bar: back to the start changes nothing, to the end changes places, a hand stops AUTO', () => {
    const m = bar(newMixer(), 0.7);
    expect(picture(m, 'pgm')).toMatchObject({ a: 'cam1', b: 'cam2', pos: 0.7 });
    expect(bar(m, 0)).toMatchObject({ pgm: 'cam1', pvw: 'cam2', pos: 0 });
    expect(bar(m, 1)).toMatchObject({ pgm: 'cam2', pvw: 'cam1', pos: 0 });
    expect(bar(run(auto(newMixer()), 0.3), 0.4).auto).toBe(false);
  });
  it('the preview row is dead while a transition runs', () => {
    const m = bar(newMixer(), 0.4);
    expect(prepare(m, 'cam4')).toBe(m);
  });
  it('the next transition can take the caption along, alone or with the background', () => {
    const both = toggleNext(newMixer(), 'key');
    expect(picture(both, 'pvw')).toMatchObject({ a: 'cam2', key: 1 });
    expect(cut(both)).toMatchObject({ pgm: 'cam2', key: true, keyPos: 1 });
    const only = toggleNext(both, 'bg');
    expect(picture(only, 'pvw')).toMatchObject({ a: 'cam1', key: 1 });
    expect(picture(bar(only, 0.25), 'pgm')).toMatchObject({ a: 'cam1', pos: 0, key: 0.25 });
    expect(cut(only)).toMatchObject({ pgm: 'cam1', pvw: 'cam2', key: true });
    expect(toggleNext(only, 'key')).toBe(only); // one of the two stays chosen
  });
  it('captions are in the programme but not in the clean output', () => {
    const m = keyCut(newMixer());
    expect(picture(m, 'pgm')).toMatchObject({ key: 1, logo: 1 });
    expect(picture(m, 'clean')).toMatchObject({ key: 0, logo: 0 });
    expect(run(keyAuto(m), 1.1)).toMatchObject({ key: false, keyPos: 0 });
  });
  it('fades to black and back', () => {
    const dark = run(fadeToBlack(newMixer()), 1.1);
    expect(picture(dark, 'pgm').black).toBe(1);
    expect(picture(dark, 'clean').black).toBe(0);
    expect(run(fadeToBlack(dark), 1.1).ftb).toBe(0);
  });
  it('stands still when nothing runs', () => { const m = newMixer(); expect(step(m, 0.04)).toBe(m); });
});

describe('tally', () => {
  it('red is what is seen, green what comes next', () => {
    expect(tallies(newMixer(), r)).toMatchObject({ cam1: 'air', cam2: 'preview', cam3: 'off', gfx: 'off' });
  });
  it('in a dissolve both cameras are on air, and the caption is a source too', () => {
    expect(tallies(bar(newMixer(), 0.1), r)).toMatchObject({ cam1: 'air', cam2: 'air' });
    expect(tallies(keyCut(newMixer()), r).gfx).toBe('air');
  });
  it('follows the line to the transmitter, not the programme row', () => {
    const past = connect(press(press(r, 'out:tx'), 'lock'), 'tx', 'cam3');
    expect(tallies(newMixer(), past)).toMatchObject({ cam1: 'off', cam3: 'air', cam2: 'preview' });
  });
});
