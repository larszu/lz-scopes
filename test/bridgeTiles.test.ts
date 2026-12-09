import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module
import { cropPixels, fitSize, parseCrop, parseTiles, tileGraph, tileMagic, tileOutputArgs } from '../server/tiles.mjs';
import { shippedFfmpeg } from './shippedFfmpeg';

const until = async (f: () => boolean, ms: number) => {
  const t0 = Date.now();
  while (!f()) { if (Date.now() - t0 > ms) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 20)); }
};

describe('crop and tiles in the bridge (#217)', () => {
  it('parses crop and tile lists, drops what is unusable', () => {
    expect(parseCrop('0.5,0,0.5,0.5')).toEqual([0.5, 0, 0.5, 0.5]);
    expect(parseCrop('0,0,1,1')).toBeNull(); // whole picture = no crop
    expect(parseCrop('a,b,c,d')).toBeNull();
    expect(parseCrop('0.9,0.9,0.5,0.5')).toEqual([0.9, 0.9, 0.09999999999999998, 0.09999999999999998]);
    expect(parseTiles('0:0:0.5:0.5:960:0;0.5:0:0.5:0.5:160:5;bad;0:0:0:0')).toEqual([
      { crop: [0, 0, 0.5, 0.5], width: 960, fps: 0 },
      { crop: [0.5, 0, 0.5, 0.5], width: 160, fps: 5 },
    ]);
    expect(parseTiles(Array(40).fill('0:0:0.5:0.5').join(';'))).toHaveLength(16);
  });
  it('crops on even pixels and keeps the aspect when scaling', () => {
    expect(cropPixels([0.5, 0.5, 0.5, 0.5], 1920, 1080)).toEqual({ x: 960, y: 540, w: 960, h: 540 });
    // a 4×4 tile with a border: odd sizes move to even ones
    expect(cropPixels([0.25 + 0.01, 0.25 + 0.01, 0.23, 0.23], 1920, 1080)).toEqual({ x: 500, y: 280, w: 442, h: 248 });
    expect(fitSize(960, 540, 480)).toEqual({ width: 480, height: 270 });
    expect(fitSize(960, 540, 0)).toEqual({ width: 960, height: 540 });
  });
  it('one decoder: split into crop,scale chains, own width and rate per tile', () => {
    const g = tileGraph({ tiles: parseTiles('0:0:0.5:0.5:0:0;0.5:0.5:0.5:0.5:160:5'), srcW: 1920, srcH: 1080, scale: 'scale=960:540:flags=area:in_color_matrix=bt709:in_range=limited' });
    expect(g.graph).toBe('[0:v:0]split=2[lzs0][lzs1];'
      + '[lzs0]crop=960:540:0:0,scale=960:540:flags=area:in_color_matrix=bt709:in_range=limited[lzt0];'
      + '[lzs1]crop=960:540:960:540,scale=160:90:flags=area:in_color_matrix=bt709:in_range=limited,fps=5[lzt1]');
    expect(g.outputs.map((o: { width: number; height: number }) => [o.width, o.height])).toEqual([[960, 540], [160, 90]]);
    expect(tileOutputArgs(g.outputs, 'rgba', 5, 1).join(' ')).toBe('-map [lzt0] -fps_mode passthrough -pix_fmt rgba -threads 1 -frames:v 1 -f rawvideo pipe:5 '
      + '-map [lzt1] -fps_mode passthrough -pix_fmt rgba -threads 1 -frames:v 1 -f rawvideo pipe:6');
    // de-interlacing runs on the whole picture first; one tile needs no split
    expect(tileGraph({ tiles: parseTiles('0:0:0.5:0.5'), srcW: 1920, srcH: 1080, scale: 'scale=960:540', pre: ['bwdif'] }).graph.split(';')[0]).toBe('[0:v:0]bwdif,null[lzs0]');
    expect(tileMagic(3)).toBe('LZT\u0003');
  });

  it.skipIf(!shippedFfmpeg)('the bridge sends the cropped picture and the tiles from one ffmpeg', async () => {
    // @ts-expect-error plain JS module
    const { startBridge } = await import('../server/index.mjs');
    const { default: WebSocket } = await import('ws');
    const bridge = await startBridge({ port: 0 });
    // SMPTE bars: the top-left quarter is grey/yellow/cyan bars, the bottom-right quarter the PLUGE/black area
    const ws = new WebSocket(`ws://127.0.0.1:${bridge.port}/stream?url=test:bars&width=480&fps=5&crop=0,0,0.5,0.5&tiles=${encodeURIComponent('0:0:0.5:0.5:0:0;0.5:0.5:0.5:0.5:160:0')}`);
    const got: { info: Record<string, unknown> | null; tiles: { width: number; height: number }[] | null; main: number; t: Map<number, Buffer> } = { info: null, tiles: null, main: 0, t: new Map() };
    let infos = 0;
    try {
      ws.on('message', (d: Buffer, bin: boolean) => {
        if (!bin) {
          const m = JSON.parse(String(d));
          if (m.type === 'info') got.info = m;
          if (m.type === 'tiles') { got.tiles = m.tiles; infos++; got.t.clear(); }
          return;
        }
        const magic = d.toString('latin1', 0, 3);
        if (magic === 'LZV') got.main++;
        if (magic === 'LZT') got.t.set(d[3], d.subarray(16));
      });
      await until(() => got.main > 0 && got.t.size === 2, 20_000);
      expect(got.info).toMatchObject({ width: 480, height: 270, crop: [0, 0, 960, 540], proto: 2, tiles: true });
      expect(got.tiles).toEqual([
        { width: 960, height: 540, crop: [0, 0, 960, 540], fps: 5, depth: 8, format: 'rgb' },
        { width: 160, height: 90, crop: [960, 540, 960, 540], fps: 5, depth: 8, format: 'rgb' },
      ]);
      // the full-resolution tile: 960 × 540 RGBA
      expect(got.t.get(0)!.length).toBe(960 * 540 * 4);
      expect(got.t.get(1)!.length).toBe(160 * 90 * 4);
      // another set of tiles: ffmpeg restarts with the new graph
      ws.send(JSON.stringify({ type: 'tiles', tiles: '0.25:0.25:0.5:0.5:320:0' }));
      await until(() => infos >= 2 && got.t.size === 1, 20_000);
      expect(got.tiles).toEqual([{ width: 320, height: 180, crop: [480, 270, 960, 540], fps: 5, depth: 8, format: 'rgb' }]);
      expect(got.t.get(0)!.length).toBe(320 * 180 * 4);
    } finally { ws.close(); bridge.close(); }
  }, 60_000);
});
