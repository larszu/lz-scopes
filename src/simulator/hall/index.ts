// Walkable concert floor. The stage, players and the cameras all live in
// the same centimetre world. Only the four actual lenses see layer "hall".
import {
  CanvasTexture, CylinderGeometry, Group, Mesh, MeshBasicMaterial,
  PlaneGeometry, SpotLight, SRGBColorSpace, Vector3, type Texture,
} from 'three';
import { haze, stageLight } from './atmosphere';
import { t } from '../../i18n';
import { CAMS, FLOOR, GALLERY_Z, LAYER, ROOMS, type Block, type GameState, type People, type Store } from '../contract';
import { Kit } from '../kit';
import { createCameraRig } from '../studio/cameraRig';
import { CENTRE as X, DECK, HALL_SHOTS, hallBlocks, hallSetup, singerX } from './layout';

const pi = Math.PI;
function wayfinding(label: string, x: number, yaw: number) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 96;
  const g = c.getContext('2d')!;
  g.fillStyle = '#091521'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#61ddf3'; g.fillRect(0, 0, 12, 96); g.fillRect(500, 0, 12, 96);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'bold 52px system-ui';
  g.fillText(label, 256, 47, 448);
  const texture = new CanvasTexture(c); texture.colorSpace = SRGBColorSpace;
  const sign = new Mesh(new PlaneGeometry(109, 20.5), new MeshBasicMaterial({ map: texture, toneMapped: false }));
  sign.position.set(x, FLOOR + ROOMS.gallery.h + 16, GALLERY_Z); sign.rotation.y = yaw;
  return { sign, dispose() { texture.dispose(); sign.material.dispose(); sign.geometry.dispose(); } };
}

function passage(env: Texture | null) {
  const k = new Kit(env, .46), F = FLOOR, { h, x, z } = ROOMS.gallery, centre = (x[0] + x[1]) / 2;
  const len = x[1] - x[0], width = z[1] - z[0], mid = (z[0] + z[1]) / 2;
  k.mat('floor', 0x454451, 'carpet'); k.mat('lining', 0x33404a, 'foam');
  k.mat('frame', 0x637687, 'plain', .33, .6); k.mat('door', 0x152531);
  k.glow('guide', 0x49bad5, 1.3); k.glow('fixture', 0xffe6c6, 1.6);
  k.box('floor', len, 3, width, centre, F - 3, mid).box('lining', len, 4, width, centre, F + h, mid);
  for (const [zz, d] of [[z[0], 1], [z[1], -1]]) {
    k.box('lining', len, h, 5, centre, F, zz - d * 2.5);
    k.box('guide', len, 1.4, 1, centre, F + 12, zz + d);
    for (let a = x[0]; a < x[1]; a += 38) k.box('frame', 1.6, h - 24, 2, a, F + 23, zz);
    for (const a of x) k.box('frame', 12, h, 7, a, F, zz + 2 * d);
  }
  for (const a of x) k.box('frame', 12, 6, width, a, F + h - 6, mid);
  k.box('door', 100, h - 14, 6, x[1] - 61, F + 1, z[0] + 5);
  k.bar('frame', 1.3, [x[1] - 100, F + 94, z[0] + 11], [x[1] - 100, F + 123, z[0] + 11]);
  for (const a of [-640, -520, -400]) k.box('fixture', 12, 2, 70, a, F + h - 2, mid);
  const left = wayfinding(t('shplay.hall.name'), x[1] + 2, pi / 2), right = wayfinding(t('shplay.hall.control'), x[0] - 2, -pi / 2);
  const indicator = new Mesh(new PlaneGeometry(88, 2.2), new MeshBasicMaterial());
  indicator.position.set(x[1] + 2, F + h + 30, mid); indicator.rotation.y = pi / 2;
  k.build().add(left.sign, right.sign, indicator);
  return {
    root: k.root,
    onAir(on: boolean) { indicator.material.color.setHex(on ? 0xff3625 : 0x233640); },
    dispose() { left.dispose(); right.dispose(); indicator.material.dispose(); k.dispose(); },
  };
}

function auditorium(env: Texture | null) {
  const k = new Kit(env, .4), F = FLOOR, h = ROOMS.hall.h;
  k.mat('floor', 0x343338, 'concrete', .52); k.mat('velvet', 0x201e2a, 'fabric');
  k.mat('case', 0x21232a, 'plain', .38, .32); k.mat('grille', 0x11151e, 'foam');
  k.mat('steel', 0xb7c1ce, 'plain', .27, .7); k.mat('white', 0xe7dfd7);
  k.mat('bronze', 0xd4a15b, 'plain', .33, .58); k.mat('shell', 0x7d2441, 'plain', .31, .26);
  k.glow('blue', 0x199ed7, 1.9); k.glow('warm', 0xff9a54, 2.4); k.glow('pink', 0xd63e85, 1.8);
  k.box('floor', 1540, 5, 1800, 0, F - 5, -280).box('case', 1540, 5, 1800, 0, F + h, -280);
  k.box('velvet', 1540, h, 10, 0, F, -1175).box('case', 1540, h, 10, 0, F, 615);
  k.box('case', 10, h, 1800, -765, F, -280);
  const [a, b] = ROOMS.gallery.z;
  for (const [lo, hi] of [[-1180, a], [b, 620]]) k.box('case', 10, h, hi - lo, 765, F, (lo + hi) / 2);
  k.box('case', 10, h - ROOMS.gallery.h, b - a, 765, F + ROOMS.gallery.h, GALLERY_Z);
  for (let x = -750; x <= 750; x += 25) k.rod('velvet', 14, 14, h, x, F, -1157 - 2 * Math.cos(x), 8);
  for (const s of [-1, 1]) {
    for (let z = -1110; z < 600; z += 95) {
      if (s > 0 && z > 0 && z < 280) continue;
      k.box('velvet', 10, h - 80, 83, s * 752, F + 32, z);
      k.box('blue', 1.2, 1, 70, s * 746, F + 25, z);
    }
    // Side fills on subs and flown arrays with individual angled cabinets.
    k.box('case', 86, 88, 140, s * 605, F, -626);
    for (let i = 0; i < 2; i++) k.box('grille', 38, 77, 3, s * 605 + (i ? 20 : -20), F + 6, -555);
    for (let i = 0; i < 7; i++) {
      const y = 206 + 29 * i, z = -635 + 2 * i;
      k.box('case', 70, 28, 52, s * 520, y, z, { tilt: .4 - i * .05 });
      k.box('grille', 66, 23, 3, s * 520, y - 6, z + 26, { tilt: .4 - i * .05 });
    }
    for (const a of [-24, 24]) k.bar('steel', .62, [s * 520 + a, 403, -624], [s * 520 + a, 513, -624], 6);
  }
  // Deck, apron, risers and floor wedges.
  k.box('case', 1144, DECK - F - 4, 520, 0, F, -840).box('floor', 1144, 4, 520, 0, DECK - 4, -840);
  k.box('blue', 1138, 1.5, 1.5, 0, DECK - 7, -579);
  for (let a = -500; a <= 500; a += 100) k.box('steel', .58, 60, .8, a, F + 4, -580);
  for (const x of [-330, -69, 69, 330]) {
    k.box('case', 66, 28, 43, x, DECK + 4, -615, { tilt: -.37 });
    k.box('grille', 60, 2, 40, x, DECK + 30, -620, { tilt: -.37 });
  }
  // Square-section trusses. The web alternates direction along each chord.
  for (const z of [-985, -624, -301]) {
    for (const dy of [0, 24]) for (const dz of [-12, 12]) k.bar('steel', 2, [-635, 513 + dy, z + dz], [635, 513 + dy, z + dz], 8);
    for (let i = 0; i < 36; i++) {
      const x = -630 + i * 35, y = i % 2 ? 537 : 513;
      for (const dz of [-12, 12]) k.bar('steel', 1.1, [x, y, z + dz], [x + 35, 1050 - y, z + dz], 5);
    }
    for (let x = -600; x <= 600; x += 300) k.bar('case', 1.45, [x, 537, z], [x, F + h, z], 6);
  }
  for (const side of [-1, 1]) for (let i = 0; i < 6; i++) {
    const x = side * (342 + 38 * i), h = 376 - i * 28;
    k.box('grille', 24, h, 15, x, 12, -1015);
    for (let y = 19; y < h; y += 14) k.box(i % 2 ? 'pink' : 'blue', 6, 8.5, 1.5, x, y, -1007);
  }
  k.box('case', 628, 356, 18, 0, 54, -1029);
  // Keyboard, keybed and scissor support. Facing the crowd, player left is +X.
  for (const s of [-1, 1]) k.bar('steel', 2.4, [-249 + 45 * s, 0, -790], [-249 - 45 * s, 95, -790]);
  k.box('shell', 139, 12, 40, -249, 94, -790);
  for (let i = 0; i < 49; i++) {
    const x = -305 + 2.33 * i;
    k.box('white', 2.21, 2, 18, x, 106, -796);
    if (![2, 6].includes(i % 7)) k.box('grille', 1.35, 2, 11, x + 1.16, 108, -792);
  }
  for (let i = 0; i < 12; i++) k.rod(i === 3 ? 'warm' : 'case', 1, 1, 2.3, -300 + 4 * i, 106, -779, 8);
  // Drum kit. The sticks follow the performer's hands and rebound above the skins.
  k.bar('shell', 34, [248, 36, -803], [248, 36, -756], 32);
  k.bar('white', 31, [248, 36, -756], [248, 36, -755], 32);
  k.bar('grille', 6, [263, 29, -755], [263, 29, -754], 16);
  for (const [x, z, r, y] of [[219, -794, 17, 91], [267, -794, 16, 87], [299, -825, 23, 74], [198, -836, 20, 72]]) {
    k.rod('steel', 1.35, 1.35, y, x, 0, z);
    k.rod('shell', r, r, 22, x, y - 23, z).rod('steel', r + 1, r + 1, 2, x, y - 1, z);
    k.rod('white', r - .65, r - .65, .6, x, y + 1, z);
  }
  for (const x of [180, 321]) {
    k.rod('steel', 1.2, 1.2, 135, x, 0, -810).rod('bronze', 26, 6, 3, x, 129, -810, 24);
    for (let i = 0; i < 3; i++) k.bar('steel', .85, [x, 21, -810], [x + Math.sin(i * 2.1) * 22, 0, -810 + Math.cos(i * 2.1) * 22], 6);
  }
  k.rod('case', 19, 19, 6, 248, 40, -857).rod('steel', 2, 2, 40, 248, 0, -857);
  for (const [x, z] of [[0, -704], [-249, -823], [248, -855]]) k.shade(90, 62, x, DECK, z);
  const root = k.build(); root.position.x = X;
  return k;
}

export function createHall(people: People, store: Store, env: Texture | null, light: boolean) {
  const corridor = passage(env), room = auditorium(env), root = room.root;
  const blocks: Block[] = hallBlocks(), cameras = createCameraRig(env, store, light, hallSetup, people);
  blocks.push(...cameras.blocks);
  const ops = (['operator1', 'operator2', 'operator3'] as const).map((role, i) => {
    const id = CAMS[i], shot = HALL_SHOTS[id], p = people.spawn(role);
    const yaw = Math.atan2(shot.at[0] - shot.to[0], shot.at[2] - shot.to[2]);
    p.root.position.set(shot.at[0] + Math.sin(yaw) * 112, FLOOR, shot.at[2] + Math.cos(yaw) * 112);
    p.root.rotation.y = yaw; p.pose('stand'); p.layers(1 << LAYER.hall);
    const { x, z } = p.root.position;
    blocks.push({ x: [x - 24, x + 24], z: [z - 24, z + 24], top: 180 });
    return { id, p };
  });
  const cast = new Group();
  const singer = people.spawn('presenter'), keys = people.spawn('guest'), drums = people.spawn('sound');
  cameras.rigs.cam2.framePerson(singer, 'close');
  cameras.rigs.cam3.framePerson(drums, 'medium', .56);
  for (const [p, x, z] of [[singer, X, -705], [keys, X - 249, -826], [drums, X + 248, -857]] as const) {
    p.root.position.set(x, DECK, z); p.root.rotation.y = pi;
    p.pose(p === drums ? 'sit' : 'stand'); cast.add(p.root);
  }
  const props = new Kit(env, .5);
  props.mat('black', 0x13181d, 'plain', .55, .4); props.mat('mesh', 0xb4b8b8, 'plain', .32, .7);
  props.mat('birch', 0xe4c69d);
  props.bar('black', 1.47, [0, 0, 0], [0, 18, 0]).bar('mesh', 2.6, [0, 18, 0], [0, 23, 0]);
  const mic = props.build({ into: new Group() });
  props.bar('birch', .56, [0, 0, 0], [0, 34, 0], 8);
  const sticks = [props.build({ into: new Group() })]; sticks.push(sticks[0].clone());
  props.root.add(mic, ...sticks); cast.add(props.root);

  // The downstage screen and confidence monitor have independent router destinations.
  const led = new Mesh(new PlaneGeometry(612, 344.25), new MeshBasicMaterial());
  led.position.set(0, 232, -1018); root.add(led);
  const floor = new Mesh(new PlaneGeometry(102, 57.375), new MeshBasicMaterial());
  floor.position.set(0, 25, -619); floor.rotation.set(-.84, pi, 0, 'YXZ'); root.add(floor);
  const monitor = new Kit(env, .38);
  monitor.mat('housing', 0x191d21, 'plain', .6, .3);
  monitor.box('housing', 107, 62, 4, 0, -31, -2.2, { r: 1.4 });
  floor.add(monitor.build());

  // Moving beams and real key, fill and back lighting, isolated from the studio camera pass.
  const lamps = [[-330, -358, -175, -716, 0xffcbb0], [308, -365, 187, -776, 0xb3dbff],
    [-430, -985, -220, -770, 0xef4b95], [420, -985, 226, -810, 0x22bfee]] as const;
  const reflections = light ? null : stageLight(root);
  const shaft = new CylinderGeometry(7, 103, 1, 18, 1, true);
  const fixtures = new Kit(env, .4);
  fixtures.mat('black', 0x171b22, 'plain', .47, .31); fixtures.glow('eye', 0xe5f9ff, 2);
  fixtures.rod('black', 16, 12, 32, 0, -9, 0).rod('eye', 10, 10, 1, 0, -10, 0);
  const head = fixtures.build(), unitY = new Vector3(0, 1, 0), delta = new Vector3();
  const beams = lamps.map(([x, z, u, v, color], i) => {
    const lamp = new SpotLight(color, 1, 1100, i < 2 ? .55 : .32, .68);
    lamp.position.set(x, 475, z); lamp.target.position.set(u, 120, v);
    const beam = new Mesh(shaft, haze(color));
    const fixture = head.clone();
    fixture.position.copy(lamp.position); root.add(fixture, lamp.target, beam);
    if (!light || i < 2) root.add(lamp);
    return { lamp, fixture, beam, u, v };
  });
  root.traverse(o => o.layers.set(LAYER.hall));
  cast.traverse(o => o.layers.set(LAYER.hall));
  const venue = new Group();
  venue.add(root, cast, cameras.root, ...ops.map(o => o.p.root));
  const wrist = new Vector3(), target = new Vector3();
  const align = (node: Group, hand: Vector3, point: Vector3) => {
    node.position.copy(hand); delta.subVectors(point, hand);
    node.quaternion.setFromUnitVectors(unitY, delta.normalize());
  };
  return {
    root: venue, corridor: corridor.root, onAir: corridor.onAir, blocks, cameras, led, floor,
    update(dt: number, s: Readonly<GameState>) {
      const time = s.studio.t, x = singerX(time), sway = Math.sin(time * 3);
      singer.root.position.x = x; singer.root.rotation.y = pi + .12 * sway;
      singer.lookAt(HALL_SHOTS.cam2.at); singer.speaking(Math.sin(time * .82) > -.75);
      singer.reach('r', [x - 9, singer.eyes - 16, -683]);
      singer.reach('l', [x + 35, 119 + 16 * sway, -677 + 10 * Math.cos(time * 3)]); singer.update(dt);
      align(mic, singer.joint('handR', wrist), target.set(x, singer.eyes - 8, -697));
      keys.lookAt([X - 242, 106, -798]);
      drums.lookAt([X + 248, 75, -803]);
      for (const sign of [-1, 1]) {
        const side = sign < 0 ? 'r' : 'l';
        keys.reach(side, [X - 249 + sign * 24 + 11 * Math.sin(time * 1.8 + sign), 111 + 2 * Math.sin(time * 14 + sign), -800]);
        const beat = Math.sin(time * 9 + sign * pi / 2);
        drums.reach(side, [X + 248 + sign * 23, 99 + 10 * beat, -819]);
      }
      keys.update(dt); drums.update(dt);
      sticks.forEach((stick, i) => {
        const lift = 1 + Math.sin(time * 9 + (i ? 1 : -1) * pi / 2);
        target.set(X + (i ? 267 : 219), (i ? 89 : 93) + 19 * lift, -788);
        align(stick, drums.joint(i ? 'handL' : 'handR', wrist), target);
      });
      reflections?.update(time,x-X);
      beams.forEach(({ lamp, fixture, beam, u, v }, i) => {
        const phase = time * .81 + i * 1.6;
        beam.material.uniforms.phase.value = phase;
        lamp.target.position.set(u + Math.sin(phase) * (i < 2 ? 32 : 202), 87, v + 46 * Math.cos(phase));
        delta.subVectors(lamp.position, lamp.target.position);
        lamp.intensity = Math.PI * delta.lengthSq() * (i < 2 ? .96 + .28 * Math.sin(phase) : .93);
        beam.scale.y = delta.length(); beam.position.lerpVectors(lamp.position, lamp.target.position, .5);
        fixture.quaternion.setFromUnitVectors(unitY, delta.normalize()); beam.quaternion.copy(fixture.quaternion);
      });
      cameras.update(dt, s, 0);
      for (const op of ops) cameras.rigs[op.id].operator(op.p, dt);
    },
    dispose() {
      for (const p of [singer, keys, drums, ...ops.map(op => op.p)]) p.dispose();
      corridor.dispose(); cameras.dispose(); monitor.dispose(); props.dispose(); fixtures.dispose(); shaft.dispose();
      for (const b of beams) b.beam.material.dispose();
      reflections?.dispose();
      led.material.dispose(); floor.material.dispose();
      room.dispose(); venue.removeFromParent();
    },
  };
}
