// Desk-lateral travel is restricted to the clear space between RCP/papers and mug.
// Keep the original depth and yaw: projected screen and base stay physically together.
import { DEVICE_AT, STATIONS, type StationId } from '../contract';
export const LAPTOP_MIN_X = 68, LAPTOP_MAX_X = 100;
export const LAPTOP_STEP = 8;
/** All seats around the same shading desk may reposition the laptop. */
export function canMoveLaptop(at: StationId | null): boolean { return at === 'shading' || at === 'rcp' || at === 'laptop' || at === 'router'; }
export const HEAD_TURN_MAX = Math.PI * 65 / 180, HEAD_PITCH_MAX = Math.PI * 35 / 180;
export function seatedLook(yaw: number, pitch: number, dx: number, dy: number) {
  return { yaw: Math.max(-HEAD_TURN_MAX, Math.min(HEAD_TURN_MAX, yaw - dx * 0.004)), pitch: Math.max(-HEAD_PITCH_MAX, Math.min(HEAD_PITCH_MAX, pitch - dy * 0.003)) };
}
export function laptopX(x: number): number { return Math.min(LAPTOP_MAX_X, Math.max(LAPTOP_MIN_X, x)); }
export function laptopView(x: number, together: boolean, aspect = 16 / 9) {
  const d = laptopX(x) - DEVICE_AT.laptop.p[0], s = STATIONS.laptop;
  if (!together) return { eye: [s.eye[0] + d, s.eye[1], s.eye[2]] as const, at: [s.at[0] + d, s.at[1], s.at[2]] as const, fov: s.fov };
  // Pull the eye back above the operator so the actual picture monitor and laptop
  // share one camera frustum rather than replacing either one with a HUD copy.
  const mid = (laptopX(x) - 12) / 2;
  // Preserve the horizontal desk span in portrait without scaling angles linearly.
  const halfHeight = Math.tan(63 * Math.PI / 360) * Math.max(1, 1.72 / Math.max(.25, aspect));
  const fov = Math.min(155, 360 * Math.atan(halfHeight) / Math.PI);
  return { eye: [mid, 55, 168] as const, at: [mid, 6, 82] as const, fov };
}
