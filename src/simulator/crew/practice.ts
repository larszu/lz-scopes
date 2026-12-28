// Optional crew training incidents, independent of scripted/graded missions. No real device I/O.
import { CAMS, type CamId, type PedestalMove } from '../contract';

export interface FocusIncident { kind: 'focus'; cam: CamId }
export interface CableIncident { kind: 'cable'; cam: PedestalMove['cam'] }
export type CrewIncident = FocusIncident | CableIncident;
export type CrewRequest = 'status' | CrewIncident['kind'];

const pedestals = ['cam1', 'cam2', 'cam3'] as const;
const ease = (v: number) => v * v * (3 - 2 * v);

export function crewPractice(seed: number) {
  const initial = ((Math.abs(Math.trunc(seed)) || 1) % 2147483646) + 1;
  let r = initial;
  const random = () => { r = r * 48271 % 2147483647; return r / 2147483647; };
  let enabled = false, remaining = 8, incident: CrewIncident | null = null;
  let dolly: PedestalMove | null = null, returning = 0;
  const reset = () => { enabled = false; incident = dolly = null; remaining = 8; returning = 0; r = initial; };
  return {
    get enabled() { return enabled; }, get incident() { return incident; },
    get motion() { return dolly; }, reset,
    enable(on: boolean) { if (!on) reset(); else if (!enabled) { enabled = true; remaining = 8; } },
    // The operator pulls the pedestal back, stops at the snag and waits for
    // the correct radio call. Then finish the move, hold, and push back home.
    // The camera crew yields to a player anywhere along the route.
    tick(dt: number, clear: (id: CamId) => boolean = () => true, physics = dt): CrewIncident | null {
      if (!enabled || incident || !(dt > 0) || !Number.isFinite(dt)) return null;
      physics = Number.isFinite(physics) ? Math.max(0, Math.min(physics, dt)) : 0;
      if (dolly && returning > 0) {
        if (!clear(dolly.cam)) return null;
        returning = Math.max(0, returning - physics);
        const t = 5 - returning;
        const cm = t < 1 ? 34 + 24 * ease(t) : t < 2.5 ? 58 : 58 * (1 - ease((t - 2.5) / 2.5));
        dolly = returning > 0 ? { ...dolly, cm } : null;
        return null;
      }
      if (dolly) {
        if (remaining > 2) {
          const wait = Math.min(remaining - 2, dt);
          remaining -= wait; dt -= wait;
        }
        if (remaining > 2 || !clear(dolly.cam)) return null;
        remaining = Math.max(0, remaining - Math.min(dt, physics));
        dolly = { ...dolly, cm: 34 * ease(1 - remaining / 2), caught: !remaining };
        if (remaining > 0) return null;
        return incident = { kind: 'cable', cam: dolly.cam };
      }
      remaining -= dt;
      if (remaining > 0) return null;
      return incident = { kind: 'focus', cam: CAMS[Math.floor(random() * CAMS.length)] };
    },
    /** Wrong-direction pull: focus markedly nearer, only until the matching operator is asked to correct it. */
    focus(cam: CamId, nominal: number) { return incident?.kind === 'focus' && incident.cam === cam ? Math.max(5, nominal * 0.3) : nominal; },
    correct(cam: CamId, action: CrewRequest = 'focus'): boolean {
      if (!enabled || incident?.cam !== cam || incident.kind !== action) return false;
      // Preserve the first focus exercise. Alternate with one staffed dolly
      // every two incidents, with the original 35–55 s spacing after repair.
      remaining = 35 + random() * 20;
      if (action === 'focus') dolly = { cam: pedestals[Math.floor(random() * pedestals.length)], cm: 0, caught: false };
      else if (dolly) { dolly = { ...dolly, caught: false }; returning = 5; }
      incident = null;
      return true;
    },
  };
}
