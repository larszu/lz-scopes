// Touch Shading (#54): gestures on parade, waveform and vectorscope move the paint of a camera
// (through lz-camera-bridge) or of the simulator. Off by default; only while "Shading aktiv" is
// on, with a target chosen, do pointer drags on these scopes send anything. A stop button puts
// back every value the session changed.

import { movable } from '../ui/movable';
import { channelLayout, isWaveform, plotRect, waveLevel, type ScopeType } from '../graticule';
import { contentRect, waveRangeOf, type PanelState } from '../panel';
import type { Source } from '../sources';
import { AiShading } from './mcp';
import { AutoLink } from './link';
import { COMPANION, DEFAULT_CHOICE, LOCAL, MANUAL, choiceFromUrl, fetchFound, keyOf, nmosAvailable, urlFor, type Choice, type FoundBridge } from './connect';
import {
  FIELDS, LIMITS, NEUTRAL_PAINT, busCommands, slopeScale, clampValue, fieldAvailable, formatValue, slope, vectorGesture, vectorMode, waveTarget,
  type Channel, type Paint, type PaintField,
} from './model';
import { ShadingSim, SIM_URL } from './sim';
import { t } from '../i18n';
import { T } from './text';
import { cameraDataRows } from './guide';
import { cameraDataLabels, setLiveCamera, setLiveTrigger } from './live';
import { LUMA } from '../color';
import { traceLevels } from '../ghost';
import { LOOP_DEFAULTS, converged, loopErrors, loopStep, worstError } from '../match/loop';
import { button, checkbox, disclosure, h, hint, iconButton, link, restoreFocus, select, textInput } from '../ui';
import { gesperrtFunktion, gesperrtText } from '../lizenz';

const BRIDGE_DOWNLOAD = 'https://github.com/larszu/lz-camera-bridge/releases';

/** Built-in camera bridge of the desktop app (electron/cameraBridge.cjs); undefined in the browser. */
interface DesktopBridge { status(): Promise<BuiltInStatus>; start(): Promise<BuiltInStatus> }
export interface BuiltInStatus { state: 'off' | 'running' | 'external' | 'missing' | 'busy' | 'failed'; port: number; version: string; message?: string }
const desktopBridge = (): DesktopBridge | undefined => (window as unknown as { lzsDesktop?: { cameraBridge?: DesktopBridge } }).lzsDesktop?.cameraBridge;

const STORE = 'lz-scopes.shading';
type Target = 'sim' | number;

interface Gesture {
  panel: number;
  scope: ScopeType;
  fields: PaintField[];
  channel: Channel | 'y';
  /** waveform: section of the parade (0-based) and the level grabbed / the level now */
  section?: number; sections?: number;
  grab?: number; level?: number;
  /** vectorscope: centre-relative pointer positions */
  from?: [number, number]; last?: [number, number]; mode?: 'hue' | 'saturation' | null;
  startSat?: number;
  /** fractional bus units not yet sent */
  acc: number;
  before: Paint;
}

export interface ShadingHost {
  sources?(): Source[];
  /** create (or find) the simulator source and show it in the panels */
  simSource(): Source;
  panelSource(p: PanelState): Source | null;
  hud(msg: string): void;
  redraw(): void;
  /** closed loop (#150): picture of the target camera and of the reference camera */
  loopPair?(): { cam: Source; ref: Source } | null;
  /** paint change into the companion file of every running recording (record.ts eventAll) */
  recordEvent?(kind: string, data: unknown): void;
  /** http base of the LZ Scopes server (bridges found in the network: /api/camera-bridges) */
  scopesHttp?(): string;
}

const SUPPORTED: ScopeType[] = ['parade', 'yrgb', 'wf-luma', 'wf-color', 'vector'];

export class ShadingControl {
  active = false;
  target: Target | null = null;
  /** values at the start of the session (the stop button returns to these) */
  start: Paint = {};
  cur: Paint = {};
  touched = new Set<PaintField>();
  undoStack: Paint[] = [];
  gesture: Gesture | null = null;
  message = '';
  /** which bridge and which way (#224); the address follows from it */
  choice: Choice = { ...DEFAULT_CHOICE };
  /** bridges the scopes server found via DNS-SD */
  found: FoundBridge[] = [];
  /** NMOS port the bridge on this machine reported (bridgeInfo), kept across sessions */
  localNmos: number | null = null;
  private foundTimer: ReturnType<typeof setInterval> | null = null;
  get bridgeUrl(): string {
    return urlFor(this.choice, this.found, { port: this.builtIn?.port ?? 9700, nmosPort: this.localNmos });
  }
  /** where the bar sits; it covers part of the scopes, so it can move out of the way */
  atTop = false;
  open = false;
  readonly link: AutoLink;
  private ai: AiShading;
  private sim: ShadingSim | null = null;
  private dirty = new Set<PaintField>();
  get pendingPaint() { return this.dirty.size > 0; }
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private bar: HTMLElement;
  private resetPlacement: () => void;
  private version = 0;
  /** closed loop running (#150); set false to stop it after the current step */
  looping = false;
  /** source of the last flush: a gesture, the loop, undo or the stop button (companion file) */
  private why: 'gesture' | 'loop' | 'undo' | 'stop' = 'gesture';

  constructor(private host: ShadingHost, mount: HTMLElement) {
    try {
      const s = JSON.parse(localStorage.getItem(STORE) ?? '{}');
      this.choice = s.choice && typeof s.choice.bridge === 'string' ? { ...DEFAULT_CHOICE, ...s.choice } : choiceFromUrl(typeof s.bridgeUrl === 'string' ? s.bridgeUrl : undefined);
      if (typeof s.localNmos === 'number') this.localNmos = s.localNmos;
      this.atTop = s.atTop === true;
    } catch { /* defaults */ }
    this.ai = new AiShading(this, host.sources ?? (() => []));
    window.setInterval(() => this.ai.refresh(), 1000);
    this.link = new AutoLink(() => this.bridgeUrl, () => { this.noteBridgeInfo(); this.syncFromBridge(); this.render(); }, () => this.scopesHttp());
    setLiveCamera(() => {
      if (typeof this.target !== 'number') return null;
      const c = this.link.cameras.find((x) => x.cameraNumber === this.target);
      return { n: this.target, label: c?.label ?? T.camN(this.target), connected: !!c?.connected, data: this.link.data.get(this.target) };
    });
    // auto setup step of the shading assistant (#211): ABB/AWB at the target, over bridge or Companion
    setLiveTrigger((cmd) => {
      if (typeof this.target !== 'number') return false;
      const ok = this.link.send(this.target, cmd, {});
      this.host.recordEvent?.('paint', { target: this.target, by: 'autoSetup', values: {}, cmd });
      return ok;
    });
    this.bar = h('div', { class: 'shading-bar hidden', role: 'region', 'aria-label': 'Touch Shading' });
    mount.append(this.bar);
    this.resetPlacement = movable(this.bar, '.sh-heading', 'shading');
    // Esc in the bar closes it like ✕ (while a finger is down Esc stays the emergency stop below)
    this.bar.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || (this.active && this.touched.size)) return;
      e.preventDefault(); e.stopPropagation();
      if (this.active) this.deactivate();
      this.toggleBar(false);
    });
    window.addEventListener('keydown', (e) => { if (this.active && e.key === 'Escape' && this.touched.size) { e.preventDefault(); this.emergencyStop(); } });
    this.render();
  }

  /** changes whenever the overlay must be redrawn */
  sig() { return this.active ? `sh${this.version}` : ''; }

  /** While active, pointer gestures on these scopes go to the camera (zoom/pan only by wheel/trackpad, #89). */
  owns(scope: ScopeType) { return this.active && SUPPORTED.includes(scope); }

  private opener: Element | null = null;

  /** status of the built-in camera bridge (desktop app), null in the browser */
  builtIn: BuiltInStatus | null = null;

  private scopesHttp() { return this.host.scopesHttp?.() ?? location.origin; }

  /** Desktop app: start the built-in camera bridge (once), then connect to it. */
  async ensureBridge() {
    const d = desktopBridge();
    // the Companion route needs no bridge: the modules run in the LZ Scopes server
    if (d && this.choice.bridge !== COMPANION) {
      this.builtIn ??= { state: 'off', port: 9700, version: '' };
      this.render();
      try { this.builtIn = await d.start(); } catch (e) { this.builtIn = { state: 'failed', port: 9700, version: '', message: (e as Error).message }; }
    }
    this.link.connect();
    this.render();
  }

  /** Scopes → Cameras …, and the button in the bar */
  async openCameras(add = false) {
    await this.ensureBridge();
    const cm = this.link.companion;
    // Free/Pro: cameras through Companion are Pro (companion), through the LZ Camera Bridge too (camera-bridge)
    const pf = cm ? 'companion' : 'camera-bridge';
    if (gesperrtFunktion(pf)) { this.host.hud(gesperrtText(pf)); return; }
    if (cm) {
      const { openCompanionDialog } = await import('./companionDialog');
      openCompanionDialog(cm, this.scopesHttp(), (n) => { if (!this.open) this.toggleBar(true); void this.setTarget(n); });
      return;
    }
    const { openCameraDialog } = await import('./cameras');
    openCameraDialog(this.link, (n) => { if (!this.open) this.toggleBar(true); void this.setTarget(n); }, add);
  }

  private builtInText() {
    const s = this.builtIn;
    if (!s) return '';
    const p = { port: s.port, version: s.version, message: s.message ?? '' };
    return T.bridgeState(s.state, p);
  }

  toggleBar(force?: boolean) {
    const was = this.open;
    this.open = force ?? !this.open;
    if (!this.open) { if (this.active) this.deactivate(); this.ai.reset(); }
    this.watchFound(this.open);
    if (this.open && (this.choice.bridge === LOCAL || this.link.status === 'off')) void this.ensureBridge();
    this.render();
    // focus into the bar when it opens, back to where it came from when it closes
    if (this.open && !was) { this.opener = document.activeElement; this.bar.querySelector<HTMLElement>('input, select, button')?.focus(); }
    if (!this.open && was && this.bar.contains(document.activeElement)) { (document.activeElement as HTMLElement).blur(); restoreFocus(this.opener); }
  }

  private persist() { try { localStorage.setItem(STORE, JSON.stringify({ choice: this.choice, localNmos: this.localNmos, atTop: this.atTop })); } catch { /* private window */ } }

  /** The local bridge says which NMOS port it has – remembered, so NMOS is selectable next time. */
  private noteBridgeInfo() {
    const n = this.link.info?.nmosPort ?? null;
    if (this.choice.bridge === LOCAL && this.link.kind === 'bridge' && this.link.status === 'open' && n !== this.localNmos && this.link.info) {
      this.localNmos = n;
      this.persist();
    }
  }

  /** Look for bridges in the network while the bar is open. */
  private watchFound(on: boolean) {
    if (!on) { if (this.foundTimer) clearInterval(this.foundTimer); this.foundTimer = null; return; }
    if (this.foundTimer) return;
    const base = this.host.scopesHttp?.() ?? location.origin;
    const poll = async () => {
      const list = await fetchFound(base);
      if (JSON.stringify(list) !== JSON.stringify(this.found)) { this.found = list; this.render(); }
    };
    void poll();
    this.foundTimer = setInterval(() => { void poll(); }, 4000);
  }

  private reconnect() {
    this.ai.reset();
    this.persist();
    this.link.disconnect();
    if (this.bridgeUrl) this.link.connect();
    this.render();
  }

  /** open state of the "Bridge" section survives re-rendering (every status change redraws the bar) */
  private moreOpen = false;
  private moreSection(connect: HTMLElement): HTMLElement {
    const d = disclosure(t('shading.connectionOptions'), [connect, hint(T.help(LIMITS.step, LIMITS.span))], { cls: 'shading-more', open: this.moreOpen });
    d.addEventListener('toggle', () => { this.moreOpen = (d as HTMLDetailsElement).open; });
    return d;
  }

  /** Bridge choice, control path, start and connect – no address to type (#224). */
  private connectControls(): HTMLElement {
    const desk = desktopBridge();
    const bridges: [string, string][] = [
      [LOCAL, this.builtIn ? `${T.bridgeLocal} · ${this.builtInText()}` : T.bridgeLocal],
      ...this.found.map((b) => [keyOf(b), `${b.name}${b.version ? ` · v${b.version}` : ''}`] as [string, string]),
      [MANUAL, T.bridgeManual],
      [COMPANION, T.bridgeCompanion],
    ];
    const cm = this.choice.bridge === COMPANION;
    if (this.choice.bridge !== LOCAL && this.choice.bridge !== MANUAL && !cm && !this.found.some((b) => keyOf(b) === this.choice.bridge)) {
      bridges.splice(1, 0, [this.choice.bridge, this.choice.bridge]);
    }
    const canNmos = nmosAvailable(this.choice, this.found, this.localNmos);
    const bridgeSel = select(this.choice.bridge, bridges, (v) => {
      this.choice = { ...this.choice, bridge: v };
      if (!nmosAvailable(this.choice, this.found, this.localNmos)) this.choice.route = 'bridge';
      this.reconnect();
    }, T.bridgeChoiceTitle, { 'data-shading-bridge': '' });
    const routeSel = select(this.choice.route, [['bridge', T.routeBridge], ['nmos', canNmos ? T.routeNmos : T.routeNmosMissing]], (v) => {
      if (v === 'nmos' && !canNmos) { this.message = T.nmosUnavailable; this.render(); return; }
      this.choice = { ...this.choice, route: v === 'nmos' ? 'nmos' : 'bridge' };
      this.reconnect();
    }, T.routeTitle, { 'data-shading-route': '' });
    const running = this.builtIn?.state === 'running' || this.builtIn?.state === 'external';
    const start = desk && this.choice.bridge === LOCAL && !running
      ? button(T.startBridge, () => { void this.ensureBridge(); }, { attrs: { class: 'btn', 'data-shading-start': '' } })
      : null;
    const open = this.link.status === 'open' || this.link.status === 'connecting';
    const conn = button(open ? T.disconnect : T.connect, () => {
      if (open) { this.link.disconnect(); this.render(); } else if (this.choice.bridge === LOCAL && desk) void this.ensureBridge(); else this.reconnect();
    }, { attrs: { class: 'btn', 'data-shading-connect': '' }, disabled: !this.bridgeUrl });
    const manual = this.choice.bridge === MANUAL
      ? textInput(this.choice.manualUrl, (v) => { this.choice = { ...this.choice, manualUrl: v.trim() }; this.reconnect(); }, { title: T.urlTitle, attrs: { class: 'shading-url' } })
      : null;
    const cams = this.link.cameras;
    const linkTxt = this.link.status === 'open' ? (cams.length ? T.linkOpen(cams.length) : T.setupNoCameras) : this.link.status === 'connecting' ? T.linkConnecting : T.linkClosed;
    return h('div', { class: 'shading-connect', 'data-shading-connect-row': '' },
      h('label', {}, T.bridgeLabel, ' ', bridgeSel), cm ? null : routeSel, start, conn, manual,
      cm ? button(T.companionModules, () => { void this.openCameras(); }, { small: true, attrs: { 'data-shading-companion': '' } }) : null,
      h('span', { class: `shading-link ${this.link.status}`, role: 'status' }, linkTxt),
      !this.found.length && this.choice.bridge !== MANUAL && !cm ? h('span', { class: 'hint' }, T.searching) : null);
  }

  private mode(): string | 'sim' {
    if (this.target === 'sim') return 'sim';
    return this.link.cameras.find((c) => c.cameraNumber === this.target)?.mode ?? '';
  }

  // ------------------------------------------------------------ session

  async setTarget(t: Target | null) {
    if (this.active) this.deactivate();
    this.ai.reset();
    this.target = t;
    this.message = '';
    if (t === 'sim') {
      const src = this.host.simSource();
      if (this.sim?.source !== src) this.sim = new ShadingSim(src);
      if (!this.sim.paint.saturation) await this.sim.start(NEUTRAL_PAINT);
    }
    this.render();
  }

  activate() {
    if (this.target === null) { this.message = T.chooseTargetFirst; this.render(); return; }
    const known = this.targetPaint();
    this.start = { ...known };
    this.cur = { ...known };
    this.touched.clear();
    this.undoStack = [];
    this.active = true;
    this.message = this.target === 'sim' ? T.simNote : '';
    this.bump();
  }

  deactivate() {
    this.ai.reset();
    this.looping = false;
    this.flush();
    this.active = false;
    this.gesture = null;
    this.bump();
  }

  /** Not-Aus: every value of this session back to where it started, then off. */
  emergencyStop() {
    if (this.touched.size) {
      for (const f of this.touched) this.cur[f] = this.start[f];
      this.dirty = new Set(this.touched);
      this.why = 'stop';
      this.flush();
      this.host.hud(T.restored(this.touched.size));
    }
    this.touched.clear();
    this.undoStack = [];
    this.deactivate();
  }

  undo() {
    const prev = this.undoStack.pop();
    if (!prev) return;
    for (const f of Object.keys(prev) as PaintField[]) { this.cur[f] = prev[f]; this.dirty.add(f); }
    this.why = 'undo';
    this.flush();
    this.bump();
  }

  /** The bridge accepted the outgoing message. Share session limits, undo and stop with gestures. */
  acceptAiStep(field: PaintField, value: number) {
    this.cur[field] = value;
    this.touched.add(field);
    if (this.target === 'sim') this.sim?.set(this.cur);
    this.host.recordEvent?.('paint', { target: this.target, by: 'mcp', values: { [field]: value } });
    this.bump();
  }

  private targetPaint(): Paint {
    if (this.target === 'sim') return { ...NEUTRAL_PAINT, ...(this.sim?.paint ?? {}) };
    if (typeof this.target === 'number') return { ...(this.link.states.get(this.target)?.paint ?? {}) };
    return {};
  }

  /** state broadcast of the bridge: values nobody in this session is moving follow the camera */
  private syncFromBridge() {
    if (!this.active || typeof this.target !== 'number') return;
    const st = this.link.states.get(this.target)?.paint ?? {};
    for (const f of Object.keys(st) as PaintField[]) {
      if (this.start[f] === undefined) this.start[f] = st[f];
      if (!this.dirty.has(f) && !(this.gesture?.fields.includes(f))) this.cur[f] = st[f];
    }
  }

  private bump() { this.version++; document.body.classList.toggle('shading-on', this.active); this.render(); this.host.redraw(); }

  /** Move fields by `by` bus units (each within its rails); returns whether anything changed. */
  private move(fields: PaintField[], by: number): boolean {
    let moved = false;
    for (const f of fields) {
      const v = this.cur[f];
      if (v === undefined) continue;
      const next = clampValue(f, this.start[f] ?? v, v + by);
      if (next !== v) { this.cur[f] = next; this.dirty.add(f); this.touched.add(f); moved = true; }
    }
    if (moved) this.scheduleFlush();
    return moved;
  }

  private setField(f: PaintField, value: number): boolean {
    const v = this.cur[f];
    if (v === undefined) return false;
    const lim = f === 'hue' ? LIMITS.hueStep : LIMITS.step;
    const next = clampValue(f, this.start[f] ?? v, Math.max(v - lim, Math.min(v + lim, value)));
    if (next === v) return false;
    this.cur[f] = next; this.dirty.add(f); this.touched.add(f);
    this.scheduleFlush();
    return true;
  }

  private scheduleFlush() {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => { this.flushTimer = null; this.flush(); }, 50); // ≤ 20 commands/s
  }

  private flush() {
    if (this.flushTimer) { clearTimeout(this.flushTimer); this.flushTimer = null; }
    if (!this.dirty.size) return;
    const changed = [...this.dirty];
    this.dirty.clear();
    if (this.target === 'sim') { this.sim?.set(this.cur); }
    else if (typeof this.target === 'number') {
      const { commands, error } = busCommands(changed, this.cur, this.mode());
      if (error) { this.message = error === 'hue' ? T.hueNotOnBus : T.tripleUnknown(error === 'black' ? 'Black' : 'White'); this.render(); return; }
      for (const c of commands) if (!this.link.send(this.target, c.cmd, c.params)) { this.message = T.notConnected; break; }
    }
    // every paint change goes into the companion file of running recordings (#146, #150)
    const values: Paint = {};
    for (const f of changed) values[f] = this.cur[f];
    this.host.recordEvent?.('paint', { target: this.target, by: this.why, values });
    this.why = 'gesture';
    this.version++;
    this.host.redraw();
    this.renderValues();
  }

  // ------------------------------------------------------------ closed loop (#150)

  /**
   * Measure the target camera against the reference camera, send one limited paint step, wait
   * for new pictures, repeat until every error is inside the tolerance (match/loop.ts). Each step
   * is one undo entry; the stop button puts everything back.
   */
  async matchToReference() {
    if (this.looping) { this.looping = false; return; }
    if (!this.active) this.activate();
    if (!this.active) return;
    const pair = this.host.loopPair?.();
    if (!pair) { this.message = T.loopNoPair; this.render(); return; }
    this.looping = true;
    this.render();
    const measure = (s: Source) => { const { kr, kb } = LUMA[s.colorspace]; return traceLevels(s.roiSamples(20000), kr, kb); };
    const fresh = async (s: Source, n: number) => {
      const seq = s.frameSeq, t0 = performance.now();
      while (this.looping && s.frameSeq < seq + n && performance.now() - t0 < 2000) await new Promise((r) => setTimeout(r, 30));
    };
    let step = 0, result = '';
    try {
      while (this.looping) {
        const cam = measure(pair.cam), ref = measure(pair.ref);
        if (!cam || !ref) { result = T.loopNoPicture; break; }
        const errs = loopErrors(cam, ref, { gamma: true });
        if (converged(errs)) { result = T.loopDone(step, worstError(errs) * 100); break; }
        if (step >= LOOP_DEFAULTS.maxSteps) { result = T.loopGaveUp(step, worstError(errs) * 100); break; }
        const next = loopStep(errs, this.cur, this.start, this.mode() === 'sim' ? '' : this.mode());
        const fields = Object.keys(next) as PaintField[];
        if (!fields.length) { result = T.loopStuck(worstError(errs) * 100); break; }
        const before: Paint = {};
        for (const f of fields) { before[f] = this.cur[f]; this.cur[f] = next[f]; this.dirty.add(f); this.touched.add(f); }
        this.undoStack.push(before);
        this.why = 'loop';
        this.flush();
        step++;
        this.message = T.loopStep(step, worstError(errs) * 100);
        this.render();
        // the change must reach the picture: a few new frames of the camera (latency of the path)
        await fresh(pair.cam, 3);
      }
    } finally {
      if (!result && !this.looping) result = T.loopStopped(step);
      this.looping = false;
      this.message = result;
      this.host.hud(`Shading: ${result}`);
      this.bump();
    }
  }

  // ------------------------------------------------------------ gestures

  /** Attach to a panel body. Capture phase: while shading is active, the gesture owns the drag. */
  attach(body: HTMLElement, idx: number, p: () => PanelState) {
    body.addEventListener('pointerdown', (e) => {
      if (!this.active || e.button !== 0 || !SUPPORTED.includes(p().scope) || (e.target as HTMLElement).closest?.('.zoomchip')) return;
      const g = this.begin(e, body, idx, p());
      if (!g) return;
      e.stopImmediatePropagation(); e.preventDefault();
      try { body.setPointerCapture(e.pointerId); } catch { /* synthetic events */ }
    }, { capture: true });
    body.addEventListener('pointermove', (e) => {
      if (!this.gesture || this.gesture.panel !== idx) return;
      e.stopImmediatePropagation();
      this.update(e, body, p());
    }, { capture: true });
    const end = (e: PointerEvent) => {
      if (!this.gesture || this.gesture.panel !== idx) return;
      e.stopImmediatePropagation();
      const g = this.gesture;
      this.gesture = null;
      if (g.fields.some((f) => this.cur[f] !== g.before[f])) this.undoStack.push(g.before);
      this.flush();
      this.bump();
    };
    body.addEventListener('pointerup', end, { capture: true });
    body.addEventListener('pointercancel', end, { capture: true });
  }

  private refuse(msg: string) { this.message = msg; this.host.hud(`Shading: ${msg}`); this.render(); return null; }

  private begin(e: PointerEvent, body: HTMLElement, idx: number, p: PanelState): Gesture | null {
    const b = body.getBoundingClientRect();
    const x = e.clientX - b.left, y = e.clientY - b.top;
    const r = plotRect(p.scope, b.width, b.height);
    if (x < r.x || x > r.x + r.w || y < r.y || y > r.y + r.h) return null;
    let g: Gesture;
    if (isWaveform(p.scope)) {
      const level = waveLevel(r, y, waveRangeOf(p));
      let channel: Channel | 'y' = 'y', section = 0, sections = 1;
      if (p.scope === 'parade' || p.scope === 'yrgb') {
        const lay = channelLayout(p.scope, p.channels);
        sections = lay.n;
        section = Math.min(lay.n - 1, Math.floor(((x - r.x) / r.w) * lay.n));
        channel = lay.names[section].toLowerCase() as Channel | 'y';
      }
      const t = waveTarget(channel, level);
      if (t.kind === 'refused') return this.refuse(t.reason);
      g = { panel: idx, scope: p.scope, fields: t.fields, channel, section, sections, grab: level, level, acc: 0, before: {} };
    } else {
      const c = contentRect(p, b.width, b.height), cx = c.x + c.w / 2, cy = c.y + c.h / 2;
      const from: [number, number] = [x - cx, cy - y];
      if (Math.hypot(...from) < r.w * 0.04) return this.refuse(T.vectorCentre);
      g = { panel: idx, scope: p.scope, fields: ['hue', 'saturation'], channel: 'y', from, last: from, mode: null, startSat: this.cur.saturation, acc: 0, before: {} };
    }
    const mode = this.mode();
    const missing = g.fields.filter((f) => !fieldAvailable(f, mode));
    if (g.scope !== 'vector' && missing.length) return this.refuse(T.notControllable(missing.map((f) => FIELDS[f].label).join(', '), mode || '?'));
    const unknown = g.fields.filter((f) => fieldAvailable(f, mode) && this.cur[f] === undefined);
    if (g.scope !== 'vector' && unknown.length) return this.refuse(T.unknownValue(unknown.map((f) => FIELDS[f].label).join(', ')));
    for (const f of g.fields) g.before[f] = this.cur[f];
    this.message = '';
    this.gesture = g;
    this.bump();
    return g;
  }

  private update(e: PointerEvent, body: HTMLElement, p: PanelState) {
    const g = this.gesture!;
    const b = body.getBoundingClientRect();
    const x = e.clientX - b.left, y = e.clientY - b.top;
    const r = plotRect(p.scope, b.width, b.height);
    if (g.scope !== 'vector') {
      const level = waveLevel(r, y, waveRangeOf(p));
      const d = level - g.level!;
      g.level = level;
      const ch: Channel = g.channel === 'y' ? 'g' : g.channel;
      const k = slope(g.fields[0], ch, g.grab!, this.cur) * slopeScale(this.mode(), g.fields[0]);
      if (Math.abs(k) < 1e-5) return;
      g.acc += d / k;
      const step = Math.max(-LIMITS.step, Math.min(LIMITS.step, Math.trunc(g.acc)));
      if (step) { g.acc -= step; this.move(g.fields, step); }
      this.version++; this.host.redraw(); this.renderValues();
      return;
    }
    const c = contentRect(p, b.width, b.height), cx = c.x + c.w / 2, cy = c.y + c.h / 2;
    const to: [number, number] = [x - cx, cy - y];
    g.mode ??= vectorMode(g.from!, to);
    if (!g.mode) return;
    const mode = this.mode();
    if (!fieldAvailable(g.mode, mode)) {
      this.message = g.mode === 'hue' ? T.hueSimOnly : T.notControllable(FIELDS.saturation.label, mode);
      this.render(); return;
    }
    if (this.cur[g.mode] === undefined) { this.message = T.unknownValue(FIELDS[g.mode].label); this.render(); return; }
    if (g.mode === 'hue') {
      const { dHue } = vectorGesture(g.last!, to);
      g.acc += dHue;
      const step = Math.max(-LIMITS.hueStep, Math.min(LIMITS.hueStep, Math.trunc(g.acc)));
      if (step) { g.acc -= step; this.move(['hue'], step); }
    } else {
      const { satFactor } = vectorGesture(g.from!, to);
      this.setField('saturation', (g.startSat ?? 128) * satFactor);
    }
    g.last = to;
    this.version++; this.host.redraw(); this.renderValues();
  }

  // ------------------------------------------------------------ overlay

  /** Drawn on top of the panel's overlay: live badge, target line and the value under the finger. */
  drawOverlay(ctx: CanvasRenderingContext2D, idx: number, p: PanelState, w: number, h: number) {
    if (!this.active || !SUPPORTED.includes(p.scope)) return;
    const r = plotRect(p.scope, w, h);
    ctx.save();
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.lineWidth = 1; ctx.setLineDash([]);
    ctx.font = '600 11px system-ui, sans-serif';
    const label = this.target === 'sim' ? T.badgeSim : T.badgeCam(this.target as number);
    const tw = ctx.measureText(label).width + 12;
    ctx.fillStyle = 'rgba(214, 64, 52, 0.85)';
    ctx.fillRect(r.x + r.w - tw - 4, r.y + 4, tw, 18);
    ctx.fillStyle = '#fff';
    ctx.fillText(label, r.x + r.w - tw + 2, r.y + 17);
    const g = this.gesture;
    if (g && g.panel === idx) {
      const lines = g.fields.filter((f) => this.cur[f] !== undefined).map((f) => `${FIELDS[f].label} ${formatValue(f, this.cur[f], this.start[f])}`);
      if (g.scope !== 'vector') {
        const range = waveRangeOf(p);
        const yOf = (l: number) => r.y + r.h - ((l - range[0]) / (range[1] - range[0])) * r.h;
        const sw = r.w / (g.sections ?? 1), sx = r.x + sw * (g.section ?? 0);
        ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.setLineDash([4, 4]);
        ctx.beginPath(); ctx.moveTo(sx, yOf(g.grab!)); ctx.lineTo(sx + sw, yOf(g.grab!)); ctx.stroke();
        ctx.setLineDash([]); ctx.strokeStyle = '#ffd34d'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(sx, yOf(g.level!)); ctx.lineTo(sx + sw, yOf(g.level!)); ctx.stroke();
        lines.unshift(T.target((g.level! * 100).toFixed(1), (g.grab! * 100).toFixed(1)));
        this.box(ctx, sx + 6, Math.max(r.y + 26, yOf(g.level!) - 8 - lines.length * 14), lines);
      } else {
        const c = contentRect(p, w, h), cx = c.x + c.w / 2, cy = c.y + c.h / 2;
        const [lx, ly] = g.last!;
        ctx.strokeStyle = '#ffd34d'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + lx, cy - ly); ctx.stroke();
        ctx.beginPath(); ctx.arc(cx, cy, Math.hypot(lx, ly), 0, Math.PI * 2); ctx.globalAlpha = 0.35; ctx.stroke(); ctx.globalAlpha = 1;
        const shown = g.mode ? [`${FIELDS[g.mode].label} ${formatValue(g.mode, this.cur[g.mode], this.start[g.mode])}`] : [T.vectorHint];
        this.box(ctx, r.x + 6, r.y + 26, shown);
      }
    }
    ctx.restore();
  }

  private box(ctx: CanvasRenderingContext2D, x: number, y: number, lines: string[]) {
    ctx.font = '12px ui-monospace, monospace';
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 12;
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(x, y, w, lines.length * 15 + 6);
    ctx.fillStyle = '#fff';
    lines.forEach((l, i) => ctx.fillText(l, x + 6, y + 15 + i * 15));
  }

  // ------------------------------------------------------------ bar

  private valuesEl: HTMLElement | null = null;

  private renderValues() {
    if (!this.valuesEl) return;
    const mode = this.mode();
    const fields = (Object.keys(FIELDS) as PaintField[]).filter((f) => fieldAvailable(f, mode) && (this.active ? this.cur[f] !== undefined : true));
    // camera data beside the paint values (#151): only what the bridge reported
    const data = typeof this.target === 'number'
      ? cameraDataRows(this.link.data.get(this.target), cameraDataLabels()).filter(([, v]) => v !== '–').map(([k, v]) => h('span', { class: 'shv cam', 'data-camdata': k }, `${k} ${v}`))
      : [];
    this.valuesEl.replaceChildren(...data, ...fields.map((f) => {
      const v = this.active ? this.cur[f] : this.targetPaint()[f];
      const changed = this.active && this.cur[f] !== this.start[f];
      return h('span', { class: `shv${changed ? ' changed' : ''}`, 'data-field': f }, `${FIELDS[f].label} ${formatValue(f, v, this.active ? this.start[f] : undefined)}`);
    }));
  }

  render() {
    const b = this.bar;
    b.classList.toggle('hidden', !this.open);
    b.classList.toggle('live', this.active);
    b.classList.toggle('top', this.atTop);
    if (!this.open) return;
    const cams = this.link.cameras;
    const targetSel = select(this.target === null ? '' : String(this.target),
      [['', T.chooseTarget], ['sim', T.simOption], ...cams.map((c) => [String(c.cameraNumber), T.camOption(c.cameraNumber, c.label, c.connected, c.mode)] as [string, string])],
      (v) => { void this.setTarget(v === '' ? null : v === 'sim' ? 'sim' : Number(v)); }, T.targetTitle, { 'data-shading-target': '' });
    const connect = this.connectControls();
    this.valuesEl = h('div', { class: 'shading-values' });
    // no camera reachable yet: the way there, step by step, instead of an empty target list
    const ready = this.link.status === 'open' && cams.length > 0;
    const viaCompanion = this.choice.bridge === COMPANION;
    const chosen = this.target !== null;
    const setup = !chosen ? h('div', { class: 'sh-start', 'data-shading-setup': '' },
      h('div', { class: 'sh-buttons' },
        !ready ? button(viaCompanion ? T.companionModules : t('shading.cam.add'), () => { void this.openCameras(true); },
          { variant: 'primary', disabled: !viaCompanion && this.link.status !== 'open', attrs: { 'data-shading-cameras': '' } }) : null,
        button(t('shading.trySim'), async () => {
          await this.setTarget('sim');
          if (this.open && this.target === 'sim' && !this.active) this.activate();
        }, { attrs: { 'data-shading-sim': '' } })),
      viaCompanion ? hint(T.setupCompanion) : this.builtIn && this.choice.bridge === LOCAL
        ? h('div', { class: 'shading-link', role: 'status' }, this.builtInText())
        : !ready && !desktopBridge() ? h('span', { class: 'hint' }, T.setupStep1, ' ', link(BRIDGE_DOWNLOAD, T.setupDownload)) : null) : null;
    const arm = checkbox(this.active, h('span', {}, T.active), (on) => (on ? this.activate() : this.deactivate()), '', { 'data-shading-active': '' });
    arm.classList.add('shading-arm');
    const quick = button(t('cm.quick'), async () => {
      if (this.active) this.deactivate();
      const { quickMatch } = await import('../colormatch/quick');
      quickMatch({ sources: this.host.sources ?? (() => []), link: this.link }, typeof this.target === 'number' ? this.target : undefined, this.host.loopPair?.());
    }, { variant: 'primary', disabled: this.looping, attrs: { 'data-shading-chart': '' } });
    b.replaceChildren(...[
      h('div', { class: 'sh-heading', title: t('shading.drag') },
        h('strong', {}, 'Touch Shading'),
        iconButton('⇅', T.moveBar, () => { this.resetPlacement(); this.atTop = !this.atTop; this.persist(); this.render(); }),
        iconButton('✕', T.close, () => this.toggleBar(false))),
      h('div', { class: 'sh-step', 'data-shading-step': '' },
        h('strong', {}, t(this.active ? 'shading.stepLive' : chosen ? 'shading.stepArm' : 'shading.stepTarget')),
        hint(t(this.active ? 'shading.gestureHint' : chosen ? 'shading.armHint' : 'shading.targetHint'))),
      h('div', { class: 'sh-target' }, targetSel,
        ready ? button(T.camMenu, () => { void this.openCameras(); }, { title: T.camMenuTitle, attrs: { 'data-shading-cameras': '' } }) : null),
      setup,
      chosen ? h('div', { class: 'sh-buttons' }, arm,
        this.active ? button(T.undo, () => this.undo(), { title: T.undoTitle, disabled: !this.undoStack.length, attrs: { class: 'btn shading-undo' } }) : null,
        this.active ? button(T.stop, () => this.emergencyStop(), { title: T.stopTitle, attrs: { class: 'btn shading-stop', 'data-shading-stop': '' } }) : null) : null,
      h('span', { class: ['shading-msg', this.message === T.simNote ? 'simulation' : ''], 'data-shading-msg': '', role: 'status' }, this.message),
      chosen ? this.ai.controls() : null, chosen ? this.valuesEl : null,
      h('div', { class: 'sh-buttons' }, quick,
        chosen ? button(this.looping ? T.loopStop : t('cm.level'), () => { void this.matchToReference(); }, { title: T.loopTitle, attrs: { class: 'btn shading-loop', 'data-shading-loop': '' } }) : null),
      this.moreSection(connect),
    ].filter(child => child !== null));
    this.renderValues();
  }
}

export { SIM_URL };
