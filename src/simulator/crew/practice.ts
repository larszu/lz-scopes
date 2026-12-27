// Optional crew training incidents, independent of scripted/graded missions. No real device I/O.
import { CAMS, type CamId } from '../contract';
export interface FocusIncident { kind: 'focus'; cam: CamId }
export function crewPractice(seed: number) {
  const initial = ((Math.abs(Math.trunc(seed)) || 1) % 2147483646) + 1;
  let r = initial;
  const random = () => { r = r * 48271 % 2147483647; return r / 2147483647; };
  let enabled = false, remaining = 8, incident: FocusIncident | null = null;
  const reset = () => { enabled = false; incident = null; remaining = 8; r = initial; };
  return {
    get enabled() { return enabled; }, get incident() { return incident; }, reset,
    enable(on: boolean) { if (!on) reset(); else if (!enabled) { enabled = true; remaining = 8; } },
    tick(dt: number): FocusIncident | null {
      if (!enabled || incident) return null;
      remaining -= Math.max(0, dt);
      if (remaining > 0) return null;
      return incident = { kind: 'focus', cam: CAMS[Math.floor(random() * CAMS.length)] };
    },
    /** Wrong-direction pull: focus markedly nearer, only until the matching operator is asked to correct it. */
    focus(cam: CamId, nominal: number) { return incident?.cam === cam ? Math.max(5, nominal * 0.3) : nominal; },
    correct(cam: CamId): boolean {
      if (!enabled || incident?.cam !== cam) return false;
      incident = null; remaining = 35 + random() * 20; return true;
    },
  };
}
