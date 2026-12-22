// Shading simulator: the part of the exercise "Followspot" that loads a show file and says what became of it.

import { num, t, type Key } from '../i18n';
import { button, field, select } from '../ui/controls';
import { h, type Kid } from '../ui/dom';
import { LIMITS, type NativeProgram, type ShowCamera, type ShowRig, type ShowfileProblem } from './showfile';
import type { StageRig } from './rig';

export interface LoadedRig { file: string; rig: ShowRig; turned: boolean; stage: StageRig; /** false = practice without stars */ fair: boolean }
export interface LoadedCameras { file: string; list: ShowCamera[]; /** place in the list for camera 1 and 2 */ pick: [number, number] }
export type Note = { busy: true } | { native: NativeProgram } | { problem: ShowfileProblem | 'noLamps' | 'read'; file: string };
export interface PanelState { rig: LoadedRig | null; cameras: LoadedCameras | null; notes: Note[] }
export interface PanelActions { load(): void; turn(): void; reset(): void; pick(camera: 0 | 1, at: number): void }

const k = (s: string) => t(`shsim.show.${s}` as Key);
const kn = (s: string, n: number) => t(`shsim.show.${s}` as Key, { n });

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag: string, attrs: Record<string, string | number>, ...kids: (Node | string)[]) => {
  const e = document.createElementNS(NS, tag);
  for (const [a, v] of Object.entries(attrs)) e.setAttribute(a, String(v));
  e.append(...kids);
  return e;
};
/** The rig from above, the audience at the bottom. */
function plan(stage: StageRig): SVGElement {
  const W = 288, H = 150, ys = stage.placed.map((p) => p.pos[1]), xs = stage.placed.map((p) => Math.abs(p.pos[0]));
  const top = Math.min(25, Math.max(3, ...ys)) + 1, low = Math.max(-25, Math.min(-3, ...ys)) - 1, wide = Math.min(30, Math.max(4, ...xs)) + 1;
  const s = Math.min(W / (2 * wide), (H - 26) / (top - low)), px = (x: number) => W / 2 + x * s, py = (y: number) => 6 + (top - y) * s;
  const dots = stage.placed.filter((p) => Math.abs(p.pos[0]) <= wide && p.pos[1] <= top && p.pos[1] >= low)
    .map((p) => svg('circle', { cx: px(p.pos[0]).toFixed(1), cy: py(p.pos[1]).toFixed(1), r: p.state === 'spot' ? 4.5 : 3, class: p.state }, svg('title', {}, p.name)));
  return svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'rigplan', role: 'img', 'aria-label': k('plan') },
    svg('line', { x1: px(-2.4), x2: px(2.7), y1: py(0), y2: py(0), class: 'way' }), ...dots,
    svg('text', { x: W / 2, y: H - 4, 'text-anchor': 'middle' }, k('audience')));
}

function noteText(n: Note): string {
  if ('busy' in n) return k('reading');
  if ('native' in n) return k(`native.${n.native}`);
  return `${n.file}: ${t(`shsim.show.err.${n.problem}` as Key, { mb: num(LIMITS.file / 2 ** 20) })}`;
}

export function showPanel(s: PanelState, on: PanelActions): HTMLElement {
  const parts: Kid[] = [], { rig, cameras } = s;
  if (rig) {
    const g = rig.stage, li = (text: string) => h('li', null, text);
    parts.push(h('b', null, k('title')), h('p', { class: 'file' }, rig.file, rig.rig.provider && ` (${rig.rig.provider})`), plan(g),
      h('ul', { 'data-show': 'rig' }, li(kn('lamps', rig.rig.lamps.length)), li(kn('used', g.used)), g.aimed > 0 && li(kn('aimed', g.aimed)),
        g.spot === null ? li(k('ownSpot')) : li(t('shsim.show.spot', { name: g.spot }))),
      !rig.fair && h('p', { class: 'free' }, k('free')),
      h('details', { class: 'disclosure' }, h('summary', null, k('limits')), h('ul', null,
        li(k('mood')), li(k('place')), g.dark > 0 && li(kn('dark', g.dark)), g.guessed > 0 && li(kn('guessed', g.guessed)), rig.rig.broken > 0 && li(kn('broken', rig.rig.broken)), li(k('set')))));
  }
  if (cameras) {
    const names = cameras.list.map((c, i) => [String(i), c.name] as const);
    parts.push(h('b', null, kn('cameras', cameras.list.length)), h('p', { class: 'file' }, cameras.file),
      ([0, 1] as const).map((c) => { const name = t(c ? 'shsim.cam2' : 'shsim.cam1'); return field(name, select(String(cameras.pick[c]), names, (v) => on.pick(c, Number(v)), name, { 'data-pick': c + 1 })); }),
      h('p', null, k('camerasOnly')));
  }
  if (!rig && !cameras) parts.push(h('p', null, k('intro')));
  parts.push(h('div', { role: 'status' }, s.notes.map((n) => h('p', { class: ['shownote', !('busy' in n) && 'warn'] }, noteText(n)))));
  parts.push(h('div', { class: 'actions' }, button(k('load'), on.load, { title: k('loadTitle'), attrs: { 'data-act': 'show-load' } }),
    rig && button(k('turn'), on.turn, { pressed: rig.turned, title: k('turnTitle'), attrs: { 'data-act': 'show-turn' } }),
    (rig || cameras) && button(k('reset'), on.reset, { attrs: { 'data-act': 'show-reset' } })));
  return h('section', { class: 'showfile', 'aria-label': k('title') }, parts);
}
