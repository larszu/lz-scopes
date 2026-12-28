// LZ Scopes on the laptop of the shading simulator (src/simulator/laptop): the whole app in a frame, fed by
// the page around it instead of the bridge. boot.ts calls `prepare` before the app starts; main.ts calls
// `attach` when it runs. Pictures come as 8 bit R, G, B, A, row by row from the top (docs/frame-protocol.md)
// and go through Source.pushFrame like those of a host without a WebSocket: every scope measures exact codes.
//
// The laptop has its own memory: nothing the player sets there changes LZ Scopes outside of the game, and
// saved inputs of the real app (cameras, DaVinci Resolve) are not opened a second time by the game.

import type { Source } from './sources';
import type { ScopeType } from './graticule';
import type { PanelState, contentRect } from './panel';
import type { SourceKind, SourceSettings } from './sources';
import { validateCommand, type Command } from '../server/control.mjs';
import { t } from './i18n';
import { button } from './ui/controls';
import { modal, type Modal } from './ui/modal';

export const LAPTOP_MEASURE_SCOPES = ['wf-luma', 'parade', 'vector', 'hist'] as const;
export type LaptopMeasureScope = typeof LAPTOP_MEASURE_SCOPES[number];

/** Keep the picture present, prefer the existing visible measuring panel. */
export function laptopMeasurementPanel(panels: readonly Pick<PanelState, 'scope'>[], visible: readonly number[]): number | undefined {
  const available = visible.filter((i) => Number.isInteger(i) && panels[i]);
  return available.find((i) => panels[i].scope !== 'picture') ?? available[1];
}

/** Training guidance, not a command: the player still selects the real scope and draws the real ROI. */
export interface LaptopGuide { scopeOnly?: boolean; id: number; scope: LaptopMeasureScope; cam: string; roi: readonly [number, number, number, number] | null }
export function roiMatches(actual: readonly number[] | null, wanted: readonly number[], w: number, h: number): boolean {
  if (!actual || actual.length !== 4 || !(w > 0 && h > 0)) return false;
  const a = actual.map((v, i) => v / (i % 2 ? h : w));
  const area = (r: readonly number[]) => Math.max(0, r[2]-r[0]) * Math.max(0, r[3]-r[1]);
  const both = area([Math.max(a[0], wanted[0]), Math.max(a[1], wanted[1]), Math.min(a[2], wanted[2]), Math.min(a[3], wanted[3])]);
  return both > 0 && both / area(wanted) >= .7 && both / area(a) >= .7;
}
/** From the game to the app. `frame` carries the picture as a transferred ArrayBuffer. */
export type SimToApp =
  | { lz: 'frame'; w: number; h: number; name: string; buf: ArrayBuffer }
  | { lz: 'view'; scopes: ScopeType[]; falseColor: boolean; roi: readonly [number, number, number, number] | null }
  | { lz: 'command'; command: unknown }
  | { lz: 'measure'; scope: LaptopMeasureScope }
  | { lz: 'practice'; allowed: boolean }
  | { lz: 'guide'; guide: LaptopGuide | null };
/** From the app to the game: running, picture taken over, the player wants to get up (Escape). */
export type AppToSim = { lz: 'ready' } | { lz: 'taken' } | { lz: 'leave' } | { lz: 'touched' } | { lz: 'mini'; open: boolean };

const PARAM = 'simfeed';
/** Set by the single-file build, whose frame has no address. */
type Marked = Window & { __lzSimFeed?: boolean };
export const inSimulator = (w: Window = window): boolean => w.parent !== w && (!!(w as Marked).__lzSimFeed || new URLSearchParams(w.location.search).has(PARAM));
/** The laptop has a name of its own on the bridge: commands from Companion or a lighting desk are for the main window. */
export const SIM_QUERY = `?${PARAM}=1&window=simulator`;

/** What the laptop may read from the real app: language, licence and its preview switch, saved layouts. */
const SHARED = new Set(['lz-scopes.lang', 'lzs.lizenz', 'lzs.lizenzpflicht', 'lz-scopes.layouts']);
/** Storage in memory. Reads of a shared key fall through to the real one until the laptop has written its own. */
export function laptopStorage(real: Pick<Storage, 'getItem'> | null, first: Record<string, string> = {}): Storage {
  const own = new Map<string, string | null>(Object.entries(first));
  const get = (k: string) => { if (own.has(k)) return own.get(k)!; try { return SHARED.has(k) ? real?.getItem(k) ?? null : null; } catch { return null; } };
  const names = () => [...own].filter(([, v]) => v !== null).map(([k]) => k);
  return {
    getItem: (k) => get(String(k)), setItem: (k, v) => { own.set(String(k), String(v)); }, removeItem: (k) => { own.set(String(k), null); },
    clear: () => { for (const k of SHARED) own.set(k, null); for (const k of names()) own.set(k, null); }, key: (i) => names()[i] ?? null, get length() { return names().length; },
  };
}

/** A socket that fails at once, the way one without a listener does. */
class NoSocket extends EventTarget {
  readonly readyState = 3; readonly bufferedAmount = 0; readonly protocol = ''; readonly extensions = ''; binaryType = 'blob';
  onopen: ((e: Event) => void) | null = null; onmessage: ((e: Event) => void) | null = null; onerror: ((e: Event) => void) | null = null; onclose: ((e: Event) => void) | null = null;
  constructor(readonly url: string | URL) {
    super();
    setTimeout(() => { for (const type of ['error', 'close'] as const) { const e = Object.assign(new Event(type), type === 'close' ? { code: 1006, reason: '', wasClean: false } : {}); this[`on${type}`]?.(e); this.dispatchEvent(e); } });
  }
  send() { /* closed */ }
  close() { /* closed */ }
}
/**
 * In the single file the laptop has no address of its own, so there is no bridge either. An address built from the
 * empty host would name a computer called "api" in the network of the player: nothing is asked there.
 */
export function stayHome(w: Pick<Window & typeof globalThis, 'fetch' | 'WebSocket'>, pagesOrigin?: string) {
  const real = w.fetch.bind(w);
  w.fetch = (to, init) => {
    const url = typeof to === 'string' ? to : 'url' in to ? to.url : to.href;
    // The static site serves assets but has no hardware bridge (#413). Avoid
    // repeatedly polling /api on the owner's GitHub Pages root from the laptop.
    if (pagesOrigin) {
      const target = new URL(url, pagesOrigin);
      if (target.origin === pagesOrigin && target.pathname.startsWith('/api/')) return Promise.reject(new TypeError('no bridge on Pages'));
    } else if (/^(https?:|\/)/i.test(url)) return Promise.reject(new TypeError('no bridge in the single file'));
    return real(to, init);
  };
  w.WebSocket = Object.assign(NoSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 }) as unknown as typeof WebSocket;
}

/** Before the app starts: its own memory, a tidy first view (picture, waveform, parade, vectorscope) and no saved inputs. */
export function prepare() {
  if (!window.location.host) stayHome(window);
  else if (window.location.hostname === 'larszu.github.io') stayHome(window, window.location.origin);
  let real: Storage | null = null;
  try { real = window.localStorage; } catch { /* blocked */ }
  const panels = (['picture', 'wf-luma', 'parade', 'vector'] as const).map((scope) => ({ scope, ...(scope === 'vector' ? { colorize: true } : {}) }));
  const store = laptopStorage(real, { 'lz-scopes.v1': JSON.stringify({ layout: 'l4', panels, sidebar: false, sources: [] }) });
  Object.defineProperty(window, 'localStorage', { configurable: true, get: () => store });
}

export interface AppHooks {
  state: { panels: PanelState[] };
  visiblePanels(): number[];
  // boot.ts imports this file on every page, before the app and its renderer.
  // Keep the panel implementation behind the main application's lazy import.
  contentRect: typeof contentRect;
  measureControls: HTMLElement;
  addSource(kind: SourceKind, name?: string, url?: string, settings?: Partial<SourceSettings>): Source;
  setLayout(key: string): void;
  execute(c: Command): unknown;
  refresh(): void;
}

/** The running app takes pictures and orders from the page around it, and only from there. */
export function attach(app: AppHooks) {
  const host = window.parent, tell = (m: AppToSim) => host.postMessage(m, '*');
  const src = app.addSource('stream', 'Router', '', { colorspace: '709', transfer: 'sdr' });
  for (const p of app.state.panels) p.sourceId = src.id;
  let size = '', name = '';
  // Use one operation for the real on-screen buttons and the controller. Native select popup
  // hit testing can differ on a transformed iframe; these always work inside the laptop display.
  const measure = (scope: LaptopMeasureScope) => {
    let i = laptopMeasurementPanel(app.state.panels, app.visiblePanels());
    if (i === undefined) { app.setLayout('l2'); i = laptopMeasurementPanel(app.state.panels, app.visiblePanels()); }
    if (i !== undefined) app.execute({ cmd: 'panel.scope', panel: i + 1, scope } as Command);
  };
  const labels = { 'wf-luma': t('shlap.wfm'), parade: t('shlap.parade'), vector: t('shlap.vector'), hist: t('shlap.hist') };
  const measureButtons = new Map(LAPTOP_MEASURE_SCOPES.map(scope => [scope, button(labels[scope], () => {measure(scope); updateGuide();}, { small: true, attrs: { 'data-measure': scope } })]));
  const guideText = document.createElement('span'); guideText.className = 'sim-guide-text'; guideText.setAttribute('role','status'); guideText.hidden = true;
  const skip = button(t('shlap.guideSkip'), () => { skipped = guide?.id; updateGuide(); }, { small: true, attrs: { 'data-guide-skip':'' } }); skip.hidden=true;
  app.measureControls.replaceChildren(...measureButtons.values(), guideText, skip);
  let guide: LaptopGuide | null = null, skipped: number | undefined;
  const outline = document.createElement('div'); outline.className='sim-roi-target'; outline.setAttribute('aria-hidden','true');
  const normalized = (s:string) => s.replace(/\s/g,'').toUpperCase();
  function updateGuide() {
    const active = guide && skipped !== guide.id ? guide : null;
    const needScope=active && normalized(src.name)===normalized(active.cam) && app.state.panels[laptopMeasurementPanel(app.state.panels, app.visiblePanels()) ?? -1]?.scope !== active.scope;
    for (const [id,b] of measureButtons) b.classList.toggle('sim-guide-active',!!needScope && id===active?.scope);
    guideText.hidden = skip.hidden = !active; if (!active) { outline.remove(); return; }
    let label:string, needsOutline=false;
    if (normalized(src.name) !== normalized(active.cam)) label=t('shlap.guideSource',{cam:active.cam});
    else if (needScope) {
      label=t('shlap.guideScope',{scope:labels[active.scope]});
    } else if (active.scopeOnly) label=t('shlap.guideScopeDone');
    else if (!active.roi) label=t('shlap.guideWait');
    else if (roiMatches(src.roi,active.roi,src.width,src.height)) label=t('shlap.guideDone');
    else {
      label=t('shlap.guideRoi');
      const idx=app.visiblePanels().find(i=>app.state.panels[i]?.scope==='picture');
      const body=idx===undefined?null:document.querySelector<HTMLElement>(`.panel[data-panel="${idx}"] .body`);
      if(body && idx!==undefined && src.width && src.height) {
        const box=app.contentRect(app.state.panels[idx],body.clientWidth,body.clientHeight,src.width/src.height), r=active.roi;
        needsOutline=true;Object.assign(outline.style,{left:`${box.x+r[0]*box.w}px`,top:`${box.y+r[1]*box.h}px`,width:`${(r[2]-r[0])*box.w}px`,height:`${(r[3]-r[1])*box.h}px`});if(outline.parentElement!==body)body.append(outline);
      }
    }
    if(!needsOutline)outline.remove();
    if(guideText.textContent!==label) guideText.textContent=label;
  }
  // Only here, inside the laptop, the normal simulator command is an Easter
  // egg. Capture menu and direct buttons before they can spawn a new window.
  let allowed = false, mini: Modal | null = null;
  function closeMini() {
    if (!mini) return;
    const current = mini;
    mini = null;
    current.close();
    tell({ lz: 'mini', open: false });
  }
  window.addEventListener('click', e => {
    if (!(e.target instanceof Element) || !e.target.closest('#simulator-btn, #simulator-side, [data-cmd="simulator"]')) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (mini) return;
    document.querySelectorAll<HTMLElement>('#menubar [popover]:popover-open').forEach(p => p.hidePopover());
    const back = button(t('shlap.miniBack'), () => closeMini(), { variant: 'primary', attrs: { 'data-mini-back': '' } });
    const dialog = modal({
      id: 'sim-mini', title: t('shlap.miniTitle'), size: allowed ? 'lg' : 'md',
      body: [allowed ? t('shlap.loading') : t('shlap.miniFree')], actions: [back],
      onClose: () => { if (mini === dialog) closeMini(); }, removeOnClose: true,
    });
    mini = dialog;
    dialog.open();
    if (!allowed) return;
    tell({ lz: 'mini', open: true });
    void import('./simMini').then(({ mountMini }) => {
      if (mini === dialog && dialog.dlg.open && allowed) mountMini(dialog);
    }).catch(() => { if (mini === dialog) dialog.setBody(t('shlap.miniUnavailable')); });
  }, true);
  window.addEventListener('blur', closeMini);
  window.addEventListener('pagehide', closeMini);
  window.addEventListener('message', (e: MessageEvent<SimToApp>) => {
    if (e.source !== host || !e.data || typeof e.data !== 'object') return;
    const m = e.data;
    if (m.lz === 'practice') {
      allowed = m.allowed === true && host === window.top;
      if (!allowed) closeMini();
    } else if (m.lz === 'frame') {
      if (!(m.buf instanceof ArrayBuffer) || m.buf.byteLength !== m.w * m.h * 4) return;
      if (size !== `${m.w}×${m.h}`) { size = `${m.w}×${m.h}`; src.pushInfo({ width: m.w, height: m.h, sourceWidth: m.w, sourceHeight: m.h, depth: 8, fps: 25, codec: 'SDI', matrix: 'bt709', primaries: 'bt709', transfer: 'bt709' }); }
      if (name !== m.name) { name = src.name = m.name; app.refresh(); }
      src.pushFrame(m.buf);
      if (guide) updateGuide();
      tell({ lz: 'taken' });
    } else if (m.lz === 'view') {
      const list: ScopeType[] = ['picture', ...m.scopes.filter((s) => s !== 'picture')].slice(0, 4) as ScopeType[];
      list.forEach((scope, i) => app.execute({ cmd: 'panel.scope', panel: i + 1, scope } as Command));
      app.state.panels[0].picture = m.falseColor ? 'false' : 'normal';
      src.roi = m.roi && src.width ? [m.roi[0] * src.width, m.roi[1] * src.height, m.roi[2] * src.width, m.roi[3] * src.height].map(Math.round) as [number, number, number, number] : null;
      app.setLayout(list.length < 3 ? 'l2' : 'l4');
      app.refresh();
    } else if(m.lz==='guide') { guide=m.guide; updateGuide(); } else if (m.lz === 'measure' && LAPTOP_MEASURE_SCOPES.includes(m.scope)) {
      measure(m.scope); updateGuide();
    } else if (m.lz === 'command') { const c = validateCommand(m.command); if (c.ok) try { app.execute(c.command); } catch (err) { console.warn('simulator command', err); } }
  });
  // Escape closes what is open in the app first; with nothing open the player gets up
  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    if (mini || e.repeat) { e.preventDefault(); e.stopImmediatePropagation(); closeMini(); }
    else if (!document.querySelector('dialog[open], [popover]:popover-open')) tell({ lz: 'leave' });
  }, true);
  window.addEventListener('pointerdown', () => { if (!mini) tell({ lz: 'touched' }); }, true);
  tell({ lz: 'ready' });
  return src;
}
