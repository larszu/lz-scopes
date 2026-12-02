import { describe, expect, it } from 'vitest';
import { PPM_TYPES, VU_OMEGA, VU_ZETA, ballisticDb, ppmCalibration, readings, secondOrderStep, toneBurst, BallisticBank } from '../src/audio/dsp/ballistics';
import { channelMapText, isIdentityMap, resolveChannelMap, swapSlots } from '../src/audio/channelMap';
import { AudioAnalysis } from '../src/audio/analysis';

const FS = 48000;
const at = (r: Float64Array, ms: number) => r[Math.round((FS * ms) / 1000) - 1];

describe('VU, IEC 60268-17', () => {
  it('step response: 99 % after 300 ms, overshoot 1 … 1.5 %', () => {
    const r = readings('vu', FS, toneBurst(FS, 1000, 1500));
    expect(at(r, 300)).toBeGreaterThan(0.985);
    expect(at(r, 300)).toBeLessThan(0.995);
    expect(at(r, 290)).toBeLessThan(0.99);
    expect(at(r, 310)).toBeGreaterThan(0.99);
    const over = Math.max(...r) - 1;
    expect(over).toBeGreaterThan(0.01);
    expect(over).toBeLessThan(0.015);
    expect(Math.abs(at(r, 1500) - 1)).toBeLessThan(0.002);
  });
  it('analytic step response agrees with the discrete filter', () => {
    const r = readings('vu', FS, toneBurst(FS, 1000, 600));
    for (const ms of [50, 150, 300, 450]) expect(at(r, ms)).toBeCloseTo(secondOrderStep(VU_OMEGA, VU_ZETA, ms / 1000), 2);
  });
  it('reads the sine amplitude, not the peak of a different waveform', () => {
    const half = readings('vu', FS, toneBurst(FS, 1000, 1500, 0, 0.5));
    expect(ballisticDb(at(half, 1500))).toBeCloseTo(-6.02, 1);
  });
  it('300 ms burst reaches about full reading', () => {
    const r = readings('vu', FS, toneBurst(FS, 1000, 300, 700));
    const pk = Math.max(...r);
    expect(pk).toBeGreaterThan(0.985);
    expect(pk).toBeLessThan(1.015);
  });
  it('a 10 ms burst barely moves it (average-responding, slow)', () => {
    const pk = Math.max(...readings('vu', FS, toneBurst(FS, 1000, 10, 500)));
    expect(ballisticDb(pk)).toBeLessThan(-20);
  });
});

describe('PPM, IEC 60268-10', () => {
  for (const kind of ['ppm1', 'ppm2a'] as const) {
    it(`${kind}: steady tone reads full scale, 10 ms burst −2 dB`, () => {
      const steady = readings(kind, FS, toneBurst(FS, 5000, 300));
      expect(ballisticDb(steady[steady.length - 1])).toBeCloseTo(0, 0);
      expect(Math.abs(ballisticDb(steady[steady.length - 1]))).toBeLessThan(0.3);
      const burst = readings(kind, FS, toneBurst(FS, 5000, 10, 200));
      expect(ballisticDb(Math.max(...burst))).toBeGreaterThan(-3);
      expect(ballisticDb(Math.max(...burst))).toBeLessThan(-1);
    });
    it(`${kind}: longer bursts read higher, shorter ones lower`, () => {
      const pk = (ms: number) => ballisticDb(Math.max(...readings(kind, FS, toneBurst(FS, 5000, ms, 100))));
      expect(pk(3)).toBeLessThan(pk(5));
      expect(pk(5)).toBeLessThan(pk(10));
      expect(pk(10)).toBeLessThan(pk(100));
      expect(pk(100)).toBeGreaterThan(-0.5);
    });
  }
  it('return time: Type I 20 dB in 1.5 s, Type IIa 24 dB in 2.8 s', () => {
    for (const kind of ['ppm1', 'ppm2a'] as const) {
      const { dropDb, fall } = PPM_TYPES[kind];
      const r = readings(kind, FS, toneBurst(FS, 5000, 400, Math.round(fall * 1000) + 500));
      const t0 = Math.round((FS * 400) / 1000), top = ballisticDb(r[t0 - 1]);
      expect(ballisticDb(r[t0 + Math.round(FS * fall) - 1]) - top).toBeCloseTo(-dropDb, 0);
      // halfway: linear in dB
      expect(ballisticDb(r[t0 + Math.round((FS * fall) / 2) - 1]) - top).toBeCloseTo(-dropDb / 2, 0);
    }
  });
  it('calibration is per sample rate and cached', () => {
    const a = ppmCalibration(48000), b = ppmCalibration(44100);
    expect(ppmCalibration(48000)).toBe(a);
    expect(b.k).toBeGreaterThan(a.k);
  });
  it('94 ms burst at 44.1 kHz also reads about −2 dB at 10 ms', () => {
    const fs = 44100, r = readings('ppm1', fs, toneBurst(fs, 5000, 10, 50));
    const pk = ballisticDb(Math.max(...r));
    expect(pk).toBeGreaterThan(-3);
    expect(pk).toBeLessThan(-1);
  });
});

describe('ballistics in the analysis', () => {
  it('a bank fed through AudioAnalysis follows the signal', () => {
    const a = new AudioAnalysis(FS, 2);
    const bank = a.ballistic('ppm1');
    expect(bank).toBeInstanceOf(BallisticBank);
    const x = toneBurst(FS, 1000, 500, 0, 0.5);
    a.push([x, new Float32Array(x.length)], x.length);
    expect(ballisticDb(bank.value(0))).toBeCloseTo(-6, 0);
    expect(bank.value(1)).toBe(0);
    expect(a.ballistic('ppm1')).toBe(bank);
  });
});

describe('channel routing (#183)', () => {
  it('parses a permutation, keeps own position for gaps and invalid entries', () => {
    expect(resolveChannelMap('1,2,5,6,3,4', 6)).toEqual([0, 1, 4, 5, 2, 3]);
    expect(resolveChannelMap('', 4)).toEqual([0, 1, 2, 3]);
    expect(resolveChannelMap('2,,x,9', 4)).toEqual([1, 1, 2, 3]);
    expect(resolveChannelMap('2 1', 3)).toEqual([1, 0, 2]);
  });
  it('round-trips and swaps', () => {
    expect(channelMapText([0, 1, 2])).toBe('');
    expect(channelMapText([1, 0, 2])).toBe('2,1,3');
    expect(isIdentityMap(resolveChannelMap('2,1,3', 3))).toBe(false);
    expect(swapSlots([0, 1, 2], 0, 2)).toEqual([2, 1, 0]);
    expect(swapSlots([0, 1], 0, 5)).toEqual([0, 1]);
  });
});
