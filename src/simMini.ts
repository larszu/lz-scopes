// One laptop-only exercise. Compute a five-step grey chart using the same
// exposure and paint functions as the studio, without starting a second scene.
import { bt709Oetf } from './color';
import { applyPaint } from './shading/model';
import { exposure, IRIS_NOMINAL } from './simulator/camera';
import { t } from './i18n';
import { h } from './ui/dom';
import { button, slider } from './ui/controls';
import type { Modal } from './ui/modal';
import './simMini.css';

const channels = ['R', 'G', 'B'] as const;
const levels = [0.02, 0.08, 0.18, 0.38, 0.72];
const reference = levels.map(y => bt709Oetf(exposure(IRIS_NOMINAL) * y));
const initial = { iris: 140, whiteR: 128, whiteB: 128 };
type Settings = typeof initial;

export function miniMatch({ iris, whiteR, whiteB }: Settings) {
  // The second camera starts underexposed, with an intrinsic warm cast.
  const steps = levels.map(y => {
    const v = bt709Oetf(exposure(iris) * y);
    return applyPaint([v, v, v], { whiteR: whiteR + 42, whiteB: whiteB - 38 })
      .map(x => Math.max(0, Math.min(1, x)));
  });
  const errors = channels.map((_, c) => Math.max(...steps.map((rgb, i) => Math.abs(rgb[c] - reference[i]))));
  return { steps, errors, matched: errors.every(e => e <= 0.012) };
}

export function mountMini(dialog: Modal) {
  const values = { ...initial };
  const swatches = levels.map(() => h('i'));
  const grey = reference.map(v => h('i', { style: { background: 'rgb(' + Array(3).fill(Math.round(255 * v)).join(',') + ')' } }));
  const traces = channels.map(() => levels.map(() => h('i')));
  const readings = channels.map(() => h('strong'));
  const status = h('div', { class: 'mini-status', role: 'status' });
  const parade = h('div', { class: 'mini-parade', role: 'group', 'aria-label': t('shlap.parade') },
    channels.map((label, c) => h('div', { class: 'mini-channel' },
      h('div', null, label, ' ', readings[c]),
      h('div', { class: 'mini-scale' }, reference.map((v, i) => h('span', null,
        h('b', { style: { bottom: 100 * v + '%' } }), traces[c][i]))))));
  const controls = (['iris', 'whiteR', 'whiteB'] as const).map(key => {
    const iris = key === 'iris', label = t(`shlap.mini.${key}`);
    const value = h('output', null, values[key]);
    const input = slider(values[key], v => {
      values[key] = v;
      value.textContent = String(v);
      schedule();
    }, { min: iris ? 128 : 64, max: 192, step: 1, attrs: { 'aria-label': label, 'data-mini': key } }) as HTMLInputElement;
    return { row: h('label', null, label, input, value), reset() {
      values[key] = initial[key];
      input.value = value.textContent = String(initial[key]);
    } };
  });

  function draw() {
    const { steps, errors, matched } = miniMatch(values);
    steps.forEach((rgb, i) => {
      swatches[i].style.background = 'rgb(' + rgb.map(v => Math.round(v * 255)).join(',') + ')';
      rgb.forEach((v, c) => { traces[c][i].style.bottom = v * 100 + '%'; });
    });
    readings.forEach((r, c) => { r.textContent = Math.round(100 * steps[steps.length - 1][c]) + '%'; });
    dialog.dlg.dataset.complete = String(matched);
    status.textContent = matched ? t('shlap.miniDone') : errors[1] > 0.012 ? t('shlap.miniExposure') : t('shlap.miniBalance');
  }

  // No animation loop, secondary audio, WebGL, storage or gamepad polling.
  // Coalesce drag events and stop the exercise if drawing repeatedly stalls.
  let frame = 0, stalls = 0;
  function schedule() {
    if (frame) return;
    const start = performance.now();
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (!dialog.dlg.open) return;
      draw();
      stalls = performance.now() - start > 120 ? stalls + 1 : 0;
      if (stalls >= 3) dialog.setBody(t('shlap.miniUnavailable'));
    });
  }
  dialog.dlg.addEventListener('close', () => cancelAnimationFrame(frame), { once: true });
  const reset = button(t('shlap.miniReset'), () => { controls.forEach(c => c.reset()); draw(); }, { attrs: { 'data-mini-reset': '' } });
  dialog.setBody(
    h('div', { class: 'mini-chart' }, h('span', null, t('shlap.miniRef')), grey, h('span', null, t('shlap.miniCam')), swatches),
    parade, h('div', { class: 'mini-controls' }, controls.map(c => c.row)),
    h('div', { class: 'mini-result' }, status, reset),
  );
  draw();
}
