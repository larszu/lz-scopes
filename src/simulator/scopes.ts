// Shading simulator: waveform, RGB parade and vectorscope, counted from the same 8-bit picture that
// is on screen. The counting is pure (test/simulator.test.ts); the drawing needs a 2D canvas, on the
// page or as the picture of a monitor in the 3D room (screens.ts). Colours and the 75 % targets
// follow the graticules of the app (src/graticule.ts, src/color.ts).

import { SKIN_LINE_DEG, barTargets } from '../color';
import type { Rect } from './scene';
import type { ScopeKind } from './levels';

const GRID = 'rgba(210, 190, 120, 0.42)', GRID_DIM = 'rgba(210, 190, 120, 0.16)', LABEL = 'rgba(230, 215, 170, 0.85)';
const FONT = 'ui-monospace, SFMono-Regular, Menlo, monospace';
const KR = 0.2126, KB = 0.0722, KG = 1 - KR - KB;

export type WaveChannel = 'r' | 'g' | 'b' | 'y';
/** Level range of the waveforms in %, and of the black magnifier. */
export const FULL_RANGE: [number, number] = [-5, 107];
export const LOUPE_RANGE: [number, number] = [-2, 26];

/** Hits per column (picture from left to right) and level row (row 0 = top = `hi` %). */
export function waveCounts(px: ArrayLike<number>, w: number, h: number, ch: WaveChannel, cols: number, rows: number, [lo, hi]: [number, number]): Uint32Array {
  const out = new Uint32Array(cols * rows), k = rows / (hi - lo);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
    const v = ch === 'r' ? px[i] : ch === 'g' ? px[i + 1] : ch === 'b' ? px[i + 2] : KR * px[i] + KG * px[i + 1] + KB * px[i + 2];
    const row = Math.floor((hi - v / 2.55) * k);
    if (row >= 0 && row < rows) out[row * cols + Math.floor((x * cols) / w)]++;
  }
  return out;
}

/** Hits in the Cb/Cr plane, Cb to the right, Cr up; `range` = Cb/Cr value at the edge, `area` = part of the picture. */
export function vectorCounts(px: ArrayLike<number>, w: number, h: number, size: number, range: number, area: Rect = [0, 0, 1, 1]): Uint32Array {
  const out = new Uint32Array(size * size), k = size / (2 * range), x1 = Math.floor(area[2] * w);
  for (let py = Math.ceil(area[1] * h); py < Math.floor(area[3] * h); py++) for (let i = (py * w + Math.ceil(area[0] * w)) * 4, end = (py * w + x1) * 4; i < end; i += 4) {
    const y = KR * px[i] + KG * px[i + 1] + KB * px[i + 2];
    const cb = (px[i + 2] - y) / (2 * (1 - KB)) / 255, cr = (px[i] - y) / (2 * (1 - KR)) / 255;
    const cx = Math.floor((cb + range) * k), cy = Math.floor((range - cr) * k);
    if (cx >= 0 && cx < size && cy >= 0 && cy < size) out[cy * size + cx]++;
  }
  return out;
}

// ------------------------------------------------------------------ drawing

const TRACE: Record<WaveChannel, [number, number, number]> = { r: [255, 92, 84], g: [96, 230, 120], b: [104, 146, 255], y: [150, 235, 170] };
const FOCUS: [number, number, number] = [255, 150, 60];
const GHOST: [number, number, number] = [236, 236, 236];

let bitmap: HTMLCanvasElement | null = null;
/**
 * Counts → light: the trace gets brighter with the hits. The reference is drawn first and stays grey
 * (`max`), the trace covers it: where the cameras match, the grey disappears.
 */
function paint(ctx: CanvasRenderingContext2D, counts: Uint32Array, cols: number, rows: number, col: [number, number, number], gain: number, dst: { x: number; y: number; w: number; h: number }, max = 1) {
  bitmap ??= document.createElement('canvas');
  bitmap.width = cols; bitmap.height = rows;
  const b = bitmap.getContext('2d')!, img = b.createImageData(cols, rows), d = img.data;
  for (let i = 0; i < counts.length; i++) {
    if (!counts[i]) continue;
    d[i * 4] = col[0]; d[i * 4 + 1] = col[1]; d[i * 4 + 2] = col[2];
    d[i * 4 + 3] = 255 * max * (1 - Math.exp(-counts[i] * gain));
  }
  b.putImageData(img, 0, 0);
  ctx.drawImage(bitmap, dst.x, dst.y, dst.w, dst.h);
}

export interface ScopeOptions {
  kind: ScopeKind;
  loupe: boolean;
  /** picture of camera 1 as a grey trace, or null */
  ghost: Uint8ClampedArray | null;
  /** measuring areas: a light strip in the waveforms, orange in the vectorscope */
  focus: readonly Rect[];
  /** size in CSS pixels and pixel density for a canvas that is not on the page */
  size?: { w: number; h: number; dpr: number };
}

/** Draw one scope into `canvas` (sized by CSS or by `size`). */
export function drawScope(canvas: HTMLCanvasElement, px: Uint8ClampedArray, w: number, h: number, o: ScopeOptions) {
  const dpr = o.size?.dpr ?? Math.min(2, window.devicePixelRatio || 1), cw = o.size?.w ?? canvas.clientWidth, ch = o.size?.h ?? canvas.clientHeight;
  if (!cw || !ch) return;
  if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) { canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr); }
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#0b0c0e';
  ctx.fillRect(0, 0, cw, ch);
  ctx.font = `11px ${FONT}`;
  if (o.kind === 'vector') drawVector(ctx, cw, ch, px, w, h, o); else drawWave(ctx, cw, ch, px, w, h, o);
}

function drawWave(ctx: CanvasRenderingContext2D, cw: number, ch: number, px: Uint8ClampedArray, w: number, h: number, o: ScopeOptions) {
  const range = o.loupe ? LOUPE_RANGE : FULL_RANGE, area = { x: 38, y: 6, w: cw - 46, h: ch - 12 };
  const yOf = (v: number) => area.y + ((range[1] - v) / (range[1] - range[0])) * area.h;
  const chans: WaveChannel[] = o.kind === 'parade' ? ['r', 'g', 'b'] : ['y'];
  const gap = 8, sw = (area.w - gap * (chans.length - 1)) / chans.length;
  const cols = Math.min(w, Math.max(80, Math.round(sw))), rows = Math.max(60, Math.min(420, Math.round(area.h)));
  chans.forEach((c, i) => {
    const x = area.x + i * (sw + gap);
    for (const f of o.focus) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
      ctx.fillRect(x + f[0] * sw, area.y, (f[2] - f[0]) * sw, area.h);
    }
    const dst = { x, y: area.y, w: sw, h: area.h }, g = (0.9 * cols) / w;
    if (o.ghost) paint(ctx, waveCounts(o.ghost, w, h, c, cols, rows, range), cols, rows, GHOST, g * 0.35, dst, 0.5);
    paint(ctx, waveCounts(px, w, h, c, cols, rows, range), cols, rows, TRACE[c], g * 0.35, dst);
  });
  ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  const step = o.loupe ? 5 : ch < 190 ? 20 : 10;
  for (let v = 0; v <= (o.loupe ? 25 : 100); v += step) {
    const main = o.loupe ? v === 0 : v === 0 || v === 100, y = Math.round(yOf(v)) + 0.5;
    ctx.strokeStyle = main ? GRID : GRID_DIM;
    ctx.beginPath(); ctx.moveTo(area.x - 4, y); ctx.lineTo(area.x + area.w, y); ctx.stroke();
    if (o.loupe || v % 20 === 0) { ctx.fillStyle = LABEL; ctx.fillText(`${v}`, area.x - 8, y); }
  }
  if (chans.length > 1) {
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    chans.forEach((c, i) => { ctx.fillStyle = `rgb(${TRACE[c].join(',')})`; ctx.fillText(c.toUpperCase(), area.x + i * (sw + gap) + 3, area.y + 1); });
  }
}

function drawVector(ctx: CanvasRenderingContext2D, cw: number, ch: number, px: Uint8ClampedArray, w: number, h: number, o: ScopeOptions) {
  const s = Math.min(cw, ch) - 12, x0 = (cw - s) / 2, y0 = (ch - s) / 2, range = o.loupe ? 0.16 : 0.52;
  const at = (cb: number, cr: number): [number, number] => [x0 + ((cb + range) / (2 * range)) * s, y0 + ((range - cr) / (2 * range)) * s];
  const [cx, cy] = at(0, 0), r = (v: number) => (v / (2 * range)) * s;
  ctx.save();
  ctx.beginPath(); ctx.rect(x0, y0, s, s); ctx.clip();
  ctx.strokeStyle = GRID_DIM;
  for (const c of o.loupe ? [0.05, 0.1, 0.15] : [0.125, 0.25, 0.375]) { ctx.beginPath(); ctx.arc(cx, cy, r(c), 0, 7); ctx.stroke(); }
  ctx.strokeStyle = GRID;
  ctx.beginPath(); ctx.arc(cx, cy, r(0.5), 0, 7); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x0, cy); ctx.lineTo(x0 + s, cy); ctx.moveTo(cx, y0); ctx.lineTo(cx, y0 + s); ctx.stroke();
  // one bin is about two pixels, so that single colour fields stay visible
  const n = Math.max(110, Math.min(260, Math.round(s / 2))), dst = { x: x0, y: y0, w: s, h: s };
  if (o.ghost) paint(ctx, vectorCounts(o.ghost, w, h, n, range), n, n, GHOST, 0.15, dst, 0.5);
  paint(ctx, vectorCounts(px, w, h, n, range), n, n, TRACE.y, 0.08, dst, 0.9);
  for (const f of o.focus) {
    if (o.ghost) paint(ctx, vectorCounts(o.ghost, w, h, n, range, f), n, n, GHOST, 0.5, dst);
    paint(ctx, vectorCounts(px, w, h, n, range, f), n, n, FOCUS, 0.5, dst);
  }
  // skin-tone line
  const a = (SKIN_LINE_DEG * Math.PI) / 180, [sx, sy] = at(0.5 * Math.cos(a), 0.5 * Math.sin(a));
  ctx.strokeStyle = 'rgba(255, 190, 150, 0.8)'; ctx.setLineDash([5, 4]);
  ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(sx, sy); ctx.stroke(); ctx.setLineDash([]);
  if (!o.loupe) {
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const t of barTargets('709', 0.75)) {
      const [x, y] = at(t.cb, t.cr), [lx, ly] = at(t.cb * 1.16, t.cr * 1.16);
      ctx.strokeStyle = GRID; ctx.strokeRect(x - 5, y - 5, 10, 10);
      ctx.fillStyle = LABEL; ctx.fillText(t.label, lx, ly);
    }
  }
  ctx.restore();
}
