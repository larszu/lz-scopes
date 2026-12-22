// Shading simulator: the vision mixer and the router of the control room. The model follows the same
// idea as the switching model of the cable planner — a mixer is a program and a preview bus with a
// transition, a router is a matrix of destinations over sources — but only as far as a shading
// exercise needs it: no keyers, no levels, no device profiles.
//
// PURE: no three.js, no DOM. world.ts puts the panels into the room, screens.ts draws them.

/** What can be on a bus. The two cameras are the simulated ones, the rest the mixer makes itself. */
export type SrcId = 'cam1' | 'cam2' | 'bars' | 'black';
export const SOURCES = ['cam1', 'cam2', 'bars', 'black'] as const satisfies readonly SrcId[];

export interface Mixer {
  pgm: SrcId; pvw: SrcId;
  /** How the next take goes over: hard or as a dissolve of `rate` seconds. */
  trans: 'cut' | 'mix';
  rate: number;
  /** A running dissolve: where it came from and how far it is. */
  going: { from: SrcId; t: number } | null;
}

export const newMixer = (): Mixer => ({ pgm: 'cam1', pvw: 'cam2', trans: 'mix', rate: 1, going: null });

/** Hard take: program and preview swap at once. A running dissolve ends. */
export function cut(m: Mixer): Mixer {
  return { ...m, pgm: m.pvw, pvw: m.pgm, going: null };
}
/** The take of the chosen transition: a cut, or a dissolve over the transition time. */
export function take(m: Mixer): Mixer {
  if (m.trans === 'cut' || m.rate <= 0) return cut(m);
  return { ...m, pgm: m.pvw, pvw: m.pgm, going: { from: m.pgm, t: 0 } };
}
/** Puts a source on the preview bus. The one that is on air cannot also be prepared. */
export function prepare(m: Mixer, s: SrcId): Mixer {
  return s === m.pgm || s === m.pvw ? m : { ...m, pvw: s };
}
/** Puts a source straight on air, as a panel does when the program row is pressed. */
export function onAir(m: Mixer, s: SrcId): Mixer {
  if (s === m.pgm) return m;
  return { ...m, pgm: s, pvw: m.pvw === s ? m.pgm : m.pvw, going: null };
}
/** Lets a running dissolve run on; `dt` in seconds. */
export function run(m: Mixer, dt: number): Mixer {
  if (!m.going) return m;
  const t = m.going.t + dt;
  return t >= m.rate ? { ...m, going: null } : { ...m, going: { ...m.going, t } };
}
/** How far the picture has gone over to the program source, 0 … 1. */
export const over = (m: Mixer): number => (m.going && m.rate > 0 ? Math.min(1, m.going.t / m.rate) : 1);
/** What the program output is made of: during a dissolve both sources, otherwise only one. */
export const output = (m: Mixer): { from: SrcId; to: SrcId; at: number } => ({ from: m.going?.from ?? m.pgm, to: m.pgm, at: over(m) });

export type Lamp = 'air' | 'preview' | 'off';
/** Which source burns red and which green. A source that is dissolving away stays red. */
export function lamps(m: Mixer): Record<SrcId, Lamp> {
  const out = {} as Record<SrcId, Lamp>;
  for (const s of SOURCES) out[s] = s === m.pgm || s === m.going?.from ? 'air' : s === m.pvw ? 'preview' : 'off';
  return out;
}
/** Whether a camera is on air, for the tally lamps in the room. */
export const live = (m: Mixer, s: SrcId): boolean => s === m.pgm || s === m.going?.from;

// ---------------------------------------------------------------- router

/** Where a picture can go. `scope` is the one that counts: it feeds the measuring instruments. */
export type DestId = 'scope' | 'mon' | 'rec';
export const DESTS = ['scope', 'mon', 'rec'] as const satisfies readonly DestId[];
/** What a destination can be fed with: a camera, the mixer busses, or both cameras beside each other. */
export type FeedId = 'cam1' | 'cam2' | 'pgm' | 'pvw' | 'split';
export const FEEDS = ['cam1', 'cam2', 'pgm', 'pvw', 'split'] as const satisfies readonly FeedId[];

export type Router = Record<DestId, FeedId>;
export const newRouter = (): Router => ({ scope: 'cam2', mon: 'cam2', rec: 'pgm' });
export const patch = (r: Router, d: DestId, f: FeedId): Router => (r[d] === f ? r : { ...r, [d]: f });

/** What really arrives at a destination: the mixer busses are resolved to their source. */
export function arrives(r: Router, m: Mixer, d: DestId): SrcId | 'split' {
  const f = r[d];
  return f === 'pgm' ? m.pgm : f === 'pvw' ? m.pvw : f;
}
/**
 * What the page measures. Colour bars and black carry no picture here, so the played camera stays
 * on the instruments — as it would on a real desk, where nobody shades a test pattern.
 */
export function measured(r: Router, m: Mixer): 'cam1' | 'cam2' | 'split' {
  const a = arrives(r, m, 'scope');
  return a === 'cam1' || a === 'split' ? a : 'cam2';
}

// ---------------------------------------------------------------- the panels in the room

/** A key on a panel, in fractions of the panel: 0,0 is its top left corner. */
export interface PanelKey { id: string; x: number; y: number; w: number; h: number }

const bus = (y: number, tag: string): PanelKey[] =>
  SOURCES.map((id, i) => ({ id: `${tag}:${id}`, x: 0.035 + i * 0.235, y, w: 0.215, h: 0.185 }));

/** Program row, preview row, the transition and the two keys that take. */
export const MIXER_KEYS: readonly PanelKey[] = [
  ...bus(0.1, 'pgm'),
  ...bus(0.33, 'pvw'),
  { id: 'fn:trans', x: 0.035, y: 0.63, w: 0.32, h: 0.15 },
  { id: 'fn:cut', x: 0.4, y: 0.63, w: 0.27, h: 0.15 },
  { id: 'fn:auto', x: 0.705, y: 0.63, w: 0.26, h: 0.15 },
];

/** One key per crosspoint: a row for every destination, a column for every feed. */
export const ROUTER_KEYS: readonly PanelKey[] = DESTS.flatMap((d, r) =>
  FEEDS.map((f, c) => ({ id: `${d}:${f}`, x: 0.225 + c * 0.154, y: 0.1 + r * 0.3, w: 0.142, h: 0.24 })),
);

/** Which key is at this place on the panel, in fractions from its top left corner. */
export function keyAt(keys: readonly PanelKey[], x: number, y: number): string | null {
  const k = keys.find((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
  return k ? k.id : null;
}

/** Applies a press on the mixer panel. Returns the same state when the key does nothing. */
export function pressMixer(m: Mixer, key: string): Mixer {
  const [bus, id] = key.split(':');
  if (bus === 'pgm') return onAir(m, id as SrcId);
  if (bus === 'pvw') return prepare(m, id as SrcId);
  if (id === 'trans') return { ...m, trans: m.trans === 'cut' ? 'mix' : 'cut' };
  if (id === 'cut') return cut(m);
  if (id === 'auto') return take(m);
  return m;
}
/** Applies a press on the router panel. */
export function pressRouter(r: Router, key: string): Router {
  const [d, f] = key.split(':') as [DestId, FeedId];
  return DESTS.includes(d) && FEEDS.includes(f) ? patch(r, d, f) : r;
}
