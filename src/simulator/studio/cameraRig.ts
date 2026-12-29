import { BoxGeometry, CatmullRomCurve3, CylinderGeometry, Group, InstancedMesh, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PerspectiveCamera, Vector3, type Texture } from 'three';
import { lang, t } from '../../i18n';
import {
  CAMS, CREW_AT, FLOOR, LAYER, SHOTS, viewAngle, type Block, type CamId,
  type GameState, type Hit, type PedestalMove, type People, type Person, type Store, type StudioCam, type V3,
} from '../contract';
import { tallies } from '../devices/mixer';
import { createJib } from './jib';
import { sway } from './act';
import { compose, eyeLine, focalForHeight, focalForWidth, shotHeight } from './optics';
import { mounted } from './charts';
import type { Demand } from './finder';
import { pedestalModels } from './supports';
import { createB4Models } from './b4';

const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));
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
export function createCameraRig(env: Texture | null, store: Store, light: boolean, setup?: RigSetup, people?: People) {
  const layer = setup?.layer ?? LAYER.studio;
  const models = createB4Models(env), supports = pedestalModels(env), root = new Group(), blocks: Block[] = [];
  const pos = new Vector3(), goal = new Vector3();
  const cams = {} as Record<CamId, StudioCam>;
  let freePractice = false, motion: PedestalMove | null = null;
  const interview = (st: GameState['studio']) => st.act === 'talk' || st.act === 'end'
    || (freePractice && st.act === 'lineup' && st.chart === 'home');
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
    const piston = models.piston.clone(), wheel = supports.wheel(), sleeve = supports.sleeve.clone(), dial = models.dial.clone(), rocker = models.rocker.clone();
    const jib = standing ? null : createJib(env, root, blocks, [cx, y - drum, cz], screen, people);
    const base = standing ? supports.base() : null;
    if (base) {
      base.skid.rotation.y = yaw;
      piston.position.y = 57;
      pedestal.add(base.skid, piston, sleeve, wheel);
      dial.position.set(-19.4, -27.5, 44);
      rocker.position.set(17.2, -28, 50.2);
      body.add(models.bars(), dial, rocker);
      blocks.push(chassis, operator);
    } else {
      body.add(models.shoe.clone());
    }

    let zoom: number | null = null, focus: number | null = null, lift = 0, height = 0;
    const to = new Vector3(...shot.to);
    let subject: { eyes: ReturnType<typeof eyeLine>; framing: keyof typeof shotHeight; horizontal: number } | null = null;
    camera.position.fromArray(shot.at);
    let u = .5, v = .5, targetDepth = camera.position.distanceTo(to);
    const heading = new Vector3();
    const point = (x: number, y: number, z: number): V3 => {
      pos.set(x, y, z).applyMatrix4(body.matrixWorld);
      return [pos.x, pos.y, pos.z];
    };
    const available = () => (standing || freePractice) && store.s.view[id] === 'studio' && !store.s.ccu[id].dead && !store.s.ccu[id].cap && (freePractice || store.s.studio.chart !== 'mark');
    function reset(key?: string) {
      if (!key || key === 'zoom') zoom = null;
      if (!key || key === 'focus') focus = null;
      if (!key || key === 'lift') lift = 0;
    }
    const touch: Demand = {
      optics: () => ({ id, lens: cams[id].lens, distance: targetDepth }),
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
        if (standing && key === 'lift') lift = clamp(lift + n * 2, -14, 18);
        if (key === 'zoom') {
          zoom = clamp((zoom ?? lens.mm) * Math.pow(1.075, n), 8, 176);
          rocker.rotation.z = Math.sign(n) * .32;
        }
        if (key === 'focus' && (!light || freePractice)) {
          // A full wheel detent can exceed the entire depth of field at
          // 176 mm. Stop on the subject when crossing its focal plane.
          const current = focus ?? lens.focus;
          const next = current * Math.pow(1.1, n);
          const crosses = (targetDepth > current && next >= targetDepth) || (targetDepth < current && next <= targetDepth);
          focus = clamp(crosses ? targetDepth : next, 80, 5000);
        }
      },
      drag() {}, up() {}, hover() {},
    };

    return {
      touch, screen, tally, reset, jib,
      framePerson(person: Person, framing: keyof typeof shotHeight, horizontal = .5) {
        subject = { eyes: eyeLine(person), framing, horizontal };
      },
      clear(px: number, pz: number) {
        // Envelope includes the full stroke, the operator and the player radius.
        const along = clamp((px - cx) * ax + (pz - cz) * az, 0, 128);
        return Math.hypot(px - cx - along * ax, pz - cz - along * az) > 85;
      },
      near(px: number, pz: number, look: number): Hit | null {
        if (!available()) return null;
        const dx = px - (jib?.controls[0] ?? pedestal.position.x);
        const dz = pz - (jib?.controls[2] ?? pedestal.position.z), dist = Math.hypot(dx, dz);
        if (dist > 112 || dx * Math.sin(look) + dz * Math.cos(look) < .42 * dist) return null;
        const angle = jib?.yaw ?? yaw;
        const side = dx * Math.cos(angle) - dz * Math.sin(angle), back = dx * Math.sin(yaw) + dz * Math.cos(yaw);
        const key = standing && back < -12 ? 'lift' : side > 0 ? 'zoom' : 'focus';
        return light && !freePractice && key === 'focus' ? null : { part: touch, key, dist };
      },
      update(dt: number, s: Readonly<GameState>, chartY: number, air: boolean) {
        const st = s.studio, line = !!mounted(st), easing = 1 - Math.exp(-dt * 1.8);
        const fast = 1 - Math.exp(-dt * 9);
        const auto = line && !freePractice;
        height += ((auto ? 0 : lift) - height) * fast;
        const move = standing && freePractice && motion?.cam === id ? motion : null;
        const cm = move?.cm ?? 0;
        speed = dt > 0 && move ? (travel - cm) / dt : 0;
        if (cm !== travel) { place(cm); base?.roll(cm); }
        camera.position.set(x + ax * cm, y + height, z + az * cm);
        if (move && cm) {
          lead.group.position.set(cx, FLOOR, cz);
          lead.group.rotation.y = yaw;
          lead.update(y + height - FLOOR, move);
        }
        goal.fromArray(shot.to);
        setup?.follow?.(id, st.t, goal);
        let mm: number = shot.mm, horizontal = .5, vertical = .5;
        // The calibrated chart owns the frame whenever mounted. Keep manual
        // controls in free practice, even while the operator holds a shot.
        const portrait = !line && (setup || interview(st)) ? subject : null;
        if (line) {
          goal.set(CREW_AT.chart.p[0], FLOOR + chartY - 5, CREW_AT.chart.p[2]);
          mm = focalForWidth(goal.distanceTo(camera.position), 128);
        } else if (portrait) {
          portrait.eyes(goal);
          // Leave looking room across the interview axis. Ease to centre
          // when both speakers turn back to the programme camera.
          horizontal = st.act === 'end' ? .5 : portrait.horizontal;
          const h = shotHeight[portrait.framing];
          vertical = portrait.framing === 'close' ? .33 : .30;
          mm = clamp(focalForHeight(goal.distanceTo(camera.position), h), 8, 176);
        }
        // Pan follows the performer faster than the zoom servo. A lingering
        // lens makes small fore/aft head movements unobtrusive.
        const followRate = portrait?.framing === 'medium' ? 3.25 : 5;
        to.lerp(goal, portrait ? 1 - Math.exp(-dt * followRate) : easing);
        lens.mm += auto || zoom === null ? (mm - lens.mm) * easing : (zoom - lens.mm) * fast;
        u += (horizontal - u) * easing;
        v += (vertical - v) * easing;
        compose(camera, to, lens.mm, u, v);
        const [a, b] = standing ? sway(st.t, x) : [.02 * Math.sin(st.t * .11), 0];
        // Keep residual operator movement below 1% of the frame on telephoto.
        const stability = portrait ? Math.min(1, 24 / lens.mm) : Math.min(1, 40 / lens.mm);
        camera.rotateY(a * stability); camera.rotateX(b * stability);
        if (portrait) {
          // The depth buffer and the focal plane both use axial distance,
          // not the longer diagonal to an off-centre face.
          camera.getWorldDirection(heading);
          targetDepth = Math.max(1, heading.dot(goal.sub(camera.position)));
        } else targetDepth = to.distanceTo(camera.position) - (line ? 0 : 6);
        lens.focus = auto || focus === null ? targetDepth : focus;
        const manual = cams[id].manual;
        if (manual) {
          camera.rotation.set(manual.tilt, manual.pan, 0, 'YXZ');
          lens.mm = manual.mm;
          lens.focus = manual.focus;
        }
        const fov = viewAngle(lens.mm);
        if (Math.abs(fov - camera.fov) > 1e-4) { camera.fov = fov; camera.updateProjectionMatrix(); }
        camera.updateMatrixWorld();
        pivot.quaternion.copy(camera.quaternion);
        pivot.position.y = y + height - FLOOR - drum;
        if (standing) {
          sleeve.position.y = (63 + pivot.position.y - 17) / 2;
          wheel.position.y = pivot.position.y;
          wheel.rotation.y = yaw;
          piston.scale.y = pivot.position.y - piston.position.y - 14;
          dial.rotation.x = 1.7 * Math.log(lens.focus / 500);
          rocker.rotation.z *= 1 - fast;
        }
        jib?.update(dt, pivot);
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
  const crane = rigs.cam4.jib!;
  crane.monitor.layers.set(LAYER.world);
  return {
    root, cams, blocks, rigs, interview,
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
    showViewfinders(on: boolean) {
      crane.monitor.visible = on;
      for (const id of CAMS) rigs[id].screen.visible = on;
    },
    bindViewfinder(id: CamId, material: MeshBasicMaterial) {
      const panel = rigs[id].screen;
      panel.material.dispose(); panel.material = material;
      if (id === 'cam4') crane.monitor.material = material;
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
      root.removeFromParent(); models.dispose(); supports.dispose(); crane.dispose(); lead.dispose();
    },
  };
}
