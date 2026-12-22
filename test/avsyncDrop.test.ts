import { describe, expect, it } from 'vitest';
import { AvSyncMeter } from '../src/audio/dsp/avsync';

// Second-counter picture at 25 fps: two bright flash frames, then the counter cells, whose mean
// luma differs from second to second. On a busy machine frames are missing before the flash.
const FS = 48000, DELAY = 1.3, SEC = 6;

function run(dropped: (frame: number) => boolean) {
  const m = new AvSyncMeter(FS);
  const pcm = new Float32Array((SEC + 2) * FS);
  for (let s = 0; s < SEC; s++) for (let i = 0; i < 0.1 * FS; i++) pcm[Math.round((s + DELAY) * FS) + i] = 0.5 * Math.sin((2 * Math.PI * 1000 * i) / FS);
  for (let f = 0; f < SEC * 25; f++) {
    if (dropped(f)) continue;
    const s = Math.floor(f / 25), k = f % 25;
    m.pushVideo(f / 25, k < 2 ? 0.92 : s % 2 ? 0.05 : 0.15, k < 2 ? null : 1000 + s);
  }
  m.pushAudio([pcm], pcm.length, 0);
  return m.marks().flashes;
}

describe('A/V offset with missing pictures', () => {
  it('every picture there: flash at its frame', () => {
    for (const t of run(() => false)) expect(Math.abs(t - Math.round(t))).toBeLessThan(0.02);
  });
  it('pictures missing before the flash do not move it into the gap', () => {
    const flashes = run((f) => f % 25 >= 5 && f >= 25);
    expect(flashes.length).toBeGreaterThan(2);
    for (const t of flashes) expect(Math.abs(t - Math.round(t))).toBeLessThan(0.02);
  });
  it('first flash picture missing as well: at most one frame off', () => {
    const flashes = run((f) => f >= 25 && (f % 25 >= 5 || f % 25 === 0));
    expect(flashes.length).toBeGreaterThan(2);
    for (const t of flashes) expect(Math.abs(t - Math.round(t))).toBeLessThan(0.045);
  });
});
