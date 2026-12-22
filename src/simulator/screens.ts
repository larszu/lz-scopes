// Shading simulator: what the monitors and displays of the 3D room show. Every screen is a 2D canvas
// that is drawn from the same two camera pictures the page measures; world.ts puts it on its device.

import { h } from '../ui/dom';
import { num, t, type Key } from '../i18n';
import { RANGE, exposure, type ControlId, type Controls } from './camera';
import { controlName, knobText } from './knobs';
import { drawScope } from './scopes';
import type { ScopeKind } from './levels';
import type { Rect } from './scene';
import { DESTS, FEEDS, MIXER_KEYS, ROUTER_KEYS, SOURCES, lamps, type Mixer, type PanelKey, type Router } from './vision';

/** Pixels of the screens. `val<panel><row>`: F-stop, black, camera. */
export const SCREENS = {
  multiview: [1280, 720], monitor: [1280, 720], wave: [960, 720], vector: [960, 720], laptop: [1440, 810],
  mixer: [1280, 985], router: [1280, 340],
  sign: [528, 176], paint1: [640, 408], paint2: [640, 408], paint3: [640, 408],
  val11: [220, 92], val12: [220, 92], val13: [220, 92], val21: [220, 92], val22: [220, 92], val23: [220, 92], val31: [220, 92], val32: [220, 92], val33: [220, 92],
} as const satisfies Record<string, readonly [number, number]>;
export type ScreenId = keyof typeof SCREENS;

export interface Shown {
  w: number; h: number;
  /** camera 1, camera 2 and what the monitor shows (one of them or both beside the line) */
  px1: Uint8ClampedArray; px2: Uint8ClampedArray; out: Uint8ClampedArray;
  view: 'cam1' | 'cam2' | 'split'; wipe: number;
  scope: ScopeKind; loupe: boolean; ghost: boolean;
  /** measuring areas */
  focus: readonly Rect[];
  /** part of the picture that the multiview shows of both cameras side by side */
  detail: { rect: Rect; name: string };
  controls: Controls; usable: readonly ControlId[]; make: string;
  onAir: boolean; status: string; task: string;
  /** camera 1 and 2, with their names from a loaded camera list */
  names: readonly [string, string];
  /** the two devices beside the picture: what they switch and where it goes */
  mixer: Mixer; router: Router;
  /** whether the player may press the mixer himself; while on air the director does it */
  mixerFree: boolean;
}

const SANS = '"Public Sans", system-ui, sans-serif', MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace';
const RED = '#ff3b30', GREEN = '#46d17a';
const k = (s: string) => t(`shsim.${s}` as Key);
const ctx2d = (c: HTMLCanvasElement) => c.getContext('2d')!;

/** Nominal aperture of the simulated lens: f/4 at the nominal iris value, 32 steps per stop. */
export function stopText(iris: number): string {
  if (exposure(iris) === 0) return k('w.shut');
  const f = 4 * 2 ** ((RANGE.iris.centre - iris) / 64);
  return `F ${num(f, f < 10 ? 1 : 0)}`;
}

const pictures = new Map<string, HTMLCanvasElement>();
function picture(id: string, px: Uint8ClampedArray, w: number, ht: number): HTMLCanvasElement {
  let c = pictures.get(id);
  if (!c) pictures.set(id, (c = h('canvas', { width: w, height: ht })));
  ctx2d(c).putImageData(new ImageData(px as Uint8ClampedArray<ArrayBuffer>, w, ht), 0, 0);
  return c;
}

function label(c: CanvasRenderingContext2D, x: number, y: number, text: string, size = 22, right = false) {
  c.font = `600 ${size}px ${SANS}`; c.textBaseline = 'middle'; c.textAlign = 'left';
  const w = c.measureText(text).width + size, x0 = right ? x - w : x;
  c.fillStyle = 'rgba(0, 0, 0, .66)'; c.fillRect(x0, y - size * 0.85, w, size * 1.7);
  c.fillStyle = '#e8e8e8'; c.fillText(text, x0 + size / 2, y + 1);
}

function marks(c: CanvasRenderingContext2D, focus: readonly Rect[], x: number, y: number, w: number, ht: number) {
  for (const r of focus) {
    const a = [x + r[0] * w, y + r[1] * ht, (r[2] - r[0]) * w, (r[3] - r[1]) * ht] as const;
    c.setLineDash([]); c.lineWidth = 5; c.strokeStyle = 'rgba(0, 0, 0, .55)'; c.strokeRect(...a);
    c.setLineDash([10, 7]); c.lineWidth = 2.5; c.strokeStyle = '#fff'; c.strokeRect(...a); c.setLineDash([]);
  }
}

function multiview(cv: HTMLCanvasElement, s: Shown, p1: HTMLCanvasElement, p2: HTMLCanvasElement) {
  const c = ctx2d(cv), W = cv.width, H = cv.height, w = W / 2, ht = H / 2, g = 6;
  c.fillStyle = '#08090a'; c.fillRect(0, 0, W, H);
  c.imageSmoothingQuality = 'high';
  const cell = (i: number, draw: (x: number, y: number, w: number, h: number) => void, text: string, tally?: string) => {
    const x = (i % 2) * w + g, y = Math.floor(i / 2) * ht + g, cw = w - 2 * g, ch = ht - 2 * g;
    c.save(); c.beginPath(); c.rect(x, y, cw, ch); c.clip(); draw(x, y, cw, ch); c.restore();
    label(c, x + 8, y + ch - 24, text, 21);
    if (tally) { c.strokeStyle = tally; c.lineWidth = 7; c.strokeRect(x - 2.5, y - 2.5, cw + 5, ch + 5); }
  };
  cell(0, (x, y, a, b) => c.drawImage(p1, x, y, a, b), `1  ${s.names[0]}`, s.onAir ? undefined : RED);
  cell(1, (x, y, a, b) => c.drawImage(p2, x, y, a, b), `2  ${s.names[1]}`, s.onAir ? RED : GREEN);
  // the chart or the face of both cameras side by side: the quickest way to see a difference
  const d = s.detail.rect;
  const crop = (p: HTMLCanvasElement, x: number, y: number, a: number, b: number) => c.drawImage(p, d[0] * s.w, d[1] * s.h, (d[2] - d[0]) * s.w, (d[3] - d[1]) * s.h, x, y, a, b);
  cell(2, (x, y, a, b) => { crop(p1, x, y, a / 2 - 2, b); crop(p2, x + a / 2 + 2, y, a / 2 - 2, b); }, `1 | 2  ${s.detail.name}`);
  cell(3, (x, y, a, b) => {
    c.fillStyle = '#111315'; c.fillRect(x, y, a, b);
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = s.onAir ? RED : '#3a3d41'; c.fillRect(x + a / 2 - 170, y + 54, 340, 66);
    c.fillStyle = s.onAir ? '#fff' : '#a5a8ac'; c.font = `800 34px ${SANS}`; c.fillText(k('onAir'), x + a / 2, y + 89);
    c.fillStyle = '#e8e8e8'; c.font = `600 34px ${SANS}`; c.fillText(s.task, x + a / 2, y + 172, a - 40);
    c.fillStyle = '#b9bcc0'; c.font = `500 27px ${SANS}`; c.fillText(s.status, x + a / 2, y + 222, a - 40);
    // what the mixer has on its busses, so the room says who is on air
    const chip = (cx: number, head: string, src: string, col: string) => {
      c.fillStyle = '#1a1d20'; c.beginPath(); c.roundRect(cx - 148, y + 262, 296, 56, 10); c.fill();
      c.fillStyle = col; c.beginPath(); c.arc(cx - 118, y + 290, 11, 0, 7); c.fill();
      c.textAlign = 'left'; c.fillStyle = '#8f969b'; c.font = `600 23px ${SANS}`; c.fillText(head, cx - 98, y + 291);
      c.textAlign = 'right'; c.fillStyle = '#e8e8e8'; c.font = `700 25px ${SANS}`; c.fillText(src, cx + 130, y + 291);
    };
    chip(x + a / 2 - 158, k('v.pgm'), k(`v.${s.mixer.pgm}`), RED);
    chip(x + a / 2 + 158, k('v.pvw'), k(`v.${s.mixer.pvw}`), GREEN);
    c.textAlign = 'center';
  }, k('w.status'));
}

function monitor(cv: HTMLCanvasElement, s: Shown, out: HTMLCanvasElement) {
  const c = ctx2d(cv), W = cv.width, H = cv.height;
  c.imageSmoothingQuality = 'high'; c.drawImage(out, 0, 0, W, H);
  marks(c, s.focus, 0, 0, W, H);
  if (s.view !== 'cam2') label(c, 16, 34, `${s.names[0]}  ${k('w.ref')}`, 25);
  if (s.view !== 'cam1') label(c, W - 16, 34, s.names[1], 25, true);
  if (s.view === 'split') {
    const x = s.wipe * W;
    c.fillStyle = 'rgba(0, 0, 0, .5)'; c.fillRect(x - 3, 0, 6, H); c.fillStyle = '#fff'; c.fillRect(x - 1.5, 0, 3, H);
    c.beginPath(); c.arc(x, H / 2, 24, 0, 7); c.fill();
    c.fillStyle = '#222'; c.font = `700 22px ${SANS}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('◂▸', x, H / 2 + 1);
  }
}

function scope(cv: HTMLCanvasElement, s: Shown, kind: ScopeKind, w: number, head: string) {
  drawScope(cv, s.out, s.w, s.h, { kind, loupe: s.loupe && s.scope === kind, ghost: s.ghost && s.view !== 'cam1' ? s.px1 : null, focus: s.focus, size: { w, h: (w * cv.height) / cv.width, dpr: cv.width / w } });
  const c = ctx2d(cv);
  c.setTransform(1, 0, 0, 1, 0, 0);
  if (head) label(c, cv.width - 14, 28, head, 20, true);
}

function paint(cv: HTMLCanvasElement, no: number, s: Shown | null) {
  const c = ctx2d(cv), W = cv.width, H = cv.height;
  c.fillStyle = '#07090a'; c.fillRect(0, 0, W, H); c.textBaseline = 'middle';
  c.fillStyle = '#d9eef2'; c.textAlign = 'left'; c.font = `700 40px ${SANS}`; c.fillText(`${k('w.cam')} ${no}`, 26, 42);
  c.textAlign = 'right'; c.fillStyle = '#8d979b'; c.font = `600 27px ${SANS}`;
  c.fillText(no === 1 ? k('w.ref') : s ? `${k('w.make')} ${s.make}` : k('w.free'), W - 26, 43);
  if (!s) return;
  const v = s.controls, cell = (id: ControlId, x: number, y: number, text: string) => {
    const on = s.usable.includes(id);
    c.fillStyle = on ? '#fff' : '#626a6e'; c.font = `600 33px ${MONO}`; c.fillText(text, x, y);
  };
  c.fillStyle = '#8d979b'; c.textAlign = 'left'; c.font = `600 28px ${SANS}`; c.fillText(k('w.white'), 26, 112); c.fillText(k('w.black'), 26, 166);
  c.textAlign = 'right';
  for (const [y, r, b] of [[112, 'whiteR', 'whiteB'], [166, 'blackR', 'blackB']] as const) {
    c.font = `600 28px ${SANS}`; c.fillStyle = '#e8786e'; c.fillText('R', 300, y); c.fillStyle = '#7fa3f0'; c.fillText('B', 500, y);
    cell(r, 392, y, knobText(r, v[r])); cell(b, 592, y, knobText(b, v[b]));
  }
  c.strokeStyle = '#262b2e'; c.lineWidth = 2; c.beginPath(); c.moveTo(20, 206); c.lineTo(W - 20, 206); c.stroke();
  // names of the four knobs right below the display, above their place
  c.textAlign = 'center';
  (['masterGamma', 'knee', 'saturation', 'hue'] as const).forEach((id, i) => {
    const x = (0.114 + i * 0.252) * W, on = s.usable.includes(id);
    c.fillStyle = on ? '#d9eef2' : '#626a6e'; c.font = `600 25px ${SANS}`; c.fillText(controlName(id), x, 246, W * 0.24); cell(id, x, 290, knobText(id, v[id]));
  });
}

function value(cv: HTMLCanvasElement, text: string, on: boolean) {
  const c = ctx2d(cv);
  c.fillStyle = '#060807'; c.fillRect(0, 0, cv.width, cv.height);
  c.fillStyle = on ? '#b9f5b0' : '#5f7a5c'; c.font = `700 52px ${SANS}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, cv.width / 2, cv.height / 2 + 3, cv.width - 16);
}

function laptop(cv: HTMLCanvasElement, s: Shown, p2: HTMLCanvasElement) {
  const c = ctx2d(cv), W = cv.width, H = cv.height, sw = Math.round(W * 0.64);
  c.fillStyle = '#1b1c1d'; c.fillRect(0, 0, W, H);
  const big = pictures.get('lap') ?? h('canvas', { width: sw, height: H - 74 });
  pictures.set('lap', big);
  scope(big, s, s.scope, 620, '');
  c.drawImage(big, W - sw - 12, 62);
  c.drawImage(p2, 12, 62, W - sw - 36, ((W - sw - 36) * 9) / 16);
  c.textBaseline = 'middle'; c.textAlign = 'left'; c.fillStyle = '#ececec'; c.font = `700 25px ${SANS}`; c.fillText('LZ Scopes', 16, 32);
  c.fillStyle = '#a9a9a9'; c.font = `600 23px ${SANS}`; c.fillText(k(`scope.${s.scope}`), W - sw - 8, 32);
  // the knobs of this exercise with their values
  let y = 62 + ((W - sw - 36) * 9) / 16 + 40;
  for (const id of s.usable) {
    if (y > H - 20) break;
    c.textAlign = 'left'; c.fillStyle = '#b8b8b8'; c.font = `500 24px ${SANS}`; c.fillText(controlName(id), 18, y);
    c.textAlign = 'right'; c.fillStyle = '#fff'; c.font = `600 24px ${MONO}`; c.fillText(knobText(id, s.controls[id]), W - sw - 28, y);
    y += 38;
  }
}

/** A key of a panel: dark cap, a thin edge, and a lit face when it is on. */
/** Colours of a key cap: the lit face at the top edge, the body below it. */
const CAP: Record<'air' | 'preview' | 'on' | 'off', readonly [top: string, bottom: string, glow: string, text: string]> = {
  air: ['#ff6257', '#b81a10', '#ff2a1c', '#fff4f2'],
  preview: ['#6fe79a', '#15823f', '#2bd46a', '#f1fff5'],
  on: ['#f4f8fb', '#aeb9c2', '#dfe8ef', '#14171a'],
  off: ['#3a4047', '#1b1f23', '', '#9aa3ab'],
};

/**
 * One key of a panel. A real desk has moulded caps in a milled well: the light comes from above, the
 * cap stands a little proud of the panel, and a lit one throws its colour onto the metal around it.
 */
function cap(c: CanvasRenderingContext2D, k: PanelKey, W: number, H: number, text: string, lit: 'air' | 'preview' | 'on' | 'off', small = false) {
  const x = k.x * W, y = k.y * H, w = k.w * W, h = k.h * H, r = Math.max(3, Math.min(9, h / 6));
  const [top, bottom, glow, ink] = CAP[lit];
  c.save();
  // the well the cap sits in, with its shadow line at the bottom
  c.beginPath(); c.roundRect(x, y, w, h, r + 2.5);
  c.fillStyle = '#07090a'; c.fill();
  // the cap itself, lit from above
  const px = x + 2.5, py = y + 2, pw = w - 5, ph = h - 5.5;
  if (glow) { c.shadowColor = glow; c.shadowBlur = Math.round(h / 2.2); }
  const g = c.createLinearGradient(0, py, 0, py + ph);
  g.addColorStop(0, top); g.addColorStop(0.55, bottom); g.addColorStop(1, bottom);
  c.beginPath(); c.roundRect(px, py, pw, ph, r);
  c.fillStyle = g; c.fill();
  c.shadowBlur = 0;
  // the gloss across the upper third, as plastic has it
  const gloss = c.createLinearGradient(0, py, 0, py + ph * 0.42);
  gloss.addColorStop(0, 'rgba(255,255,255,.3)'); gloss.addColorStop(1, 'rgba(255,255,255,0)');
  c.beginPath(); c.roundRect(px + 1.5, py + 1, pw - 3, ph * 0.42, [r, r, 2, 2]);
  c.fillStyle = gloss; c.fill();
  // engraved edge
  c.beginPath(); c.roundRect(px + 0.5, py + 0.5, pw - 1, ph - 1, r);
  c.strokeStyle = 'rgba(0,0,0,.45)'; c.lineWidth = 1; c.stroke();
  c.fillStyle = ink;
  c.font = `700 ${small ? 21 : 26}px ${SANS}`; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.letterSpacing = '0.04em';
  c.fillText(text.toUpperCase(), x + w / 2, y + h / 2 + 1, w - 16);
  c.letterSpacing = '0px';
  c.restore();
}

/** The panel around the keys: brushed metal, a screw in each corner, the name engraved at the top. */
function panelBase(cv: HTMLCanvasElement, head: string, note: string) {
  const c = ctx2d(cv), W = cv.width, H = cv.height;
  const g = c.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#2b3036'); g.addColorStop(0.35, '#212529'); g.addColorStop(1, '#171a1e');
  c.fillStyle = g; c.fillRect(0, 0, W, H);
  // brushed: fine lines along the panel
  c.save();
  c.globalAlpha = 0.05;
  for (let y = 0; y < H; y += 3) { c.fillStyle = y % 6 ? '#ffffff' : '#000000'; c.fillRect(0, y, W, 1); }
  c.restore();
  // top edge and the engraved name
  c.fillStyle = 'rgba(255,255,255,.07)'; c.fillRect(0, 0, W, 2);
  c.fillStyle = 'rgba(0,0,0,.5)'; c.fillRect(0, H - 3, W, 3);
  for (const [sx, sy] of [[16, 16], [W - 16, 16], [16, H - 16], [W - 16, H - 16]] as const) {
    c.beginPath(); c.arc(sx, sy, 5, 0, Math.PI * 2);
    c.fillStyle = '#15181b'; c.fill();
    c.beginPath(); c.arc(sx - 1, sy - 1, 3.4, 0, Math.PI * 2);
    c.fillStyle = '#3c434a'; c.fill();
  }
  c.textBaseline = 'middle'; c.textAlign = 'left';
  c.letterSpacing = '0.16em';
  c.fillStyle = '#aab3ba'; c.font = `700 20px ${SANS}`; c.fillText(head.toUpperCase(), 34, 26);
  if (note) { c.textAlign = 'right'; c.fillStyle = '#767f86'; c.font = `600 18px ${SANS}`; c.fillText(note, W - 34, 26); }
  c.letterSpacing = '0px';
  return c;
}

function mixerPanel(cv: HTMLCanvasElement, s: Shown) {
  const W = cv.width, H = cv.height, m = s.mixer, lamp = lamps(m);
  const c = panelBase(cv, k('v.mixer'), s.mixerFree ? '' : k('v.cutBy'));
  for (const key of MIXER_KEYS) {
    const [bus, id] = key.id.split(':');
    if (bus === 'pgm') cap(c, key, W, H, k(`v.${id}`), lamp[id as (typeof SOURCES)[number]] === 'air' ? 'air' : 'off');
    else if (bus === 'pvw') cap(c, key, W, H, k(`v.${id}`), m.pvw === id ? 'preview' : 'off');
    else if (id === 'trans') cap(c, key, W, H, `${k('v.trans')}  ${m.trans === 'cut' ? k('v.hard') : k('v.soft')}`, 'off', true);
    else if (id === 'cut') cap(c, key, W, H, k('v.cut'), m.going ? 'off' : 'on');
    else cap(c, key, W, H, k('v.auto'), m.going ? 'air' : 'off');
  }
  // the bus labels beside the rows, engraved into the panel
  c.textAlign = 'left'; c.textBaseline = 'middle'; c.font = `700 18px ${SANS}`;
  c.letterSpacing = '0.14em';
  for (const [label, y] of [[k('v.pgm'), 0.1 * H - 13], [k('v.pvw'), 0.33 * H - 13]] as const) {
    c.fillStyle = 'rgba(0,0,0,.55)'; c.fillText(label.toUpperCase(), 34, y + 1);
    c.fillStyle = '#8f979e'; c.fillText(label.toUpperCase(), 34, y);
  }
  c.letterSpacing = '0px';
  // the row of small source keys along the bottom, as every desk has one, and over it the line that
  // shows how far a dissolve has run (the T-bar itself stands beside the panel, in the room)
  const row = { x: 0.055 * W, y: 0.845 * H, w: 0.89 * W, h: 0.075 * H };
  const n = 10, gap = 6, kw = (row.w - gap * (n - 1)) / n;
  for (let i = 0; i < n; i++) {
    const kx = row.x + i * (kw + gap);
    c.beginPath(); c.roundRect(kx, row.y, kw, row.h, 5);
    c.fillStyle = '#07090a'; c.fill();
    const g2 = c.createLinearGradient(0, row.y + 1.5, 0, row.y + row.h - 2);
    g2.addColorStop(0, '#3a4047'); g2.addColorStop(0.55, '#1b1f23'); g2.addColorStop(1, '#1b1f23');
    c.beginPath(); c.roundRect(kx + 1.5, row.y + 1.5, kw - 3, row.h - 4, 4);
    c.fillStyle = g2; c.fill();
    c.fillStyle = i < 4 ? '#5b6670' : '#333a41';
    c.fillRect(kx + kw / 2 - 7, row.y + row.h / 2 - 2, 14, 3);
  }
  const line = { x: row.x, y: row.y - 14, w: row.w, h: 6 };
  c.beginPath(); c.roundRect(line.x, line.y, line.w, line.h, 3);
  c.fillStyle = '#0a0c0e'; c.fill();
  if (m.going) {
    c.beginPath(); c.roundRect(line.x, line.y, line.w * (m.going.t / m.rate), line.h, 3);
    c.fillStyle = '#ff3b30'; c.fill();
  }
}

function routerPanel(cv: HTMLCanvasElement, s: Shown) {
  const W = cv.width, H = cv.height;
  const c = panelBase(cv, k('v.router'), '');
  for (const key of ROUTER_KEYS) {
    const [d, f] = key.id.split(':') as [(typeof DESTS)[number], (typeof FEEDS)[number]];
    cap(c, key, W, H, k(`v.${f}`), s.router[d] === f ? 'on' : 'off', true);
  }
  c.textAlign = 'left'; c.textBaseline = 'middle'; c.font = `700 22px ${SANS}`; c.fillStyle = '#9aa1a7';
  DESTS.forEach((d, i) => c.fillText(k(`v.${d}`), 16, (0.1 + i * 0.3 + 0.12) * H));
}

/** Redraws the screens; `quick` leaves out the ones that may lag a frame behind (on air). */
export function drawScreens(cv: ReadonlyMap<ScreenId, HTMLCanvasElement>, s: Shown, quick: boolean, done: (id: ScreenId) => void) {
  const p2 = picture('p2', s.px2, s.w, s.h), out = picture('out', s.out, s.w, s.h);
  const put = (id: ScreenId, draw: (c: HTMLCanvasElement) => void) => { const c = cv.get(id); if (c) { draw(c); done(id); } };
  put('monitor', (c) => monitor(c, s, out));
  const left: ScopeKind = s.scope === 'parade' ? 'parade' : 'wave';
  put('wave', (c) => scope(c, s, left, 480, k(`scope.${left}`)));
  put('vector', (c) => scope(c, s, 'vector', 480, ''));
  const v = s.controls, on = (c: ControlId) => s.usable.includes(c);
  put('paint2', (c) => paint(c, 2, s));
  put('val21', (c) => value(c, stopText(v.iris), on('iris')));
  put('val22', (c) => value(c, knobText('masterBlack', v.masterBlack), on('masterBlack')));
  put('val23', (c) => value(c, '2', true));
  if (quick) return;
  const p1 = picture('p1', s.px1, s.w, s.h);
  put('multiview', (c) => multiview(c, s, p1, p2));
  put('laptop', (c) => laptop(c, s, p2));
  put('sign', (cv2) => {
    const c = ctx2d(cv2);
    c.fillStyle = s.onAir ? '#e3281e' : '#2a0d0b'; c.fillRect(0, 0, cv2.width, cv2.height);
    c.fillStyle = s.onAir ? '#fff' : '#7d4a45'; c.font = `800 58px ${SANS}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(k('onAir'), cv2.width / 2, cv2.height / 2 + 4, cv2.width - 40);
  });
  put('mixer', (c) => mixerPanel(c, s));
  put('router', (c) => routerPanel(c, s));
  put('paint1', (c) => paint(c, 1, null)); put('paint3', (c) => paint(c, 3, null));
  for (const [n, stop] of [[1, stopText(RANGE.iris.centre)], [3, k('w.shut')]] as const) {
    put(`val${n}1`, (c) => value(c, stop, false)); put(`val${n}2`, (c) => value(c, '0', false)); put(`val${n}3`, (c) => value(c, String(n), false));
  }
}
