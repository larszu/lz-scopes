import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module
import { helperFormat, startHelperStream } from '../server/helper-input.mjs';
// @ts-expect-error plain JS module
import { decodeParams, ffmpegCandidates, outputSize, validateInput } from '../server/index.mjs';
// @ts-expect-error plain JS module
import { applyDecodeOverride, deviceOptions } from '../server/devices.mjs';

// Windows HDR screen capture (#204): bridge side with a stand-in for lz-wincap, and the real helper's selftest when built.
const fake = fileURLToPath(new URL('./fixtures/fake-wincap.mjs', import.meta.url));
const pqInverse = (code: number) => { const p = code ** (1 / 78.84375); return 10000 * (Math.max(p - 0.8359375, 0) / (18.8515625 - 18.6875 * p)) ** (1 / 0.1593017578125); };

describe('wincap input', () => {
  it('accepts wincap:<index> only', () => {
    expect(validateInput('wincap:0')).toBeNull();
    expect(validateInput('wincap:12')).toBeNull();
    expect(validateInput('wincap:')).not.toBeNull();
    expect(validateInput('wincap:-1')).not.toBeNull();
    expect(validateInput('wincap:0;rm')).not.toBeNull();
  });

  it('rgb48le info becomes an ffmpeg raw input of 6 bytes per pixel', () => {
    const f = helperFormat({ width: 960, height: 540, fpsNum: 30, fpsDen: 1, pixel: 'rgb48le' });
    expect(f.bytes).toBe(960 * 540 * 6);
    expect(f.input).toContain('rgb48le');
  });

  it('lists the displays with HDR state and peak luminance', async () => {
    const out = await new Promise<string>((res) => { execFile(process.execPath, [fake, '--list'], (_e, o) => res(String(o))); });
    const j = JSON.parse(out);
    expect(j.outputs.map((o: { hdr: boolean }) => o.hdr)).toEqual([true, false]);
    expect(j.outputs[0]).toMatchObject({ colorSpace: 'scrgb', maxNits: 1000, width: 3840 });
  });

  const ffmpeg = ffmpegCandidates()[0];
  it.skipIf(!ffmpeg)('PQ pictures of the helper arrive unchanged in 16 bit with the colour description (smpte2084, bt709)', async () => {
    const got = await new Promise<{ info: Record<string, unknown>; frame: Uint16Array | null; stats: Record<string, unknown>[] }>((done) => {
      const ws = Object.assign(new EventEmitter(), {
        OPEN: 1, readyState: 1, bufferedAmount: 0, info: {} as Record<string, unknown>, frame: null as Uint16Array | null, stats: [] as Record<string, unknown>[],
        send(d: Buffer | string) {
          if (typeof d === 'string') { const m = JSON.parse(d); if (m.type === 'info') ws.info = m; if (m.type === 'stats' && m.helper) ws.stats.push(m); if (m.type === 'error') ws.info.last = m; return; }
          if (!ws.frame) { ws.frame = new Uint16Array(d.buffer.slice(d.byteOffset, d.byteOffset + d.length)); setTimeout(() => ws.close(), 1300); }
        },
        close() { if (ws.readyState === 3) return; ws.readyState = 3; ws.emit('close'); done({ info: ws.info, frame: ws.frame, stats: ws.stats }); },
      });
      startHelperStream(ws, {
        bin: process.execPath, args: [fake, '--capture', '0'], label: 'Windows HDR', params: new URLSearchParams('width=0&depth=16'),
        ctx: { ffmpeg, fail: (w: typeof ws, m: unknown) => { w.info.last = { type: 'error', message: m }; w.close(); }, outputSize, decodeParams, applyDecodeOverride, deviceOptions },
      });
    });
    expect(got.info).toMatchObject({ width: 96, height: 54, depth: 16, sourceWidth: 3840, sourceHeight: 2160, transfer: 'smpte2084', primaries: 'bt709', pixFmt: 'rgb48le' });
    expect(got.frame).not.toBeNull();
    const f = got.frame!;
    const px = (x: number, y: number, c: number) => f[(y * 96 + x) * 4 + c];
    // left half 100 cd/m², right half 1000 cd/m² (PQ codes in full range); alpha opaque
    expect(pqInverse(px(10, 10, 0) / 65535)).toBeGreaterThan(97);
    expect(pqInverse(px(10, 10, 0) / 65535)).toBeLessThan(103);
    expect(pqInverse(px(80, 10, 1) / 65535)).toBeGreaterThan(970);
    expect(pqInverse(px(80, 10, 1) / 65535)).toBeLessThan(1030);
    expect(px(10, 10, 3)).toBe(65535);
    // the helper's once-a-second counters reach the page as `helper`, without status text
    expect(got.stats[0]).toMatchObject({ helper: { fps: 25 } });
  }, 20000);

  const helperBin = fileURLToPath(new URL(`../helpers/bin/lz-wincap${process.platform === 'win32' ? '.exe' : ''}`, import.meta.url));
  it.skipIf(!existsSync(helperBin))('lz-wincap --selftest: half float, scRGB → PQ in linear light, 10 bit, BGRA8', async () => {
    const out = await new Promise<string>((res) => { execFile(helperBin, ['--selftest'], (_e, o) => res(String(o))); });
    expect(JSON.parse(out)).toEqual({ ok: true });
  });
});
