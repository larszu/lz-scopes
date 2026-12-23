// Shading simulator: puts the lamps of a show file onto the simulated stage. No DOM (test/showfile.test.ts).
//
// A rig file says where the lamps hang and, for lamps that are focused by hand, where they point. It does not
// say how bright a lamp is, which colour it has or where a moving light looks during the song: that is
// programmed in the console and stays there. So the simulator sets a basic look, and says so on the page:
// front light warm on the left and cool on the right, back light blue and magenta, all as strong as on the
// built-in stage, moving lights spread over the way of the artist.

import { FACE_Z, LAMPS, SPOT_Z, lampAt, type Lamp, type Vec3 } from './stage';
import type { ShowLamp, ShowRig } from './showfile';

/** Where in the simulator a lamp of the file ended up. */
export interface Placed { name: string; /** metres on the simulated stage */ pos: Vec3; state: 'used' | 'spot' | 'dark' }
export interface StageRig {
  /** for lightAt(), mixStage() and followRun() */
  lamps: Lamp[];
  placed: Placed[];
  /** lamps that light the artist, and how many of them the simulator had to point there */
  used: number; aimed: number;
  /** lamps whose light does not reach the artist */
  dark: number;
  /** lamps that light the artist without an angle in the file */
  guessed: number;
  /** name of the followspot from the file, null = the built-in one */
  spot: string | null;
}

/** The artist walks from -2.3 to 2.6 m, at y = 0. */
const WAY: readonly number[] = Array.from({ length: 11 }, (_, i) => -2.4 + i * 0.5), HALF = 2.7;
const SPOT_NAME = /follow\s*-?\s*spot|verfolger|poursuite/i;
const WARM: Vec3 = [1.12, 0.985, 0.78], COOL: Vec3 = [0.92, 1.0, 1.16], MAGENTA: Vec3 = [1.25, 0.16, 0.95], BLUE: Vec3 = [0.12, 0.3, 1.5];
/** Without a GDTF file: a usual wash. */
const BEAM = 20, FIELD = 36;
const onWay = (l: Lamp) => WAY.map((x) => lampAt(l, [x, 0, FACE_Z]));
const total = (list: readonly Lamp[]) => WAY.map((_, i) => list.reduce((s, l) => s + onWay(l)[i], 0));
const OWN = { front: Math.max(...total(LAMPS.filter((l) => l.use === 'front'))), back: Math.max(...total(LAMPS.filter((l) => l.use === 'back'))) };
const OWN_SPOT = LAMPS.find((l) => l.use === 'followspot')!;

const sorted = (v: number[]) => [...v].sort((a, b) => a - b);
/** Value below which the share `q` lies. */
const quantile = (v: number[], q: number) => { const s = sorted(v); return s[Math.round((s.length - 1) * q)]; };
const middle = (v: number[]) => (quantile(v, 0.1) + quantile(v, 0.9)) / 2;
const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Where the beam gets to the height of a face, if it comes down within 40 m. */
function landing(l: ShowLamp): Vec3 | null {
  if (l.focus) return l.focus;
  const s = l.dir[2] < -0.05 ? (l.pos[2] - FACE_Z) / -l.dir[2] : -1;
  return s > 0 && s < 40 ? [l.pos[0] + s * l.dir[0], l.pos[1] + s * l.dir[1], FACE_Z] : null;
}

/** `turned` = the audience sits on the other side than the file suggests. */
export function placeRig(rig: ShowRig, turned = false): StageRig {
  const spotAt = rig.lamps.findIndex((l) => SPOT_NAME.test(`${l.name} ${l.type}`));
  // plans with y towards the audience are a mirror image, turning the stage round is a turn by 180°
  const map = ([x, y, z]: Vec3): Vec3 => { const v = rig.mirrored ? -y : y; return turned ? [-x, -v, z] : [x, v, z]; };
  const all = rig.lamps.map((l) => ({ ...l, pos: map(l.pos), dir: map(l.dir), focus: l.focus && map(l.focus) }));
  const rest = all.filter((_, i) => i !== spotAt);

  // the middle of the stage: where the lamps from the front land; without any, the middle of the rig
  const fixed = rest.filter((l) => l.moves !== true || l.focus), lands = fixed.filter((l) => (l.focus ? l.focus[1] - l.pos[1] > 0.5 : l.dir[1] > 0.2)).map(landing).filter((p) => p !== null);
  const depth = rest.map((l) => l.pos[1]), row = rest.length > 0 && quantile(depth, 0.9) - quantile(depth, 0.1) < 3;
  const [cx, cy] = lands.length ? [middle(lands.map((p) => p[0])), quantile(lands.map((p) => p[1]), 0.5)]
    : rest.length ? [middle(rest.map((l) => l.pos[0])), middle(depth) + (row ? 4 : 0)] : [0, 0]; // a single row of lamps hangs in front of the artist
  const here = (p: Vec3): Vec3 => [p[0] - cx, p[1] - cy, p[2]];

  let aimedAt = new Set<string>();
  const make = (l: (typeof rest)[number], id: string): Lamp | null => {
    const pos = here(l.pos), use = pos[1] > 0 ? 'back' : 'front';
    if (dist(pos, [Math.max(-HALF, Math.min(HALF, pos[0])), 0, FACE_Z]) < 1) return null; // stands on the way
    const beam = Math.min(90, l.beam ?? BEAM), field = Math.min(120, Math.max(l.field ?? (l.beam ? beam * 1.5 : FIELD), beam * 1.25));
    const to = (aim: Vec3): Lamp => {
      // light from steeply above hardly reaches a face
      const flat = Math.abs(pos[1]) / Math.max(0.01, Math.hypot(pos[1], pos[2] - FACE_Z));
      return { id, use, kind: 'par', pos, aim, colour: use === 'front' ? (pos[0] < 0 ? WARM : COOL) : Math.abs(pos[0]) > 2.5 ? MAGENTA : BLUE, level: Math.min(1, flat / 0.77), beam, field };
    };
    // a point to aim at that lies in the lamp itself gives no direction
    const focus = l.focus && dist(here(l.focus), pos) > 0.05 ? here(l.focus) : null, dir = Math.hypot(...l.dir) > 1e-6 ? l.dir : [0, 0, -1];
    if (l.moves !== true || focus) {
      // the beam as far as the way of the artist or the floor, whichever comes first
      const d = focus ? focus.map((v, i) => v - pos[i]) : [...dir], n = Math.hypot(d[0], d[1], d[2]);
      const s = [-pos[1] / (d[1] / n), -pos[2] / (d[2] / n)].filter((v) => v > 0.5 && v < 60), far = s.length ? Math.min(...s) : 10;
      const lamp = to([0, 1, 2].map((i) => pos[i] + (d[i] / n) * far) as unknown as Vec3);
      if (Math.max(...onWay(lamp)) > 0.05 * lamp.level || focus || l.moves === false || rig.aimed) return lamp;
    }
    aimedAt.add(id);
    return to([pos[0], 0, FACE_Z]); // spread below, when all of them are known
  };
  const lamps = rest.map((l, i) => make(l, `S${i}`)), kept = lamps.filter((l) => l !== null);
  for (const use of ['front', 'back'] as const) {
    // in the order they hang, evenly across the way
    const spread = kept.filter((l) => l.use === use && aimedAt.has(l.id)).sort((a, b) => a.pos[0] - b.pos[0]);
    spread.forEach((l, i) => { l.aim = [(-1 + (2 * i + 1) / spread.length) * HALF, 0, FACE_Z]; });
    // as strong as on the built-in stage, but no lamp is turned up without end for a bit of spill
    const group = kept.filter((l) => l.use === use), top = Math.max(0, ...total(group)), k = top > 0 ? OWN[use] / top : 0;
    for (const l of group) l.level = Math.min(1.5, l.level * k);
  }
  const lit = new Set(kept.filter((l) => Math.max(...onWay(l)) > 0.003).map((l) => l.id));
  aimedAt = new Set([...aimedAt].filter((id) => lit.has(id)));

  // the followspot is moved by its operator; the circle on the stage is as wide as the built-in one
  const own = spotAt >= 0 ? here(all[spotAt].pos) : null, good = own && own[1] < -3 ? own : null, aim: Vec3 = [0, 0, SPOT_Z];
  const width = (deg: number) => (2 * Math.atan((Math.tan((deg * Math.PI) / 360) * dist(OWN_SPOT.pos, aim)) / dist(good!, aim)) * 180) / Math.PI;
  const spot: Lamp = good ? { ...OWN_SPOT, id: 'S', pos: good, aim, beam: width(OWN_SPOT.beam), field: width(OWN_SPOT.field) } : OWN_SPOT;

  let next = 0;
  return {
    lamps: [...kept.filter((l) => lit.has(l.id)), spot],
    placed: all.map((l, i) => ({ name: l.name, pos: here(l.pos), state: i === spotAt ? (good ? 'spot' : 'dark') : lit.has(`S${next++}`) ? 'used' : 'dark' })),
    used: lit.size, aimed: aimedAt.size, dark: rest.length - lit.size + (own && !good ? 1 : 0),
    guessed: rest.filter((l, i) => lit.has(`S${i}`) && l.beam === undefined).length,
    spot: good ? all[spotAt].name : null,
  };
}

/** Side of the audience: a followspot stands with it. Without one the usual side of the format is taken. */
export function audienceBehind(rig: ShowRig): boolean {
  const i = rig.lamps.findIndex((l) => SPOT_NAME.test(`${l.name} ${l.type}`));
  if (i < 0 || rig.lamps.length < 2) return false;
  const y = quantile(rig.lamps.filter((_, j) => j !== i).map((l) => l.pos[1]), 0.5);
  return (rig.lamps[i].pos[1] > y) !== rig.mirrored;
}
