import type { Frame } from '../led/analysis';
import type { Space } from '../deltae';
import type { Source } from '../sources';
import type { Patches } from './measure';

export interface Screenshot {
  id: string;
  time: number;
  camera: string;
  cameraMode?: string;
  cameraNumber?: number;
  input: string;
  inputId: string;
  note: string;
  width: number;
  height: number;
  bits: number;
  space: Space;
  patches: Patches;
}

// Large PNGs stay separate from the small library index. Changes to both stores commit together.
async function library<T>(write: boolean, run: (tx: IDBTransaction) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((ok, fail) => {
    const req = indexedDB.open('lz-scopes-classic24', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('shots', { keyPath: 'id' });
      req.result.createObjectStore('png');
    };
    req.onsuccess = () => ok(req.result);
    req.onerror = () => fail(req.error);
  });
  try {
    return await new Promise<T>((ok, fail) => {
      const tx = db.transaction(['shots', 'png'], write ? 'readwrite' : 'readonly');
      tx.onabort = () => fail(tx.error);
      try {
        const req = run(tx);
        tx.oncomplete = () => ok(req.result);
      } catch (e) {
        tx.abort();
        fail(e);
      }
    });
  } finally {
    db.close();
  }
}
export const listShots = async (): Promise<Screenshot[]> =>
  (await library(false, (tx) => tx.objectStore('shots').getAll())).sort((a, b) => b.time - a.time);
export const loadPng = (id: string): Promise<Blob> => library(false, (tx) => tx.objectStore('png').get(id));
export const removeShot = (id: string) =>
  library(true, (tx) => {
    tx.objectStore('shots').delete(id);
    return tx.objectStore('png').delete(id);
  });
export function saveShot(shot: Screenshot, png: Blob) {
  return library(true, (tx) => {
    tx.objectStore('png').add(png, shot.id);
    return tx.objectStore('shots').add(shot);
  });
}

// The display image is 8-bit. The control loop uses the original float samples, never PNG bytes.
export function screenshotPng(f: Frame): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = f.width;
  canvas.height = f.height;
  const ctx = canvas.getContext('2d')!,
    im = ctx.createImageData(f.width, f.height);
  for (let i = 0, j = 0; i < f.rgb.length; i += 3, j += 4) {
    im.data[j] = 255 * f.rgb[i];
    im.data[j + 1] = 255 * f.rgb[i + 1];
    im.data[j + 2] = 255 * f.rgb[i + 2];
    im.data[j + 3] = 255;
  }
  ctx.putImageData(im, 0, 0);
  return new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(Error('PNG'))), 'image/png'));
}

export function preview(canvas: HTMLCanvasElement, s?: Source) {
  const ctx = canvas.getContext('2d')!;
  if (!s?.ready || !s.width || !s.height || (!s.element && !s.data)) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    return false;
  }
  const w = 384,
    h = Math.min(480, Math.max(1, Math.round((w * s.height) / s.width)));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  if (!s.data && s.element) {
    ctx.drawImage(s.element, 0, 0, w, h);
    return true;
  }
  const im = ctx.createImageData(w, h),
    decode = s.decoder();
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const rgb = decode(s.data!, 4 * (Math.floor((y * s.height) / h) * s.width + Math.floor((x * s.width) / w)));
      const j = (y * w + x) * 4;
      for (let k = 0; k < 3; k++) im.data[j + k] = 255 * rgb[k];
      im.data[j + 3] = 255;
    }
  ctx.putImageData(im, 0, 0);
  return true;
}
