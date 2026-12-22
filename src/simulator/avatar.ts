// Shading simulator: the figure you see over your own shoulder. Built from capsules in code, no model
// file, because the room is only a few hundred kilobytes and should stay that way. The baked room has
// no lights, so the figure brings its own: they touch nothing else, every other material is unlit.
//
// Measures in centimetres, the same as the room: standing 176 tall, eye at 163 (player.ts).

import {
  CanvasTexture, CapsuleGeometry, DirectionalLight, DoubleSide, Group, HemisphereLight, Mesh, MeshLambertMaterial,
  MeshBasicMaterial, PlaneGeometry, SphereGeometry, type Object3D, type Scene,
} from 'three';
import { EYE, FLOOR, gait, type Body } from './player';

/** Clothes of the vision operator: dark trousers, grey shirt, dark shoes. */
const SKIN = 0xc39b7c, HAIR = 0x3a2a20, SHIRT = 0x5d6b7d, TROUSERS = 0x343b45, SHOE = 0x1b1d20, HEADSET = 0x14161a;

const limb = (r: number, len: number, colour: number) => {
  const m = new Mesh(new CapsuleGeometry(r, len, 4, 10), new MeshLambertMaterial({ color: colour }));
  m.position.y = -len / 2; // the pivot sits at the top end, so a rotation swings the limb
  return m;
};
/** A limb that hangs from a joint; the group is the joint. */
function joint(parent: Object3D, x: number, y: number, r: number, len: number, colour: number): Group {
  const g = new Group();
  g.position.set(x, y, 0);
  g.add(limb(r, len, colour));
  parent.add(g);
  return g;
}

function shadowTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!, grad = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  grad.addColorStop(0, 'rgba(0,0,0,0.55)'); grad.addColorStop(0.6, 'rgba(0,0,0,0.22)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  return new CanvasTexture(c);
}

export interface Avatar {
  readonly group: Group;
  /** Place and pose the figure; `way` is the distance walked in centimetres. */
  pose(b: Body, way: number, moving: boolean): void;
  visible(on: boolean): void;
  dispose(): void;
}

/** Adds the figure and its two lights to the scene. It starts hidden. */
export function addAvatar(scene: Scene): Avatar {
  const group = new Group();
  const body = new Group(); // everything above the floor, lowered when crouching
  group.add(body);

  const hips = new Group();
  hips.position.y = 88;
  body.add(hips);
  const torso = new Mesh(new CapsuleGeometry(12.5, 34, 4, 12), new MeshLambertMaterial({ color: SHIRT }));
  torso.position.y = 27; torso.scale.set(1.42, 1, 0.6);
  hips.add(torso);
  const seatPad = new Mesh(new CapsuleGeometry(12, 8, 3, 10), new MeshLambertMaterial({ color: TROUSERS }));
  seatPad.rotation.z = Math.PI / 2; seatPad.scale.z = 0.7;
  hips.add(seatPad);

  const head = new Mesh(new SphereGeometry(9.2, 20, 16), new MeshLambertMaterial({ color: SKIN }));
  head.position.y = 70; head.scale.set(0.92, 1.08, 0.96);
  hips.add(head);
  const hair = new Mesh(new SphereGeometry(9.5, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), new MeshLambertMaterial({ color: HAIR }));
  hair.position.y = 72.4; hair.scale.set(0.94, 1.06, 0.98);
  hips.add(hair);
  // the headset of the control room: a band over the head and two cups
  const band = new Mesh(new CapsuleGeometry(1.1, 19, 3, 8), new MeshLambertMaterial({ color: HEADSET }));
  band.position.y = 72; band.rotation.z = Math.PI / 2; band.scale.y = 1; band.scale.x = 1.45;
  hips.add(band);
  for (const x of [-10, 10]) {
    const cup = new Mesh(new CapsuleGeometry(3.6, 2, 3, 10), new MeshLambertMaterial({ color: HEADSET }));
    cup.rotation.z = Math.PI / 2; cup.position.set(x, 69, 0);
    hips.add(cup);
  }
  const boom = new Mesh(new CapsuleGeometry(0.7, 11, 3, 6), new MeshLambertMaterial({ color: HEADSET }));
  boom.position.set(7.5, 65, 5.5); boom.rotation.set(-0.5, 0, 0.7);
  hips.add(boom);
  const neck = new Mesh(new CapsuleGeometry(4.2, 5, 3, 8), new MeshLambertMaterial({ color: SKIN }));
  neck.position.y = 59;
  hips.add(neck);

  const shoulderY = 52, hipY = 0;
  const armL = joint(hips, -17, shoulderY, 4.4, 54, SHIRT), armR = joint(hips, 17, shoulderY, 4.4, 54, SHIRT);
  const legL = joint(hips, -7, hipY, 6.8, 78, TROUSERS), legR = joint(hips, 7, hipY, 6.8, 78, TROUSERS);
  // the upper arms hang along the body instead of standing off like fins
  armL.rotation.z = 0.12; armR.rotation.z = -0.12;
  for (const leg of [legL, legR]) {
    const shoe = new Mesh(new CapsuleGeometry(5, 10, 3, 8), new MeshLambertMaterial({ color: SHOE }));
    shoe.rotation.x = Math.PI / 2; shoe.position.set(0, -84, 4);
    leg.add(shoe);
  }
  for (const arm of [armL, armR]) {
    const hand = new Mesh(new SphereGeometry(5, 12, 10), new MeshLambertMaterial({ color: SKIN }));
    hand.position.y = -56;
    arm.add(hand);
  }

  const tex = shadowTexture();
  const blob = new Mesh(new PlaneGeometry(74, 74), new MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: DoubleSide, toneMapped: false }));
  blob.rotation.x = -Math.PI / 2; blob.position.y = 0.6;
  group.add(blob);

  // own light: from above as in the room, a little from the monitors in front, and a rim from behind
  // so that the figure stands out of a dark room instead of becoming one dark lump
  const sky = new HemisphereLight(0xb6c2d2, 0x3a2c22, 2.4);
  const front = new HemisphereLight(0x8fa6c8, 0x000000, 0.7);
  front.position.set(0, 0, -1);
  const rim = new DirectionalLight(0xa8bcd8, 1.15);
  rim.position.set(-0.4, 1.1, 1);
  group.add(sky, front, rim, rim.target);

  group.visible = false;
  scene.add(group);

  return {
    group,
    pose(b, way, moving) {
      group.position.set(b.x, FLOOR, b.z);
      group.rotation.y = b.yaw;
      const sit = b.seated;
      // crouching lowers the hips and bends the legs, sitting puts the thighs forward
      const drop = sit ? EYE.stand - EYE.seat - 12 : (EYE.stand - EYE.crouch) * b.crouch;
      body.position.y = -drop;
      const bend = sit ? 1 : b.crouch;
      const phase = moving && !sit ? Math.sin(gait(way) * Math.PI * 2) : 0;
      const swing = moving && !sit ? 0.42 : 0;
      legL.rotation.x = sit ? -Math.PI / 2 : phase * swing + bend * 0.5;
      legR.rotation.x = sit ? -Math.PI / 2 : -phase * swing + bend * 0.5;
      // at the desk the hands lie on the panel, walking they swing
      armL.rotation.x = sit ? -1.05 : -phase * swing * 0.7;
      armR.rotation.x = sit ? -1.05 : phase * swing * 0.7;
      torso.rotation.x = sit ? 0.12 : bend * 0.22;
      body.position.y += moving && !sit ? Math.abs(Math.cos(gait(way) * Math.PI * 2)) * 1.6 : 0;
      blob.scale.setScalar(sit ? 0.8 : 1 - 0.15 * b.crouch);
      (blob.material as MeshBasicMaterial).opacity = sit ? 0.5 : 1;
    },
    visible(on) { group.visible = on; },
    dispose() {
      group.traverse((o) => { if (o instanceof Mesh) { o.geometry.dispose(); (o.material as MeshLambertMaterial).dispose(); } });
      tex.dispose();
      scene.remove(group);
    },
  };
}
