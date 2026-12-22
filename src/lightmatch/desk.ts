// Client of the bridge's lighting desk link (server/lightdesk.mjs) and the settings of the lamp
// colour match, remembered on this machine.

import type { DeskConfig, DeskStatus } from '../../server/lightdesk.mjs';
import type { DeskId } from '../../server/lightcmd.mjs';
import type { Lamp, LampValues } from './engine';

export type { DeskId, DeskStatus };

/** Colour channels as the desk names them. grandMA3 lists the names of a show with "List Attribute". */
export const CHANNEL_SETS: Record<DeskId, { id: string; label: string; names: string[] }[]> = {
  ma3: [
    { id: 'rgb', label: 'RGB', names: ['ColorRGB_R', 'ColorRGB_G', 'ColorRGB_B'] },
    { id: 'rgbw', label: 'RGBW', names: ['ColorRGB_R', 'ColorRGB_G', 'ColorRGB_B', 'ColorRGB_W'] },
  ],
  eos: [
    { id: 'rgb', label: 'RGB', names: ['red', 'green', 'blue'] },
    { id: 'rgbw', label: 'RGBW', names: ['red', 'green', 'blue', 'white'] },
  ],
};
export const DIMMER: Record<DeskId, string> = { ma3: 'Dimmer', eos: 'intens' };
export const DEFAULT_PORT = 8000;

export interface LampSettings {
  desk: DeskId; host: string; port: number; listenPort: number; prefix: string;
  /** fixtures that are never touched: the reference light */
  protect: string;
  fixtures: string;
  /** id of CHANNEL_SETS or 'custom' */
  set: string; custom: string;
  level: boolean;
}
const LS = 'lz-scopes.lampmatch';
const DEFAULTS: LampSettings = { desk: 'ma3', host: '', port: DEFAULT_PORT, listenPort: DEFAULT_PORT, prefix: '', protect: '', fixtures: '', set: 'rgb', custom: '', level: false };
export function loadSettings(): LampSettings {
  try { return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(LS) ?? '{}') as Partial<LampSettings>) }; } catch { return { ...DEFAULTS }; }
}
export function saveSettings(s: LampSettings) { try { localStorage.setItem(LS, JSON.stringify(s)); } catch { /* private window */ } }

export function channelsOf(s: LampSettings): string[] {
  const names = s.set === 'custom'
    ? [...new Set(s.custom.split(/[\s,;]+/).filter((x) => /^[A-Za-z]\w{0,39}$/.test(x)))].slice(0, 8)
    : (CHANNEL_SETS[s.desk].find((c) => c.id === s.set) ?? CHANNEL_SETS[s.desk][0]).names;
  return s.level && !names.includes(DIMMER[s.desk]) ? [...names, DIMMER[s.desk]] : names;
}

export class DeskError extends Error { constructor(message: string, public code = '') { super(message); } }

/** One call to /api/lightdesk; throws with the server's sentence. */
export async function deskApi(base: string, op: '' | 'connect' | 'disconnect' | 'set' | 'release', body?: object): Promise<DeskStatus & { sent?: string[] }> {
  let r: Response;
  try {
    r = await fetch(`${base}/api/lightdesk${op ? `/${op}` : ''}`, {
      ...(op ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) } : {}), signal: AbortSignal.timeout(4000),
    });
  } catch { throw new DeskError('', 'no-bridge'); }
  const j = await r.json().catch(() => null) as (DeskStatus & { ok: boolean; error?: string; code?: string }) | null;
  if (!j) throw new DeskError('', 'no-bridge');
  if (!j.ok) throw new DeskError(j.error ?? `HTTP ${r.status}`, j.code);
  return j;
}

export const connectionOf = (s: LampSettings): DeskConfig => ({ desk: s.desk, host: s.host.trim(), port: s.port, prefix: s.desk === 'ma3' ? s.prefix.trim() : '', listenPort: s.listenPort, protect: s.protect });

export class DeskLamp implements Lamp {
  /** values have gone out, so there is something to let go of */
  sent = false;
  constructor(private base: () => string, private fixtures: string, public params: string[]) {}
  async set(v: LampValues) { await deskApi(this.base(), 'set', { fixtures: this.fixtures, values: v }); this.sent = true; }
  async release() { await deskApi(this.base(), 'release', { fixtures: this.fixtures, attributes: this.params }); }
}
