import { h, button, select, openModal, hint, numberInput } from './ui';
import { LUMA } from './color';
import { t } from './i18n';
import type { Source } from './sources';
import { accepts, hsl, type Qualifier } from './qualifier';

export function editQualifier(src: Source, commit: (q?: Qualifier) => void) {
  const f = src.cpuFrame();
  if (!f) return;
  const q: Qualifier = structuredClone(src.qualifier ?? { hue: [0, 1], saturation: [0, 1], luma: [0, 1], shape: 'rect', points: [] });
  const w = Math.min(540, f.w), hh = Math.max(1, Math.round(w * f.h / f.w));
  const cv = h('canvas', { width: w, height: hh, class: 'cam', 'aria-label': t('panel.mask') });
  const ctx = cv.getContext('2d')!, im = ctx.createImageData(w, hh);
  const hist = [0, 1, 2].map(() => new Uint32Array(128));
  const { kr, kb } = LUMA[src.colorspace];
  const colors = new Float32Array(w * hh * 4);
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
    const [r, g, b] = f.decode(f.px, 4 * (Math.floor(y * f.h / hh) * f.w + Math.floor(x * f.w / w)));
    const Y = kr * r + (1 - kr - kb) * g + kb * b, { h, s } = hsl(r, g, b);
    colors.set([r, g, b, Y], (y * w + x) * 4);
    [h, s, Y].forEach((v, k) => hist[k][Math.min(127, Math.max(0, Math.floor(v * 128)))]++);
  }
  const count = h('output', {});
  const graphs = (['hue', 'saturation', 'luma'] as const).map((key, k) => {
    const bar = h('canvas', { width: 384, height: 48, style: 'min-width:0;width:100%;touch-action:none;cursor:crosshair' });
    const label = [t('panel.maskHue'), t('panel.maskSat'), 'Y′'][k], scale = k ? 100 : 360;
    const inputs = [0, 1].map(i => numberInput(q[key][i] * scale, v => {
      q[key][i] = v / scale;
      if (k && q[key][0] > q[key][1]) q[key][1 - i] = q[key][i];
      draw();
    }, { min: 0, max: scale, title: label + (i ? ' max' : ' min'), size: 's' }));
    let start = 0;
    const x = (e: PointerEvent) => Math.min(1, Math.max(0, e.offsetX / bar.clientWidth));
    bar.onpointerdown = e => { start = x(e); bar.setPointerCapture(e.pointerId); };
    bar.onpointermove = e => { if (bar.hasPointerCapture(e.pointerId)) { q[key] = [Math.min(start, x(e)), Math.max(start, x(e))]; draw(); } };
    bar.ondblclick = () => { q[key] = [0, 1]; draw(); };
    const peak = Math.max(...hist[k]);
    return { row: h('div', { style: 'display:grid;grid-template-columns:6em 1fr auto auto;gap:6px;align-items:center' }, label, bar, ...inputs),
      paint() {
        const c = bar.getContext('2d')!;
        c.clearRect(0, 0, 384, 48);
        const [lo, hi] = q[key];
        hist[k].forEach((n, i) => {
          const v = (i + 0.5) / 128;
          c.globalAlpha = (lo > hi ? v >= lo || v <= hi : v >= lo && v <= hi) ? 1 : 0.22;
          c.fillStyle = k ? '#6fcfff' : 'hsl(' + v * 360 + ' 90% 60%)';
          c.fillRect(i * 3, 48, 3, -4 - 44 * Math.sqrt(n / peak));
        });
        inputs.forEach((input, i) => { input.value = String(Math.round(q[key][i] * scale)); });
      } };
  });
  function draw() {
    let n = 0;
    for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const ok = accepts(q, (x + .5) / w, (y + .5) / hh, colors[i], colors[i+1], colors[i+2], colors[i+3]);
      if (ok) n++;
      for (let k = 0; k < 3; k++) im.data[i+k] = colors[i+k] * (ok ? 255 : 45);
      im.data[i+3] = 255;
    }
    ctx.putImageData(im, 0, 0);
    count.textContent = (n * 100 / w / hh).toFixed(1) + ' %';
    graphs.forEach(g => g.paint());
  }
  const pt = (e: PointerEvent): [number, number] => [e.offsetX / cv.clientWidth, e.offsetY / cv.clientHeight].map(v => Math.min(1, Math.max(0, v))) as [number, number];
  cv.onpointerdown = e => { cv.setPointerCapture(e.pointerId); q.points = [pt(e)]; };
  cv.onpointermove = e => {
    if (!cv.hasPointerCapture(e.pointerId)) return;
    if (q.shape === 'free') {
      if (q.points.length === 48) q.points = q.points.filter((_, i) => i % 2 === 0);
      q.points.push(pt(e));
    } else q.points[1] = pt(e);
    draw();
  };
  cv.onpointerup = () => { if (q.points.length < (q.shape === 'free' ? 3 : 2)) q.points = []; draw(); };
  const chooser = select(q.shape, [['rect', t('panel.maskRect')], ['ellipse', 'Ellipse'], ['free', t('panel.maskFree')]],
    v => { q.shape = v as Qualifier['shape']; q.points = []; draw(); });
  const m = openModal({ title: t('panel.mask'), size: 'lg', cls: 'ledtool', body: [hint(t('panel.maskHint')), chooser, count,
    h('div', { class: 'cam-wrap' }, cv), ...graphs.map(g => g.row)], actions: [
    button(t('panel.maskReset'), () => { commit(); m.close(); }),
    button(t('panel.maskSave'), () => { commit(q); m.close(); }, { variant: 'primary' }),
  ] });
  draw();
}
