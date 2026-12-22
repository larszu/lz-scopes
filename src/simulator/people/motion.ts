// Shading simulator: movement of people. Clips are sampled for the two halves of the body on their own, so
// that somebody can sit and talk with the hands; steps follow the speed of walking so that no foot slides.
// No DOM, no three.js scene (test/simPeople.test.ts).

import { Quaternion } from 'three';
import type { Pose } from '../contract';

export interface ClipInfo { n: number; t: number; way: number; hip: number; hipRest: number; fix: number[]; fixQ: number; run: number[]; runQ: number }
export interface PersonInfo {
  verts: number; index: [number, number]; groups: [string, number][]; pos: number; lo: number[]; size: number[]; normal: number; uv: number; uvLo: number[]; uvSize: number[];
  si: number; sw: number; rest: number; hip: number; sex: string;
}
export interface PeopleInfo { bones: string[]; parents: number[]; people: Record<string, PersonInfo>; clips: Record<string, Record<string, ClipInfo>> }

/** A clip in memory: per moving bone n rotations as x y z w, hips in centimetres. */
export class Clip {
  readonly bones: Int16Array; private q: Int16Array; private hip: Float32Array;
  readonly n: number; readonly length: number; readonly hipRest: number;
  /** centimetres per second at normal pace, 0 = on the spot */
  readonly pace: number;
  constructor(readonly name: string, c: ClipInfo, bin: ArrayBuffer, private total: number) {
    this.n = c.n; this.length = c.t; this.hipRest = c.hipRest; this.pace = c.way / c.t;
    this.bones = new Int16Array(total).fill(-1); this.q = new Int16Array((c.fix.length + c.run.length * c.n) * 4); this.hip = new Float32Array(bin, c.hip, c.n * 3);
    this.q.set(new Int16Array(bin, c.runQ, c.run.length * c.n * 4)); this.q.set(new Int16Array(bin, c.fixQ, c.fix.length * 4), c.run.length * c.n * 4);
    c.run.forEach((b, i) => { this.bones[b] = i; }); c.fix.forEach((b, i) => { this.bones[b] = -2 - i; });
    this.moving = c.run.length;
  }
  private moving: number;
  /** Rotation of a bone at a time (loops), false = the clip does not move it. */
  sample(bone: number, time: number, out: Quaternion): boolean {
    if (bone >= this.total) return false;
    const k = this.bones[bone]; if (k === -1) return false;
    if (k < -1) { const i = (this.moving * this.n - k - 2) * 4; out.set(this.q[i], this.q[i + 1], this.q[i + 2], this.q[i + 3]).normalize(); return true; }
    const f = ((time / this.length) % 1 + 1) % 1 * (this.n - 1), a = Math.floor(f), u = f - a, i = (k * this.n + a) * 4, j = (k * this.n + Math.min(this.n - 1, a + 1)) * 4, q = this.q;
    out.set(q[i] + (q[j] - q[i]) * u, q[i + 1] + (q[j + 1] - q[i + 1]) * u, q[i + 2] + (q[j + 2] - q[i + 2]) * u, q[i + 3] + (q[j + 3] - q[i + 3]) * u).normalize();
    return true;
  }
  hips(time: number, out: { x: number; y: number; z: number }) {
    const f = ((time / this.length) % 1 + 1) % 1 * (this.n - 1), a = Math.floor(f), b = Math.min(this.n - 1, a + 1), u = f - a, h = this.hip;
    out.x = h[a * 3] + (h[b * 3] - h[a * 3]) * u; out.y = h[a * 3 + 1] + (h[b * 3 + 1] - h[a * 3 + 1]) * u; out.z = h[a * 3 + 2] + (h[b * 3 + 2] - h[a * 3 + 2]) * u;
  }
}

/** Which clip moves which half of the body in a pose. */
export const POSES: Record<Pose, { lower: string; upper: string }> = {
  stand: { lower: 'idle_neutral_01', upper: 'idle_neutral_01' }, sit: { lower: 'sit_table_idle_neutral_01', upper: 'sit_table_idle_neutral_01' },
  walk: { lower: 'walk_neutral', upper: 'walk_neutral' }, run: { lower: 'run_neutral', upper: 'run_neutral' },
  talk: { lower: 'idle_breathe_01', upper: 'moderate_01' }, talkSit: { lower: 'sit_chair_idle_neutral_01', upper: 'gestic_talk_relaxed_01' }, listenSit: { lower: 'sit_chair_idle_neutral_01', upper: 'gestic_listen_neutral_01' },
  operate: { lower: 'idle_neutral_01', upper: 'work_mid' }, carry: { lower: 'idle_neutral_01', upper: 'idle_breathe_01' }, crouch: { lower: 'crouch_idle', upper: 'crouch_idle' },
  clap: { lower: 'idle_neutral_01', upper: 'claphands_01' }, point: { lower: 'idle_neutral_01', upper: 'gestic_presentation_left_01' }, wave: { lower: 'idle_neutral_01', upper: 'wave_01' },
};
/** From this speed on a person runs (cm/s). */
export const RUN_FROM = 260;
/** Seconds of clip time per second for a walking speed: the steps cover the ground. `leg` = leg length against the one of the clip. */
export const stepRate = (speed: number, pace: number, leg: number) => (pace > 1 ? speed / (pace * leg) : 1);

/** Opening of the mouth while speaking, 0 … 1: syllables with pauses between phrases. `seed` tells people apart. */
export function mouth(t: number, seed: number): number {
  const phrase = Math.sin(t * 0.83 + seed) + Math.sin(t * 1.37 + seed * 2.1), open = Math.max(0, Math.min(1, phrase * 2.2 + 1.5));
  const s = 0.5 + 0.5 * Math.sin(t * 27 + 2.4 * Math.sin(t * 3.1 + seed)), v = 0.55 + 0.45 * Math.sin(t * 9.7 + seed * 1.7);
  return open * s * v;
}
/** Closing of the lids, 0 = open, 1 = shut: a blink of a sixth of a second every three to six seconds. */
export function blink(t: number, seed: number): number {
  const every = 4.4, k = Math.floor((t + seed) / every), at = (Math.sin(k * 12.9898 + seed * 78.233) * 43758.5453) % 1, x = t + seed - k * every - Math.abs(at) * (every - 0.4);
  return x < 0 || x > 0.17 ? 0 : x < 0.06 ? x / 0.06 : 1 - (x - 0.06) / 0.11;
}
