// Reads the rendered pictures of the shading simulator in Node (8 bit RGB PNG, not interlaced).
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { makeScene, type SceneId } from '../src/simulator/scene';

export function readPng(file: string): { w: number; h: number; ch: number; data: Uint8Array } {
  const f = readFileSync(file), parts: Buffer[] = [];
  let w = 0, h = 0, ch = 0;
  for (let p = 8; p < f.length;) {
    const n = f.readUInt32BE(p), type = f.toString('latin1', p + 4, p + 8), d = f.subarray(p + 8, p + 8 + n);
    if (type === 'IHDR') {
      w = d.readUInt32BE(0); h = d.readUInt32BE(4); ch = { 2: 3, 6: 4 }[d[9]] ?? 0;
      if (d[8] !== 8 || !ch || d[12]) throw new Error(`${file}: only 8 bit RGB(A) without interlacing`);
    } else if (type === 'IDAT') parts.push(d);
    p += 12 + n;
  }
  const raw = inflateSync(Buffer.concat(parts)), row = w * ch, data = new Uint8Array(row * h);
  for (let y = 0; y < h; y++) for (let x = 0, type = raw[y * (row + 1)]; x < row; x++) {
    const i = y * row + x, a = x >= ch ? data[i - ch] : 0, b = y ? data[i - row] : 0, c = x >= ch && y ? data[i - row - ch] : 0;
    const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
    data[i] = raw[y * (row + 1) + 1 + x] + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][type];
  }
  return { w, h, ch, data };
}

export const loadScene = (id: SceneId, step = 1) => makeScene(id, readPng(`src/simulator/assets/plate-${id}.png`).data, step);
