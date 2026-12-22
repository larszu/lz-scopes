// The result of a lamp match in words: for the dialog and, started from there, for the desk.

import { lang, t, type Key } from '../i18n';
import type { DeskId } from './desk';
import { LampError, type LampMatchResult } from './engine';

/** Δu′v′ that counts as matched */
export const TOL = 0.002;
/** … and what looks nearly the same side by side */
export const ALMOST = 0.006;
/** Δu′v′ by which other light may shift the colour before it is worth a word */
const SHIFT = 0.004;

export const num = (v: number, d: number, sign = false) => (Number.isFinite(v) ? new Intl.NumberFormat(lang(), { minimumFractionDigits: d, maximumFractionDigits: d, signDisplay: sign ? 'exceptZero' : 'auto' }).format(v) : '–');

export interface Run {
  fixtures: string;
  /** what the lamps were matched to: "the front light", "camera white" … */
  target: string;
  /** brightness was to match too */
  level: boolean;
  /** the dimmer was among the channels */
  dimmer: boolean;
  /** null: simulation */
  desk: DeskId | null;
}

export function outcome(r: LampMatchResult, run: Run): string {
  if (r.stopped) return t(Number.isFinite(r.delta.duv) ? 'lm.stopped' : 'lm.halted');
  const { duv, ev } = r.delta, right = duv <= TOL, p = { fixtures: run.fixtures, target: run.target, from: num(r.before.duv, 4), to: num(duv, 4), ev: num(Math.abs(ev), 1) };
  const parts = [t(r.reached ? 'lm.done' : right ? (ev < 0 ? 'lm.tooDark' : 'lm.tooBright') : duv <= ALMOST ? 'lm.almost' : 'lm.notReached', p)];
  if (right && !r.reached && ev < 0 && r.full) parts.push(t('lm.closer'));
  if (!right && run.level && Math.abs(ev) > 0.1) parts.push(t(ev < 0 ? 'lm.andDarker' : 'lm.andBrighter', p));
  if (!right && r.limits.length) parts.push(t('lm.limits', { list: r.limits.join(', ') }));
  if (r.dead.length) parts.push(t('lm.dead', { list: r.dead.join(', ') }));
  if (r.shift !== null && r.shift > SHIFT) parts.push(t('lm.shift', { d: num(r.shift, 3) }));
  if (r.settleMs > 700) parts.push(t('lm.slow', { s: num(r.settleMs / 1000, 1) }));
  if (!run.dimmer && r.open < 80) parts.push(t('lm.room', { p: num(r.open, 0) }));
  if (r.reached && run.desk) parts.push(t(`lm.store.${run.desk}${run.dimmer ? '.dim' : ''}`, { fixtures: run.fixtures }));
  return parts.join(' ');
}

/** Codes of server/lightdesk.mjs and src/lightmatch/desk.ts that have a sentence of their own */
const DESK_CODES = ['no-bridge', 'elsewhere', 'no-desk', 'protected', 'host', 'port', 'prefix', 'listen-port', 'protect'];

/** `meter`: a light meter measures, no camera */
export function errorText(e: unknown, desk: DeskId | null = null, meter = false): string {
  const code = (e as { code?: unknown } | null)?.code, text = e instanceof Error ? e.message : String(e);
  if (e instanceof LampError) return t((e.code === 'no-response' && desk ? `lm.err.no-response-${desk}` : e.code === 'unsteady' && meter ? 'lm.err.unsteady-meter' : `lm.err.${e.code}`) as Key, { p: num(Math.min(1, e.value ?? 0) * 100, 0) });
  if (code === 'send') return t('lm.err.send', { text });
  return typeof code === 'string' && DESK_CODES.includes(code) ? t(`lm.err.${code}` as Key) : text;
}
