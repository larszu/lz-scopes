// Shading simulator: the concert stage of the exercise "Followspot". No DOM (test/simulator.test.ts).
//
// The picture is mixed from renders (scripts/simulator3d/buehne.py): a panorama of the stage, in which
// the camera pans, and the poses of the artist, each lit from five directions with white light. Light adds
// up linearly, so the lamps in assets/stage.json decide how bright and in which colour each of the five
// shows. Move a lamp in the table and the light on the artist follows; only the lamps you see in the
// background are part of the panorama.
//
// The followspot is not part of the panorama: its beam in the haze, its circle on what stands behind the
// artist and the shadow of the artist in it are calculated for every picture from the place, the angles and
// the level of the lamp. For that a second panorama holds what the scenery sends back and how far away it is.
//
// Table: metres, x to the right as seen from the audience, y away from the audience, z up, floor = 0.

import table from './assets/stage.json';
import type { Light } from './camera';
import { PLATE_H, PLATE_W, PLATE_LIN, type Rect, type Scene } from './scene';

export type Vec3 = readonly [number, number, number];
export interface Lamp {
  id: string;
  /** front and back light the artist, effect lamps are only part of the panorama, the followspot moves */
  use: 'front' | 'back' | 'effect' | 'followspot';
  kind: string;
  pos: Vec3;
  /** the point the lamp is focused on */
  aim: Vec3;
  /** linear BT.709 */
  colour: Vec3;
  /** light on a white surface that faces the lamp at `aim`, 1 = nominal white; 0 = the lamp is out */
  level: number;
  /** full angles in degrees at half and at a tenth of the level */
  beam: number; field: number;
}
export const LAMPS = table.lamps as unknown as Lamp[];
const CAM = table.camera, PANO = table.pano, PPM = table.pxPerMetre, DIST = -CAM.pos[1];
/** Pixels of the 640 × 360 picture per radian of pan. */
const PPR = PPM * DIST;
const SPRITE = table.sprite, FACE = table.face, SKIN = table.skin as number[][][], CLIPS = table.clips as unknown as Record<'idle' | 'right' | 'left' | 'turnRight' | 'turnLeft', [number, number]>;
/** Height of the face and of the middle of the followspot above the floor. */
export const FACE_Z = 1.59, SPOT_Z = 1.45;

// ------------------------------------------------------------------ light

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const DEG = 180 / Math.PI;

/** Share of the level `angle` degrees off the axis: 1/2 at the edge of the beam, 1/10 at the edge of the field. */
export function falloff(angle: number, beam: number, field: number): number {
  return Math.pow(0.5, Math.pow((2 * angle) / beam, Math.log(Math.log2(10)) / Math.log(field / beam)));
}
/** Light of a lamp on a white surface that faces it at point `p`. */
export function lampAt(l: Lamp, p: Vec3, aim: Vec3 = l.aim): number {
  if (!l.level) return 0;
  const axis = sub(aim, l.pos), d = sub(p, l.pos), la = len(axis), ld = len(d);
  const cos = (axis[0] * d[0] + axis[1] * d[1] + axis[2] * d[2]) / (la * ld);
  return l.level * (la / ld) ** 2 * falloff(Math.acos(Math.min(1, cos)) * DEG, l.beam, l.field);
}

const BASES = table.bases, [LEFT, RIGHT, SPOT, BACK_L, BACK_R] = [0, 1, 2, 3, 4];
/** How much of a lamp goes to which of the rendered directions: linear between the two nearest ones. */
function spread(l: Lamp, x: number): [number, number][] {
  if (l.use === 'followspot') return [[SPOT, 1]];
  // direction of the lamp against the direction of the camera, both seen from the artist; + = from the right
  let a = (Math.atan2(l.pos[0] - x, -l.pos[1]) - Math.atan2(CAM.pos[0] - x, DIST)) * DEG;
  a = ((a + 540) % 360) - 180;
  const front = Math.abs(a) < 90, r = front ? BASES[RIGHT].azimuth : 180 - BASES[BACK_R].azimuth, off = front ? a : Math.sign(a || 1) * (180 - Math.abs(a));
  const f = Math.max(0, Math.min(1, (off + r) / (2 * r)));
  return front ? [[LEFT, 1 - f], [RIGHT, f]] : [[BACK_L, 1 - f], [BACK_R, f]];
}
/** Half the width of the measured part of the face in metres. */
const FACE_HALF = 0.04;
/**
 * Light from each rendered direction on the artist at `x`; the followspot points at `spotX`. Its edge is
 * narrow, so its share is the mean across the face, which lies at `faceX` and `faceZ` in this pose.
 */
export function lightAt(x: number, spotX: number, lamps: readonly Lamp[] = LAMPS, faceX = x, faceZ = FACE_Z): Light[] {
  const sum = BASES.map(() => [0, 0, 0] as [number, number, number]);
  for (const l of lamps) {
    if (l.use === 'effect') continue;
    const e = l.use === 'followspot' ? [-1, 0, 1].reduce((s, k) => s + lampAt(l, [faceX + k * FACE_HALF * 0.8, 0, faceZ], [spotX, 0, SPOT_Z]) / 3, 0) : lampAt(l, [x, 0, FACE_Z]);
    if (e > 1e-4) for (const [b, f] of spread(l, x)) for (let c = 0; c < 3; c++) sum[b][c] += e * f * l.colour[c];
  }
  return sum;
}

// ------------------------------------------------------------------ the way across the stage

/** Seconds of the run; [start, end, from x, to x] of each walk, in between the artist stands. */
export const STAGE_TIME = 45;
const WALKS: [number, number, number, number][] = [
  [4, 9, -1.2, 1.05],      // out of the followspot into the hole of the failed lamp
  [16, 19.5, 1.05, 2.6],   // on to the cool side
  [24.5, 30.5, 2.6, -0.3], // back through the hole
  [35.5, 40, -0.3, -2.3],  // over to the warm side
];
const RAMP = 0.5, TURN = 0.45, CYCLE = 1;
const IDLE_LOOP = 3.4;
/** Way covered after `s` of `d` seconds, 0 … 1: even pace with a soft start and stop. */
function pace(s: number, d: number): number {
  const v = 1 / (d - RAMP);
  if (s < RAMP) return (v * s * s) / (2 * RAMP);
  if (s > d - RAMP) return 1 - (v * (d - s) ** 2) / (2 * RAMP);
  return v * (s - RAMP / 2);
}
export function artistAt(t: number): number {
  let x = WALKS[0][2];
  for (const [a, b, from, to] of WALKS) { if (t < a) break; x = t >= b ? to : from + (to - from) * pace(t - a, b - a); }
  return x;
}

/** One or two poses that are shown together, with their shares. */
export type Pose = [number, number][];
const between = (a: number, b: number, f: number): Pose => (f < 0.02 ? [[a, 1]] : f > 0.98 ? [[b, 1]] : [[a, 1 - f], [b, f]]);
/** Position `q` in a list of poses. */
const along = (list: number[], q: number): Pose => { const i = Math.min(list.length - 2, Math.floor(q)); return between(list[i], list[i + 1], q - i); };
const loop = ([at, n]: [number, number], f: number): Pose => { const q = (((f % 1) + 1) % 1) * n, i = Math.floor(q) % n; return between(at + i, at + ((i + 1) % n), q - Math.floor(q)); };
export function poseAt(t: number): Pose {
  let since = 0;
  for (const [a, b, from, to] of WALKS) {
    if (t < a) return loop(CLIPS.idle, ((t - since) / (a - since)) * Math.max(1, Math.round((a - since) / IDLE_LOOP)));
    if (t < b) {
      const right = to > from, walk = CLIPS[right ? 'right' : 'left'], [t0, n] = CLIPS[right ? 'turnRight' : 'turnLeft'];
      const turn = [CLIPS.idle[0], ...Array.from({ length: n }, (_, i) => t0 + i), walk[0]], s = Math.min(t - a, b - t);
      if (s < TURN) return along(turn, (s / TURN) * (turn.length - 1));
      // whole cycles between the two turns, so that the walk starts and ends in the pose of the turn
      const p = (v: number) => pace(v, b - a), p0 = p(TURN), p1 = p(b - a - TURN);
      return loop(walk, ((p(t - a) - p0) / (p1 - p0)) * Math.max(1, Math.round((Math.abs(to - from) * (p1 - p0)) / CYCLE)));
    }
    since = b;
  }
  return loop(CLIPS.idle, (t - since) / IDLE_LOOP);
}

// The operators of followspot and camera are late: the spot reacts after a moment and moves at a limited pace.
const HZ = 60, SPOT_LATE = 1.4, SPOT_PACE = .42, CAM_LAG = 0.3;
const track = (() => {
  const n = Math.round(STAGE_TIME * HZ) + 2, spot = new Float32Array(n), cam = new Float32Array(n);
  spot[0] = cam[0] = artistAt(0);
  let v = 0;
  for (let i = 1; i < n; i++) {
    const t = i / HZ, want = Math.max(-SPOT_PACE, Math.min(SPOT_PACE, (artistAt(t - SPOT_LATE) - spot[i - 1]) * 2.2));
    v += (want - v) * Math.min(1, 6 / HZ);
    spot[i] = spot[i - 1] + v / HZ;
    cam[i] = cam[i - 1] + (artistAt(t) - cam[i - 1]) * Math.min(1, 1 / (CAM_LAG * HZ));
  }
  return { spot, cam };
})();
const read = (a: Float32Array, t: number) => { const q = Math.max(0, Math.min(a.length - 1.001, t * HZ)), i = Math.floor(q); return a[i] + (a[i + 1] - a[i]) * (q - i); };
export const spotAt = (t: number): number => read(track.spot, t);
const pan = (x: number) => Math.atan2(x - CAM.pos[0], DIST);
/** Middle of the artist in the picture, in whole pixels. */
const middleAt = (t: number) => Math.round(PLATE_W / 2 + (pan(artistAt(t)) - pan(read(track.cam, t))) * PPR);

const faceOf = (pose: Pose): number[] => [0, 1, 2, 3].map((i) => pose.reduce((s, [p, f]) => s + FACE[p][i] * f, 0));
/** Measuring area on the face of the artist, wherever the artist is. */
export function faceRect(t: number): Rect {
  const r = faceOf(poseAt(t)), m = middleAt(t);
  return [(r[0] + m) / PLATE_W, r[1] / PLATE_H, (r[2] + m) / PLATE_W, r[3] / PLATE_H];
}
/** Light the camera gets from this face (linear, before the iris). */
export function skinAt(t: number, lamps: readonly Lamp[] = LAMPS): Light {
  const pose = poseAt(t), face = faceOf(pose), x = artistAt(t), light = lightAt(x, spotAt(t), lamps, x + (face[0] + face[2]) / 2 / PPM, CAM.centre + (PLATE_H - face[1] - face[3]) / 2 / PPM), out: [number, number, number] = [0, 0, 0];
  for (const [p, f] of pose) for (let b = 0; b < light.length; b++) for (let c = 0; c < 3; c++) out[c] += f * light[b][c] * SKIN[p][b][c];
  return out;
}
/** The same skin in plain white light, half from the left and half from the right: what the colour should look like. */
export const SKIN_WHITE: Light = [0, 1, 2].map((c) => (SKIN[0][LEFT][c] + SKIN[0][RIGHT][c]) / 2) as unknown as Light;

// ------------------------------------------------------------------ picture

/** Per pose: five directions as RGB and the coverage, cut to the part that is not empty. Codes as in scene.ts. */
export interface PosePicture { x: number; y: number; w: number; h: number; data: Uint8Array; /** coverage in fields of SHADE pixels, for the shadow */ shade: Float32Array; /** per row the longest run that hides everything: from, to */ core: Int16Array }
export const CHANNELS = BASES.length * 3 + 1;
export interface StagePictures {
  /** RGBA */
  pano: Uint8ClampedArray; poses: PosePicture[];
  /** RGBA, as wide as the panorama: what the scenery sends back under a followspot of level 1; below, at half the size, its distance */
  spot?: Uint8ClampedArray;
}
/** Coverage from its code: written with the same curve; the lossy files miss full coverage by a few codes. */
const COVER = PLATE_LIN.map((v) => Math.min(1, v / PLATE_LIN[246]));
const SHADE = 8;
/** Coverage in fields as wide as the soft edge of the shadow. */
function shadeOf(w: number, h: number, data: Uint8Array): Float32Array {
  const sw = Math.ceil(w / SHADE), out = new Float32Array(sw * Math.ceil(h / SHADE));
  for (let y = 0, i = CHANNELS - 1; y < h; y++) for (let x = 0; x < w; x++, i += CHANNELS) out[((y / SHADE) | 0) * sw + ((x / SHADE) | 0)] += COVER[data[i]] / SHADE ** 2;
  return out;
}

function coreOf(w: number, h: number, data: Uint8Array): Int16Array {
  const out = new Int16Array(h * 2);
  for (let y = 0; y < h; y++) for (let x = 0, from = 0; x <= w; x++) if (x === w || COVER[data[(y * w + x) * CHANNELS + 15]] < 1) { if (x - from > out[y * 2 + 1] - out[y * 2]) { out[y * 2] = from; out[y * 2 + 1] = x; } from = x + 1; }
  return out;
}

/** Poses of one file (RGBA): a row per pose, five directions and the coverage side by side. */
export function cutPoses(rgba: ArrayLike<number>, sheetW: number, first: number): PosePicture[] {
  const { w, h, perFile, count, x: sx, y: sy } = SPRITE, out: PosePicture[] = [];
  for (let r = 0; r < perFile && first + r < count; r++) {
    const at = (x: number, y: number, tile: number) => ((r * h + y) * sheetW + tile * w + x) * 4;
    let x0 = w, x1 = 0, y0 = h;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (rgba[at(x, y, 5)] > 6) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; }
    const cw = x1 - x0 + 1, ch = h - y0, data = new Uint8Array(cw * ch * CHANNELS);
    for (let y = 0, o = 0; y < ch; y++) for (let x = 0; x < cw; x++, o += CHANNELS) {
      for (let b = 0; b < 5; b++) { const i = at(x0 + x, y0 + y, b); data[o + b * 3] = rgba[i]; data[o + b * 3 + 1] = rgba[i + 1]; data[o + b * 3 + 2] = rgba[i + 2]; }
      data[o + 15] = rgba[at(x0 + x, y0 + y, 5) + 1];
    }
    out.push({ x: sx + x0, y: sy + y0, w: cw, h: ch, data, shade: shadeOf(cw, ch, data), core: coreOf(cw, ch, data) });
  }
  return out;
}

/** Light the haze sends to the camera per metre of beam, as a share of the light in it (haze as thick as in the panorama, scattering evenly). */
const HAZE = 0.007;
/** Entries in the table of the circle. */
const EDGE = 2048;
const PITCH = Math.atan2(CAM.centre - CAM.pos[2], DIST), CURTAIN = 6.4;
/** Distance y in metres of the code in the lower part of the followspot panorama. */
const DEPTH = 7 / 255;
/** Where along the view the haze is looked at: y in metres, denser near the artist. */
const SLICES = [-5.4, -4.3, -3.2, -2.2, -1.3, -0.5, 0.4, 1.4, 2.6, 4, 5.5];

/** Values in a grid over the picture, `cell` pixels apart; it moves with the panorama, so that nothing swims when the camera pans. */
class Grid {
  readonly nx: number; readonly ny: number; readonly v: Float32Array; readonly row: Float32Array;
  constructor(readonly cell: number) { this.nx = PLATE_W / cell + 2; this.ny = PLATE_H / cell + 1; this.v = new Float32Array(this.nx * this.ny); this.row = new Float32Array(this.nx); }
  /** Values of one row of pixels into `row`; false = all zero. */
  read(y: number): boolean {
    const g = y / this.cell, i = Math.floor(g), f = g - i, a = i * this.nx, b = f ? a + this.nx : a;
    let any = 0;
    for (let x = 0; x < this.nx; x++) any += this.row[x] = this.v[a + x] * (1 - f) + this.v[b + x] * f;
    return any > 1e-5;
  }
}
const COARSE = 20, FINE = 4, haze = new Grid(COARSE), circle = new Grid(FINE);

/** Share of the light of the followspot by the squared tangent of the angle off its axis, `scale` entries for 1; the last entry is dark. */
interface Edge { lamp: Lamp; table: Float32Array; scale: number }
let edgeNow: Edge | undefined;
function edgeOf(lamp: Lamp): Edge {
  if (edgeNow?.lamp === lamp) return edgeNow;
  const scale = EDGE / (2.4 * Math.tan(lamp.field / 2 / DEG)) ** 2, table = new Float32Array(EDGE + 1);
  for (let i = 0; i < EDGE; i++) table[i] = falloff(Math.atan(Math.sqrt(i / scale)) * DEG, lamp.beam, lamp.field);
  return (edgeNow = { lamp, table, scale });
}
/** Beam in the haze and circle on the scenery: light of the followspot in each cell, before colour and level. */
function followspotLight(l: Lamp, aim: Vec3, left: number, { table, scale }: Edge, spot: Uint8ClampedArray | undefined, shadow: (x: number, z: number) => number) {
  const [sx, sy, sz] = l.pos, d = sub(aim, l.pos), throwM = len(d), ax = d[0] / throwM, ay = d[1] / throwM, az = d[2] / throwM, [cx, cy, cz] = CAM.pos;
  /** light on a surface that faces the lamp, against the one at `aim` */
  const at = (x: number, y: number, z: number) => {
    const vx = x - sx, vy = y - sy, vz = z - sz, along = vx * ax + vy * ay + vz * az, all = vx * vx + vy * vy + vz * vz;
    return along <= 0 ? 0 : table[Math.min(EDGE, ((all / (along * along) - 1) * scale) | 0)] * ((throwM * throwM) / all);
  };
  for (const g of [haze, circle]) {
    const first = Math.floor(left / g.cell) * g.cell, tan = new Float64Array(g.nx), sec = new Float64Array(g.nx);
    for (let i = 0; i < g.nx; i++) { const lon = (first + i * g.cell - PANO.w / 2) / PPR; tan[i] = Math.tan(lon); sec[i] = 1 / Math.cos(lon); }
    for (let j = 0, o = 0; j < g.ny; j++) {
      const up = Math.tan(PITCH + (PLATE_H / 2 - j * g.cell) / PPR);
      for (let i = 0; i < g.nx; i++, o++) {
        const u = first + i * g.cell, dx = tan[i], dz = up * sec[i]; // per metre of y
        const code = spot && u >= 0 && u < PANO.w ? spot[((PANO.h + Math.min(PANO.h / 2 - 1, (j * g.cell) >> 1)) * PANO.w + (u >> 1)) * 4] : 0, y = code ? code * DEPTH : CURTAIN;
        if (g === circle) {
          const x = cx + dx * (y - cy), z = cz + dz * (y - cy), e = at(x, y, z);
          // the shadow of the artist, who stands at y = 0: where the way from the lamp to this point crosses that plane
          const k = -sy / (y - sy);
          g.v[o] = e > 1e-3 && y > 0.3 ? e * (1 - shadow(sx + (x - sx) * k, sz + (z - sz) * k)) : e;
        } else {
          let sum = 0;
          for (let k = 0; k < SLICES.length && SLICES[k] < y; k++) {
            const s = SLICES[k] - cy, to = k + 1 < SLICES.length ? (SLICES[k] + SLICES[k + 1]) / 2 : CURTAIN, from = k ? (SLICES[k - 1] + SLICES[k]) / 2 : cy;
            sum += at(cx + dx * s, SLICES[k], cz + dz * s) * (to - from);
          }
          g.v[o] = sum * HAZE * Math.sqrt(1 + dx * dx + dz * dz);
        }
      }
    }
  }
}

/** Linear value for every code of each channel of a pose under this light, one table after the other. */
function tables(light: readonly Light[], share: number): Float32Array {
  const t = new Float32Array(256 * CHANNELS);
  for (let b = 0; b < BASES.length; b++) for (let c = 0; c < 3; c++) for (let v = 0; v < 256; v++) t[(b * 3 + c) * 256 + v] = PLATE_LIN[v] * light[b][c] * share;
  for (let v = 0; v < 256; v++) t[(CHANNELS - 1) * 256 + v] = COVER[v] * share;
  return t;
}

/** How the picture moves from one pose to the next: half pixels in a grid over the artist. */
const FLOW = table.flow, flowOf = (a: number, b: number): readonly number[] | undefined => (FLOW.pairs as Record<string, number[]>)[`${a}-${b}`];

/**
 * The picture of the stage at time `t`, written into `out` (640 × 360, or smaller by a whole step). The lamps
 * light the artist; what the panorama shows stays as it was rendered, except for the followspot.
 */
export function mixStage(p: StagePictures, t: number, out: Scene, lamps: readonly Lamp[] = LAMPS): Scene {
  const step = PLATE_W / out.w, d = out.data, x = artistAt(t), spotX = spotAt(t), light = lightAt(x, spotX, lamps), cam = pan(read(track.cam, t));
  const poses = poseAt(t).filter(([n]) => p.poses[n]), at = middleAt(t), sp = lamps.find((l) => l.use === 'followspot'), aim: Vec3 = [spotX, 0, SPOT_Z];
  const [fr, fg, fb] = sp ? sp.colour.map((c) => c * sp.level) : [0, 0, 0];

  const n = poses.length, [A, B] = poses.map(([k]) => p.poses[k]), way = n > 1 ? flowOf(poses[0][0], poses[1][0]) : undefined, bend = way ? Math.ceil(Math.max(...way.map(Math.abs)) / 2) + 1 : 0;

  // panorama, moved by whole pixels plus a mix of the two neighbours; over it the followspot
  const left = PANO.w / 2 + cam * PPR - PLATE_W / 2, li = Math.floor(left), lf = left - li, a0 = PLATE_LIN.map((v) => v * (1 - lf)), a1 = PLATE_LIN.map((v) => v * lf), pano = p.pano, spot = p.spot, last = PANO.w - 2;
  const shades = poses.map(([k, f]) => ({ q: p.poses[k], f, sw: Math.ceil(p.poses[k].w / SHADE), sh: Math.ceil(p.poses[k].h / SHADE) }));
  if (sp) followspotLight(sp, aim, left, edgeOf(sp), spot, (qx, qz) => {
    let s = 0;
    for (const { q, f, sw, sh } of shades) {
      const u = ((qx - x) * PPM - q.x) / SHADE - 0.5, v = (PLATE_H / 2 - (qz - CAM.centre) * PPM - q.y) / SHADE - 0.5;
      if (u <= -1 || u >= sw || v <= -1) continue;
      const i = Math.floor(u), j = Math.floor(v), a = Math.min(j, sh - 2) * sw + i, b = Math.min(j + 1, sh - 2) * sw + i, l = i >= 0 ? i + 1 - u : 0, r = i + 1 < sw ? u - i : 0; // the lowest row is only partly filled
      s += f * ((j < 0 ? 0 : ((l && q.shade[a] * l) + (r && q.shade[a + 1] * r)) * (j + 1 - v)) + ((l && q.shade[b] * l) + (r && q.shade[b + 1] * r)) * (v - j));
    }
    return Math.min(1, s);
  });
  const ho = left - Math.floor(left / haze.cell) * haze.cell, co = left - Math.floor(left / circle.cell) * circle.cell, hr = haze.row, cr = circle.row;
  for (let y = 0, o = 0; y < PLATE_H; y += step) {
    const beam = !!sp && haze.read(y), hit = !!sp && !!spot && circle.read(y), row = y * PANO.w;
    // what the artist hides for sure is left out
    let from = 0, to = n ? PLATE_W : 0;
    for (const [k] of poses) {
      const q = p.poses[k];
      for (let j = y - q.y - bend; j <= y - q.y + bend; j++) { if (j < 0) { to = 0; break; } const c = Math.min(q.h - 1, j) * 2; from = Math.max(from, q.core[c] + bend + at + q.x); to = Math.min(to, q.core[c + 1] - bend + at + q.x); }
    }
    from = Math.ceil(from / step) * step; to = Math.floor(to / step) * step;
    // beam and circle change evenly between the points of the finer grid, those of the coarser one fall on them
    for (let px = 0, next = 0, e = 0, de = 0, c = 0, dc = 0; px < PLATE_W; px += step, o += 3, e += de, c += dc) {
      if (px === from && to > from) { o += ((to - from) / step) * 3; px = to; next = 0; if (px >= PLATE_W) break; }
      if (sp && px >= next) {
        const k = ((px + co) / FINE) | 0, f = (px + co) / FINE - k, q = (px + ho) / COARSE, m = q | 0;
        next = (k + 1) * FINE - co;
        if (beam) { de = hr[m + 1] - hr[m]; e = hr[m] + de * (q - m); de *= step / COARSE; }
        if (hit) { dc = cr[k + 1] - cr[k]; c = cr[k] + dc * f; dc *= step / FINE; }
      }
      const i = (row + Math.max(0, Math.min(last, li + px))) * 4;
      let r = a0[pano[i]] + a1[pano[i + 4]] + e * fr, g = a0[pano[i + 1]] + a1[pano[i + 5]] + e * fg, b = a0[pano[i + 2]] + a1[pano[i + 6]] + e * fb;
      if (c > 1e-3) { r += c * fr * PLATE_LIN[spot![i]]; g += c * fg * PLATE_LIN[spot![i + 1]]; b += c * fb * PLATE_LIN[spot![i + 2]]; }
      d[o] = r; d[o + 1] = g; d[o + 2] = b;
    }
  }

  // The artist: one or two poses, each covers the background by its share. Between two poses both pictures are
  // bent towards each other along the way every part of the body takes, otherwise all contours show twice.
  if (!n) return out;
  const fa = poses[0][1], fb2 = n > 1 ? poses[1][1] : 0;
  const all: Light[] = light.map((l, b) => (b === SPOT ? [fr, fg, fb] : l)), TA = tables(all, fa), TB = n > 1 ? tables(all, fb2) : TA, va = A.data, vb = B?.data ?? va;
  const box = [A, B ?? A], x0 = Math.max(0, Math.ceil((at + Math.min(...box.map((s) => s.x)) - bend) / step) * step), x1 = Math.min(PLATE_W, at + Math.max(...box.map((s) => s.x + s.w)) + bend), y0 = Math.max(0, Math.ceil((Math.min(...box.map((s) => s.y)) - bend) / step) * step);
  // the circle of the followspot on the artist, in the plane y = 0
  const spotPx = at + (spotX - x) * PPM, spotPy = PLATE_H / 2 - (SPOT_Z - CAM.centre) * PPM, { table: edge, scale } = sp ? edgeOf(sp) : { table: new Float32Array(EDGE + 1), scale: 0 }, toIndex = sp ? scale / (PPM * len(sub(aim, sp.pos))) ** 2 : 0;
  const G = FLOW.step, gw = FLOW.w, rx = new Float32Array(gw + 1), ry = new Float32Array(gw + 1);
  /** first value of a pose at a place in the picture, -1 = outside; the figure goes on below the picture: its last row is repeated */
  const find = (s: PosePicture, sx: number, sy: number) => (sx < 0 || sx >= s.w || sy < 0 ? -1 : (Math.min(s.h - 1, sy) * s.w + sx) * CHANNELS);
  for (let y = y0; y < PLATE_H; y += step) {
    if (way) {
      const g = Math.max(0, Math.min(FLOW.h - 1.001, (y - FLOW.y) / G)), j = g | 0, f = (g - j) / 2, e = (1 - (g - j)) / 2;
      for (let i = 0; i < gw; i++) { const a = (j * gw + i) * 2, b = a + gw * 2; rx[i] = way[a] * e + way[b] * f; ry[i] = way[a + 1] * e + way[b + 1] * f; }
      rx[gw] = rx[gw - 1]; ry[gw] = ry[gw - 1];
    }
    const dy = (y - spotPy) ** 2;
    for (let px = x0, o = ((y / step) * out.w + x0 / step) * 3; px < x1; px += step, o += 3) {
      let mx = 0, my = 0;
      if (way) { const g = Math.max(0, Math.min(gw - 1, (px - at - FLOW.x) / G)), i = g | 0, f = g - i; mx = rx[i] + (rx[i + 1] - rx[i]) * f; my = ry[i] + (ry[i + 1] - ry[i]) * f; }
      const ia = find(A, px - at - A.x + ((512.5 - fb2 * mx) | 0) - 512, y - A.y + ((512.5 - fb2 * my) | 0) - 512), ib = n > 1 ? find(B, px - at - B.x + ((512.5 + fa * mx) | 0) - 512, y - B.y + ((512.5 + fa * my) | 0) - 512) : -1;
      const ca = ia < 0 ? 0 : va[ia + 15], cb = ib < 0 ? 0 : vb[ib + 15];
      if (!ca && !cb) continue;
      const e = edge[Math.min(EDGE, ((px - spotPx) ** 2 + dy) * toIndex | 0)];
      let k = 1, r = 0, g = 0, b = 0;
      if (ca) {
        k -= TA[3840 + ca];
        r = TA[va[ia]] + TA[768 + va[ia + 3]] + e * TA[1536 + va[ia + 6]] + TA[2304 + va[ia + 9]] + TA[3072 + va[ia + 12]];
        g = TA[256 + va[ia + 1]] + TA[1024 + va[ia + 4]] + e * TA[1792 + va[ia + 7]] + TA[2560 + va[ia + 10]] + TA[3328 + va[ia + 13]];
        b = TA[512 + va[ia + 2]] + TA[1280 + va[ia + 5]] + e * TA[2048 + va[ia + 8]] + TA[2816 + va[ia + 11]] + TA[3584 + va[ia + 14]];
      }
      if (cb) {
        k -= TB[3840 + cb];
        r += TB[vb[ib]] + TB[768 + vb[ib + 3]] + e * TB[1536 + vb[ib + 6]] + TB[2304 + vb[ib + 9]] + TB[3072 + vb[ib + 12]];
        g += TB[256 + vb[ib + 1]] + TB[1024 + vb[ib + 4]] + e * TB[1792 + vb[ib + 7]] + TB[2560 + vb[ib + 10]] + TB[3328 + vb[ib + 13]];
        b += TB[512 + vb[ib + 2]] + TB[1280 + vb[ib + 5]] + e * TB[2048 + vb[ib + 8]] + TB[2816 + vb[ib + 11]] + TB[3584 + vb[ib + 14]];
      }
      d[o] = d[o] * k + r; d[o + 1] = d[o + 1] * k + g; d[o + 2] = d[o + 2] * k + b;
    }
  }
  return out;
}

/** Flat pictures without a file: every pose shows only its face in the measured skin colour (for the tests). */
export function plainPictures(): StagePictures {
  const code = (v: number) => Math.round(255 * Math.pow(v / PLATE_LIN[255], 1 / 2.4));
  const poses = FACE.map((r, n) => {
    const x = Math.floor(r[0]) - 3, y = Math.floor(r[1]) - 3, w = Math.ceil(r[2]) + 3 - x, h = Math.ceil(r[3]) + 3 - y, data = new Uint8Array(w * h * CHANNELS).fill(255);
    for (let i = 0; i < data.length; i += CHANNELS) for (let b = 0; b < 5; b++) for (let c = 0; c < 3; c++) data[i + b * 3 + c] = code(SKIN[n][b][c]);
    return { x, y, w, h, data, shade: shadeOf(w, h, data), core: coreOf(w, h, data) };
  });
  return { pano: new Uint8ClampedArray(PANO.w * PANO.h * 4), poses };
}
