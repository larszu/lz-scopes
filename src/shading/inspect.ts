import { LUMA } from '../color';
import { detectImage, overlap } from '../face';
import { chartDef } from '../colormatch/chartImport';
import { detectChart } from '../colormatch/detect';
import { measureChart } from '../colormatch/measure';
import { validClassic } from '../colormatch/quick';
import type { Source } from '../sources';
import { evaluateStep, frameStats } from './guide';

export async function inspect(s: Source, options: Record<string, unknown>) {
  const f = s.cpuFrame();
  if (!f) throw Error('No readable frame');
  // Copy one frame before awaiting the detector. The worker recycles incoming buffers.
  const scale = Math.min(1, 960 / Math.max(f.w, f.h));
  const width = Math.max(1, Math.round(f.w * scale)), height = Math.max(1, Math.round(f.h * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d')!, im = ctx.createImageData(width, height);
  const rgb = new Float32Array(width * height * 3);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const c = f.decode(f.px, 4 * (Math.floor(y * f.h / height) * f.w + Math.floor(x * f.w / width)));
    for (let j = 0; j < 3; j++) {
      rgb[(y * width + x) * 3 + j] = c[j];
      im.data[(y * width + x) * 4 + j] = c[j] * 255;
    }
    im.data[(y * width + x) * 4 + 3] = 255;
  }
  ctx.putImageData(im, 0, 0);
  const { kr, kb } = LUMA[s.colorspace];
  const stats = (rect: [number, number, number, number]) => frameStats(rgb, width,
    (p, i) => { const j = i / 4 * 3; return [p[j], p[j + 1], p[j + 2]]; }, kr, kb, rect, 2);
  const frame = stats([0, 0, width, height]);
  const chart = chartDef('classic24');
  const corners = options.chart === true && detectChart({ width, height, rgb }, { aspect: chart.aspect })?.corners;
  const patches = corners ? measureChart({ width, height, rgb }, corners, chart) : [];
  const tracks = s.faceTrack ? s.faces : [];
  const result = {
    width, height, frame, frameSeq: s.frameSeq, transfer: s.transfer, matrix: s.colorspace,
    knee: evaluateStep('knee', null, frame), classic24: validClassic(patches) ? { corners, patches } : null,
    jpeg: options.image === true ? canvas.toDataURL('image/jpeg', 0.85).split(',')[1] : undefined,
  };
  if (options.faces !== true) return result;
  try {
    const boxes = await detectImage(canvas, width, height);
    const faces = boxes.map(box => {
      const [x, y, r, b] = box, dx = Math.floor((r - x) / 4), dy = Math.floor((b - y) / 4);
      const track = tracks.find(f => overlap(f.box, [x * s.width / width, y * s.height / height, r * s.width / width, b * s.height / height]) > 0.6);
      return { box, track: track?.slot, centre: stats([x + dx, y + dy, r - dx, b - dy]) };
    });
    return { ...result, faces };
  } catch { return { ...result, faces: null, warning: 'Local face detector unavailable' }; }
}
