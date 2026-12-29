// Floor-mounted triangular jib with an underslung, independently panning
// head. The four camera marks are fixed optics references in both venues.
import { CatmullRomCurve3, Euler, Group, Mesh, TubeGeometry, Vector3, type MeshBasicMaterial, type Texture } from 'three';
import { FLOOR, type Block, type People, type Person, type V3 } from '../contract';
import { supportKit } from './supports';
import type { Kit } from '../kit';

const run = 218, fulcrum = 184, yaw = .9;
const headDrop = 79;
const armEnd = 74, handleZ = 91, operatorZ = 128;
const sin = Math.sin(yaw), cos = Math.cos(yaw);

function dolly(k: Kit) {
  k.rod('graphite', 13, 9, 8, 0, 9, 0).rod('black', 13, 12, 13, 0, fulcrum - 35, 0)
    .rod('alloy', 10, 10, 4, 0, fulcrum - 22, 0).rod('black', 12, 12, 5, 0, fulcrum - 18, 0);
  for (const turn of [Math.PI, Math.PI / 3, -Math.PI / 3]) {
    const s = Math.sin(turn), c = Math.cos(turn);
    const pt = (r: number, y: number, lateral = 0) => [r * s + lateral * c, y, r * c - lateral * s];
    k.box('graphite', 10, 6, 48, 24 * s, 9, 24 * c, { turn })
      .rod('rim', 7.5, 6, 5, 49 * s, 11, 49 * c)
      .bar('black', 6, pt(49, 6, -4), pt(49, 6, 4), 16)
      .bar('alloy', 2, pt(49, 6, -5), pt(49, 6, 5))
      .box('signal', 5, 1, 5, 53 * s, 14, 53 * c, { turn })
      .bar('alloy', 2.45, pt(45, 16), pt(24, 94))
      .bar('black', 3.8, pt(30, 70), pt(27, 80))
      .bar('graphite', 1.65, pt(29, 73), pt(0, 56));
    for (const side of [-1, 1]) k.bar('graphite', 2.15, pt(29, 74, side * 2.5), pt(8, fulcrum - 26, side * 4.5));
    for (const [radius, y] of [[28, 76], [18, 113], [10, 147]]) {
      k.box('rim', 12, 3.8, 5.5, s * radius, y, c * radius, { turn });
    }
  }
  k.rod('black', 3.3, 3.3, 8, 0, 52, 0);
  for (const side of [-1, 1]) {
    k.box('graphite', 3, 22, 16, side * 12, fulcrum - 16, 0)
      .bar('alloy', 5, [side * 12, fulcrum, 0], [side * 15, fulcrum, 0], 20);
  }
}

// Three longitudinal rails in triangular section, cross-braced on all faces.
// A pair of parallel lines between the sheaves keeps the front carriage level.
function boom(k: Kit, rise: number) {
  const pitch = Math.atan2(rise, run), front = -Math.hypot(run, rise);
  const rear = armEnd / Math.cos(pitch);
  const pt = (x: number, y: number, z: number) => [x, fulcrum + y * Math.cos(pitch) - z * Math.sin(pitch),
    y * Math.sin(pitch) + z * Math.cos(pitch)];
  const corners = [[-8, -5], [8, -5], [0, 9]];
  for (const [x, y] of corners) k.bar('graphite', 1.8, pt(x, y, front), pt(x, y, rear), 10);
  const step = (rear - front) / 14;
  for (let i = 0; i <= 14; i++) {
    const z = front + i * step;
    corners.forEach(([x, y], side) => {
      const [a, b] = corners[(side + 1) % 3];
      k.bar(i % 5 === 0 ? 'alloy' : 'rim', i % 5 === 0 ? 1.45 : .8, pt(x, y, z), pt(a, b, z), 7);
      if (i < 14) k.bar('graphite', .92, pt(x, y, z), pt(a, b, z + step), 7);
    });
  }
  for (const z of [0, front]) {
    k.bar('black', 9.5, pt(-10, 0, z), pt(10, 0, z), 24)
      .bar('alloy', 2, pt(9, 0, z), pt(16, 0, z), 12)
      .bar('rim', 7, pt(15, 0, z), pt(18, 0, z), 24)
      .bar('alloy', 3, pt(18, 0, z), pt(19, 0, z))
      .bar('signal', 1.7, pt(19, 0, z), pt(19.5, 0, z));
  }
  for (const h of [6.8, -6.8]) {
    k.bar('alloy', .28, pt(16, h, front), pt(16, h, 0), 6)
      .bar('black', .77, pt(16, h, -43), pt(16, h, -32), 8);
  }
  // Weighted tail. Each disc has a narrow hub and a retaining collar.
  k.bar('alloy', 1.8, pt(-33, 0, rear), pt(33, 0, rear));
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const x = 10 + i * 4.5;
      k.bar('black', i === 3 ? 11 : 14, pt(s * x, 0, rear), pt(s * (x + 4), 0, rear), 24);
      k.bar('rim', 6, pt(s * (x + 4), 0, rear), pt(s * (x + 4.5), 0, rear), 16);
    }
    k.bar('signal', 3.2, pt(s * 28, 0, rear), pt(s * 30, 0, rear));
  }
  const cable = new CatmullRomCurve3([front, front + 26, front / 2, -12, rear - 12, rear + 6]
    .map(z => new Vector3().fromArray(pt(-10, z === front / 2 ? -13 : -6, z))));
  k.add('black', new TubeGeometry(cable, 30, .65, 5));
}

// The reach solver targets the wrist. The actual point of contact is between
// the thumb and middle knuckle. Compensate for small shoulder movements when
// the operator turns to the monitor. Never displace the wrist beyond a palm.
function grip(person: Person, side: 'l' | 'r', target: V3) {
  const name = 'Bip01 ' + side.toUpperCase() + ' Finger';
  const thumb = person.root.getObjectByName(name + '0'), knuckle = person.root.getObjectByName(name + '2');
  const contact = new Vector3(...target), error = new Vector3(), finger = new Vector3();
  const wrist = new Vector3(...target), offset = new Vector3();
  const point: [number, number, number] = [...target];
  let age = 0;
  return {
    reach() { person.reach(side, wrist.copy(contact).add(offset).toArray(point)); },
    settle(dt: number) {
      age += dt;
      if (!thumb || !knuckle || age < .5 || dt <= 0) return;
      const palm = thumb.getWorldPosition(error).lerp(knuckle.getWorldPosition(finger), .5);
      offset.addScaledVector(palm.sub(contact), -(1 - Math.exp(-dt * 13))).clampLength(0, 10);
    },
  };
}

export function createJib(env: Texture | null, root: Group, blocks: Block[], tip: V3,
  screen: Mesh, people?: People) {
  const [x, y, z] = tip, k = supportKit(env);
  const rise = y + headDrop - FLOOR - fulcrum;
  const origin = new Vector3(x + run * sin, FLOOR, z + run * cos);
  const world = (dx: number, dy: number, dz: number): V3 => [
    origin.x + dx * cos + dz * sin, FLOOR + dy, origin.z - dx * sin + dz * cos,
  ];
  const block = (at: V3, r: number, top: number) => blocks.push({
    x: [at[0] - r, at[0] + r], z: [at[2] - r, at[2] + r], top,
  });

  k.root.name = 'jib-dolly';
  k.root.position.copy(origin);
  k.root.rotation.y = yaw;
  root.add(k.root);
  dolly(k);
  boom(k, rise);
  const tail = fulcrum - rise * armEnd / run;
  const handles = 118, display = 148;
  k.box('graphite', 28, 11, 14, 0, tail - 6, armEnd)
    .bar('rim', 2, [0, tail, armEnd], [0, handles - 6, handleZ])
    .bar('black', 1.7, [-20, handles - 6, handleZ], [20, handles - 6, handleZ])
    .bar('graphite', 1.4, [0, tail, armEnd], [0, display, armEnd])
    .box('black', 29, 18, 4, 0, display - 9, armEnd)
    .box('rim', 29, .55, 8, 0, display + 9, armEnd + 2);
  for (const side of [-1, 1]) {
    const x = side * 20;
    k.box('graphite', 6, 6, 7, x, handles - 8, handleZ)
      .bar('black', 1.8, [x, handles - 3, handleZ], [x, handles + 7, handleZ])
      .rod('signal', .95, .95, 1.1, x, handles + 7, handleZ);
    k.bar('black', .45, [x, handles - 7, handleZ], [0, tail - 5, armEnd]);
  }
  k.bar('alloy', 2, [-22, handles + 1, handleZ], [-25, handles + 1, handleZ]);
  for (let i = 0; i < 6; i++) k.box(i === 0 ? 'signal' : 'rim', 1.6, .48, .3, -6 + 2.2 * i, display - 8.2, armEnd + 2);
  k.build();
  // Pan the yoke around the vertical line through the sheave, never the boom.
  const yoke = new Group();
  yoke.name = 'jib-yoke';
  yoke.position.set(0, fulcrum + rise - headDrop, -run);
  k.root.add(yoke);
  k.rod('black', 5.8, 5.8, 11, 0, headDrop - 13, 0, 20)
    .rod('alloy', 6, 6, 1.1, 0, headDrop - 10, 0)
    .box('graphite', 25, 4, 7, 9, headDrop - 16, 0)
    .box('graphite', 4, headDrop - 9, 7, 19, -5, 0)
    .bar('rim', 3.7, [0, 0, 0], [21, 0, 0])
    .bar('black', 6.2, [20, 0, 0], [24, 0, 0], 18)
    .bar('alloy', 2.5, [24, 0, 0], [25, 0, 0])
    .box('black', 5, 12, 8, 22, 4, 0);
  k.build({ into: yoke });
  const monitor = new Mesh(screen.geometry, screen.material as MeshBasicMaterial);
  monitor.name = 'jib-return-screen';
  monitor.position.set(...world(0, display, armEnd + 2.1));
  monitor.rotation.y = yaw;
  monitor.scale.setScalar(1.55);
  root.add(monitor);
  const seat = world(0, 0, operatorZ), controls = world(0, handles, handleZ);
  const left = world(-21.4, handles + 2, handleZ), right = world(21.4, handles + 2, handleZ);
  const eye = world(0, display, armEnd + 2);
  const operator = people?.spawn('operator2');
  if (operator) {
    operator.root.name = 'jib-operator';
    operator.root.position.set(...seat);
    operator.root.rotation.y = yaw;
    operator.pose('stand');
    root.add(operator.root);
    block(seat, 24, 183);
  }
  block(world(0, 0, 0), 49, fulcrum + 15);
  block(world(0, 0, armEnd), 34, display + 10);
  const grips = operator ? [grip(operator, 'l', left), grip(operator, 'r', right)] : [];
  const heading = new Euler();
  return {
    monitor, controls, yaw,
    update(dt: number, pivot: Group) {
      yoke.rotation.y = heading.setFromQuaternion(pivot.quaternion, 'YXZ').y - yaw;
      if (!operator) return;
      for (const hand of grips) hand.reach();
      operator.lookAt(eye);
      operator.update(dt);
      for (const hand of grips) hand.settle(dt);
    },
    dispose() { operator?.dispose(); monitor.removeFromParent(); k.dispose(); },
  };
}
