import { lang, t } from '../../i18n';
import { h } from '../../ui/dom';
import type { takeCamera } from '../studio/cameraControl';
import { tallies } from '../devices/mixer';
import type { GameState } from '../contract';
import './cameraPanel.css';

type Head = ReturnType<typeof takeCamera>;

export function cameraPanel(host: HTMLElement, release: () => void) {
  let active: Head | null = null;
  const tally = h('b', { class: 'cam-tally' });
  const giveBack = h('button', { type: 'button', 'data-camera-return': '',
    'aria-keyshortcuts': 'E Escape', onclick: release }, t('shplay.cam.return'));
  const top = h('div', { class: 'cam-strip-top' }, tally,
    h('span', { class: 'cam-help' }, t('shplay.cam.help')),
    h('span', { class: 'cam-drag' }, t('shplay.cam.drag')), giveBack);
  function range(key: 'zoom' | 'focus', name: string, min: number, max: number) {
    // Distances cover two orders of magnitude. Equal thumb travel gives equal ratios.
    const input = h('input', { type: 'range', min: Math.log(min), max: Math.log(max),
      step: 'any', 'data-camera-control': key, 'aria-label': name });
    input.oninput = () => {
      if (!active) return;
      const current = key === 'zoom' ? active.head.mm : active.head.focus;
      active.adjust(key, (input.valueAsNumber - Math.log(current)) / Math.log(key === 'zoom' ? 1.075 : 1.05));
    };
    const number = h('span', null);
    return {
      el: h('label', null, h('span', null, name, ' ', number), input),
      show(n: number) {
        const value = Math.log(n);
        if (Math.abs(value - input.valueAsNumber) > .00001) input.valueAsNumber = value;
        const raw = key === 'zoom' ? n.toFixed(1) + ' mm' : (n / 100).toFixed(2) + ' m';
        const text = lang() === 'de' ? raw.replace('.', ',') : raw;
        if (number.textContent !== text) { number.textContent = text; input.setAttribute('aria-valuetext', text); }
      },
    };
  }
  const zoom = range('zoom', t('shplay.cam.zoom'), 7.5, 176);
  const focus = range('focus', t('shplay.cam.focus'), 80, 5000);
  const bottom = h('div', { class: 'cam-strip-bottom' }, zoom.el, focus.el,
    h('button', { type: 'button', 'aria-keyshortcuts': 'R', onclick: () => active?.reset() }, t('shplay.cam.reset')));
  const root = h('section', { class: 'cam-operate', 'aria-label': t('shplay.cam.label'), hidden: true }, top, bottom);
  host.append(root);
  return {
    set(head: Head | null) {
      active = head;
      root.hidden = !head;
      host.classList.toggle('operating', !!head);
    },
    update(s: GameState) {
      if (!active) return;
      const lamp = tallies(s.mixer, s.router)[active.id];
      const label = 'CAM ' + active.id.slice(3) + ' · ' + (lamp === 'air' ? t('shplay.air') : lamp === 'preview' ? 'PVW' : t('shplay.off'));
      if (tally.textContent !== label) { tally.dataset.tally = lamp; tally.textContent = label; }
      zoom.show(active.head.mm);
      focus.show(active.head.focus);
    },
  };
}
