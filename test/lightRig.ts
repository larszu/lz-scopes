// Stand-ins for the lamp colour match that are as unfriendly as the real thing: a grandMA3 with one
// selection that anybody can change, a lamp that answers late, fades, rounds and loses packets, and
// a camera that delivers single pictures with delay, noise and – if left on – automatic white
// balance. Used by test/lightmatch.test.ts and e2e/lampmatch.spec.ts.

import { GAMUTS, inv3, mul3, rgbToXyzMatrix } from '../src/color';
import { type Lamp, LampError, type LampValues, type Xyz } from '../src/lightmatch/engine';
import { simKey } from '../src/lightmatch/sim';

export const RGB = ['ColorRGB_R', 'ColorRGB_G', 'ColorRGB_B'], RGBD = [...RGB, 'Dimmer'];
interface Now { now(): number }
const xyY = (x: number, y: number, Y: number): Xyz => [(x / y) * Y, Y, ((1 - x - y) / y) * Y];
const LED: Xyz[] = [xyY(0.69, 0.305, 0.24), xyY(0.19, 0.71, 0.55), xyY(0.145, 0.05, 0.07)];
const TO_RGB = inv3(rgbToXyzMatrix(GAMUTS['709'])), TO_XYZ = rgbToXyzMatrix(GAMUTS['709']);

/**
 * The command line of a grandMA3 as its manual describes it: Fixture … selects, Attribute … At …
 * and Off Absolute Attribute … act on whatever is selected, Echo writes into the Command Line
 * History. A command that fails changes nothing, the ones after it still run (the manual does not
 * say; this is the dangerous reading).
 */
export class FakeMa3 {
  selection: number[] = [];
  programmer = new Map<number, LampValues>();
  errors: string[] = [];
  history: string[] = [];
  /** values were given to the selection: the next fixture starts a new one instead of adding to it */
  private used = false;
  /** `cells`: fixtures whose colour is in their subfixtures, `Fixture 101` alone does not reach it */
  constructor(private patched: number[], private cells: number[] = []) {}
  exec(line: string) {
    for (const c of line.split(';').map((s) => s.trim())) {
      const fix = /^Fixture (.+)$/i.exec(c), at = /^Attribute "(\w+)" At Absolute PercentFine (\d+(?:\.\d+)?)$/i.exec(c), off = /^Off Absolute Attribute "(\w+)"$/i.exec(c), echo = /^Echo "([^"]*)"$/i.exec(c);
      if (at || off) this.used = true;
      if (/^ClearSelection$/i.test(c)) this.selection = [];
      else if (echo) this.history.push(echo[1]);
      else if (fix) {
        // after a dot "+" goes on one level down (release notes 1.4): other fixtures are not reached
        const parts = fix[1].split('+'), dot = parts.findIndex((p) => /\.\s*$/.test(p));
        if (dot >= 0 && dot < parts.length - 1) this.errors.push(c);
        const list = parts.slice(0, dot < 0 ? undefined : dot + 1).flatMap((p) => {
          const all = /\.\s*$/.test(p), [a, b] = p.replace(/\.\s*$/, '').split(/thru/i).map(Number);
          return Array.from({ length: (b || a) - a + 1 }, (_, i) => a + i).filter((n) => this.patched.includes(n) && (all || !this.cells.includes(n)));
        });
        if (list.length) this.selection = this.used ? list : [...new Set([...this.selection, ...list])]; else this.errors.push(c);
        this.used = false;
      } else if (at) for (const n of this.selection) this.programmer.set(n, { ...this.programmer.get(n), [at[1]]: Number(at[2]) });
      else if (off) for (const n of this.selection) { const v = { ...this.programmer.get(n) }; delete v[off[1]]; this.programmer.set(n, v); }
      else this.errors.push(c);
    }
  }
  /** fixtures among `list` that carry a value */
  touched = (list: number[]) => list.filter((n) => Object.keys(this.programmer.get(n) ?? {}).length > 0);
}

export interface RigOptions {
  /** ms until the lamp starts to follow, then linear fade (desk) or smoothing (lamp) */
  latency?: number; fade?: number; smooth?: number;
  curve?: number; bits?: number; flicker?: number;
  /** how much light it gives, 1 = the usual lamp */
  strength?: number;
  /** the user profile counts in CMY: 0 % = open */
  invert?: boolean;
  /** with a dimmer of its own, which always counts upwards */
  dimmer?: boolean;
  /** its curve (default: that of the colours), and ms it answers later than them – below 0: earlier */
  dim?: (v: number) => number; dimLate?: number;
  /** white source with cyan, magenta and yellow flags instead of LEDs */
  cmy?: boolean;
  /** nothing arrives, or every n-th command is lost */
  deaf?: boolean; loseEvery?: number;
}
/** Lamp behind a desk; can be asked for any moment. */
export class Rig implements Lamp {
  readonly params: string[];
  readonly master?: string;
  sent: LampValues[] = [];
  private seg: { t0: number; from: number[]; to: number[] }[];
  constructor(private clock: Now, private o: RigOptions = {}, before = 50) {
    this.params = o.dimmer ? RGBD : RGB;
    if (o.dimmer) this.master = 'Dimmer';
    const v = this.params.map(() => before);
    this.seg = [{ t0: -1e9, from: v, to: v }];
  }
  private at(t: number): number[] {
    const { dimLate: late } = this.o;
    if (!late) return this.all(t);
    const dim = this.all(t - Math.max(0, late))[3];
    return [...this.all(t + Math.min(0, late)).slice(0, 3), dim];
  }
  private all(t: number): number[] {
    const s = [...this.seg].reverse().find((q) => q.t0 <= t)!, dt = t - s.t0;
    const k = this.o.smooth ? 1 - Math.exp(-dt / this.o.smooth) : this.o.fade ? Math.min(1, dt / this.o.fade) : 1;
    return s.from.map((v, i) => v + (s.to[i] - v) * k);
  }
  async set(v: LampValues) {
    this.sent.push({ ...v });
    if (this.o.deaf || (this.o.loseEvery && this.sent.length % this.o.loseEvery === 0)) return;
    const t0 = this.clock.now() + (this.o.latency ?? 60), q = this.o.bits ? 2 ** this.o.bits - 1 : 0;
    this.seg.push({ t0, from: this.all(t0), to: this.params.map((p) => (q ? (Math.round((v[p] / 100) * q) / q) * 100 : v[p])) });
  }
  light(t = this.clock.now()): Xyz {
    const all = this.at(t).map((v) => v / 100), dim = this.o.dimmer ? (this.o.dim ?? ((v: number) => v ** (this.o.curve ?? 1.6)))(all[3]) : 1;
    let g = all.slice(0, 3);
    if (this.o.invert) g = g.map((v) => 1 - v);
    if (this.o.flicker) g = g.map((v, i) => v * (1 + this.o.flicker! * Math.sin(2 * Math.PI * (2.7 + i * 0.6) * t / 1000)));
    return (this.o.cmy ? flagLight(g) : ledLight(g, this.o.curve)).map((v) => (v - 0.002) * (this.o.strength ?? 1) * dim + 0.002) as Xyz;
  }
}
/** light of a three-colour LED on the white surface, channels 0…1 */
export function ledLight(g: number[], curve = 1.6): Xyz {
  return [0, 1, 2].map((k) => g.reduce((s, v, i) => s + LED[i][k] * Math.max(0, v) ** curve, 0.002)) as Xyz;
}
function flagLight(g: number[]): Xyz {
  // each flag also takes a little of the other bands
  const D = [[0.95, 0.25, 0.1], [0.1, 0.95, 0.3], [0.02, 0.1, 0.95]], band = [xyY(0.62, 0.36, 0.28), xyY(0.31, 0.6, 0.6), xyY(0.15, 0.07, 0.08)];
  return [0, 1, 2].map((k) => band.reduce((s, b, i) => s + b[k] * g.reduce((p, v, f) => p * (1 - D[f][i] * (1 - v)), 1), 0.002)) as Xyz;
}

export interface CamOptions {
  fps?: number; delay?: number; noise?: number;
  /** the key light is still on, or other light (Y at 6500 K) is on the surface – from `ambientAt` on, so not in the reference */
  key?: boolean; ambient?: number; ambientAt?: number;
  /** automatic white balance: time constant in ms; `adapted`: it has already settled on the lamp */
  awb?: number; adapted?: boolean;
  /** … and ms for which a new colour has to stay before it regulates */
  awbWait?: number;
  /** automatic exposure: time constant in ms; brings every picture to the brightness of the key light */
  ae?: number;
  /** the picture stops at this time, for good or for a while */
  stallAt?: number; stallFor?: number;
  /** curve steeper than its signal claims, with a knee */
  curve?: boolean;
  /** Rec. 709 curve, as most cameras have it, while the app takes the signal for gamma 2.4 */
  rec709?: boolean;
}
/** Camera on the white surface, balanced on the key light. The same picture always reads the same. */
export class Cam {
  private gain = [1, 1, 1];
  private iris = 1;
  /** the last picture both automatics have seen */
  private k: number | null = null;
  /** the light the automatic waits on, and since when */
  private calm: { c: Xyz; k: number } | null = null;
  constructor(private clock: Now, private lamp: { light(t: number): Xyz }, private o: CamOptions = {}) {}
  /** number of the picture that has arrived */
  seq = (): number => {
    let t = this.clock.now();
    const { stallAt: s, stallFor = Infinity } = this.o;
    if (s !== undefined && t > s && t < s + stallFor) t = s;
    return Math.floor((t - (this.o.delay ?? 0)) / this.dt);
  };
  private get dt() { return 1000 / (this.o.fps ?? 25); }
  /** one of its channels is at the end stop, as blue often is with LEDs on a camera balanced on tungsten */
  clipped = false;
  /** no channel above 8 % signal, see src/lightmatch/measure.ts */
  dark = false;
  private shown(light: Xyz): Xyz {
    const key = mul3(TO_RGB, simKey()), rgb = mul3(TO_RGB, light).map((v, i) => { const w = (v / key[i]) * 0.45; return this.o.rec709 ? oetf709(w) ** 2.4 : this.o.curve ? knee(w) : w; });
    this.clipped = Math.max(...rgb) > 0.96; this.dark = Math.max(...rgb) < 0.08 ** 2.4;
    return mul3(TO_XYZ, rgb.map((v) => Math.min(1, v))) as Xyz;
  }
  /** what the reference measurement gave: the key light on the same surface */
  reference = (): Xyz => this.shown(this.o.ambient && this.o.ambientAt === undefined ? add(simKey(), simKey(6500, this.o.ambient)) : simKey());
  /** a reading for the loop: overexposed or too dark is an error unless any level will do */
  measure = (anyLevel = false): Xyz => { const c = this.read(); if (this.clipped && !anyLevel) throw new LampError('clipped'); if (this.dark && !anyLevel) throw new LampError('dark'); return c; };
  /** a changed colour has stayed for `awbWait` */
  private settled(s: Xyz): boolean {
    if (!this.o.awbWait) return true;
    if (!this.calm || s.some((v, j) => Math.abs(v / s[1] - this.calm!.c[j] / this.calm!.c[1]) > 0.02)) this.calm = { c: s, k: this.k! };
    return (this.k! - this.calm.k) * this.dt >= this.o.awbWait;
  }
  read = (): Xyz => {
    const k = this.seq(), key = simKey();
    const scene = (i: number): Xyz => { const l = this.lamp.light(i * this.dt); return this.o.key ? add(l, key) : this.o.ambient && i * this.dt >= (this.o.ambientAt ?? -Infinity) ? add(l, simKey(6500, this.o.ambient)) : l; };
    const { ae, awb } = this.o, ideal = (l: Xyz) => l.map((v, j) => (key[j] / key[1]) / (v / l[1]));
    if (this.k === null) { this.k = k; if (this.o.adapted) this.gain = ideal(scene(k)); }
    if (ae || awb) for (; this.k < k; this.k++) {
      const s = scene(this.k);
      if (ae) this.iris += (Math.max(0.25, Math.min(4, key[1] / Math.max(1e-3, s[1]))) - this.iris) * Math.min(1, this.dt / ae);
      // held in the dark, as cameras do
      if (awb && s[1] > 0.02 && this.settled(s)) this.gain = ideal(s).map((g, j) => this.gain[j] + (g - this.gain[j]) * Math.min(1, this.dt / awb));
    }
    const rnd = (j: number) => { const x = Math.sin(k * 12.9898 + j * 78.233) * 43758.5453; return x - Math.floor(x) - 0.5; };
    return this.shown(scene(k).map((v, j) => v * this.gain[j] * this.iris) as Xyz).map((v, j) => v * (1 + 2 * (this.o.noise ?? 0.002) * rnd(j))) as Xyz;
  };
}
const knee = (v: number) => { const w = Math.max(0, v) ** 1.1; return w > 0.6 ? 0.6 + (w - 0.6) * 0.4 : w; };
const oetf709 = (w: number) => Math.max(0, w < 0.018 ? 4.5 * w : 1.099 * w ** 0.45 - 0.099);
const add = (a: Xyz, b: Xyz) => a.map((v, i) => v + b[i]) as Xyz;
