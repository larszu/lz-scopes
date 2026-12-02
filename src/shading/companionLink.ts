// Third camera link for Touch Shading and the shading assistant (#274): Bitfocus Companion
// modules loaded into the LZ Scopes server (/api/companion, server/companionApi.mjs). Every module
// connection is one camera; the shading mapping (companion.ts) turns the bridge's commands into
// module actions, and mapped variables are read back as paint values.

import { t } from '../i18n';
import type { BridgeCamera, CameraPaintState, ShadingLink } from './bridge';
import { actionsFor, cleanMapping, mappedPaintFields, paramsOfCommand, valuesFromVariables, type ActionDef, type Mapping, type OptionDef, type Values, type VariableDef } from './companion';
import type { CameraData } from './guide';
import { registerModeCaps, type Paint, type PaintField } from './model';

export interface CompanionSnapshot {
  id: string;
  label: string;
  state: 'starting' | 'running' | 'stopped' | 'failed';
  error: string;
  status: { status: string; message: string | null };
  module: { id: string; name: string; version: string; apiVersion: string; manufacturer: string; products: string[]; path: string };
  config: Record<string, unknown>;
  configFields: (OptionDef & { width?: number; tooltip?: string; regex?: string })[];
  actions: ActionDef[];
  feedbacks: { id: string; name: string; type: string; options: OptionDef[] }[];
  variables: VariableDef[];
  log: { t: number; level: string; message: string }[];
  mapping: unknown;
}

/** One call to /api/companion; throws with the server's sentence. */
export async function companionApi<T = Record<string, unknown>>(base: string, op: string, body?: Record<string, unknown>): Promise<T> {
  const r = await fetch(`${base}/api/companion${op ? `/${op}` : ''}`, body
    ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
    : { signal: AbortSignal.timeout(5000) });
  const j = await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }));
  if (!j.ok) throw new Error(String(j.error ?? `HTTP ${r.status}`));
  return j as T;
}

export const COMPANION_MODE = 'companion';
export const modeOf = (id: string) => `${COMPANION_MODE}:${id}`;
const PAINT_STATE: Exclude<PaintField, 'hue'>[] = ['blackR', 'blackG', 'blackB', 'masterBlack', 'masterGamma', 'whiteR', 'whiteG', 'whiteB', 'saturation'];

export class CompanionLink implements ShadingLink {
  cameras: BridgeCamera[] = [];
  configs = new Map<number, Record<string, unknown>>();
  cameraErrors = new Map<number, string>();
  states = new Map<number, CameraPaintState>();
  data = new Map<number, CameraData>();
  status: 'off' | 'connecting' | 'open' | 'closed' = 'off';
  lastError = '';
  connections: CompanionSnapshot[] = [];
  /** values LZ Scopes sent last, per camera – shown where no variable reads back */
  private commanded = new Map<number, Values>();
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private base: () => string, private changed: () => void) {}

  private onChange() { this.changed(); for (const f of this.listeners) f(); }
  subscribe(f: () => void) { this.listeners.add(f); return () => { this.listeners.delete(f); }; }
  /** bridge setup commands do not exist here */
  request(): boolean { return false; }

  connect() {
    if (this.timer) return;
    this.status = 'connecting';
    this.onChange();
    void this.poll();
    this.timer = setInterval(() => { void this.poll(); }, 1000);
  }

  disconnect() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.status = 'off';
  }

  async poll() {
    try {
      const j = await companionApi<{ connections: CompanionSnapshot[] }>(this.base(), '');
      this.update(j.connections);
      this.status = 'open';
    } catch (e) {
      this.lastError = (e as Error).message;
      this.status = 'closed';
    }
    this.onChange();
  }

  mappingOf(n: number): Mapping { return cleanMapping(this.connections[n - 1]?.mapping); }

  /** New list from the server (exported for tests). */
  update(list: CompanionSnapshot[]) {
    this.connections = list;
    this.configs.clear();
    this.cameras = list.map((c, i) => {
      const n = i + 1;
      this.configs.set(n, { label: c.label, connectionMode: COMPANION_MODE, module: c.module.name });
      if (c.state === 'failed' && c.error) this.cameraErrors.set(n, c.error); else this.cameraErrors.delete(n);
      registerModeCaps(modeOf(c.id), mappedPaintFields(cleanMapping(c.mapping)));
      return { cameraNumber: n, label: c.label, mode: modeOf(c.id), connected: c.state === 'running' };
    });
    for (const [i, c] of list.entries()) this.refresh(i + 1, c);
  }

  private refresh(n: number, c: CompanionSnapshot) {
    const m = cleanMapping(c.mapping);
    const read = valuesFromVariables(m, c.variables, c.actions), sent = this.commanded.get(n) ?? {};
    const paint: Paint = {}, origins: CameraPaintState['origins'] = {};
    for (const f of PAINT_STATE) {
      if (read[f] !== undefined) { paint[f] = read[f]; origins[f] = 'confirmed'; } else if (sent[f] !== undefined) { paint[f] = sent[f]; origins[f] = 'commanded'; }
    }
    this.states.set(n, { paint, origins });
    const d: CameraData = {};
    const iris = read.iris ?? sent.iris, gain = read.masterGain ?? sent.masterGain;
    if (iris !== undefined) d.iris = iris;
    if (gain !== undefined) d.masterGain = gain;
    this.data.set(n, d);
  }

  /**
   * A bridge command → module actions. False when nothing can be sent (not connected, nothing
   * mapped); missing values of a shared action are reported like the bus triples.
   */
  send(cameraNumber: number, cmd: string, params: Record<string, number>): boolean {
    const c = this.connections[cameraNumber - 1];
    if (this.status !== 'open' || !c || c.state !== 'running') return false;
    const p = paramsOfCommand(cmd, params);
    if (!p) return false;
    const changed = p.trigger ? [p.trigger] : (Object.keys(p.values) as (keyof Values)[]);
    return this.dispatch(cameraNumber, c, changed, p.values);
  }

  /**
   * Starting point without read-back: every mapped value to the centre of its scale (the
   * camera's neutral setting) – sent, so camera and LZ Scopes agree. An explicit button.
   */
  sendNeutral(cameraNumber: number): boolean {
    const c = this.connections[cameraNumber - 1];
    if (this.status !== 'open' || !c || c.state !== 'running') return false;
    const m = this.mappingOf(cameraNumber), values: Values = {};
    for (const [p, pm] of Object.entries(m.params) as [keyof Values, NonNullable<Mapping['params'][keyof Values]>][]) {
      if (pm.action && pm.option) values[p] = 128;
    }
    return this.dispatch(cameraNumber, c, Object.keys(values) as (keyof Values)[], values);
  }

  private dispatch(cameraNumber: number, c: CompanionSnapshot, changed: (keyof Values)[], fresh: Values): boolean {
    const m = this.mappingOf(cameraNumber);
    const values = { ...(this.commanded.get(cameraNumber) ?? {}), ...valuesFromVariables(m, c.variables, c.actions), ...fresh };
    const { calls, missing, unmapped } = actionsFor(changed, values, m, c.actions);
    if (!calls.length) {
      this.lastError = missing.length ? t('companion.missing', { list: missing.join(', ') }) : t('companion.unmapped', { list: unmapped.join(', ') });
      this.onChange();
      return false;
    }
    // remembered only when it goes out
    this.commanded.set(cameraNumber, { ...(this.commanded.get(cameraNumber) ?? {}), ...fresh });
    const base = this.base();
    // in order, one after the other: a fast gesture must not overtake itself
    for (const call of calls) {
      this.queue = this.queue.then(() => companionApi(base, 'action', { id: c.id, actionId: call.actionId, options: call.options }))
        .catch((e: Error) => { this.lastError = e.message; this.cameraErrors.set(cameraNumber, e.message); this.onChange(); });
    }
    this.refresh(cameraNumber, c);
    return true;
  }
}
