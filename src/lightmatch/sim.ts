// Simulated stage for trying the lamp colour match and for its tests: a tungsten key light, an
// LED lamp with three (or four) emitters, a camera white-balanced on the key. The lamp has a
// dimmer curve and reacts late, like a real one. Emitter values are made up, not a product.

import { planckXy } from '../opple/lightScience';
import type { Clock } from '../colormatch/engine';
import type { Lamp, LampValues, Xyz } from './engine';

const fromXyY = (x: number, y: number, Y: number): Xyz => [(x / y) * Y, Y, ((1 - x - y) / y) * Y];
const EMITTERS: Xyz[] = [fromXyY(0.69, 0.305, 0.24), fromXyY(0.19, 0.71, 0.55), fromXyY(0.145, 0.05, 0.07), fromXyY(0.32, 0.335, 0.5)];

/** key light on the white surface */
export function simKey(cct = 3200, Y = 0.4): Xyz { const [x, y] = planckXy(cct); return fromXyY(x, y, Y); }

export class SimLamp implements Lamp {
  /** what was set, and when it becomes visible */
  private steps: { at: number; v: number[] }[];
  sent: LampValues[] = [];
  /** `curve`: exponent of the dimmer curve; `noise`: relative noise of a reading */
  constructor(public params: string[], private clock: Clock, private o: { latency?: number; curve?: number; noise?: number; dead?: string[]; start?: number } = {}) {
    this.steps = [{ at: -Infinity, v: params.map(() => o.start ?? 50) }];
  }
  async set(v: LampValues) {
    this.sent.push({ ...v });
    const last = this.steps[this.steps.length - 1].v;
    this.steps.push({ at: this.clock.now() + (this.o.latency ?? 180), v: this.params.map((p, i) => v[p] ?? last[i]) });
  }
  private seed = 7;
  private rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647 - 0.5; }
  /** light on the white surface */
  xyz(): Xyz {
    const now = this.clock.now(), v = [...this.steps].reverse().find((s) => s.at <= now)!.v, out: Xyz = [0.002, 0.002, 0.002];
    // the last channel can be a master dimmer
    const dim = this.params.indexOf('Dimmer'), master = dim >= 0 ? v[dim] / 100 : 1;
    this.params.filter((p) => p !== 'Dimmer').forEach((p, i) => {
      if (this.o.dead?.includes(p)) return;
      const g = ((v[this.params.indexOf(p)] / 100) ** (this.o.curve ?? 1.15)) * master;
      for (let k = 0; k < 3; k++) out[k] += (EMITTERS[i] ?? EMITTERS[3])[k] * g;
    });
    const nz = this.o.noise ?? 0.002;
    return out.map((c) => c * (1 + nz * this.rnd())) as Xyz;
  }
}
