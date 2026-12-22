// Shading simulator: the concert stage of the exercise "Followspot". No DOM (test/simulator.test.ts).
//
// The picture is mixed from renders (scripts/simulator3d/buehne.py): a panorama of the stage, in which
// the camera pans, and the poses of the artist, each lit from five directions with white light. Light adds
// up linearly, so the lamps in assets/stage.json decide how bright and in which colour each of the five
// shows. Move a lamp in the table and the light on the artist follows; only the lamps you see in the
// background are part of the panorama.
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
 * narrow, so its share is the mean across the face, which lies at `faceX` when the head is turned.
 */
export function lightAt(x: number, spotX: number, lamps: readonly Lamp[] = LAMPS, faceX = x): Light[] {
  const sum = BASES.map(() => [0, 0, 0] as [number, number, number]);
  for (const l of lamps) {
    if (l.use === 'effect') continue;
    const e = l.use === 'followspot' ? [-1, 0, 1].reduce((s, k) => s + lampAt(l, [faceX + k * FACE_HALF * 0.8, 0, FACE_Z], [spotX, 0, SPOT_Z]) / 3, 0) : lampAt(l, [x, 0, FACE_Z]);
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
  const pose = poseAt(t), face = faceOf(pose), x = artistAt(t), light = lightAt(x, spotAt(t), lamps, x + (face[0] + face[2]) / 2 / PPM), out: [number, number, number] = [0, 0, 0];
  for (const [p, f] of pose) for (let b = 0; b < light.length; b++) for (let c = 0; c < 3; c++) out[c] += f * light[b][c] * SKIN[p][b][c];
  return out;
}
/** The same skin in plain white light, half from the left and half from the right: what the colour should look like. */
export const SKIN_WHITE: Light = [0, 1, 2].map((c) => (SKIN[0][LEFT][c] + SKIN[0][RIGHT][c]) / 2) as unknown as Light;

// ------------------------------------------------------------------ picture

/** Per pose: five directions as RGB and the coverage, cut to the part that is not empty. Codes as in scene.ts. */
export interface PosePicture { x: number; y: number; w: number; h: number; data: Uint8Array }
export const CHANNELS = BASES.length * 3 + 1;
export interface StagePictures { /** RGBA */ pano: Uint8ClampedArray; poses: PosePicture[] }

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
    out.push({ x: sx + x0, y: sy + y0, w: cw, h: ch, data });
  }
  return out;
}
/** Coverage from its code: written with the same curve; the lossy files miss full coverage by a few codes. */
const COVER = PLATE_LIN.map((v) => Math.min(1, v / PLATE_LIN[246]));
/** Haze in the beam of the followspot, seen from the camera, as a share of its light. */
const HAZE = 0.014;
/** Table of the circle: entries, and up to which squared distance in m². */
const EDGE = 2048, REACH = 4;
let cover = new Float32Array(0);

/** Codes of one channel under a light: linear value for every code. */
const lit = (light: number) => PLATE_LIN.map((v) => v * light);

/**
 * The picture of the stage at time `t`, written into `out` (640 × 360, or smaller by a whole step). The lamps
 * light the artist; what the panorama shows stays as it was rendered.
 */
export function mixStage(p: StagePictures, t: number, out: Scene, lamps: readonly Lamp[] = LAMPS): Scene {
  const step = PLATE_W / out.w, d = out.data, w = out.w, x = artistAt(t), spotX = spotAt(t), light = lightAt(x, spotX, lamps), cam = pan(read(track.cam, t));
  // circle of the followspot: share of its light by the squared distance from its middle
  const sp = lamps.find((l) => l.use === 'followspot'), edge = new Float32Array(EDGE + 1);
  if (sp) { const throwM = len(sub([spotX, 0, SPOT_Z], sp.pos)); for (let i = 0; i < EDGE; i++) edge[i] = falloff(Math.atan(Math.sqrt((i * REACH) / EDGE) / throwM) * DEG, sp.beam, sp.field); }
  // its place in the picture is taken from the artist, so that it falls on the body where it does on the stage
  const at = middleAt(t), toIndex = EDGE / REACH / PPM ** 2, spotPx = at + (spotX - x) * PPM, spotPy = PLATE_H / 2 - (SPOT_Z - CAM.centre) * PPM;
  const [fr, fg, fb] = sp ? sp.colour.map((c) => c * sp.level) : [0, 0, 0];

  // panorama, moved by whole pixels plus a mix of the two neighbours; over it the haze in the beam, which
  // comes from above and stays as wide as the circle there
  const left = PANO.w / 2 + cam * PPR - PLATE_W / 2, li = Math.floor(left), lf = left - li, a0 = lit(1 - lf), a1 = lit(lf), pano = p.pano, last = PANO.w - 2;
  for (let y = 0, o = 0; y < PLATE_H; y += step) {
    const dy = Math.max(0, y - spotPy) ** 2;
    for (let px = 0; px < PLATE_W; px += step, o += 3) {
      const i = (y * PANO.w + Math.max(0, Math.min(last, li + px))) * 4, e = HAZE * edge[Math.min(EDGE, ((px - spotPx) ** 2 + dy) * toIndex | 0)];
      d[o] = a0[pano[i]] + a1[pano[i + 4]] + e * fr; d[o + 1] = a0[pano[i + 1]] + a1[pano[i + 5]] + e * fg; d[o + 2] = a0[pano[i + 2]] + a1[pano[i + 6]] + e * fb;
    }
  }

  // the artist: one or two poses, each covers the background by its share
  const poses = poseAt(t);
  if (cover.length !== w * out.h) cover = new Float32Array(w * out.h); else cover.fill(0);
  // both are moved so that their faces lie on top of each other, otherwise the mouth shows twice
  const face = faceOf(poses), shift = poses.map(([n]) => [Math.round((face[0] + face[2] - FACE[n][0] - FACE[n][2]) / 2), Math.round(face[1] - FACE[n][1])]);
  poses.forEach(([n, f], k) => {
    const s = p.poses[n]; if (!s) return;
    eachRow(s, at + shift[k][0], shift[k][1], step, w, (i, o, count, jump) => { for (let j = 0, q = o; j < count; j++, i += jump, q++) cover[q] += COVER[s.data[i + 15]] * f; });
  });
  for (let q = 0, o = 0; q < cover.length; q++, o += 3) if (cover[q]) { const k = 1 - cover[q]; d[o] *= k; d[o + 1] *= k; d[o + 2] *= k; }
  poses.forEach(([n, f], k) => {
    const s = p.poses[n]; if (!s) return;
    const v = s.data, tab = (b: number, l: readonly number[]) => [0, 1, 2].map((c) => (b === SPOT ? lit(l[c] * f) : lit(light[b][c] * f)));
    const [lr, lg, lb] = tab(LEFT, []), [rr, rg, rb] = tab(RIGHT, []), [sr, sg, sb] = tab(SPOT, [fr, fg, fb]), [br, bg, bb] = tab(BACK_L, []), [cr, cg, cb] = tab(BACK_R, []);
    eachRow(s, at + shift[k][0], shift[k][1], step, w, (i, q, count, jump, x0, y) => {
      const dy = (y - spotPy) ** 2;
      for (let j = 0, o = q * 3, px = x0; j < count; j++, i += jump, o += 3, px += step) {
        if (!v[i + 15]) continue;
        const e = edge[Math.min(EDGE, ((px - spotPx) ** 2 + dy) * toIndex | 0)];
        d[o] += lr[v[i]] + rr[v[i + 3]] + e * sr[v[i + 6]] + br[v[i + 9]] + cr[v[i + 12]];
        d[o + 1] += lg[v[i + 1]] + rg[v[i + 4]] + e * sg[v[i + 7]] + bg[v[i + 10]] + cg[v[i + 13]];
        d[o + 2] += lb[v[i + 2]] + rb[v[i + 5]] + e * sb[v[i + 8]] + bb[v[i + 11]] + cb[v[i + 14]];
      }
    });
  });
  return out;
}
/** Rows of a pose in the picture: first value and first pixel, number of pixels, values from one to the next, place of the first. */
function eachRow(s: PosePicture, at: number, down: number, step: number, w: number, f: (from: number, pixel: number, count: number, jump: number, x: number, y: number) => void) {
  const left = at + s.x, top = s.y + down, x0 = Math.max(0, Math.ceil(left / step) * step), count = Math.ceil((Math.min(PLATE_W, left + s.w) - x0) / step);
  // the figure goes on below the picture: moved up, its last row is repeated
  const end = s.y + s.h >= PLATE_H ? PLATE_H : Math.min(PLATE_H, top + s.h);
  for (let y = Math.max(0, Math.ceil(top / step) * step); y < end; y += step) f((Math.min(s.h - 1, y - top) * s.w + x0 - left) * CHANNELS, (y / step) * w + x0 / step, count, step * CHANNELS, x0, y);
}

/** Flat pictures without a file: every pose shows only its face in the measured skin colour (for the tests). */
export function plainPictures(): StagePictures {
  const code = (v: number) => Math.round(255 * Math.pow(v / PLATE_LIN[255], 1 / 2.4));
  const poses = FACE.map((r, n) => {
    const x = Math.floor(r[0]) - 3, y = Math.floor(r[1]) - 3, w = Math.ceil(r[2]) + 3 - x, h = Math.ceil(r[3]) + 3 - y, data = new Uint8Array(w * h * CHANNELS).fill(255);
    for (let i = 0; i < data.length; i += CHANNELS) for (let b = 0; b < 5; b++) for (let c = 0; c < 3; c++) data[i + b * 3 + c] = code(SKIN[n][b][c]);
    return { x, y, w, h, data };
  });
  return { pano: new Uint8ClampedArray(PANO.w * PANO.h * 4), poses };
}
