import { t } from '../i18n';
import { gesperrtFunktion } from '../lizenz';
import type { Source } from '../sources';
import { checkbox, h, select } from '../ui';
import { FIELDS, LIMITS, busCommands, clampValue, fieldAvailable, type Paint, type PaintField } from './model';
import { SIM_URL } from './sim';
import type { ShadingControl } from './ui';

interface Endpoint {
  share(on: boolean): Promise<void>;
  listen(callback: (command: Record<string, unknown>) => Promise<unknown>): void;
}
const api = (globalThis as { lzsDesktop?: { shadingMcp?: Endpoint } }).lzsDesktop?.shadingMcp;

export class AiShading {
  private shared?: { source: Source; generation: number };
  private armed = false;
  private last?: { prev: Paint; field: PaintField; value: number };
  private lastStep = -Infinity;

  constructor(private ui: ShadingControl, private sources: () => Source[]) {
    api?.listen(cmd => this.execute(cmd));
  }

  reset() {
    this.armed = false;
    this.last = undefined;
    if (this.shared) {
      this.shared = undefined;
      void api?.share(false).catch(() => {});
    }
  }

  private available = '';
  refresh() {
    if (!api || !this.ui.open) return;
    const ids = this.sources().filter(s => s.ready).map(s => [s.id,s.inputGeneration,s.name]);
    const next = JSON.stringify(ids);
    if (this.available !== next) { this.available = next; this.ui.render(); }
  }

  controls() {
    if (!api || gesperrtFunktion('abgleich')) { this.reset(); return ''; }
    const ui = this.ui;
    const available = this.sources().filter(s => s.ready && (ui.target !== 'sim' || s.url === SIM_URL));
    if (this.shared && (!available.includes(this.shared.source) || this.shared.generation !== this.shared.source.inputGeneration)) this.reset();
    if (typeof ui.target === 'number' && (ui.link.data.get(ui.target)?.tally === 'program' || ui.link.status !== 'open' || !ui.link.cameras.some(c => c.cameraNumber === ui.target && c.connected))) {
      this.armed = false;
      this.last = undefined;
    }
    const picker = select(this.shared?.source.id ?? '', [['', t('cm.mcpOff')], ...available.map((s, i) =>
      [s.id, 'MCP · ' + (s.url === SIM_URL ? 'Simulator' : (i + 1) + ' ' + s.name)] as [string, string])], id => {
      this.reset();
      const source = available.find(s => s.id === id);
      if (source) {
        this.shared = { source, generation: source.inputGeneration };
        void api.share(true).catch(e => { this.reset(); ui.message = String(e); ui.render(); });
      }
      ui.render();
    }, t('cm.mcpShare'), { 'data-mcp-source': '', 'aria-label': t('cm.mcpShare') });
    return h('div', { class: 'sh-target', title: t('cm.mcpHint') }, picker,
      this.shared ? checkbox(this.armed, t('cm.mcpWrite'), on => { this.armed = on; }, t('cm.mcpHint'),
        { 'data-mcp-arm': '', disabled: !ui.active }) : null,
      this.shared ? h('small', {}, t('cm.mcpHint')) : null);
  }

  private async execute(c: Record<string, unknown>) {
    const ui = this.ui, share = this.shared, s = share?.source;
    if (!ui.open || !share || !s || !this.sources().includes(s) || s.inputGeneration !== share.generation ||
        gesperrtFunktion('abgleich')) throw Error('Select the input again in Touch Shading');
    // Evaluate tally and write permissions after the asynchronous image analysis.
    let measurement;
    if (c.command === 'inspect') {
      const { inspect } = await import('./inspect');
      measurement = await inspect(s, c);
      if (this.shared !== share || s.inputGeneration !== share.generation) throw Error('Input changed');
    }
    const target = ui.target, real = typeof target === 'number';
    const camera = real ? ui.link.cameras.find(x => x.cameraNumber === target) : null;
    const mode = target === 'sim' ? 'sim' : camera?.mode ?? '';
    const data = real ? ui.link.data.get(target) : null;
    const writable = !!(this.armed && ui.active && !ui.looping && !ui.gesture && !ui.pendingPaint && s.ready && !s.frozen &&
      (real ? camera?.connected && ui.link.status === 'open' && data?.tally !== 'program' &&
        !gesperrtFunktion(ui.link.companion ? 'companion' : 'camera-bridge') &&
        performance.now() - s.lastFrameAt < 1500 && s.url !== SIM_URL : target === 'sim' && s.url === SIM_URL));
    const supported = (Object.keys(FIELDS) as PaintField[]).filter(f => fieldAvailable(f, mode) && Number.isFinite(ui.cur[f]));
    const status = () => ({ source: s.id, target, mode, writable, supported, paint: ui.active ? ui.cur : null, data });
    if (c.command === 'status') return status();
    if (measurement) return { ...status(), ...measurement };
    if (!writable || c.target !== target) throw Error('Check the target, live feed, tally, shading and MCP write enable');
    if (performance.now() - this.lastStep < 150) throw Error('Wait for a new frame before adjusting');
    const undo = c.command === 'undo';
    const f = (undo ? this.last?.field : c.field) as PaintField;
    if (!Number.isFinite(ui.start[f]) || !supported.includes(f)) throw Error('Control unavailable or no MCP step to undo');
    const v = ui.cur[f]!;
    if (undo) {
      if (!this.last || this.last.prev !== ui.undoStack.at(-1) || v !== this.last.value) throw Error('A newer change prevents undo');
    } else if (c.command !== 'adjust' || c.expected !== v || typeof c.delta !== 'number' || !Number.isInteger(c.delta) ||
        !c.delta || Math.abs(c.delta) > (f === 'hue' ? LIMITS.hueStep : LIMITS.step)) throw Error('Invalid step or stale value');
    const next = undo ? this.last!.prev[f]! : clampValue(f, ui.start[f]!, v + Number(c.delta));
    if (next === v || !Number.isFinite(next)) throw Error('Session limit reached');
    if (real) {
      const { commands, error } = busCommands([f], { ...ui.cur, [f]: next }, mode);
      if (error || commands.length !== 1 || !ui.link.send(target, commands[0].cmd, commands[0].params)) throw Error('Camera rejected the control or needs all channel values');
    }
    const prev = { [f]: v };
    if (undo) { ui.undoStack.pop(); this.last = undefined; }
    else { ui.undoStack.push(prev); this.last = { prev, field: f, value: next }; }
    this.lastStep = performance.now();
    ui.acceptAiStep(f, next);
    return { ...status(), sent: real, simulated: !real };
  }
}
