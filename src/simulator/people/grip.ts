// Desk-space contact in cm. Local Y is the surface normal, Z points back to the
// operator. Only the rendered controls produce these frames, never the pick boxes.
import { Matrix4, Quaternion, Vector3, type Bone, type Object3D } from 'three';

export type Side = 'l' | 'r';
export type GripKind = 'press' | 'pinch' | 'iris' | 'collar' | 'bar' | 'laptop';
export interface Contact {
  kind: GripKind;
  center: Vector3;
  frame: Quaternion;
  radius: number;
  turn: number;
}

export function contact(part: Object3D, kind: GripKind, local: Vector3, radius = 0, turn = 0): Contact {
  return { kind, center: part.localToWorld(local), frame: part.getWorldQuaternion(new Quaternion()), radius, turn };
}

/** Just inside the rounded front edge of the laptop base. */
export function laptopContact(base: Object3D) {
  return contact(base, 'laptop', new Vector3(0, 1.5, 11.6));
}

const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
const palmDown = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(
  new Vector3(0, 0, -1), new Vector3(0, -1, 0), new Vector3(-1, 0, 0),
));

// Measured from the farthest skin vertices in the final phalanx's bind space.
// The two player meshes have different finger lengths. No scaling of the bones.
export const tipLengths = {
  playerM: { index: 2.17, thumb: 2.7 },
  playerF: { index: 2.25, thumb: 2.52 },
};

type Lengths = typeof tipLengths.playerM;
interface GripPose {
  side: Side;
  wrist: Vector3;
  orientation: Quaternion;
  fingers: Quaternion[];
}

function flex(angle: number) { return new Quaternion().setFromAxisAngle(Z, angle); }

// The thumb rotates at the saddle joint and flexes at MCP and IP. Fit only
// anatomically bounded positive bends, preserving the three actual lengths.
function opposition(base: Bone, target: Vector3, side: number, tip: number) {
  const a = base.children[0].position.x, b = base.children[0].children[0].position.x;
  const forward = target.clone().sub(base.position), distance = forward.length();
  forward.normalize();
  const bend = new Vector3(0, 0.3, -side);
  bend.addScaledVector(forward, -bend.dot(forward)).normalize();
  const plane = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(forward, bend, forward.clone().cross(bend)));
  let lo = 0, hi = 2.25;
  for (let i = 0; i < 10; i++) {
    const t = (lo + hi) / 2;
    const x = a + b * Math.cos(0.52 * t) + tip * Math.cos(t);
    const y = b * Math.sin(0.52 * t) + tip * Math.sin(t);
    if (Math.hypot(x, y) > distance) lo = t; else hi = t;
  }
  const pitch = Math.atan2(b * Math.sin(0.52 * hi) + tip * Math.sin(hi), a + b * Math.cos(0.52 * hi) + tip * Math.cos(hi));
  return [plane.multiply(flex(-pitch)), flex(0.52 * hi), flex(0.48 * hi)];
}

/** Build the hand first. The shoulder solver then aims for the wrist needed
 * to put the index pad on the control. */
function gripPose(c: Contact, side: Side, digits: readonly Bone[], lengths: Lengths): GripPose {
  const sign = side === 'r' ? 1 : -1;
  const pressing = c.kind === 'press', bar = c.kind === 'bar', laptop = c.kind === 'laptop';
  const rim = c.kind === 'collar';
  // Fingers roll with the encoder only through a comfortable arc. Its full
  // 270-degree sweep cannot be followed by turning a human wrist that far.
  const roll = Math.tanh(c.turn * 0.8) * 0.45;
  const frame = c.frame.clone().multiply(new Quaternion().setFromAxisAngle(Y, roll + (bar || pressing || laptop ? 0 : sign * 0.16)));
  const orientation = frame.clone().multiply(new Quaternion().setFromAxisAngle(X, pressing ? -0.39 : -0.27)).multiply(palmDown);
  const rotate = (x: number, y: number, z: number) => new Vector3(x, y, z).applyQuaternion(frame).add(c.center);
  // Target the centreline of each distal bone. Offsets account for the
  // thickness of the skin and the raised iris handle inside the black ring.
  const index = pressing ? rotate(0, 0, 0)
    : laptop ? rotate(0, 0.15, 0)
    : rim ? rotate(sign * (c.radius + 0.68), 0.3, 0)
    : rotate(0, bar ? 0.38 : 0.25, -c.radius + 0.02);
  const thumb = pressing || laptop ? null
    : rim ? rotate(-sign * (c.radius - 0.21), 0.05, 1.65)
    : rotate(-sign * 0.6, 0.35, c.radius + (c.kind === 'pinch' ? 0.12 : 0.58));
  const angles = pressing ? [0.24, 0.43, 0.31] : laptop ? [0.5, 0.72, 0.42] : [0.58, 1.15, 0.52];
  const indexBones = angles.map(flex);
  if (rim) indexBones[0].premultiply(new Quaternion().setFromAxisAngle(Y, sign * 0.3));
  const pad = new Vector3(lengths.index, 0, 0);
  for (let i = 2; i >= 0; i--) pad.applyQuaternion(indexBones[i]).add(digits[3 + i].position);
  const wrist = index.clone().sub(pad.applyQuaternion(orientation));
  const fingers = thumb
    ? opposition(digits[0], thumb.clone().sub(wrist).applyQuaternion(orientation.clone().invert()), sign, lengths.thumb)
    : [new Quaternion().setFromAxisAngle(X, sign * 1.2).multiply(flex(0.47)), flex(0.38), flex(0.39)];
  fingers.push(...indexBones);
  for (let finger = 2; finger <= 4; finger++) {
    // A bar is held across the whole hand. At a small dial, curl the other
    // fingers back so they clear the adjacent controls.
    const delta = finger - 2;
    const curl = bar ? [0.49, 1.19, 0.68] : laptop ? [0.18, 0.64, 0.45] : [0.19 + delta * 0.06, 1.4, 1.14];
    fingers.push(...curl.map(flex));
  }
  return { side, wrist, orientation, fingers };
}

/** Pose only the player skeleton. The animation clip has already been sampled;
 * no inverse-kinematics changes are fed back into a controller or its hit box. */
export class DeskGrip {
  private weight = 0;
  private active = false;
  private key = '';
  private target: GripPose | null = null;
  private last: Contact | null = null;
  private readonly digits: Record<Side, Bone[]>;
  constructor(private lengths: Lengths, handL: Bone, handR: Bone) {
    const fingers = (hand: Bone) => Array.from({ length: 5 }, (_, i) => {
      const first = hand.getObjectByName(hand.name.replace('Hand', 'Finger' + i)) as Bone;
      const second = first.children[0] as Bone;
      return [first, second, second.children[0] as Bone];
    }).flat();
    this.digits = { l: fingers(handL), r: fingers(handR) };
  }

  set(c: Contact | null, side: Side, key: string) {
    this.active = c !== null;
    if (!c) return;
    const old = this.last;
    const changing = !!this.target && (this.key !== key || this.target.side !== side || old?.kind !== c.kind);
    if (!this.target || !old || changing) this.weight = 0;
    else if (old.radius === c.radius && old.turn === c.turn && old.center.equals(c.center) && old.frame.equals(c.frame)) return;
    this.last = c;
    this.key = key;
    this.target = gripPose(c, side, this.digits[side], this.lengths);
    return changing;
  }

  reset() {
    this.active = false;
    this.weight = 0;
    this.target = this.last = null;
  }

  advance(dt: number) {
    this.weight = Math.min(1, Math.max(0, this.weight + (this.active ? 6 : -5) * dt));
    if (!this.weight && !this.active) this.target = null;
    return this.target;
  }

  get blend() { return this.weight * this.weight * (3 - 2 * this.weight); }

  /** When the panel is beyond arm's length, lean around the seated hips.
   * Keep the pelvis and leg clip separate from the torso rotation. */
  lean(hip: Bone, shoulder: Bone, reach: number, left: Bone, right: Bone) {
    if (!this.target) return;
    const origin = hip.getWorldPosition(new Vector3());
    const from = shoulder.getWorldPosition(new Vector3()).sub(origin);
    const to = this.target.wrist.clone().sub(origin);
    const deficit = from.distanceTo(to) - reach;
    if (deficit <= 0) return;
    const a = from.length(), b = to.length();
    const angle = Math.acos(Math.min(1, Math.max(-1, (a * a + b * b - reach * reach) / (2 * a * b))));
    const tilt = Math.max(0, Math.min(0.76, from.angleTo(to) - angle));
    const axis = from.clone().cross(to);
    if (axis.lengthSq() < 1e-8) return;
    const rotation = new Quaternion().setFromAxisAngle(axis.normalize(), tilt);
    // Slide slightly on the seat only if the upper body has reached its limit.
    const delta = to.clone().sub(from.applyQuaternion(rotation));
    const excess = Math.max(0, delta.length() - reach);
    delta.y = 0;
    delta.setLength(Math.min(16, excess * 1.1) * this.blend);
    rotation.slerp(new Quaternion(), 1 - this.blend);
    const parent = hip.parent!;
    const q = parent.getWorldQuaternion(new Quaternion());
    const legFrame = left.parent!.getWorldQuaternion(new Quaternion());
    const counter = legFrame.clone().invert().multiply(rotation.clone().invert()).multiply(legFrame);
    hip.position.copy(parent.worldToLocal(origin.add(delta)));
    hip.quaternion.premultiply(q.clone().invert().multiply(rotation).multiply(q));
    // Both thighs are attached to the spine in Rocketbox. Counter-rotate them
    // in the original parent frame so the clip keeps the lower legs upright.
    left.quaternion.premultiply(counter);
    right.quaternion.premultiply(counter);
    hip.updateMatrixWorld(true);
    return true;
  }

  finish(hand: Bone) {
    if (!this.target) return;
    const { orientation, fingers, side } = this.target;
    const q = hand.parent!.getWorldQuaternion(new Quaternion()).invert().multiply(orientation);
    hand.quaternion.slerp(q, this.blend);
    this.digits[side].forEach((b, i) => b.quaternion.slerp(fingers[i], this.blend));
    hand.updateMatrixWorld(true);
  }
}
