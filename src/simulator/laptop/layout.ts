// Desk-lateral travel is restricted to the clear space between RCP/papers and mug.
// Keep the original depth and yaw: projected screen and base stay physically together.
import { DEVICE_AT, STATIONS } from '../contract';
export const LAPTOP_MIN_X = 68, LAPTOP_MAX_X = 100;
export const LAPTOP_STEP = 8;
export function laptopX(x: number): number { return Math.min(LAPTOP_MAX_X, Math.max(LAPTOP_MIN_X, x)); }
export function laptopView(x: number, together: boolean) {
  const d = laptopX(x) - DEVICE_AT.laptop.p[0], s = STATIONS.laptop;
  if (!together) return { eye: [s.eye[0] + d, s.eye[1], s.eye[2]] as const, at: [s.at[0] + d, s.at[1], s.at[2]] as const, fov: s.fov };
  // Pull the eye back above the operator so the actual picture monitor and laptop
  // share one camera frustum rather than replacing either one with a HUD copy.
  const mid = laptopX(x) / 2;
  return { eye: [mid, 55, 168] as const, at: [mid, 6, 82] as const, fov: 63 };
}
