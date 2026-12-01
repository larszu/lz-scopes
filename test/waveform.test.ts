import { describe, expect, it } from 'vitest';
import { WAVE_ZOOMS, channelLayout, waveLevel, waveTicks, waveY } from '../src/graticule';

describe('waveform zoom and channels', () => {
  it('black zoom: 1 % ticks from −5 to 15 %, majors every 5 %', () => {
    const t = waveTicks('percent', 'sdr', 1000, WAVE_ZOOMS.black);
    expect(t.map((x) => x.label)).toEqual(Array.from({ length: 21 }, (_, i) => String(i - 5)));
    expect(t.filter((x) => x.major).map((x) => x.label)).toEqual(['-5', '0', '5', '10', '15']);
    // 10-bit codes: 0 % = 64
    expect(waveTicks('bit10', 'sdr', 1000, WAVE_ZOOMS.black).find((x) => x.level === 0)!.label).toBe('64');
  });
  it('waveLevel is the inverse of waveY for every range', () => {
    const r = { x: 0, y: 10, w: 100, h: 200 };
    for (const range of Object.values(WAVE_ZOOMS)) expect(waveLevel(r, waveY(r, 0.1, range), range)).toBeCloseTo(0.1, 9);
  });
  it('parade closes up when channels are hidden', () => {
    expect(channelLayout('parade', { g: false })).toEqual({ sec: [0, -1, 1, -1], n: 2, names: ['R', 'B'] });
    expect(channelLayout('yrgb', { y: false })).toEqual({ sec: [-1, 0, 1, 2], n: 3, names: ['R', 'G', 'B'] });
    // hiding everything falls back to all channels
    expect(channelLayout('parade', { r: false, g: false, b: false }).n).toBe(3);
    expect(channelLayout('wf-rgb', { b: false })).toEqual({ sec: [0, 0, -1, -1], n: 1, names: [] });
  });
});


describe('graticule density (#238)', () => {
  it('off draws nothing, sparse only the main lines, dense a line between neighbours', async () => {
    const { waveTicks, densityTicks } = await import('../src/graticule');
    const base = waveTicks('percent', 'sdr');
    expect(densityTicks(base, 'off', 'percent')).toEqual([]);
    expect(densityTicks(base, 'normal', 'percent')).toEqual(base);
    const sparse = densityTicks(base, 'sparse', 'percent');
    expect(sparse.length).toBeGreaterThan(0);
    expect(sparse.length).toBeLessThan(base.length);
    expect(sparse.every((k) => k.major)).toBe(true);
    const dense = densityTicks(base, 'dense', 'percent');
    expect(dense.length).toBe(base.length * 2 - 1);
    // the new lines lie halfway and carry their own value (5 % between 0 and 10 %)
    expect(dense.find((k) => Math.abs(k.level - 0.05) < 1e-9)).toMatchObject({ label: '5', major: false });
    const bit = densityTicks(waveTicks('bit8', 'sdr'), 'dense', 'bit8');
    expect(bit.some((k) => k.label !== '' && !k.major)).toBe(true);
    // units without a code value scale get lines without labels
    const stops = waveTicks('stop', 'sdr');
    expect(densityTicks(stops, 'dense', 'stop').filter((k) => !stops.some((b) => b.level === k.level)).every((k) => k.label === '')).toBe(true);
  });

  /** a 2D context that only counts: horizontal lines and labels drawn by the waveform graticule */
  function recorder() {
    const log = { h: 0, labels: [] as string[], pending: [] as [number, number][] };
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (t, k: string) => {
        if (k === 'moveTo') return (x: number, y: number) => { log.pending = [[x, y]]; };
        if (k === 'lineTo') return (x: number, y: number) => { if (log.pending[0]?.[1] === y && x !== log.pending[0][0]) log.h++; };
        if (k === 'fillText') return (text: string) => { log.labels.push(text); };
        if (k in t) return t[k];
        return () => {};
      },
      set: (t, k: string, v) => { t[k] = v; return true; },
    }) as unknown as CanvasRenderingContext2D;
    return { ctx, log };
  }

  it('the waveform graticule draws fewer or more lines with the density (overlay scopes)', async () => {
    const { drawWaveGraticule } = await import('../src/graticule');
    const count = (density: 'off' | 'sparse' | 'normal' | 'dense') => {
      const { ctx, log } = recorder();
      drawWaveGraticule(ctx, 'wf-luma', { x: 44, y: 8, w: 300, h: 300 }, 'percent', 'sdr', { density, marks: false, names: false });
      return log;
    };
    const [off, sparse, normal, dense] = (['off', 'sparse', 'normal', 'dense'] as const).map(count);
    expect(off.h).toBe(0);
    expect(sparse.h).toBeGreaterThan(0);
    expect(sparse.h).toBeLessThan(normal.h);
    expect(dense.h).toBeGreaterThan(normal.h);
    // the scale labels follow the lines, the unit label stays
    expect(off.labels.filter((l) => /^\d+$/.test(l))).toEqual([]);
    expect(dense.labels.filter((l) => /^\d+$/.test(l)).length).toBeGreaterThanOrEqual(normal.labels.filter((l) => /^\d+$/.test(l)).length);
  });
});
