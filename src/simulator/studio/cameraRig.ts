import { BoxGeometry, CatmullRomCurve3, CylinderGeometry, Group, InstancedMesh, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PerspectiveCamera, Vector3, type Texture } from 'three';
import { lang, t } from '../../i18n';
import {
  CAMS, CHIP_W, CREW_AT, FLOOR, LAYER, SHOTS, viewAngle, type Block, type CamId,
  type GameState, type Hit, type PedestalMove, type Person, type Store, type StudioCam, type Touchable, type V3,
} from '../contract';
import { tallies } from '../devices/mixer';
import { Kit } from '../kit';
import { sway } from './act';
import { createB4Models } from './b4';

const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));
import { mounted } from './charts';
const pivotDepth = 42, drum = 22.6, mount = 15;

/** One lead for the currently moving rig. The cable guard stays on the floor
 * while the upper end follows the camera. Draw the bends in one instanced pass. */
function createLead() {
  const group = new Group();
  group.name = 'pedestal-cable';
  group.visible = false;
  const guard = new Mesh(new BoxGeometry(18, 3.6, 9), new MeshStandardMaterial({ color: 0xffb52b }));
  guard.position.set(-42, 1.8, 34);
  const count = 24;
  const cable = new InstancedMesh(new CylinderGeometry(0.9, 0.9, 1, 6), new MeshStandardMaterial({ color: 0x121417 }), count);
  cable.frustumCulled = false;
  const up = new Vector3(0, 1, 0), matrix = new Object3D(), delta = new Vector3();
  const bends = new CatmullRomCurve3(Array.from({ length: 9 }, () => new Vector3()));
  const start = new Vector3(), end = new Vector3();
  group.add(guard, cable);
  return {
    group,
    hand(grip: V3, release: number): V3 {
      const weight = clamp(Math.min(release, 1 - release) / .3, 0, 1);
      const hand = group.localToWorld(start.copy(bends.points[2]));
      end.fromArray(grip).lerp(hand, weight);
      return [end.x, end.y, end.z];
    },
    update(height: number, { cm, caught, release = 0 }: PedestalMove) {
      group.visible = true;
      guard.material.color.setHex(caught ? 0xf13b16 : 0xffb52b);
      const points = bends.points;
      points[0].set(-7, height - 4, cm + 13);
      points[1].set(-25, height - 16, cm + 18);
      // A tug between reaching out and returning to the focus demand.
      // Point 2 coincides with a segment boundary and the left hand target.
      const tug = Math.sin(Math.PI * clamp((release - .3) / .4, 0, 1));
      const stuck = caught && release < .6;
      points[2].set(-30 - 8 * tug, 108 + 15 * tug, cm + 28 + 9 * tug);
      points[3].set(-34 - 6 * tug, 20 + 10 * tug, cm + 11);
      points[4].set(stuck ? -36 : -29, 5 + tug * 8, cm + 3);
      points[5].set(stuck ? -39 : -52, 5 + tug * 8, 34);
      points[6].set(-60, 2, 39);
      points[7].set(-79, 1.5, 65);
      points[8].set(-101, 1.5, 94);
      start.copy(points[0]);
      for (let i = 0; i < count; i++) {
        bends.getPoint((i + 1) / count, end);
        end.y = Math.max(1, end.y);
        delta.subVectors(end, start);
        matrix.scale.y = delta.length() + .2;
        matrix.quaternion.setFromUnitVectors(up, delta.normalize());
        matrix.position.lerpVectors(start, end, .5);
        matrix.updateMatrix();
        cable.setMatrixAt(i, matrix.matrix);
        start.copy(end);
      }
      cable.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      cable.dispose(); cable.geometry.dispose(); cable.material.dispose();
      guard.geometry.dispose(); guard.material.dispose();
    },
  };
}

/** The virtual entrance pupil keeps its calibrated position. Pan/tilt work
 * around a fixed mechanical pivot. Only pumping moves that pivot vertically. */
export interface RigSetup {
  shots: Record<CamId, { at: V3; to: V3; mm: number }>;
  layer: number;
  follow?(id: CamId, time: number, target: Vector3): void;
}
export function createCameraRig(env: Texture | null, store: Store, light: boolean, setup?: RigSetup) {
  const layer = setup?.layer ?? LAYER.studio;
  const models = createB4Models(env), root = new Group(), blocks: Block[] = [];
  const crane = new Kit(env, .5), pos = new Vector3(), goal = new Vector3();
  const cams = {} as Record<CamId, StudioCam>;
  let freePractice = false, motion: PedestalMove | null = null;
  const lead = createLead();
  root.add(lead.group);
  const make = (id: CamId) => {
    const shot = setup?.shots[id] ?? SHOTS[id], [x, y, z] = shot.at, standing = id !== 'cam4';
    const yaw = Math.atan2(x - shot.to[0], z - shot.to[2]);
    const cx = x + Math.sin(yaw) * pivotDepth, cz = z + Math.cos(yaw) * pivotDepth;
    const ax = Math.sin(yaw), az = Math.cos(yaw);
    const chassis: Block = { x: [cx - 41, cx + 41], z: [cz - 41, cz + 41], top: y - FLOOR + 49 };
    const operator: Block = { x: [0, 0], z: [0, 0], top: 180 };
    let travel = 0, speed = 0;
    function place(cm: number) {
      travel = cm;
      const px = cx + ax * cm, pz = cz + az * cm;
      pedestal.position.set(px, FLOOR, pz);
      // The game holds references to these same blocks for walking and boom occlusion.
      chassis.x = [px - 41, px + 41]; chassis.z = [pz - 41, pz + 41];
      operator.x = [px + ax * 70 - 24, px + ax * 70 + 24];
      operator.z = [pz + az * 70 - 24, pz + az * 70 + 24];
    }
    const camera = new PerspectiveCamera(viewAngle(shot.mm), 16 / 9, 14, 2600);
    camera.layers.set(layer);
    const lens = { mm: Number(shot.mm), focus: 500 };
    cams[id] = { id, camera, lens };
    const pedestal = new Group(), pivot = new Group(), body = new Group();
    pedestal.name = id;
    place(0);
    root.add(pedestal);
    pedestal.add(pivot); pivot.add(body);
    body.position.set(0, drum, -mount);
    const tally = models.tally(), screen = new Mesh(models.screen, new MeshBasicMaterial({ color: 0x080808 }));
    tally.position.set(0, 29.7, 34);
    screen.position.set(-1.7, 21.8, 37.36);
    body.add(models.body(), models.numberPlate(CAMS.indexOf(id) + 1), tally, screen);
    const piston = models.piston.clone(), wheel = models.wheel(), dial = models.dial.clone(), rocker = models.rocker.clone();
    if (standing) {
      const base = models.base();
      base.rotation.y = yaw;
      piston.position.y = 57;
      pedestal.add(base, piston, wheel);
      dial.position.set(-19.4, -27.5, 44);
      rocker.position.set(17.2, -28, 50.2);
      body.add(models.bars(), dial, rocker);
      blocks.push(chassis, operator);
    } else {
      crane.mat('beam', 0x363a42, 'plain', .5, .4);
      crane.bar('beam', 5, [cx, y - drum, cz], [x - 70, FLOOR + 128, z + 260])
        .bar('beam', 6, [x - 70, FLOOR + 128, z + 260], [x - 88, FLOOR + 104, z + 318])
        .box('beam', 34, 34, 34, x - 90, FLOOR + 88, z + 316, { r: 3 })
        .rod('beam', 9, 7, 126, x - 70, FLOOR, z + 258)
        .box('beam', 90, 12, 90, x - 70, FLOOR, z + 258, { r: 5 });
      root.add(crane.build());
      body.add(models.shoe.clone());
      blocks.push({ x: [x - 120, x - 20], z: [z + 205, z + 336], top: 230 });
    }

    let zoom: number | null = null, focus: number | null = null, lift = 0, height = 0;
    const to = new Vector3(...shot.to);
    const point = (x: number, y: number, z: number): V3 => {
      pos.set(x, y, z).applyMatrix4(body.matrixWorld);
      return [pos.x, pos.y, pos.z];
    };
    const available = () => standing && store.s.view[id] === 'studio' && !store.s.ccu[id].dead && !store.s.ccu[id].cap && (freePractice || store.s.studio.chart !== 'mark');
    function reset(key?: string) {
      if (!key || key === 'zoom') zoom = null;
      if (!key || key === 'focus') focus = null;
      if (!key || key === 'lift') lift = 0;
    }
    const touch: Touchable = {
      id: 'cameraDemand', root: pedestal, pick: () => null, kind: () => 'turn',
      label(key) {
        const decimal = (n: number, precision: number) => n.toFixed(precision).replace('.', lang() === 'de' ? ',' : '.');
        const value = key === 'zoom' ? t('shplay.demand.zoom', { mm: decimal(zoom ?? lens.mm, 1) })
          : key === 'focus' ? t('shplay.demand.focus', { m: decimal((focus ?? lens.focus) / 100, 2) })
            : t('shplay.demand.lift', { cm: y - FLOOR + lift });
        return t('shplay.demand.adjust', { n: id.slice(3), value });
      },
      down(key) { reset(key); },
      step(key, n) {
        if (!available() || !Number.isFinite(n)) return;
        if (key === 'lift') lift = clamp(lift + n * 2, -14, 18);
        if (key === 'zoom') {
          zoom = clamp((zoom ?? lens.mm) * Math.pow(1.075, n), 8, 176);
          rocker.rotation.z = Math.sign(n) * .32;
        }
        if (key === 'focus' && !light) focus = clamp((focus ?? lens.focus) * Math.pow(1.1, n), 80, 5000);
      },
      drag() {}, up() {}, hover() {},
    };

    return {
      touch, screen, tally, reset,
      clear(px: number, pz: number) {
        // Envelope includes the full stroke, the operator and the player radius.
        const along = clamp((px - cx) * ax + (pz - cz) * az, 0, 128);
        return Math.hypot(px - cx - along * ax, pz - cz - along * az) > 85;
      },
      near(px: number, pz: number, look: number): Hit | null {
        if (!available()) return null;
        const dx = px - pedestal.position.x, dz = pz - pedestal.position.z, dist = Math.hypot(dx, dz);
        if (dist > 112 || dx * Math.sin(look) + dz * Math.cos(look) < .42 * dist) return null;
        const side = dx * Math.cos(yaw) - dz * Math.sin(yaw), back = dx * Math.sin(yaw) + dz * Math.cos(yaw);
        const key = back < -12 ? 'lift' : side > 0 ? 'zoom' : 'focus';
        return light && key === 'focus' ? null : { part: touch, key, dist };
      },
      update(dt: number, s: Readonly<GameState>, chartY: number, air: boolean) {
        const st = s.studio, line = !!mounted(st), easing = 1 - Math.exp(-dt * 1.8);
        const fast = 1 - Math.exp(-dt * 9);
        const auto = line && !freePractice;
        height += ((auto ? 0 : lift) - height) * fast;
        const move = standing && freePractice && motion?.cam === id ? motion : null;
        const cm = move?.cm ?? 0;
        speed = dt > 0 && move ? (travel - cm) / dt : 0;
        if (cm !== travel) place(cm);
        camera.position.set(x + ax * cm, y + height, z + az * cm);
        if (move && cm) {
          lead.group.position.set(cx, FLOOR, cz);
          lead.group.rotation.y = yaw;
          lead.update(y + height - FLOOR, move);
        }
        goal.fromArray(shot.to);
        setup?.follow?.(id, st.t, goal);
        let mm: number = shot.mm;
        // Guided chart exercises always align automatically. In free practice
        // the chart is up by default, so allow individual manual overrides.
        if (line) {
          goal.set(CREW_AT.chart.p[0], FLOOR + chartY - 5, CREW_AT.chart.p[2]);
          mm = CHIP_W * goal.distanceTo(camera.position) / 128;
        }
        to.lerp(goal, easing);
        lens.mm += auto || zoom === null ? (mm - lens.mm) * easing : (zoom - lens.mm) * fast;
        lens.focus = auto || focus === null ? to.distanceTo(camera.position) - (line ? 0 : 6) : focus;
        const [a, b] = standing ? sway(st.t, x) : [.02 * Math.sin(st.t * .11), 0];
        camera.lookAt(to);
        camera.rotateY(a * Math.min(1, 40 / lens.mm)); camera.rotateX(b * Math.min(1, 40 / lens.mm));
        const fov = viewAngle(lens.mm);
        if (Math.abs(fov - camera.fov) > 1e-4) { camera.fov = fov; camera.updateProjectionMatrix(); }
        camera.updateMatrixWorld();
        pivot.quaternion.copy(camera.quaternion);
        pivot.position.y = y + height - FLOOR - drum;
        if (standing) {
          wheel.position.y = pivot.position.y;
          wheel.rotation.y = yaw;
          piston.scale.y = pivot.position.y - piston.position.y - 14;
          dial.rotation.x = 1.7 * Math.log(lens.focus / 500);
          rocker.rotation.z *= 1 - fast;
        }
        tally.material.color.setRGB(air ? 2.2 : .02, air ? .09 : .02, air ? .05 : .02);
      },
      operator(person: Person, dt: number) {
        const { position } = pedestal;
        person.root.position.set(position.x + ax * 70, FLOOR, position.z + az * 70);
        person.pose(Math.abs(speed) > 8 ? 'walk' : 'stand', speed);
        body.updateWorldMatrix(true, false);
        const grip = point(-22, -27.5, 44);
        const release = motion?.cam === id && motion.caught ? motion.release : 0;
        person.reach('l', release ? lead.hand(grip, release) : grip);
        person.reach('r', point(18.5, -29, 55));
        person.lookAt(motion?.cam === id && motion.caught ? point(-37, -60, 25) : point(-1.7, 21.8, 37));
        person.update(dt);
      },
    };
  };
  const rigs = { cam1: make('cam1'), cam2: make('cam2'), cam3: make('cam3'), cam4: make('cam4') };
  root.traverse(o => o.layers.set(layer));
  // The program texture must never be sampled while rendering into a camera.
  for (const id of CAMS) rigs[id].screen.layers.set(LAYER.world);
  return {
    root, cams, blocks, rigs,
    touch: CAMS.slice(0, 3).map(id => rigs[id].touch),
    demandNear(x: number, z: number, yaw: number) {
      let best: Hit | null = null;
      for (const id of CAMS) {
        const hit = rigs[id].near(x, z, yaw);
        if (hit && (!best || hit.dist < best.dist)) best = hit;
      }
      return best;
    },
    movePedestal(move: PedestalMove | null) { motion = freePractice ? move : null; },
    routeClear(id: CamId, x: number, z: number) { return rigs[id].clear(x, z); },
    resetDemands(free = false) {
      motion = null;
      freePractice = free;
      for (const id of CAMS) rigs[id].reset();
    },
    showViewfinders(on: boolean) { for (const id of CAMS) rigs[id].screen.visible = on; },
    bindViewfinder(id: CamId, material: MeshBasicMaterial) {
      const panel = rigs[id].screen;
      panel.material.dispose(); panel.material = material;
    },
    update(dt: number, s: Readonly<GameState>, chartY: number) {
      lead.group.visible = false;
      const red = tallies(s.mixer, s.router);
      for (const id of CAMS) rigs[id].update(dt, s, chartY, red[id] === 'air');
    },
    dispose() {
      for (const id of CAMS) {
        rigs[id].screen.material.dispose(); rigs[id].tally.material.dispose();
      }
      root.removeFromParent(); models.dispose(); crane.dispose(); lead.dispose();
    },
  };
}
