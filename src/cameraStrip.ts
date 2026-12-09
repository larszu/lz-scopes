// Camera strip (#217): every camera as a small picture above the panels, the active one marked.
// Keys 1–9 and ←/→, a swipe, the control API (camera.select / camera.next) and "follow the
// switcher" (lz-camera-bridge tally) change the active camera – the unpinned panels show it.
// Views: single (just the active camera), compare (the reference as a ghost over the active
// camera, src/ghost.ts) and overview (all cameras big, each with a light against the reference).
//
// Load in steps: the thumbnails are painted from the input's picture (no copy of the camera),
// one per animation frame and each at most 5 times a second; the lights of the overview are
// measured one camera at a time, four times a second in all. Full-size tile pictures from the
// bridge are only asked for the cameras that are shown (src/main.ts syncTiles).

import { button, h, iconButton, segmented, select } from './ui';
import { ampelOf, cropPixels, swipeStep, type Ampel, type CamTally, type FollowBus } from './cameras';
import type { CameraSource } from './derived';
import type { Source } from './sources';
import { LUMA } from './color';
import { deltaE } from './deltae';
import { levelDeltas, traceLevels } from './ghost';
import { frameSamples } from './panel';
import { t } from './i18n';

export type CamView = 'single' | 'compare' | 'overview';
export const CAM_VIEWS: readonly CamView[] = ['single', 'compare', 'overview'];

export interface StripHost {
  cameras(): CameraSource[];
  active(): CameraSource | null;
  select(c: CameraSource, why: 'key' | 'click' | 'swipe'): void;
  step(d: number, why: 'key' | 'swipe'): void;
  reference(): Source | null;
  view(): CamView;
  setView(v: CamView): void;
  follow(): FollowBus;
  setFollow(b: FollowBus): void;
  /** tally of a camera at the switcher (lz-camera-bridge), if known */
  tally(c: CameraSource): CamTally | undefined;
  /** why following cannot work right now ('' = it can) */
  followProblem(): string;
}

/** Thumbnail size and pace of the strip. */
const THUMB_W = 160, THUMB_H = 90, THUMB_MIN_MS = 200, BIG_W = 320, BIG_H = 180;

/**
 * Paint the camera's part of its input into a canvas (8 bit, for orientation – not a measurement):
 * nearest pixel from the input's CPU picture, letterboxed when the aspect differs.
 */
export function paintCamera(c: HTMLCanvasElement, cam: CameraSource) {
  const ctx = c.getContext('2d');
  if (!ctx) return;
  const p = cam.parent;
  const f = p.ready ? p.cpuFrame() : null;
  if (!f) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, c.width, c.height); return; }
  const [x0, y0, cw, ch] = cropPixels(cam.crop, cam.inset, f.w, f.h);
  const scale = Math.min(c.width / cw, c.height / ch), dw = Math.max(1, Math.round(cw * scale)), dh = Math.max(1, Math.round(ch * scale));
  const ox = (c.width - dw) >> 1, oy = (c.height - dh) >> 1;
  const img = ctx.createImageData(c.width, c.height), d = img.data;
  for (let i = 3; i < d.length; i += 4) d[i] = 255;
  for (let y = 0; y < dh; y++) {
    const sy = y0 + Math.min(ch - 1, Math.floor(((y + 0.5) * ch) / dh));
    for (let x = 0; x < dw; x++) {
      const sx = x0 + Math.min(cw - 1, Math.floor(((x + 0.5) * cw) / dw));
      const [r, g, b] = f.decode(f.px, (sy * f.w + sx) * 4), o = ((oy + y) * c.width + ox + x) * 4;
      d[o] = r * 255; d[o + 1] = g * 255; d[o + 2] = b * 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

/** Light of `cam` against `ref`: level difference of Y′ (largest of black/median/highlight) and ΔE of the median colour. */
export function measureAgainst(cam: Source, ref: Source): { ampel: Ampel; level: number | null; de: number | null; metric: string } {
  if (!cam.ready || !ref.ready) return { ampel: 'none', level: null, de: null, metric: '' };
  const lc = LUMA[cam.colorspace], lr = LUMA[ref.colorspace];
  const a = traceLevels(frameSamples(cam), lc.kr, lc.kb), b = traceLevels(frameSamples(ref), lr.kr, lr.kb);
  if (!a || !b) return { ampel: 'none', level: null, de: null, metric: '' };
  const d = levelDeltas(a, b).Y;
  const level = [d.black, d.median, d.peak].reduce((m, v) => (Math.abs(v) > Math.abs(m) ? v : m), 0);
  const e = deltaE({ transfer: cam.transfer, gamut: cam.gamut, hlgLw: cam.hlgLw }, [a.R.median, a.G.median, a.B.median], [b.R.median, b.G.median, b.B.median]);
  return { ampel: ampelOf(level, e.value), level, de: e.value, metric: e.metric };
}

export class CameraStrip {
  private thumbs = new Map<string, { canvas: HTMLCanvasElement; at: number }>();
  private big = new Map<string, { canvas: HTMLCanvasElement; light: HTMLElement; text: HTMLElement; at: number }>();
  private next = 0;
  private nextBig = 0;
  private lastPaint = 0;
  private lastMeasure = 0;
  /** last lights of the overview, by camera id (control API, tests) */
  readonly lights = new Map<string, Ampel>();

  constructor(private host: StripHost, private strip: HTMLElement, private overview: HTMLElement) {
    // a swipe on the strip steps through the cameras (touch); the thumbnails do not scroll by touch then
    let start: { x: number; y: number; t: number; id: number } | null = null;
    strip.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') start = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId }; });
    strip.addEventListener('pointerup', (e) => {
      if (!start || e.pointerId !== start.id) return;
      const d = swipeStep(e.clientX - start.x, e.clientY - start.y, performance.now() - start.t);
      start = null;
      if (d) { e.preventDefault(); host.step(d, 'swipe'); }
    });
    strip.addEventListener('pointercancel', () => { start = null; });
  }

  get shown() { return !this.strip.hidden; }

  /** Build the strip (and the overview) again: cameras, active one, view or follow changed. */
  render() {
    const cams = this.host.cameras(), act = this.host.active();
    this.strip.hidden = cams.length === 0;
    if (!cams.length) { this.overview.hidden = true; this.thumbs.clear(); this.big.clear(); return; }
    const view = this.host.view(), follow = this.host.follow(), problem = follow !== 'off' ? this.host.followProblem() : '';
    const thumbs = cams.map((c, i) => {
      const old = this.thumbs.get(c.id);
      const canvas = old?.canvas ?? h('canvas', { width: THUMB_W, height: THUMB_H, class: 'cam-pic' });
      this.thumbs.set(c.id, { canvas, at: old?.at ?? 0 });
      const tally = this.host.tally(c);
      return h('button', {
        type: 'button', class: `cam-thumb${c === act ? ' on' : ''}`, 'data-cam': c.id, 'aria-pressed': c === act ? 'true' : 'false',
        title: t('strip.thumbTitle', { n: i + 1, name: c.name }), onclick: () => this.host.select(c, 'click'),
      }, canvas, h('span', { class: 'cam-num' }, String(i + 1)), h('span', { class: 'cam-name' }, c.name),
      tally && tally !== 'off' ? h('span', { class: 'cam-tally', 'data-tally': tally, title: t(`strip.tally.${tally}`) }) : null);
    });
    for (const id of [...this.thumbs.keys()]) if (!cams.some((c) => c.id === id)) this.thumbs.delete(id);
    this.strip.replaceChildren(
      h('div', { class: 'cam-ctl', role: 'toolbar', 'aria-label': t('strip.label') },
        iconButton('‹', t('strip.prev'), () => this.host.step(-1, 'key')),
        iconButton('›', t('strip.next'), () => this.host.step(1, 'key')),
        segmented(view, CAM_VIEWS.map((v) => [v, t(`strip.view.${v}`), t(`strip.view.${v}Title`)] as const), (v) => this.host.setView(v as CamView), t('strip.view')),
        select(follow, [['off', t('strip.follow.off')], ['program', t('strip.follow.program')], ['preview', t('strip.follow.preview')]], (v) => this.host.setFollow(v as FollowBus), t('strip.followTitle'), { 'data-cam-follow': '' }),
        problem ? h('span', { class: 'hint cam-problem', role: 'status' }, problem) : null),
      h('div', { class: 'cam-thumbs' }, ...thumbs));
    this.strip.querySelector('.cam-thumb.on')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    this.renderOverview(cams, act, view);
  }

  private renderOverview(cams: CameraSource[], act: CameraSource | null, view: CamView) {
    this.overview.hidden = view !== 'overview';
    if (view !== 'overview') { this.big.clear(); return; }
    const ref = this.host.reference();
    const cards = cams.map((c, i) => {
      const old = this.big.get(c.id);
      const canvas = old?.canvas ?? h('canvas', { width: BIG_W, height: BIG_H, class: 'cam-pic' });
      const light = h('span', { class: 'cam-light', 'data-light': this.lights.get(c.id) ?? 'none' });
      const text = h('span', { class: 'cam-delta' }, c === ref ? t('strip.isRef') : old?.text.textContent ?? '');
      this.big.set(c.id, { canvas, light, text, at: old?.at ?? 0 });
      return h('button', { type: 'button', class: `cam-card${c === act ? ' on' : ''}${c === ref ? ' ref' : ''}`, 'data-cam': c.id, onclick: () => { this.host.select(c, 'click'); this.host.setView('single'); } },
        canvas, h('span', { class: 'cam-cap' }, light, h('span', { class: 'cam-num' }, String(i + 1)), h('span', { class: 'cam-name' }, c.name), text));
    });
    for (const id of [...this.big.keys()]) if (!cams.some((c) => c.id === id)) this.big.delete(id);
    this.overview.replaceChildren(
      h('div', { class: 'cam-ov-head' }, h('span', {}, ref ? t('strip.ovRef', { name: ref.name }) : t('strip.ovNoRef')),
        button(t('strip.ovClose'), () => this.host.setView('single'))),
      h('div', { class: 'cam-ov-grid' }, ...cards));
  }

  /** Once per animation frame: one thumbnail, and in the overview one light, in turn. */
  tick(now: number) {
    if (!this.shown) return;
    if (now - this.lastPaint >= 40) {
      const cams = this.host.cameras();
      for (let k = 0; k < cams.length; k++) {
        const c = cams[(this.next + k) % cams.length], th = this.thumbs.get(c.id);
        if (!th || now - th.at < THUMB_MIN_MS) continue;
        paintCamera(th.canvas, c); th.at = now; this.lastPaint = now;
        this.next = (this.next + k + 1) % cams.length;
        break;
      }
    }
    if (!this.big.size || now - this.lastMeasure < 250) return;
    this.lastMeasure = now;
    const cams = this.host.cameras().filter((c) => this.big.has(c.id));
    if (!cams.length) return;
    const c = cams[this.nextBig++ % cams.length], card = this.big.get(c.id)!, ref = this.host.reference();
    paintCamera(card.canvas, c);
    if (!ref || c === ref) { card.light.dataset.light = 'none'; this.lights.delete(c.id); return; }
    const m = measureAgainst(c, ref);
    this.lights.set(c.id, m.ampel);
    card.light.dataset.light = m.ampel;
    card.light.title = t(`strip.light.${m.ampel}`);
    card.text.textContent = m.level === null ? '–' : `ΔY ${m.level < 0 ? '−' : '+'}${Math.abs(m.level * 100).toFixed(1)} % · ${m.metric} ${m.de?.toFixed(1) ?? '–'}`;
  }
}
