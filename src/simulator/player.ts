// Shading simulator: where the player stands and where the camera is. Pure arithmetic, no three.js and
// no DOM, so test/player.test.ts can prove it: the body stays in the room and out of the furniture, and
// the camera over the shoulder never ends up inside a wall.
//
// Units are those of the room (world.ts): centimetres, y up, the seat looks towards −z, floor at FLOOR.

export const FLOOR = -78;
/** Eye above the floor: standing, crouching, and sitting on the chair at the desk. */
export const EYE = { stand: 163, crouch: 95, seat: 118 } as const;
/** How far the body may be from the middle of a station before `go` walks it there. */
export const REACH = 70;

/** Inside of the walls, body middle included; the player's shoulders keep RADIUS away from them. */
export const ROOM = { x: [-166, 146], z: [-30, 294] } as const;
export const RADIUS = 26;
/** Footprint of the furniture you cannot walk through: desk with rack and monitor wall. */
export const BLOCKS: readonly Box[] = [{ x: [-88, 62], z: [-40, 22] }];

export interface Box { x: readonly [number, number]; z: readonly [number, number] }
export interface Body {
  /** middle of the body on the floor */
  x: number; z: number;
  /** direction the body faces, radians, 0 = towards −z */
  yaw: number;
  /** 0 = standing, 1 = crouching */
  crouch: number;
  /** on the chair at the desk: the body does not move and the eye is seated */
  seated: boolean;
}

export const bodyAt = (x: number, z: number, yaw = 0): Body => ({ x, z, yaw, crouch: 0, seated: true });

/** Where the player stands to work at a station, and which way they look. */
export const STAND: Record<string, { x: number; z: number; yaw: number }> = {
  seat: { x: -12, z: 56, yaw: 0 },
  monitor: { x: -11, z: 60, yaw: 0 },
  scopes: { x: -12, z: 54, yaw: 0 },
  panel: { x: -13, z: 52, yaw: 0 },
  mixer: { x: -52, z: 50, yaw: 0 },
  router: { x: -58, z: 48, yaw: 0 },
  laptop: { x: 39, z: 54, yaw: 0 },
  room: { x: -8, z: 190, yaw: 0 },
};

/** Eye height above the floor for a body. */
export const eyeHeight = (b: Body): number => (b.seated ? EYE.seat : EYE.stand + (EYE.crouch - EYE.stand) * b.crouch);
/** Height of the eye in room coordinates. */
export const eyeY = (b: Body): number => FLOOR + eyeHeight(b);

const inside = (b: Box, x: number, z: number, pad = 0) => x > b.x[0] - pad && x < b.x[1] + pad && z > b.z[0] - pad && z < b.z[1] + pad;

/** Is this spot free for a standing body? */
export function free(x: number, z: number, blocks: readonly Box[] = BLOCKS): boolean {
  if (x < ROOM.x[0] + RADIUS || x > ROOM.x[1] - RADIUS || z < ROOM.z[0] + RADIUS || z > ROOM.z[1] - RADIUS) return false;
  return !blocks.some((b) => inside(b, x, z, RADIUS));
}

/** One step, sliding along what blocks it: first both axes, then each on its own. */
export function step(b: Body, dx: number, dz: number, blocks: readonly Box[] = BLOCKS): { x: number; z: number } {
  if (free(b.x + dx, b.z + dz, blocks)) return { x: b.x + dx, z: b.z + dz };
  if (dx && free(b.x + dx, b.z, blocks)) return { x: b.x + dx, z: b.z };
  if (dz && free(b.x, b.z + dz, blocks)) return { x: b.x, z: b.z + dz };
  return { x: b.x, z: b.z };
}

/** Steps forward and to the right of the way the head looks, turned into room axes. */
export function move(yaw: number, forward: number, right: number): { dx: number; dz: number } {
  const s = Math.sin(yaw), c = Math.cos(yaw);
  return { dx: -s * forward + c * right, dz: -c * forward - s * right };
}

export type EyeMode = 'first' | 'third';
/**
 * Over the shoulder: the camera stands behind the shoulders, a little higher and to the side. It follows
 * the look only to `tilt` of its angle — at full tilt a glance down at the desk lifted the camera to the
 * ceiling, and the player saw the room from above instead of their own back.
 */
export const THIRD = { back: 155, up: 38, side: 50, near: 45, pivot: 0, tilt: 0.3 } as const;

export interface Shot { x: number; y: number; z: number; yaw: number; pitch: number; /** distance to the head, 0 in the first person */ far: number }

/**
 * Where the camera sits for a body that looks `yaw`/`pitch`. In the first person it is the eye; over the
 * shoulder it swings back along the view and stays inside the room, so a wall behind the player pushes it
 * closer instead of through.
 */
export function shot(b: Body, yaw: number, pitch: number, mode: EyeMode, blocks: readonly Box[] = BLOCKS): Shot {
  const head = { x: b.x, y: eyeY(b), z: b.z };
  if (mode === 'first') return { ...head, yaw, pitch, far: 0 };
  // the camera turns around the shoulders, so the figure sits in the lower half of the picture
  head.y -= THIRD.pivot;
  // opposite the view: looking down puts the camera higher, so the head stays in the middle
  const lean = pitch * THIRD.tilt;
  const back = { x: Math.sin(yaw) * Math.cos(lean), y: -Math.sin(lean), z: Math.cos(yaw) * Math.cos(lean) };
  const side = { x: Math.cos(yaw), z: -Math.sin(yaw) };
  const spot = (far: number) => {
    const off = Math.min(1, far / THIRD.near);
    return {
      x: head.x + back.x * far + side.x * THIRD.side * off,
      y: head.y + back.y * far + THIRD.up * off,
      z: head.z + back.z * far + side.z * THIRD.side * off,
    };
  };
  // as far back as the room allows, from close in outwards; right at a wall the camera slides up to the
  // head and the figure is left out (SEE_FIGURE)
  let far = 0;
  for (let d = 30; d <= THIRD.back; d += 10) {
    const p = spot(d);
    if (!clear(p.x, p.y, p.z, blocks)) break;
    far = d;
  }
  // aim back at the head: the camera stands higher than the eye, so without this it looks over the
  // figure and the player sees ceiling instead of their own shoulders
  const drop = Math.atan2(THIRD.up * Math.min(1, far / THIRD.near) + 8, Math.max(1, far));
  return { ...spot(far), yaw, pitch: pitch - drop, far };
}

/** Room for the camera itself: inside the walls, under the ceiling, not in the furniture. */
function clear(x: number, y: number, z: number, blocks: readonly Box[]): boolean {
  const pad = 14;
  if (x < ROOM.x[0] + pad || x > ROOM.x[1] - pad || z < ROOM.z[0] + pad || z > ROOM.z[1] - pad) return false;
  // the ceiling is at FLOOR + 224; the camera keeps a hand's width below it
  if (y > FLOOR + 214 || y < FLOOR + 36) return false;
  // the desk is low: the camera may look over it
  return !blocks.some((b) => inside(b, x, z, pad) && y < FLOOR + 120);
}

/** Closer than this the camera sits in the neck and the figure would only be in the way. */
export const SEE_FIGURE = 40;

/** Walking cycle 0 … 1 from the way covered, for the legs of the avatar. */
export const gait = (distance: number): number => (distance / 150) % 1;
