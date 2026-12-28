// A short, opt-in shoulder tap. Only the two performers and a comic accent
// are animated. No access to mixer, lens, intercom incidents or mission state.
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Vector3 } from 'three';
import type { CamId, Person } from '../contract';

type Operator = { id: CamId; p: Pick<Person, 'root' | 'eyes' | 'speaking'> };
type Player = Pick<Person, 'root' | 'reach'>;
type Tap = {
  operator: Operator; player: Player; hand: 'l' | 'r'; side: number;
  shoulder: Vector3; roll: number; elapsed: number;
};
const CONTACT = .36, DURATION = 2.45, COOLDOWN = 8;

/** Approach from behind or alongside a staffed camera, facing the operator.
 * Distances are in studio centimetres. The body blocks keep the figures apart. */
function nearest(operators: readonly Operator[], player: Player, yaw: number) {
  let target: Operator | null = null, best = 65;
  for (const op of operators) {
    const { position, rotation } = op.p.root;
    const dx = player.root.position.x - position.x, dz = player.root.position.z - position.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 1 || distance > best) continue;
    if (dx * Math.sin(yaw) + dz * Math.cos(yaw) < .75 * distance) continue;
    if (dx * Math.sin(rotation.y) + dz * Math.cos(rotation.y) < -8) continue;
    best = distance; target = op;
  }
  return target;
}

export function createSlapstick(operators: readonly Operator[]) {
  // A three-dimensional yellow punctuation mark pops up beside the shoulder.
  // This group stays on the player's layer, outside the broadcast feeds.
  const accent = new Group(), shape = new BoxGeometry(), ink = new MeshBasicMaterial({ color: 0xffcf54 });
  for (const [x, y, width, height, angle] of [[0, 0, 3, 3, 0], [0, 9.5, 3, 11, 0], [-8, 8, 1.6, 6, .61], [8, 8, 1.6, 6, -.61]]) {
    const mark = new Mesh(shape, ink);
    mark.position.set(x, y, 0); mark.rotation.z = angle; mark.scale.set(width, height, 2.4);
    accent.add(mark);
  }
  accent.visible = false;
  let enabled = false, cooldown = 0, active: Tap | null = null;

  function finish(release = true) {
    if (!active) return;
    const { operator, player, hand, roll, elapsed } = active;
    if (release && elapsed < .7) player.reach(hand, null);
    operator.p.root.rotation.z = roll;
    operator.p.speaking(false);
    accent.visible = false;
    active = null;
  }
  function reset() { finish(); enabled = false; cooldown = 0; }

  return {
    accent, reset,
    get enabled() { return enabled; },
    get remaining() { return Math.ceil(cooldown); },
    get reply() { return active && active.elapsed >= CONTACT ? active.operator.id : null; },
    enable(on: boolean, mode: string | undefined) {
      if (!on || mode !== 'free') reset();
      else enabled = true;
    },
    nearby(player: Player, yaw: number) { return enabled ? nearest(operators, player, yaw)?.id ?? null : null; },
    tap(player: Player, yaw: number) {
      if (!enabled || cooldown > 0) return false;
      const operator = nearest(operators, player, yaw);
      if (!operator) return false;
      const { position, rotation } = operator.p.root;
      const dx = player.root.position.x - position.x, dz = player.root.position.z - position.z;
      const side = dx * Math.cos(rotation.y) - dz * Math.sin(rotation.y) < 0 ? -1 : 1;
      const shoulder = new Vector3(side * 17, operator.p.eyes - 21, 10).applyQuaternion(operator.p.root.quaternion).add(position);
      const hand = (shoulder.x - player.root.position.x) * Math.cos(yaw) - (shoulder.z - player.root.position.z) * Math.sin(yaw) < 0 ? 'l' : 'r';
      active = { operator, player, hand, shoulder, side, roll: rotation.z, elapsed: 0 };
      cooldown = COOLDOWN;
      return true;
    },
    /** Called before the regular hand and pan-bar solvers. True once at contact. */
    update(dt: number, player: Player | null, yaw: number, carrying = false) {
      if (!enabled || !(dt > 0)) return false;
      cooldown = cooldown - dt < 1e-6 ? 0 : cooldown - dt;
      if (!active) return false;
      const { operator, hand, side, shoulder, roll, elapsed } = active;
      if (!player || player !== active.player || (elapsed < CONTACT && nearest(operators, player, yaw) !== operator)) {
        // Carrying a chart or cup already assigned new hand targets this frame.
        finish(!carrying); return false;
      }
      active.elapsed += dt;
      const time = active.elapsed, after = time - CONTACT;
      if (time < .7) {
        // Lift the wrist, arc down onto the shoulder and release.
        const arc = Math.min(1, Math.abs(after) / .32);
        const pull = .48 * arc * arc;
        player.reach(hand, [
          shoulder.x + pull * (player.root.position.x - shoulder.x), shoulder.y + 13 * arc,
          shoulder.z + pull * (player.root.position.z - shoulder.z),
        ]);
      } else if (elapsed < .7) player.reach(hand, null);
      if (time >= DURATION) { finish(); return false; }
      if (after < 0) return false;
      operator.p.root.rotation.z = roll + side * .051 * Math.sin(17 * after) * Math.exp(-4.3 * after);
      operator.p.speaking(after > .12 && after < 1.95);
      accent.visible = after < .82;
      accent.position.copy(shoulder); accent.position.y += 25 + 6 * Math.sin(Math.PI * after / .82);
      accent.rotation.y = yaw;
      accent.scale.setScalar(Math.max(0, Math.min(1, after * 12, (.82 - after) * 7)));
      return elapsed < CONTACT;
    },
    dispose() { reset(); accent.removeFromParent(); shape.dispose(); ink.dispose(); },
  };
}
