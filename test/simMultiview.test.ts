import { describe, expect, it } from 'vitest';
import { INPUTS, SOURCES } from '../src/simulator/contract';
import { WALL, WALL_WIDTH, WALL_HEIGHT, wallLamp, wallPicture } from '../src/simulator/feeds/multiview';
import { newMixer, prepare, cut, picture, tallies } from '../src/simulator/devices/mixer';
import { newRouter, press } from '../src/simulator/devices/router';

describe('studio multiview layout', () => {
  it('fills both native 16:9 walls, with no gaps or overlaps and unwarped images', () => {
    for (const tiles of Object.values(WALL)) {
      let area = 0;
      for (const t of tiles) {
        expect(t.x).toBeGreaterThanOrEqual(0); expect(t.y).toBeGreaterThanOrEqual(0);
        expect(t.x + t.w).toBeLessThanOrEqual(WALL_WIDTH); expect(t.y + t.h).toBeLessThanOrEqual(WALL_HEIGHT);
        for (const b of tiles.filter((x) => x !== t)) expect(t.x >= b.x + b.w || b.x >= t.x + t.w || t.y >= b.y + b.h || b.y >= t.y + t.h).toBe(true);
        const [, y, w, h] = wallPicture(t); expect((w * t.w) / (h * t.h)).toBeCloseTo(16 / 9); expect(y * t.h).toBeGreaterThanOrEqual(t.umd - 1e-8);
        expect(y + h).toBeLessThanOrEqual(1); area += t.w * t.h;
      }
      expect(area).toBe(WALL_WIDTH * WALL_HEIGHT);
    }
  });
  it('shows preview/programme at the top and the four cameras and actual playback sources below', () => {
    expect(WALL.multi2.map((t) => t.id)).toEqual(['pvw', 'pgm', 'cam1', 'cam2', 'cam3', 'cam4', 'lyrics', 'gfx', 'line1', 'line2']);
    expect(WALL.multi2[0]).toMatchObject({ x: 0, y: 360, w: 640 }); expect(WALL.multi2[1]).toMatchObject({ x: 640, y: 360, w: 640 });
    expect(WALL.multi2.slice(2).every(t => t.w === 320 && t.y < 360)).toBe(true);
  });
  it('lyrics is an actual mixer and router input; red/green tallies follow cut and transmitter routing', () => {
    expect(SOURCES).toContain('lyrics'); expect(INPUTS).toContain('lyrics');
    const r = newRouter(), m = prepare(newMixer(), 'lyrics');
    expect(picture(m, 'pvw').a).toBe('lyrics'); expect(wallLamp('lyrics', m, r)).toBe('preview');
    const after = cut(m);
    expect(picture(after, 'pgm').a).toBe('lyrics'); expect(wallLamp('lyrics', after, r)).toBe('air'); expect(wallLamp('cam1', after, r)).toBe('preview');
    expect(wallLamp('pgm', after, r)).toBe('air'); expect(wallLamp('pvw', after, r)).toBe('preview');
    const rx = ['out:scope', 'in:lyrics', 'take'].reduce(press, r); expect(rx.out.scope).toBe('lyrics');
    const tx = ['out:tx', 'lock', 'in:cam3', 'take'].reduce(press, rx); expect(tallies(after, tx).cam3).toBe('air'); expect(wallLamp('lyrics', after, tx)).toBe('off');
  });
});
