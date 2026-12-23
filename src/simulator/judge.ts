// Shading simulator: levels measured in the picture of a camera, as LZ Scopes would show them. No DOM.

import type { Rect } from './contract';
export interface Picture { data: Uint8ClampedArray | Uint8Array; w: number; h: number }
export interface Level { r: number; g: number; b: number; y: number }

/** Mean R′G′B′ of an area in percent of full range, y = luma with the weights of BT.709. */
export function level(p: Picture, a: Rect): Level | null {
  const x0 = Math.max(0, Math.floor(a[0] * p.w)), x1 = Math.min(p.w, Math.max(x0 + 1, Math.ceil(a[2] * p.w))), y0 = Math.max(0, Math.floor(a[1] * p.h)), y1 = Math.min(p.h, Math.max(y0 + 1, Math.ceil(a[3] * p.h)));
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0, i = (y * p.w + x0) * 4; x < x1; x++, i += 4) { r += p.data[i]; g += p.data[i + 1]; b += p.data[i + 2]; n++; }
  if (!n) return null;
  const k = 100 / 255 / n; r *= k; g *= k; b *= k; return { r, g, b, y: 0.2126 * r + 0.7152 * g + 0.0722 * b };
}
/** Share of pixels with a channel at full scale. */
export function clipped(p: Picture): number { let n = 0; for (let i = 0; i < p.data.length; i += 4) if (p.data[i] >= 254 || p.data[i + 1] >= 254 || p.data[i + 2] >= 254) n++; return (n * 4) / p.data.length; }
