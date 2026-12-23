// Shading simulator: the rules of the vision mixer. One mix effect with a key in it and a downstream key,
// as on the mixer of a small studio. Pure: no three.js, no DOM (test/simMixer.test.ts). The panel in the
// room calls these functions, the feeds draw what `picture` says, the tally lamps follow `tallies`.

import { SOURCES, type InputId, type Lamp, type MixerState, type RouterState, type SourceId } from '../contract';

export const FPS = 25;
export const RATES = [12, 25, 50] as const;
export const STYLES = ['mix', 'wipe', 'dip'] as const satisfies readonly MixerState['style'][];

export const newMixer = (): MixerState => ({
  pgm: 'cam1', pvw: 'cam2', aux: 'cam3', style: 'mix', rate: 25, next: { bg: true, key: false },
  pos: 0, auto: false, key: false, keyPos: 0, dsk: true, dskPos: 1, ftb: 0, ftbOn: false,
});

/** Hot cut on the programme row. The preview stays as it is, as on a real panel. */
export const punch = (m: MixerState, s: SourceId): MixerState => (m.pgm === s ? m : { ...m, pgm: s });
/** Preview row. In a running transition the incoming picture is on air already, so the row is dead then. */
export const prepare = (m: MixerState, s: SourceId): MixerState => (m.pvw === s || m.pos > 0 ? m : { ...m, pvw: s });
export const setAux = (m: MixerState, s: SourceId): MixerState => (m.aux === s ? m : { ...m, aux: s });

/** The end of a transition: what was chosen for it has changed places. */
function finish(m: MixerState): MixerState {
  const key = m.next.key ? !m.key : m.key;
  return { ...m, ...(m.next.bg ? { pgm: m.pvw, pvw: m.pgm } : {}), key, keyPos: m.next.key ? Number(key) : m.keyPos, pos: 0, auto: false };
}
export const cut = (m: MixerState): MixerState => finish(m);
/** Starts the transition, or takes over where the T-bar stands. */
export const auto = (m: MixerState): MixerState => (m.auto ? m : { ...m, auto: true });
/** The T-bar by hand: 0 = where it started, 1 = arrived. A hand on the bar stops AUTO. */
export function bar(m: MixerState, pos: number): MixerState {
  const p = Math.max(0, Math.min(1, pos));
  return p >= 1 ? finish(m) : p === m.pos && !m.auto ? m : { ...m, pos: p, auto: false };
}
/** What the next transition takes along. One of the two always stays chosen, otherwise CUT would do nothing. */
export function toggleNext(m: MixerState, what: 'bg' | 'key'): MixerState {
  const next = { ...m.next, [what]: !m.next[what] };
  return m.pos > 0 || !(next.bg || next.key) ? m : { ...m, next };
}
export const setStyle = (m: MixerState, style: MixerState['style']): MixerState => (m.pos > 0 || m.style === style ? m : { ...m, style });
export const setRate = (m: MixerState, rate: number): MixerState => (m.rate === rate ? m : { ...m, rate });
export const keyCut = (m: MixerState): MixerState => ({ ...m, key: !m.key, keyPos: m.key ? 0 : 1 });
export const keyAuto = (m: MixerState): MixerState => ({ ...m, key: !m.key });
export const dskAuto = (m: MixerState): MixerState => ({ ...m, dsk: !m.dsk });
export const fadeToBlack = (m: MixerState): MixerState => ({ ...m, ftbOn: !m.ftbOn });

const toward = (v: number, to: number, by: number) => (v < to ? Math.min(to, v + by) : Math.max(to, v - by));
/** Lets everything that runs by itself run on; `dt` in seconds. The same object when nothing moves. */
export function step(m: MixerState, dt: number): MixerState {
  const by = (dt * FPS) / m.rate;
  let n = m;
  if (m.auto) n = m.pos + by >= 1 ? finish(m) : { ...m, pos: m.pos + by };
  const keyPos = toward(n.keyPos, Number(n.key), by), dskPos = toward(n.dskPos, Number(n.dsk), by), ftb = toward(n.ftb, Number(n.ftbOn), by);
  return keyPos === n.keyPos && dskPos === n.dskPos && ftb === n.ftb ? n : { ...n, keyPos, dskPos, ftb };
}

/** What an output of the mixer is made of. `key` = how much of the lower third is seen, `logo` the station logo. */
export interface Picture { a: SourceId; b: SourceId; pos: number; style: MixerState['style']; key: number; logo: number; black: number }
export function picture(m: MixerState, bus: 'pgm' | 'pvw' | 'clean' | 'aux'): Picture {
  const plain = (s: SourceId, key = 0): Picture => ({ a: s, b: s, pos: 0, style: m.style, key, logo: 0, black: 0 });
  if (bus === 'aux') return plain(m.aux);
  // the preview shows the programme as it will look after the next transition
  if (bus === 'pvw') return plain(m.next.bg ? m.pvw : m.pgm, (m.next.key ? !m.key : m.key) ? 1 : 0);
  const pos = m.next.bg ? m.pos : 0;
  const run: Picture = { a: m.pgm, b: m.pvw, pos, style: m.style, key: 0, logo: 0, black: 0 };
  if (bus === 'clean') return run;
  const key = m.next.key && m.pos > 0 ? (m.key ? 1 - m.pos : m.pos) : m.keyPos;
  return { ...run, key, logo: m.dskPos, black: m.ftb };
}

/** Sources that can be seen in the programme at this moment. */
function onAir(m: MixerState): Set<SourceId> {
  const p = picture(m, 'pgm'), out = new Set<SourceId>([p.a]);
  if (p.pos > 0) out.add(p.b);
  if (p.key > 0) out.add('gfx');
  return out;
}
/**
 * Red and green lamps. What counts is what goes to the transmitter: when the router sends a camera
 * there past the mixer, that camera is on air, whatever the programme row says.
 */
export function tallies(m: MixerState, r: Pick<RouterState, 'out'>): Record<SourceId, Lamp> {
  const tx: InputId = r.out.tx, air = tx === 'pgm' || tx === 'clean' ? onAir(m) : new Set<SourceId>();
  if (tx === 'clean') { const p = picture(m, 'clean'); if (p.a !== 'gfx' && !(p.pos > 0 && p.b === 'gfx')) air.delete('gfx'); }
  if (tx === 'aux') air.add(m.aux);
  if (tx === 'pvw') air.add(m.pvw);
  if ((SOURCES as readonly string[]).includes(tx)) air.add(tx as SourceId);
  return Object.fromEntries(SOURCES.map((s) => [s, air.has(s) ? 'air' : s === m.pvw ? 'preview' : 'off'])) as Record<SourceId, Lamp>;
}
