// R05 broadcast camera. The mount is (0,0,0), lens towards -Z, dimensions in cm.
// Keep screen, tally and demand controls separate. All static castings are batched
// by finish and shared by the four cameras, including the cheaper distant meshes.
import {
  BoxGeometry, BufferGeometry, CatmullRomCurve3, ExtrudeGeometry, Float32BufferAttribute,
  Group, LatheGeometry, LOD, Mesh, MeshBasicMaterial, PlaneGeometry, Shape,
  TorusGeometry, TubeGeometry, Vector2, Vector3, type Texture,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Kit } from '../kit';
import * as profile from './b4Profiles';

type Contour = readonly (readonly [number, number])[];
const half = Math.PI / 2, turn = 2 * Math.PI;
const finish = (k: Kit) => k.build({ into: new Group() });

function hood(near: boolean) {
  // Loft the circular clamp into the rectangular shade, then return down the
  // inside to the front element. Use the same rings for a continuous rolled lip.
  const rings = near ? profile.hood : [profile.hood[0], profile.hood[3], profile.hood[6]];
  const steps = near ? 32 : 16, points: number[] = [], indices: number[] = [];
  for (const [a, b, power, d] of [...rings, ...rings.slice().reverse().map(([w, h, n, z]) => [w - .27, h - .27, n, z])]) {
    const start = points.length / 3;
    const curve = (x: number) => Math.sign(x) * Math.pow(Math.abs(x) < 1e-8 ? 0 : Math.abs(x), 2 / power);
    for (let i = 0; i < steps; i++) {
      const t = i * turn / steps;
      points.push(a * curve(Math.cos(t)), b * curve(Math.sin(t)), -d);
      if (start) {
        const j = start + i, l = start + (i + 1) % steps;
        indices.push(j - steps, j, l, j - steps, l, l - steps);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(points, 3));
  g.setIndex(indices); g.computeVertexNormals(); return g;
}

function flex(k: Kit, r: number, ...points: [number, number, number][]) {
  const curve = new CatmullRomCurve3(points.map(p => new Vector3(...p)));
  k.add('rubber', new TubeGeometry(curve, points.length * 3, r, 5));
}

function camera(k: Kit, near: boolean) {
  const side = (m: string, outline: Contour, x: number, width: number, bevel: number) => {
    const shape = new Shape(outline.map(([y, z]) => new Vector2(y, z)));
    const g = new ExtrudeGeometry(shape, { depth: width, bevelEnabled: near, bevelSegments: 1, bevelSize: bevel, bevelThickness: bevel });
    k.add(m, g.rotateY(half).translate(x - width / 2, 0, 0));
  };
  side('paint', profile.shell, 0, 12, .13);
  side('paint', profile.handle, 0, 2.8, .15);
  k.box('casting', 8, 1, 21, 0, 8, 10.6).box('casting', 5.3, 3, 7, 0, 8.7, 3.6);
  k.box('rubber', 7.5, 4.7, 18, 0, -9.7, 14).box('paint', 9, 1.8, 31, 0, -11.5, 16);
  for (const s of [-1, 1]) k.box('rubber', .87, 4.2, 3.2, 6.55 * s, .2, 5);
  if (near) {
    for (const s of [-1, 1]) {
      side('casting', profile.panel, s * 6.4, .75, .14);
      side('paint', profile.rear, s * 6.3, .46, .06);
      side('paint', profile.toe, s * 6.3, .36, .05);
      for (let i = 0; i < 3; i++) {
        const z = 28 + i * 1.7;
        k.bar('metal', .48, [6.5 * s, 2.4, z], [7 * s, 2.4, z]);
        k.box(i === 0 ? 'red' : 'rubber', .52, .6, .9, 6.65 * s, 4, z);
      }
      for (let i = 0; i < 9; i++) k.box('rubber', .12, 3.2, .22, s * 6.935, 2, 19 + i * .58);
      for (const [y, z] of [[6.5, 2], [6.5, 17], [-1.6, 2], [-1.6, 21]]) k.bar('metal', .22, [6.84 * s, y, z], [7 * s, y, z], 8);
    }
    // Rear intercom and return panel.
    k.box('casting', 11.6, 7.6, 2.5, 0, -9.7, 33.2).box('casting', 11.6, 3.6, 1.5, 0, 2.3, 36.2);
    for (const x of [-4, -2, 0, 2, 4]) {
      k.bar('rubber', .65, [x, 4, 36.7], [x, 4, 37.6]);
      k.box('metal', .1, .53, .05, x, 4, 37.63);
      for (const y of [-7.6, -4.4]) {
        k.bar('metal', .75, [x, y, 34.4], [x, y, 35.2]).bar('rubber', .52, [x, y, 35], [x, y, 35.3]);
      }
    }
    flex(k, .32, [6, -7, -3], [8, -11, 1], [6.5, -12, 6], [5, -9, 9]);
  }

  // B4 mount, geared iris, zoom and focus rings, servo grip and coated glass.
  const lathe = (m: string, path: Contour) => k.add(m, new LatheGeometry(path.map(([r, d]) => new Vector2(r, d)), near ? 32 : 16).rotateX(-half));
  k.bar('metal', 5.3, [0, 0, .7], [0, 0, -.5], near ? 32 : 16);
  lathe('paint', near ? profile.barrel : [[3.5, 0], [3.6, 5], [4.5, 6], [5.3, 16]]);
  lathe('casting', near ? profile.front : [[5.3, 16], [6.4, 21.3], [5, 21.3]]);
  lathe('glass', [[5.4, 20.5], [3.4, 20.9], [0, 21.1]]);
  k.add('rubber', hood(near));
  if (near) {
    k.add('paint', new TorusGeometry(4.96, .31, 5, 36).translate(0, 0, -21.4));
    k.add('casting', new TorusGeometry(4.68, .06, 4, 36).translate(0, 0, -21.5));
  }
  for (const [r, z, end] of [[4, 4.5, 5.6], [4.6, 6.6, 9.3], [5.4, 11, 15.9]]) {
    k.bar('rubber', r, [0, 0, -z], [0, 0, -end], near ? 32 : 16);
    if (!near) continue;
    k.bar('casting', r + .09, [0, 0, -end], [0, 0, -end + .22], 32);
    for (let i = 0; i < 40; i++) {
      const a = i * turn / 40;
      k.add('paint', new BoxGeometry(.22, .16, end - z - .4).translate(0, r, -(z + end) / 2).rotateZ(a));
      if (i % 2 === 0) k.add('ivory', new BoxGeometry(.08, .05, i % 4 ? .35 : .64).translate(0, r + .02, -z - .35).rotateZ(a));
    }
  }
  k.add('rubber', new RoundedBoxGeometry(6.5, 9.5, 12.6, 1, 2.6).translate(6.6, -3, -6.3));
  k.box('casting', 4.2, 3.3, 9.4, 5.1, -.6, -7).box('paint', 1.8, 1.1, 5.5, 8.3, 1.7, -8.4);

  // Articulated viewfinder support. The screen and tally are live surfaces.
  k.rod('casting', 2.6, 2.6, 2.5, 0, 8, 28).bar('paint', 1, [-11, 10, 28], [11, 10, 28]);
  for (const s of [-1, 1]) {
    k.bar('casting', 1.45, [10.5 * s, 10, 28], [12 * s, 24, 35]);
    for (const [y, z] of [[10, 28], [24, 35]]) {
      k.bar('paint', 2, [9.5 * s, y, z], [12.5 * s, y, z]);
      if (near) k.bar('metal', .78, [12.5 * s, y, z], [12.9 * s, y, z]);
    }
  }
  k.add('paint', new RoundedBoxGeometry(23.2, 14.6, 5.9, 1, .63).translate(0, 21.8, 34));
  k.box('rubber', 17.4, 12.4, .62, -1.7, 15.6, 37);
  if (near) {
    for (const y of [19.4, 22.4, 25.4]) {
      k.bar('rubber', .85, [9.2, y, 36.8], [9.2, y, 38.2], 16);
      k.box('ivory', .08, .6, .08, 9.2, y, 38.21);
    }
    for (const s of [-1, 1]) {
      for (const x of [-6.2, -4, -1.7, .6, 2.8]) k.box(x === -1.7 ? 'led' : 'metal', 1.05, .26, .12, x, 21.7 + 5.4 * s, 37.34);
    }
    flex(k, .22, [-11, 25, 37], [-14.5, 25, 39], [-15.5, 21, 39], [-14, 17, 39], [-11, 17, 37]);
    flex(k, .28, [4.3, 8, 23], [6, 12, 23], [7, 18, 26], [6, 20, 32]);
  }
  return finish(k);
}

// The tilt drum is centred 15 cm behind and 22.6 cm below the lens mount.
// Both grips and their electrical leads travel with the tilt cradle.
function cradle(k: Kit, near: boolean) {
  k.box('casting', 9.4, 4, 16, 0, -15.5, 15).box('paint', 8, 4, 12, 0, -18.5, 15);
  k.bar('casting', 5.4, [-6.6, -22.6, 15], [6.6, -22.6, 15], near ? 28 : 12);
  for (const s of [-1, 1]) {
    k.bar('metal', 4.3, [6.6 * s, -22.6, 15], [6.9 * s, -22.6, 15], 20);
    k.bar('rubber', 3.4, [6.9 * s, -22.6, 15], [7.9 * s, -22.6, 15], 20);
    if (near) {
      k.bar('casting', 2.45, [7.85 * s, -22.6, 15], [8.1 * s, -22.6, 15], 20);
      k.bar('rubber', .92, [8 * s, -22.6, 15], [8.4 * s, -22.6, 15]);
      k.bar('metal', .48, [8.34 * s, -22.6, 15], [8.5 * s, -22.6, 15]);
      k.bar('paint', .82, [4.1 * s, -13.6, 11], [5.4 * s, -13.6, 11]);
      k.bar('rubber', .6, [5.4 * s, -13.6, 11], [5.4 * s, -14.2, 15]);
      k.box('red', .1, .7, .22, 6.93 * s, -19.2, 15);
    }
    k.bar('paint', 1.9, [5.8 * s, -22.6, 16], [7.8 * s, -23.8, 20.5]);
    k.bar('casting', .95, [7.5 * s, -23.5, 18.5], [14.5 * s, -30.5, 62.5]);
    k.bar('rubber', 1.55, [12.5 * s, -28.5, 49.8], [14.5 * s, -30.5, 62.5]);
    k.box('paint', 3.4, 3.4, 3, 11.6 * s, -29.3, 44.4);
    if (near) {
      k.bar('metal', 1.3, [9.6 * s, -25.6, 32], [10 * s, -26, 34.5]);
      flex(k, .22, [15 * s, -28, 42], [14 * s, -31, 37], [10 * s, -28, 27], [7.8 * s, -22, 23], [6 * s, -12, 19], [4 * s, -7, 34.6]);
      for (let j = 0; j < 13; j++) {
        const a = j * Math.PI / 12;
        k.box('rubber', .1, .25, .15, 6.93 * s, -22.7 + 3.8 * Math.sin(a), 15 + 3.8 * Math.cos(a));
      }
    }
  }
  // Focus pot and scale on the left. Zoom servo, speed trim and grip on the right.
  k.bar('casting', 4.1, [-12, -27.5, 44], [-18.5, -27.5, 44], 24);
  k.bar('ivory', 3.56, [-18.5, -27.5, 44], [-19.4, -27.5, 44], 24);
  k.box('red', .5, .2, .45, -18, -23.4, 44);
  k.bar('metal', 1.4, [12, -27.6, 44], [17, -27.6, 44]);
  k.add('casting', new RoundedBoxGeometry(4.6, 4.2, 6.6, 1, 1).translate(16.7, -27.6, 44.8));
  k.rod('rubber', .72, .72, .7, 16.7, -25.55, 45).rod('red', .55, .55, .32, 16.7, -25.55, 46.9);
  k.bar('rubber', 1.85, [17.6, -28.5, 49], [19.7, -30.6, 62]);
  if (near) {
    for (let j = 0; j < 36; j++) {
      const a = j * turn / 36;
      k.add('rubber', new BoxGeometry(j % 3 ? .28 : .6, .05, .08).translate(0, 3.58, 0).rotateX(a).translate(-19, -27.5, 44));
    }
  }
  return finish(k);
}

function pedestal(k: Kit, near: boolean) {
  // Three steerable twin casters on a low Y base with cable guards and brakes.
  k.rod('casting', 15, 12, 10, 0, 7, 0).rod('paint', 11, 10, 39, 0, 16, 0);
  k.rod('casting', 11, 10.6, 4, 0, 54, 0).rod('red', 10.4, 10.4, .75, 0, 53, 0);
  for (let i = 0; i < 3; i++) {
    const a = i * turn / 3, x = Math.sin(a), z = Math.cos(a);
    k.box('casting', 12, 6, 27, x * 20, 8, z * 20, { turn: a });
    k.rod('paint', 7.3, 6.5, 3.4, x * 32, 11, z * 32).rod('metal', 3, 3, 4, x * 32, 7, z * 32);
    for (const s of [-1, 1]) {
      const axle = (d: number) => [32 * x + d * s * z, 5.5, 32 * z - d * s * x];
      k.bar('rubber', 5.5, axle(.8), axle(4.7), near ? 18 : 10);
      k.bar('metal', 3.3, axle(4.7), axle(5.2));
      if (near) k.bar('paint', 1.5, axle(5.2), axle(5.5));
    }
    k.box('paint', 12.4, 2, 1.4, x * 38, .6, z * 38, { turn: a });
    k.box('casting', 2, 11.2, 6, x * 35, 1, z * 35, { turn: a });
    k.box('red', 6.2, 1, 4, x * 37, 10, z * 37, { turn: a });
    if (near) {
      k.bar('metal', .8, [x * 25, 14, z * 25], [x * 10, 33, z * 10]);
      k.rod('casting', 4.4, 3.8, .8, x * 32, 14.4, z * 32);
      k.rod('metal', 1.3, 1.1, .45, x * 32, 15.2, z * 32, 8);
    }
  }
  return finish(k);
}

function steering(k: Kit, near: boolean) {
  k.add('rubber', new TorusGeometry(24, 1.36, near ? 8 : 5, near ? 48 : 24).rotateX(half).translate(0, -14, 0));
  for (let i = 0; i < 3; i++) {
    const a = turn * i / 3, x = Math.sin(a), z = Math.cos(a);
    k.bar('casting', 1.45, [6 * x, -15.5, 6 * z], [24 * x, -14, 24 * z], 8);
  }
  k.rod('paint', 9, 8, 5, 0, -17, 0).rod('metal', 7.4, 7.4, 1.3, 0, -12, 0);
  k.rod('casting', 7.6, 6.9, 4, 0, -11, 0).rod('red', 7.5, 7.5, .5, 0, -10.6, 0);
  k.rod('paint', 6.7, 5.3, 6, 0, -7, 0);
  return finish(k);
}

export function createB4Models(env: Texture | null) {
  const k = new Kit(env, .8);
  k.mat('paint', 0x24262b, 'plain', .41, .23);
  k.mat('casting', 0x41454b, 'plain', .39, .48);
  k.mat('metal', 0xbfc6cf, 'plain', .26, .76);
  k.mat('rubber', 0x101115, 'plain', .84);
  k.mat('ivory', 0xe7e6db); k.mat('red', 0xc53526, 'plain', .45);
  k.mat('glass', 0x13263e, 'plain', .045, .51);
  k.glow('led', 0x73ea9e);
  // At room distance the different finishes are less than a few pixels wide.
  // Bake their colours into one material per movable assembly to bound draws.
  const distant = k.get(k.mat('distant', 0xffffff, 'plain', .54, .23, { vertexColors: true }));
  function batch(group: Group) {
    const parts = group.children.map(child => {
      const mesh = child as Mesh<BufferGeometry, MeshBasicMaterial>, g = mesh.geometry;
      const rgb = new Float32BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3);
      const { r, g: green, b } = mesh.material.color;
      for (let i = 0; i < rgb.count; i++) rgb.setXYZ(i, r, green, b);
      g.setAttribute('color', rgb);
      return g;
    });
    const merged = new Mesh(mergeGeometries(parts), distant);
    merged.castShadow = merged.receiveShadow = true;
    parts.forEach(g => g.dispose());
    return merged;
  }
  const template = (build: (kit: Kit, near: boolean) => Group) => {
    const lod = new LOD();
    lod.addLevel(build(k, true), 0).addLevel(batch(build(k, false)), 330, .1);
    k.root.add(lod);
    return () => lod.clone();
  };
  const body = template(camera), bars = template(cradle), base = template(pedestal), wheel = template(steering);
  k.bar('rubber', 3.72, [-4.6, 0, 0], [0, 0, 0], 24);
  for (let i = 0; i < 9; i++) {
    const a = turn * i / 9;
    k.bar('paint', .65, [-4.35, 3.5 * Math.sin(a), 3.5 * Math.cos(a)], [-.2, 3.5 * Math.sin(a), 3.5 * Math.cos(a)], 6);
  }
  k.box('ivory', .12, 2.4, .28, -4.6, .5, 0);
  const dial = finish(k);
  k.bar('paint', 1.95, [0, 0, -2.35], [0, 0, 2.35], 16);
  for (const s of [-1, 1]) k.bar('rubber', .85, [s, .75, 0], [s * 2.7, 1.9, 0]);
  const rocker = finish(k);
  k.rod('metal', 8, 8, 1, 0, 0, 0, 28);
  const piston = finish(k);
  k.box('casting', 9, 11.6, 12, 0, -23, 15, { r: 1 });
  const shoe = finish(k);
  k.root.add(dial, rocker, piston, shoe);

  // Two-sided channel number plates, readable even with the tally dark.
  const numberPlate = (number: number) => {
    const segments = ['', 'bc', 'abged', 'abgcd', 'fgbc'][number];
    const strokes = [[0, 1.35], [.82, .72], [.82, -.72], [0, -1.35], [-.82, -.72], [-.82, .72], [0, 0]];
    for (const s of [-1, 1]) for (const segment of segments) {
      const [x, y] = strokes[segment.charCodeAt(0) - 97];
      k.box('ivory', .08, x ? 1.35 : .32, x ? .32 : 1.9, s * 7, 2.3 + y - (x ? .68 : .16), 5 - s * (number === 1 ? 0 : x));
    }
    const label = finish(k);
    k.root.add(label);
    return label.clone();
  };
  const tally = new BoxGeometry(9, 1.5, 2.2), screen = new PlaneGeometry(16.4, 9.225);
  return {
    body, bars, base, wheel, dial, rocker, piston, shoe, screen, numberPlate,
    tally: () => new Mesh(tally, new MeshBasicMaterial({ color: 0x180304 })),
    dispose() { k.dispose(); screen.dispose(); tally.dispose(); },
  };
}
