import { Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Vector3, type Texture } from 'three';
import { lang, t } from '../../i18n';
import {
  CAMS, CHIP_W, CREW_AT, FLOOR, LAYER, SHOTS, viewAngle, type Block, type CamId,
  type GameState, type Hit, type Person, type Store, type StudioCam, type Touchable, type V3,
} from '../contract';
import { tallies } from '../devices/mixer';
import { Kit } from '../kit';
import { sway } from './act';
import { createB4Models } from './b4';

const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));
import { mounted } from './charts';
const pivotDepth = 42, drum = 22.6, mount = 15;

/** The virtual entrance pupil keeps its calibrated position. Pan/tilt work
 * around a fixed mechanical pivot. Only pumping moves that pivot vertically. */
export function createCameraRig(env: Texture | null, store: Store, light: boolean) {
  const models = createB4Models(env), root = new Group(), blocks: Block[] = [];
  const crane = new Kit(env, .5), pos = new Vector3(), goal = new Vector3();
  const cams = {} as Record<CamId, StudioCam>;
  let freePractice = false;
  const make = (id: CamId) => {
    const shot = SHOTS[id], [x, y, z] = shot.at, standing = id !== 'cam4';
    const yaw = Math.atan2(x - shot.to[0], z - shot.to[2]);
    const cx = x + Math.sin(yaw) * pivotDepth, cz = z + Math.cos(yaw) * pivotDepth;
    const camera = new PerspectiveCamera(viewAngle(shot.mm), 16 / 9, 14, 2600);
    camera.layers.set(LAYER.studio);
    const lens = { mm: Number(shot.mm), focus: 500 };
    cams[id] = { id, camera, lens };
    const pedestal = new Group(), pivot = new Group(), body = new Group();
    pedestal.name = id;
    pedestal.position.set(cx, FLOOR, cz);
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
      blocks.push({ x: [cx - 41, cx + 41], z: [cz - 41, cz + 41], top: y - FLOOR + 49 });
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
      near(px: number, pz: number, look: number): Hit | null {
        if (!available()) return null;
        const dx = px - cx, dz = pz - cz, dist = Math.hypot(dx, dz);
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
        camera.position.set(x, y + height, z);
        goal.fromArray(shot.to);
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
        body.updateWorldMatrix(true, false);
        person.reach('l', point(-22, -27.5, 44));
        person.reach('r', point(18.5, -29, 55));
        person.lookAt(point(-1.7, 21.8, 37));
        person.update(dt);
      },
    };
  };
  const rigs = { cam1: make('cam1'), cam2: make('cam2'), cam3: make('cam3'), cam4: make('cam4') };
  root.traverse(o => o.layers.set(LAYER.studio));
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
    resetDemands(free = false) {
      freePractice = free;
      for (const id of CAMS) rigs[id].reset();
    },
    bindViewfinder(id: CamId, material: MeshBasicMaterial) {
      const panel = rigs[id].screen;
      panel.material.dispose(); panel.material = material;
    },
    update(dt: number, s: Readonly<GameState>, chartY: number) {
      const red = tallies(s.mixer, s.router);
      for (const id of CAMS) rigs[id].update(dt, s, chartY, red[id] === 'air');
    },
    dispose() {
      for (const id of CAMS) {
        rigs[id].screen.material.dispose(); rigs[id].tally.material.dispose();
      }
      root.removeFromParent(); models.dispose(); crane.dispose();
    },
  };
}
