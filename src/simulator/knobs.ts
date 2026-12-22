// Shading simulator: the controls of the panel – round knobs and the iris fader. Both are
// role="slider": drag, wheel (while focused), arrow keys, −/+ buttons, double click = centre.

import { h } from '../ui/dom';
import { t, type Key } from '../i18n';
import { RANGE, clampControl, type ControlId } from './camera';

export interface Knob { el: HTMLElement; set: (v: number) => void; focus: () => void }

/** Offset from the centre as on a control panel ("+12"); iris and knee show their value. */
export function knobText(id: ControlId, v: number): string {
  if (id === 'iris') return v <= 0 ? t('shsim.closed') : String(v);
  if (id === 'knee') return v === 0 ? t('shsim.off') : String(v);
  const d = v - RANGE[id].centre;
  return `${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d)}${id === 'hue' ? '°' : ''}`;
}

export const controlName = (id: ControlId) => t(`shsim.ctl.${id}` as Key);

export function makeKnob(id: ControlId, onChange: (v: number) => void): Knob {
  const r = RANGE[id], fader = id === 'iris', name = controlName(id);
  let value = r.centre;
  const out = h('output', { class: 'kn-val' });
  const dial = h('div', {
    class: fader ? 'kn-fader' : 'kn-dial', role: 'slider', tabindex: 0, 'aria-label': name, 'aria-orientation': 'vertical',
    'aria-valuemin': r.min, 'aria-valuemax': r.max, title: t(`shsim.ctlTitle.${id}` as Key),
  }, h('span', { class: 'kn-mark' }));
  const move = (v: number) => { const n = clampControl(id, v); if (n !== value) { show(n); onChange(n); } };
  const show = (v: number) => {
    value = v;
    const f = (v - r.min) / (r.max - r.min);
    dial.style.setProperty('--f', String(f));
    dial.style.setProperty('--c', String((r.centre - r.min) / (r.max - r.min)));
    dial.setAttribute('aria-valuenow', String(v));
    dial.setAttribute('aria-valuetext', knobText(id, v));
    out.textContent = knobText(id, v);
  };
  dial.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 10 : 1;
    const d = { ArrowUp: step, ArrowRight: step, ArrowDown: -step, ArrowLeft: -step, PageUp: 10, PageDown: -10 }[e.key];
    if (d !== undefined) move(value + d);
    else if (e.key === 'Home') move(r.min);
    else if (e.key === 'End') move(r.max);
    else return;
    e.preventDefault(); e.stopPropagation();
  });
  dial.addEventListener('wheel', (e) => {
    if (document.activeElement !== dial) return; // the page keeps scrolling over a knob nobody holds
    e.preventDefault(); move(value - Math.sign(e.deltaY || e.deltaX));
  }, { passive: false });
  if (id !== 'iris') dial.addEventListener('dblclick', () => move(r.centre));
  // relative drag: up or right = more; about 200 px for the whole hue range, finer for the bus values
  let from: { x: number; y: number; v: number } | null = null;
  dial.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    dial.setPointerCapture(e.pointerId); dial.focus({ preventScroll: true });
    from = { x: e.clientX, y: e.clientY, v: value };
    e.preventDefault();
  });
  dial.addEventListener('pointermove', (e) => {
    if (!from) return;
    const px = from.y - e.clientY + (fader ? 0 : e.clientX - from.x);
    // the cap of the fader follows the finger, a knob needs two pixels per step
    move(from.v + (fader ? (px * (r.max - r.min)) / Math.max(60, dial.clientHeight - 26) : px / 2));
  });
  const end = () => { from = null; };
  dial.addEventListener('pointerup', end); dial.addEventListener('pointercancel', end);
  // −/+ repeat while held
  const nudge = (d: 1 | -1) => {
    let timer = 0;
    const stop = () => { clearTimeout(timer); timer = 0; };
    const rep = (ms: number) => { move(value + d); timer = window.setTimeout(() => rep(60), ms); };
    return h('button', {
      type: 'button', class: 'kn-btn', tabindex: -1, 'aria-label': t(d > 0 ? 'shsim.more' : 'shsim.less', { name }),
      onpointerdown: (e: PointerEvent) => { if (e.button) return; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); rep(380); },
      onpointerup: stop, onpointercancel: stop, onlostpointercapture: stop,
      // a click without a pointer (screen reader, test) moves once; a real one has already moved
      onclick: (e: MouseEvent) => { if (e.detail === 0) move(value + d); },
      oncontextmenu: (e: Event) => e.preventDefault(),
    }, d > 0 ? '+' : '−');
  };
  show(value);
  return {
    el: h('div', { class: ['kn', fader && 'kn-iris'], 'data-ctl': id },
      h('span', { class: 'kn-name' }, name), dial, h('div', { class: 'kn-row' }, nudge(-1), out, nudge(1))),
    set: show, focus: () => dial.focus(),
  };
}
