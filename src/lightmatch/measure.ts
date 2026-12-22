// Measuring a white surface for the lamp colour match: mean of a patch of the camera picture as
// linear XYZ. The camera's own white balance is part of the measurement on purpose – what has to
// match is the look on this camera, not the number of a meter.

import { GAMUTS, isGamma, mul3, rgbToXyzMatrix, signalToLinear } from '../color';
import type { Space } from '../deltae';
import type { CameraSource } from '../derived';
import type { Source } from '../sources';
import { spaceOf } from '../match/panel';
import { type Clock, realClock } from '../colormatch/engine';
import { deltaOf, LampError, type Xyz } from './engine';

/** x, y, width, height as fractions of the picture */
export type Patch = [number, number, number, number];
export const DEFAULT_PATCH: Patch = [0.44, 0.42, 0.12, 0.16];

export interface PatchReading { rgb: [number, number, number]; xyz: Xyz; clipped: boolean; dark: boolean }

/** Signal R′G′B′ triples of a patch → reading. Averaged in linear light. */
export function readingOf(rgb: ArrayLike<number>, space: Space): PatchReading {
  const n = Math.floor(rgb.length / 3), lin = [0, 0, 0], sig = [0, 0, 0];
  let clip = 0;
  for (let i = 0; i < n; i++) {
    const c = [rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]], l = signalToLinear(c, space.transfer, space.hlgLw);
    for (let k = 0; k < 3; k++) { lin[k] += l[k] / n; sig[k] += c[k] / n; }
    if (Math.max(...c) >= 0.985) clip++;
  }
  const xyz = mul3(rgbToXyzMatrix(GAMUTS[space.gamut]), lin) as Xyz;
  return { rgb: sig as [number, number, number], xyz, clipped: clip > n * 0.02, dark: n === 0 || Math.max(...sig) < 0.08 };
}

/**
 * Target "what the camera calls white": equal R′G′B′. `y`: brightness the lamp is measured at – well
 * exposed, about 75 % signal in SDR; in HDR and log 1 is white itself, and there is room above it.
 */
export function neutralXyz(space: Space, y = isGamma(space.transfer) ? 0.5 : 0.8): Xyz {
  const w = mul3(rgbToXyzMatrix(GAMUTS[space.gamut]), [1, 1, 1]);
  return w.map((v) => (v / w[1]) * y) as Xyz;
}

/** What a measurement belongs to: this camera, read in this way. Changed, the numbers mean something else. */
export function stampOf(s: Source): string {
  const { parent, inset } = s as Partial<CameraSource>, q = s.settings;
  return JSON.stringify([spaceOf(s), s.colorspace, q.decodeMatrix ?? 'auto', q.decodeRange ?? 'auto', q.deckLinkInput, q.ajaInput, s.url, s.deviceId, ...(parent ? [stampOf(parent), s.crop, inset] : [])]);
}

/** The same camera after a restart: ids are given out anew each time. A number, because an address may hold a password. */
export function sourceKey(s: Source): string {
  const { parent, crop, inset } = s as Partial<CameraSource>, own = s.url || s.deviceId;
  let n = 0;
  for (const c of JSON.stringify([s.kind, own || (parent ? '' : s.name), ...(parent ? [sourceKey(parent), crop, inset] : [])])) n = (Math.imul(n, 31) + c.codePointAt(0)!) | 0;
  return `${s.kind} ${n}`;
}

/** Patch in source pixels [x0, y0, x1, y1). */
export function patchPixels(p: Patch, w: number, hh: number): [number, number, number, number] {
  const x0 = Math.max(0, Math.min(w - 1, Math.floor(p[0] * w))), y0 = Math.max(0, Math.min(hh - 1, Math.floor(p[1] * hh)));
  return [x0, y0, Math.max(x0 + 1, Math.min(w, Math.ceil((p[0] + p[2]) * w))), Math.max(y0 + 1, Math.min(hh, Math.ceil((p[1] + p[3]) * hh)))];
}

let canvas: HTMLCanvasElement | null = null;

/** Reads only the patch, at most about 64 × 64 samples. */
export function samplePatch(s: Source, p: Patch): PatchReading | null {
  if (!s.ready || !s.width || !s.height) return null;
  const [x0, y0, x1, y1] = patchPixels(p, s.width, s.height), w = x1 - x0, hh = y1 - y0;
  if (s.data) {
    const dec = s.decoder(), sx = Math.max(1, Math.floor(w / 64)), sy = Math.max(1, Math.floor(hh / 64)), out: number[] = [];
    for (let y = y0; y < y1; y += sy) for (let x = x0; x < x1; x += sx) { const c = dec(s.data, (y * s.width + x) * 4); out.push(c[0], c[1], c[2]); }
    return readingOf(out, spaceOf(s));
  }
  if (!s.element) return null;
  const cw = Math.min(64, w), ch = Math.min(64, hh);
  canvas ??= document.createElement('canvas');
  canvas.width = cw; canvas.height = ch;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(s.element, x0, y0, w, hh, 0, 0, cw, ch);
  const d = ctx.getImageData(0, 0, cw, ch).data, out: number[] = [];
  for (let i = 0; i < d.length; i += 4) out.push(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255);
  return readingOf(out, spaceOf(s));
}

/**
 * Waits for a picture that was not read before. Without this a slow or stalled picture is read
 * several times, looks perfectly still and passes for a lamp that does not react.
 */
export function nextPicture(seq: () => number, clock: Clock = realClock, timeout = 2000): () => Promise<void> {
  let seen = NaN;
  return async () => {
    for (const t0 = clock.now(); seq() === seen; await clock.sleep(8)) if (clock.now() - t0 > timeout) throw new LampError('frozen');
    seen = seq();
  };
}

/** One reading of the source for the loop; what makes it unusable is an error with a reason. */
export function readSource(s: Source | undefined, p: Patch, anyLevel = false): PatchReading {
  const r = s && samplePatch(s, p);
  if (!r) throw new LampError('no-picture');
  if (s.frozen) throw new LampError('frozen');
  if (r.clipped && !anyLevel) throw new LampError('clipped');
  if (r.dark && !anyLevel) throw new LampError('dark');
  return r;
}

/**
 * Mean of the light once it stands still: three half seconds in a row look the same (`slow`: two
 * readings of a light meter). Light that is still fading must not become the reference. `read(true)`
 * takes any level, `read()` complains about it.
 */
export async function steadyMean(read: (anyLevel?: boolean) => Promise<Xyz>, { clock = realClock, slow = false, signal }: { clock?: Clock; slow?: boolean; signal?: AbortSignal } = {}): Promise<Xyz> {
  const halt = new Promise<never>((_, no) => { signal?.addEventListener('abort', () => no(signal.reason), { once: true }); });
  halt.catch(() => {});
  const next = (anyLevel?: boolean) => { signal?.throwIfAborted(); return Promise.race([read(anyLevel), halt]); };
  const mean = (l: Xyz[]) => [0, 1, 2].map((k) => l.reduce((s, c) => s + c[k], 0) / l.length) as Xyz;
  const group = async () => {
    const l: Xyz[] = [];
    for (const t0 = clock.now(); l.length < (slow ? 1 : 4) || (!slow && clock.now() - t0 < 500);) l.push(await next(true));
    return mean(l);
  };
  const t0 = clock.now(), need = slow ? 2 : 3;
  for (const l: Xyz[] = []; ;) {
    const c = await group(), late = clock.now() - t0;
    l.push(c);
    // too dark or overexposed: the light may only just be coming on
    let level: unknown = slow && !(c[1] > 0) ? new LampError('dark') : null;
    if (!slow) await next().catch((e) => { signal?.throwIfAborted(); level = e; });
    if (level) { if (late > 2000 && l.length >= need) throw level; continue; }
    const last = l.slice(-need);
    if (last.length === need && last.every((a, i) => last.slice(i + 1).every((b) => { const d = deltaOf(b, a); return d.duv <= (slow ? 0.002 : 0.001) && Math.abs(d.ev) <= (slow ? 0.07 : 0.03); }))) return mean(last);
    if (slow ? l.length > 6 : late > 6000) throw new LampError('unsteady');
  }
}
