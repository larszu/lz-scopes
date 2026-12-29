// Original studio support models in centimetres. The skid, telescoping
// stages and head each have their own transform and share geometry across rigs.
import {
  BoxGeometry, Float32BufferAttribute, Group, InstancedMesh, LOD, Matrix4, Mesh, TorusGeometry,
  type BufferGeometry, type MeshStandardMaterial, type Texture,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Kit } from '../kit';

const pi = Math.PI, wheelRadius = 6.25;
const legs = [pi, pi / 3, -pi / 3];
export function supportKit(env: Texture | null) {
  const k = new Kit(env, .82);
  k.mat('graphite', 0x30363c, 'plain', .41, .47);
  k.mat('black', 0x15191e, 'plain', .63, .18);
  k.mat('alloy', 0xa2adb6, 'plain', .3, .7);
  k.mat('rim', 0x58636b, 'plain', .38, .56);
  k.mat('signal', 0xdf4823, 'plain', .46);
  k.mat('dial', 0xe9e9da);
  k.mat('batched', 0xffffff, 'plain', .52, .26, { vertexColors: true });
  return k;
}

// One draw for each distant moving section. Bake only the finish colours.
function batch(k: Kit) {
  const parts = k.build({ into: new Group() }).children.map(child => {
    const { material, geometry } = child as Mesh<BufferGeometry, MeshStandardMaterial>;
    const color = new Float32BufferAttribute(new Float32Array(geometry.attributes.position.count * 3), 3);
    const { r, g, b } = material.color;
    for (let i = 0; i < color.count; i++) color.setXYZ(i, r, g, b);
    geometry.setAttribute('color', color);
    return geometry;
  });
  const mesh = new Mesh(mergeGeometries(parts), k.get('batched'));
  mesh.castShadow = mesh.receiveShadow = true;
  parts.forEach(g => g.dispose());
  return mesh;
}

function skid(k: Kit, near: boolean) {
  // The three pairs of tyres track parallel for the straight dolly move.
  const sides = near ? 24 : 12;
  k.rod('graphite', 17, 15, 11, 0, 7, 0, sides)
    .rod('black', 15, 13, 4, 0, 18, 0, sides)
    .rod('graphite', 12.5, 12, 35, 0, 22, 0, sides)
    .rod('signal', 12.2, 12.2, 1, 0, 56, 0, sides)
    .rod('black', 13, 13, 4.5, 0, 57, 0, sides)
    .rod('rim', 12, 11, 1.5, 0, 61.5, 0, sides);
  for (const turn of legs) {
    const s = Math.sin(turn), c = Math.cos(turn), x = s * 35, z = c * 35;
    k.box('graphite', 13, 6, 25, s * 22, 11, c * 22, { turn })
      .box('black', 9, 1.4, 23, s * 22, 17, c * 22, { turn })
      .rod('black', 8, 7, 4, x, 12, z, sides)
      .rod('rim', 6.7, 6.1, 2, x, 16, z, sides);
    for (const side of [-1, 1]) {
      const axle = (d: number) => [x + side * d, wheelRadius, z];
      k.bar('black', wheelRadius, axle(.8), axle(4.5), sides)
        .bar('rim', 4.3, axle(4.5), axle(5), sides)
        .bar('alloy', 2, axle(5), axle(5.5), 10)
        .box('graphite', 1, 7, 4, x + side * 5.85, 6, z)
        .box('graphite', 13, 3.2, 1.3, x, 1.2, z + side * 7.4)
        .box('black', 1.3, 3.2, 15, x + side * 6.8, 1.2, z);
      if (near) {
        k.bar('alloy', .65, [x + side * 6.1, 3.5, z + 6.8], [x + side * 6.1, 12.5, z + 1.2], 8);
      }
    }
    // Braced uprights and swivelling wheel locks.
    k.bar('rim', 1.65, [x * .88, 17, z * .88], [s * 11, 44, c * 11], 10)
      .box('signal', 6.6, 1.4, 4.5, x + s * 5.8, 16.4, z + c * 5.8, { turn })
      .rod('alloy', 2.4, 2.2, 1, x, 18, z, 10);
    if (near) {
      k.bar('black', 2.2, [s * 13.5, 40, c * 13.5], [s * 11.6, 43.5, c * 11.6]);
      for (let i = -1; i <= 1; i++) k.box('black', 5.2, .22, .21, x + s * (5.8 + i), 17.8, z + c * (5.8 + i), { turn });
    }
  }
  k.add('black', new TorusGeometry(24, 1.1, near ? 6 : 4, near ? 40 : 24).rotateX(pi / 2).translate(0, 11.8, 0));
  if (!near) return;
  // Pressure gauge in a protective bezel, relief valve and textured clamp.
  k.bar('black', 4, [0, 48, 10], [0, 48, 14], 20)
    .bar('alloy', 3.5, [0, 48, 14], [0, 48, 14.5], 20)
    .bar('dial', 3, [0, 48, 14.5], [0, 48, 14.65], 20)
    .bar('signal', .14, [0, 48, 14.85], [1.4, 49.6, 14.85], 6)
    .bar('black', .42, [0, 48, 14.7], [0, 48, 15], 8);
  for (let i = -5; i <= 5; i++) {
    k.add('black', new BoxGeometry(.13, .52, .1).translate(0, 2.55, 0).rotateZ(i * .42).translate(0, 48, 14.75));
  }
  k.bar('alloy', 1.3, [11, 59, 0], [15, 59, 0]).bar('black', 2.5, [15, 59, 0], [17, 59, 0])
    .box('black', 3, 2, 11, 16, 58, 5).box('signal', 3.2, 2.2, 2, 16, 57.9, 10.5);
}

function steering(k: Kit, near: boolean) {
  const sides = near ? 24 : 12;
  k.add('black', new TorusGeometry(25.3, 1.35, near ? 8 : 5, near ? 52 : 24).rotateX(pi / 2).translate(0, -14, 0));
  for (const turn of legs) {
    const s = Math.sin(turn), c = Math.cos(turn);
    k.box('graphite', 3.6, 2, 18, s * 16.5, -15, c * 16.5, { turn });
    if (near) k.rod('alloy', .72, .62, .4, s * 22, -13, c * 22, 8);
  }
  k.rod('graphite', 9, 8, 4.5, 0, -17, 0, sides)
    .rod('alloy', 8.2, 8.2, 1.5, 0, -12.5, 0, sides)
    .rod('black', 8.2, 7.7, 4.5, 0, -11, 0, sides)
    .rod('signal', 8, 8, .7, 0, -9, 0, sides)
    .rod('graphite', 7.5, 5.6, 5.3, 0, -6.5, 0, sides);
  if (near) {
    for (const x of [-3, 0, 3]) k.bar(x ? 'dial' : 'signal', 1.47, [x - .5, -14, 25.2], [x + .5, -14, 25.2]);
    for (let i = 0; i < 32; i++) k.add('dial', new BoxGeometry(.15, i % 4 ? .55 : 1, .14)
      .translate(0, -10.2, 8.18).rotateY(i * pi / 16));
  }
}

export function pedestalModels(env: Texture | null) {
  const k = supportKit(env);
  function template(name: string, draw: (k: Kit, near: boolean) => void) {
    const lod = new LOD();
    lod.name = name;
    draw(k, true); lod.addLevel(k.build({ into: new Group() }), 0);
    draw(k, false); lod.addLevel(batch(k), 330, .1);
    k.root.add(lod);
    return () => lod.clone();
  }
  const skidModel = template('pedestal-skid', skid), wheel = template('steering-ring', steering);
  // A fixed length outer sleeve slides into the barrel. Its seal stays
  // halfway between the fixed and moving stages at every pump setting.
  k.rod('rim', 9.8, 9.8, 46, 0, -46, 0, 24)
    .rod('black', 10, 10, 2.4, 0, -2.4, 0, 24)
    .rod('alloy', 10, 10, .45, 0, -2.9, 0, 24);
  const sleeve = batch(k);
  sleeve.name = 'pedestal-collar';
  k.root.add(sleeve);
  // All three twin hubs in one draw. Keep the tyres and static axle pins
  // in the skid mesh and turn only the recesses and witness marks.
  for (const side of [-1, 1]) for (let i = 0; i < 6; i++) {
    const a = i * pi / 3, y = 3 * Math.cos(a), z = 3 * Math.sin(a);
    k.bar(i ? 'black' : 'signal', .53, [side * 4.95, y, z], [side * 5.1, y, z], 6);
  }
  const hub = batch(k), instances: InstancedMesh[] = [];
  k.root.add(hub);
  function base() {
    const skid = skidModel(), hubs = new InstancedMesh(hub.geometry, hub.material, legs.length);
    hubs.name = 'pedestal-hubs';
    skid.levels[0].object.add(hubs);
    instances.push(hubs);
    const matrix = new Matrix4();
    function roll(cm: number) {
      matrix.makeRotationX(cm / wheelRadius);
      legs.forEach((angle, i) => hubs.setMatrixAt(i, matrix.setPosition(
        35 * Math.sin(angle), wheelRadius, 35 * Math.cos(angle))));
      hubs.instanceMatrix.needsUpdate = true;
    }
    roll(0);
    return { skid, roll };
  }
  return { base, wheel, sleeve, dispose() { instances.forEach(hubs => hubs.dispose()); k.dispose(); } };
}
