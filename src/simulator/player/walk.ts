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
      if (b.top < 12 || x <= b.x[0] - r || x >= b.x[1] + r || z <= b.z[0] - r || z >= b.z[1] + r) continue;
      const nx = Math.max(b.x[0], Math.min(b.x[1], x)), nz = Math.max(b.z[0], Math.min(b.z[1], z)), dx = x - nx, dz = z - nz, d = Math.hypot(dx, dz);
      // The sweep must start outside even for a sub-pixel overlap. Otherwise
      // the entry time would be negative and the next step could pass through.
      if (d >= r) continue;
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
// Sweep the centre against each rectangle expanded by the player's radius.
// Flat faces meet quarter-circles, so a clear doorway stays its actual width.
function firstContact(x: number, z: number, dx: number, dz: number, blocks: readonly Block[]) {
  const length2 = dx * dx + dz * dz;
  if (length2 < 1e-20) return null;
  const minX = Math.min(x, x + dx) - RADIUS, maxX = Math.max(x, x + dx) + RADIUS;
  const minZ = Math.min(z, z + dz) - RADIUS, maxZ = Math.max(z, z + dz) + RADIUS;
  let time = 1, nx = 0, nz = 0;
  for (const b of blocks) {
    if (b.top < 12 || b.x[0] > maxX || b.x[1] < minX || b.z[0] > maxZ || b.z[1] < minZ) continue;
    if (dx) {
      const wall = dx > 0 ? b.x[0] - RADIUS : b.x[1] + RADIUS;
      const t = (wall - x) / dx, here = z + t * dz;
      if (t >= -1e-9 && t <= time && here >= b.z[0] && here <= b.z[1]) {
        time = Math.max(0, t); nx = -Math.sign(dx); nz = 0;
        continue;
      }
    }
    if (dz) {
      const wall = dz > 0 ? b.z[0] - RADIUS : b.z[1] + RADIUS;
      const t = (wall - z) / dz, here = x + t * dx;
      if (t >= -1e-9 && t <= time && here >= b.x[0] && here <= b.x[1]) {
        time = Math.max(0, t); nx = 0; nz = -Math.sign(dz);
        continue;
      }
    }
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
      const px = x - b.x[i], pz = z - b.z[j];
      const approach = -(px * dx + pz * dz);
      if (approach <= 0) continue;
      const cross = px * dz - pz * dx;
      const disc = RADIUS * RADIUS * length2 - cross * cross;
      if (disc <= 1e-12 * length2) continue; // tangential motion is free
      const t = (approach - Math.sqrt(disc)) / length2;
      if (t < -1e-8 || t > time) continue;
      const ax = px + t * dx, az = pz + t * dz;
      if ((i ? ax < 0 : ax > 0) || (j ? az < 0 : az > 0)) continue;
      time = Math.max(0, t); nx = ax / RADIUS; nz = az / RADIUS;
    }
  }
  return nx || nz ? { time, nx, nz } : null;
}

/** One step. `look` = yaw of the camera; in the first person the body turns with it. */
export function walk(w: Walker, wish: Wish, look: number, dt: number, blocks: readonly Block[], first = false): Walker {
  if (!(dt > 0) || !Number.isFinite(dt)) return w;
  const n = Math.min(1, Math.hypot(wish.side, wish.ahead)), moving = n > .05;
  const top = wish.crouch ? SPEED.crouch : wish.run ? SPEED.run : SPEED.walk;
  const direction = look + Math.atan2(-wish.side, wish.ahead);
  const tx = moving ? -Math.sin(direction) * top * n : 0;
  const tz = moving ? -Math.cos(direction) * top * n : 0;
  const rate = moving ? 9 : 13;
  let { vx, vz, yaw } = w;
  // A moving pedestal or a seat transition can overlap the starting point.
  // Recovery is never counted as player velocity.
  let [x, z] = pushOut(w.x, w.z, blocks);
  // Small time slices follow changes in heading and curved contacts. Sweeps
  // still catch thin obstacles if a stalled renderer exceeds the slice cap.
  const steps = Math.min(120, Math.ceil(dt * 120)), h = dt / steps;
  const blend = -Math.expm1(-rate * h), turn = -Math.expm1(-h * 11);
  for (let i = 0; i < steps; i++) {
    // Exact integral of dv/dt = rate * (target - v). Taking the end velocity
    // for the whole interval would shorten braking at low frame rates.
    let k = blend;
    if (!moving) {
      const speed = Math.hypot(vx, vz);
      if (speed <= 1.5) { vx = vz = 0; break; }
      k = Math.min(blend, 1 - 1.5 / speed);
    }
    let dx = tx * h + (vx - tx) * k / rate, dz = tz * h + (vz - tz) * k / rate;
    vx += (tx - vx) * k;
    vz += (tz - vz) * k;
    if (!moving && k < blend) vx = vz = 0;

    // Move to the first impact, slide for the remaining distance, and test
    // again for a second wall. Only inward speed is lost on contact.
    for (let contact = 0; contact < 4; contact++) {
      const hit = firstContact(x, z, dx, dz, blocks);
      if (!hit) { x += dx; z += dz; break; }
      const { time, nx, nz } = hit;
      x += dx * time; z += dz * time;
      const inward = Math.min(0, vx * nx + vz * nz);
      vx -= inward * nx; vz -= inward * nz;
      const normal = dx * nx + dz * nz;
      dx = (dx - normal * nx) * (1 - time);
      dz = (dz - normal * nz) * (1 - time);
    }
    if (!first && Math.hypot(vx, vz) > 12) yaw += turnTo(yaw, Math.atan2(-vx, -vz)) * turn;
  }
  if (first) yaw += turnTo(yaw, look) * -Math.expm1(-30 * dt);
  const crouch = w.crouch + ((wish.crouch ? 1 : 0) - w.crouch) * -Math.expm1(-dt * 10);
  return { x, z, vx, vz, yaw, crouch };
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
