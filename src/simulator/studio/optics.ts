// The same rectilinear video model as lz-multicam-planner's bildwinkel,
// lensReach, fov and kameraZiel. The simulator's world and focus use cm.
// Focal length, the 16:9 active gate and the circle of confusion use mm.
import { Vector3, type PerspectiveCamera } from 'three';
import { CHIP_W, viewAngle, type Person } from '../contract';

const ASPECT = 16 / 9;
const CHIP_H = CHIP_W / ASPECT;
const COC = Math.hypot(CHIP_W, CHIP_H) / 1500;
const DEG = 180 / Math.PI;

// Planner reference person (170 cm) and portrait framing factors.
export const shotHeight = { close: 170 * .35, medium: 170 * .6 } as const;

export function frameAt(mm: number, distanceCm: number) {
  const width = distanceCm * CHIP_W / mm;
  return { horizontal: 2 * DEG * Math.atan(CHIP_W / (2 * mm)), vertical: viewAngle(mm), width, height: width / ASPECT };
}

export const focalForWidth = (distanceCm: number, widthCm: number) => distanceCm * CHIP_W / widthCm;
export const focalForHeight = (distanceCm: number, heightCm: number) => focalForWidth(distanceCm, heightCm * ASPECT);

/** Acceptable sharpness interval, measured along the optical axis. */
export function focusRange(mm: number, stop: number, focusCm: number) {
  const hyperfocal = (mm * mm / (stop * COC) + mm) / 10;
  const offset = focusCm - mm / 10;
  const near = focusCm * hyperfocal / (hyperfocal + offset);
  const far = offset >= hyperfocal ? Infinity : focusCm * hyperfocal / (hyperfocal - offset);
  return { near, far };
}

/** Put a world point at a chosen position in the frame (top-left origin),
 * rotating the actual pan/tilt head with zero roll. The offset is measured
 * on the sensor, so zooming or pumping does not change the eye line. */
export function compose(camera: PerspectiveCamera, target: Vector3, mm: number, u: number, v: number) {
  const dx = target.x - camera.position.x, dy = target.y - camera.position.y, dz = target.z - camera.position.z;
  const range = Math.hypot(dx, dy, dz);
  if (range < 1e-6) return 0;
  const right = (u - .5) * CHIP_W / mm, up = (.5 - v) * CHIP_H / mm;
  const depth = range / Math.hypot(right, up, 1);
  // R_y(pan) R_x(tilt) [right, up, -1]. Solve elevation before azimuth.
  const elevation = dy / (depth * Math.hypot(1, up));
  const tilt = Math.asin(Math.max(-1, Math.min(1, elevation))) - Math.atan(up);
  const pan = Math.atan2(-dx, -dz) + Math.atan2(right, Math.cos(tilt) - up * Math.sin(tilt));
  camera.rotation.set(tilt, pan, 0, 'YXZ');
  return depth;
}

/** Resolve the eye bones once. For simpler interchangeable figures fall
 * back to the same head landmark as the simulator's skin measurement. */
export function eyeLine(person: Person) {
  const left = person.root.getObjectByName('Bip01 LEye');
  const right = person.root.getObjectByName('Bip01 REye');
  const other = new Vector3();
  return (out: Vector3) => {
    if (left && right) return left.getWorldPosition(out).lerp(right.getWorldPosition(other), .5);
    person.joint('head', out); out.y += 6;
    return out;
  };
}
