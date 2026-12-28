// Shading simulator: walking and the camera behind the shoulder. Pure arithmetic, no three.js and no DOM
// (test/simWalk.test.ts): nobody walks through a wall or a desk and the camera never ends up inside one.

import { FLOOR, GALLERY_Z, ROOMS, type Block, type RoomId, type V3 } from '../contract';

export const RADIUS = 23, SPEED = { walk: 170, run: 400, crouch: 85 } as const;
export interface Walker { x: number; z: number; vx: number; vz: number; /** direction the body faces */ yaw: number; crouch: number }
export const walkerAt = (x: number, z: number, yaw = 0): Walker => ({ x, z, vx: 0, vz: 0, yaw, crouch: 0 });
export const speedOf = (w: Walker) => Math.hypot(w.vx, w.vz);
/** Shortest way from angle a to angle b. */
export const turnTo = (a: number, b: number) => { const d = (b - a) % (2 * Math.PI); return d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d; };

/** Pushes a circle out of every block it touches. */
export function pushOut(x: number, z: number, blocks: readonly Block[], r = RADIUS): [number, number] {
  for (let k = 0; k < 4; k++) {
    let hit = false;
    for (const b of blocks) {
      if (b.top < 12) continue;
      const nx = Math.max(b.x[0], Math.min(b.x[1], x)), nz = Math.max(b.z[0], Math.min(b.z[1], z)), dx = x - nx, dz = z - nz, d = Math.hypot(dx, dz);
      if (d >= r - 1e-6) continue;
      hit = true;
      if (d > 1e-6) { x = nx + (dx / d) * r; z = nz + (dz / d) * r; continue; }
      // the middle is inside: the nearest side is the way out
      const out = [x - b.x[0], b.x[1] - x, z - b.z[0], b.z[1] - z], m = out.indexOf(Math.min(...out));
      if (m === 0) x = b.x[0] - r; else if (m === 1) x = b.x[1] + r; else if (m === 2) z = b.z[0] - r; else z = b.z[1] + r;
    }
    if (!hit) break;
  }
  return [x, z];
}

export interface Wish { /** −1 … 1: right and ahead, seen from the camera */ side: number; ahead: number; run: boolean; crouch: boolean }
/** One step. `look` = yaw of the camera; in the first person the body turns with it. */
export function walk(w: Walker, wish: Wish, look: number, dt: number, blocks: readonly Block[], first = false): Walker {
  const n = Math.min(1, Math.hypot(wish.side, wish.ahead)), top = wish.crouch ? SPEED.crouch : wish.run ? SPEED.run : SPEED.walk;
  let tx = 0, tz = 0;
  if (n > 0.05) { const a = look + Math.atan2(-wish.side, wish.ahead); tx = -Math.sin(a) * top * n; tz = -Math.cos(a) * top * n; }
  const k = 1 - Math.exp(-dt * (n > 0.05 ? 9 : 13)); let vx = w.vx + (tx - w.vx) * k, vz = w.vz + (tz - w.vz) * k; if (Math.hypot(vx, vz) < 1.5 && n <= 0.05) vx = vz = 0;
  // long frames in short steps, so that nobody jumps over a narrow block
  let x = w.x, z = w.z; const steps = Math.max(1, Math.ceil((Math.hypot(vx, vz) * dt) / 10));
  for (let i = 0; i < steps; i++) [x, z] = pushOut(x + (vx * dt) / steps, z + (vz * dt) / steps, blocks);
  const rx = (x - w.x) / Math.max(dt, 1e-4), rz = (z - w.z) / Math.max(dt, 1e-4); if (Math.hypot(rx, rz) < Math.hypot(vx, vz)) { vx = rx; vz = rz; } // a wall takes the speed
  const speed = Math.hypot(vx, vz), to = first ? look : speed > 12 ? Math.atan2(-vx, -vz) : w.yaw, yaw = w.yaw + turnTo(w.yaw, to) * (1 - Math.exp(-dt * (first ? 30 : 11)));
  return { x, z, vx, vz, yaw, crouch: w.crouch + ((wish.crouch ? 1 : 0) - w.crouch) * (1 - Math.exp(-dt * 10)) };
}

export function roomAt(x: number): RoomId {
  if (x < ROOMS.gallery.x[0]) return 'hall';
  if (x < ROOMS.regie.x[0]) return 'gallery';
  return x < ROOMS.regie.x[1] + 4 ? 'regie' : x < ROOMS.studio.x[0] ? 'passage' : 'studio';
}

/** The two passages have different centre lines. Aim through the next portal. */
export function waypoint(x: number, destination: V3): V3 {
  const here = roomAt(x), there = roomAt(destination[0]);
  if (here === there) return destination;
  if (here === 'gallery' && there === 'hall') return [-750, FLOOR, GALLERY_Z];
  if (here === 'passage' && there === 'studio') return [500, FLOOR, 250];
  if (here === 'hall' || here === 'gallery') return [-295, FLOOR, GALLERY_Z];
  if (here === 'studio' || here === 'passage') return [300, FLOOR, 250];
  return there === 'hall' || there === 'gallery' ? [-750, FLOOR, GALLERY_Z] : [500, FLOOR, 250];
}
/** Is a ball of radius r at this point inside a block, a wall or a ceiling? */
export function blocked(x: number, y: number, z: number, blocks: readonly Block[], r: number): boolean {
  const h = ROOMS[roomAt(x)].h; if (y > FLOOR + h - r || y < FLOOR + r) return true;
  for (const b of blocks) if (y - r < FLOOR + b.top && x > b.x[0] - r && x < b.x[1] + r && z > b.z[0] - r && z < b.z[1] + r) return true;
  return false;
}
/** How far the camera can go from `from` in the unit direction `dir`, at most `want`. */
export function boom(from: V3, dir: V3, want: number, blocks: readonly Block[], r = 11): number {
  const step = 4; let d = 0;
  while (d < want) { const n = Math.min(want, d + step); if (blocked(from[0] + dir[0] * n, from[1] + dir[1] * n, from[2] + dir[2] * n, blocks, r)) return d; d = n; }
  return want;
}
/** Direction a camera with this yaw and pitch looks to. */
export const lookDir = (yaw: number, pitch: number): V3 => [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];

/** The walking preference is not the current perspective: a desk ends in an
 * eye view. Keep the entire avatar headed during a camera flight. Only the
 * settled eye view may omit the head; when a moving/third-person camera
 * comes through the head, omit the whole avatar instead of decapitating it. */
export function playerBodyView(third: boolean, seated: boolean, travelling: boolean, headDistance: number, arm: number) {
  const eyeView = !travelling && (seated || !third);
  return { hideHead: eyeView, visible: eyeView || (headDistance >= 42 && !(third && !seated && arm < 42)) };
}
