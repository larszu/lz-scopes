// QR code of the phone page URL (#284). Encoder: qrcode-generator (Kazuhiko Arase, MIT,
// THIRD_PARTY.md); this file only draws its matrix.

import qrcode from 'qrcode-generator';

/** Module matrix of a QR code (error correction M, smallest version that fits), true = dark. */
export function qrMatrix(text: string): boolean[][] {
  const q = qrcode(0, 'M');
  q.addData(text, 'Byte');
  q.make();
  const n = q.getModuleCount();
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => q.isDark(r, c)));
}

/** Draw the matrix with a four-module quiet zone; `px` = width of the canvas in CSS px. */
export function qrCanvas(text: string, px = 200): HTMLCanvasElement {
  const m = qrMatrix(text), quiet = 4, size = m.length + quiet * 2, d = Math.max(1, Math.floor(px / size));
  const c = document.createElement('canvas');
  c.width = c.height = size * d;
  c.style.width = c.style.height = `${size * d}px`;
  c.style.imageRendering = 'pixelated';
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = '#000';
  m.forEach((row, r) => row.forEach((dark, k) => { if (dark) ctx.fillRect((k + quiet) * d, (r + quiet) * d, d, d); }));
  return c;
}
