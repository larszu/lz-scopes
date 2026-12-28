import { afterEach, describe, expect, it, vi } from 'vitest';
import { Group, InstancedMesh, LOD, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, Vector3 } from 'three';
import { type Person, CAMS, CHIP_W, CREW_AT, FLOOR, LAYER, SHOTS, viewAngle } from '../src/simulator/contract';
import { newGame } from '../src/simulator/missions';
import { blocked, pushOut } from '../src/simulator/player/walk';
import { createCameraRig } from '../src/simulator/studio/cameraRig';

function setup(light = false) {
  const s = newGame(), rig = createCameraRig(null, { s, changed() {} }, light);
  const tick = () => { rig.update(20, s, 104); rig.root.updateMatrixWorld(); };
  tick();
  return { rig, s, tick };
}
let fixture: ReturnType<typeof setup>;
afterEach(() => fixture?.rig.dispose());

describe('B4 studio cameras', () => {
  it('keeps the existing shots and live screen layers, with an independent tally per rig', () => {
    const { rig } = fixture = setup();
    for (const id of CAMS) {
      const cam = rig.cams[id].camera as PerspectiveCamera;
      expect(cam.position.toArray()).toEqual(SHOTS[id].at);
      expect(cam.fov).toBeCloseTo(viewAngle(SHOTS[id].mm), 5);
      expect(rig.rigs[id].screen.layers.test(cam.layers)).toBe(false);
      expect(rig.rigs[id].screen.layers.isEnabled(LAYER.world)).toBe(true);
    }
    const panel = new MeshBasicMaterial();
    rig.bindViewfinder('cam2', panel);
    expect(rig.rigs.cam2.screen.material).toBe(panel);
    expect(rig.rigs.cam1.tally.material).not.toBe(rig.rigs.cam2.tally.material);
  });
  it('uses the right zoom and left focus from reachable positions, with hard stops and reset', () => {
    const { rig, tick } = fixture = setup();
    const [x, , z] = SHOTS.cam1.at, cam = rig.cams.cam1.camera as PerspectiveCamera;
    const lens = rig.cams.cam1.lens, focus = lens.focus;
    const right = rig.demandNear(x + 75, z + 66, Math.PI / 2)!;
    const left = rig.demandNear(x - 75, z + 66, -Math.PI / 2)!;
    expect([left.key, right.key]).toEqual(['focus', 'zoom']);
    const p = new Vector3(1100, 22, -430), projected = p.clone().project(cam).x;
    right.part.step(right.key, 10); left.part.step(left.key, -4); tick();
    expect(p.project(cam).x).toBeGreaterThan(projected * 2);
    expect(lens.focus).toBeLessThan(focus);
    expect(rig.cams.cam2.lens.mm).toBe(SHOTS.cam2.mm);
    right.part.step(right.key, 1000); left.part.step(left.key, -1000); tick();
    expect(lens).toEqual({ mm: 176, focus: 80 });
    right.part.down(right.key); tick();
    expect(lens.mm).toBeCloseTo(SHOTS.cam1.mm);
    expect(lens.focus).toBe(80);
    rig.resetDemands(); tick();
    expect(lens.focus).toBeCloseTo(focus);
  });
  it('raises the lens, monitor and head while wheels stay put, and restores chart calibration', () => {
    const { rig, s, tick } = fixture = setup();
    const [x, y, z] = SHOTS.cam1.at;
    const front = rig.demandNear(x, z - 40, Math.PI)!;
    expect(front.key).toBe('lift');
    const vf = () => rig.rigs.cam1.screen.getWorldPosition(new Vector3()).y, before = vf();
    const base = rig.root.getObjectByName('cam1')!;
    const wheel = base.children.find(child => child instanceof LOD && !child.position.y)!;
    expect(wheel.getWorldPosition(new Vector3()).y).toBe(FLOOR);
    front.part.step('lift', 20); tick();
    expect(rig.cams.cam1.camera.position.y).toBe(y + 18);
    // The tilt changes slightly to keep the presenter framed.
    expect(Math.abs(vf() - before - 18)).toBeLessThan(1);
    expect(wheel.getWorldPosition(new Vector3()).y).toBe(FLOOR);
    front.part.step('zoom', 20); front.part.step('focus', 10);
    s.studio.chart = 'mark'; tick();
    expect(rig.demandNear(x, z - 40, Math.PI)).toBeNull();
    for (const id of CAMS) {
      const c = rig.cams[id];
      expect(c.camera.position.toArray()).toEqual(SHOTS[id].at);
      const chart = new Vector3(CREW_AT.chart.p[0], FLOOR + 99, CREW_AT.chart.p[2]);
      expect(c.lens.focus).toBeCloseTo(chart.distanceTo(c.camera.position));
      expect(c.lens.mm).toBeCloseTo(CHIP_W * c.lens.focus / 128);
    }
  });
  it('allows deliberate overrides on the free practice chart and restores its exact framing', () => {
    const { rig, s, tick } = fixture = setup();
    s.studio.chart = 'mark'; rig.resetDemands(true); tick();
    const [x, , z] = SHOTS.cam1.at, original = { ...rig.cams.cam1.lens };
    const control = rig.demandNear(x + 75, z + 66, Math.PI / 2)!;
    control.part.step(control.key, 3); tick();
    expect(rig.cams.cam1.lens.mm).toBeGreaterThan(original.mm);
    expect(rig.cams.cam1.lens.focus).toBeCloseTo(original.focus);
    control.part.down(control.key); tick();
    expect(rig.cams.cam1.lens.mm).toBeCloseTo(original.mm);
    rig.resetDemands();
    expect(rig.demandNear(x + 75, z + 66, Math.PI / 2)).toBeNull();
  });
  it('protects the stand, keeps the commands in reach and ignores dead, remote and unsupported feeds', () => {
    const { rig, s } = fixture = setup(true);
    const [x, , z] = SHOTS.cam1.at;
    expect(blocked(x, FLOOR + 70, z + 42, rig.blocks, 11)).toBe(true);
    const [px, pz] = pushOut(x + 30, z + 61, rig.blocks);
    expect(rig.demandNear(px, pz, Math.PI / 2)?.key).toBe('zoom');
    expect(rig.demandNear(px, pz, -Math.PI / 2)).toBeNull();
    expect(rig.demandNear(x - 75, z + 66, -Math.PI / 2)).toBeNull();
    s.ccu.cam1.dead = true;
    expect(rig.demandNear(px, pz, Math.PI / 2)).toBeNull();
    s.ccu.cam1.dead = false; s.view.cam1 = 'concert';
    expect(rig.demandNear(px, pz, Math.PI / 2)).toBeNull();
    expect(rig.touch).toHaveLength(3);
  });
  it('shares meshes, switches detail by distance and bounds the triangle budget', () => {
    const { rig } = fixture = setup();
    const cam = new PerspectiveCamera();
    const totals = (distance: number) => {
      cam.position.set(1010, 58, 112 + distance); cam.updateMatrixWorld();
      const model = rig.root.getObjectByName('cam1')!;
      model.traverse(o => { if (o instanceof LOD) o.update(cam); });
      let triangles = 0, calls = 0;
      model.traverseVisible(o => {
        if (o instanceof Mesh) {
          calls++; triangles += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3;
          o.geometry.computeBoundingSphere();
          expect(Number.isFinite(o.geometry.boundingSphere!.radius)).toBe(true);
        }
      });
      return { triangles, calls };
    };
    const close = totals(80), far = totals(600);
    expect(close.triangles).toBeLessThan(26000);
    expect(far.triangles).toBeLessThan(9000);
    expect(far.calls).toBeLessThan(16);
    const first = (id: string) => rig.root.getObjectByName(id)!.getObjectByName('paint') as Mesh;
    expect(first('cam1').geometry).toBe(first('cam2').geometry);
  });
});

describe('staffed dolly in free practice', () => {
  it.each(['cam1', 'cam2', 'cam3'] as const)('moves %s, its lens, viewfinder, hands, collision and demand together', id => {
    const { rig, s } = fixture = setup();
    const base = rig.root.getObjectByName(id)!;
    const lens = rig.cams[id].camera, shot = SHOTS[id];
    const axis = new Vector3().fromArray(shot.at).sub(new Vector3().fromArray(shot.to)).setY(0).normalize();
    const origin = base.position.clone(), camera = lens.position.clone();
    const shadow = rig.blocks.find(b => Math.abs((b.x[0] + b.x[1]) / 2 - origin.x) < 1e-4)!;
    const operator = rig.blocks.find(b => Math.abs((b.x[0] + b.x[1]) / 2 - origin.x - axis.x * 70) < 1e-4)!;
    const controls = structuredClone(s.ccu);
    const root = new Group();
    const person = { root, pose: vi.fn(), reach: vi.fn(), lookAt: vi.fn(), update: vi.fn() };
    function frame(cm: number, release = 0) {
      rig.movePedestal({ cam: id, cm, caught: cm === 34, release });
      rig.update(.1, s, 104);
      rig.rigs[id].operator(person as unknown as Person, .1);
      rig.root.updateMatrixWorld(true);
    }
    frame(34); // a scripted exercise cannot accidentally move the cameras
    expect(base.position.distanceTo(origin)).toBe(0);
    expect(rig.root.getObjectByName('pedestal-cable')!.visible).toBe(false);
    expect(rig.routeClear(id, origin.x, origin.z)).toBe(false);
    expect(rig.routeClear(id, origin.x + 300, origin.z)).toBe(true);
    const screen = rig.rigs[id].screen.getWorldPosition(new Vector3());
    const pos = new Vector3(...CREW_AT.presenter.p);
    const before = pos.clone().project(lens);
    rig.resetDemands(true);
    for (let cm = 2; cm <= 34; cm += 2) frame(cm);
    expect(person.pose).toHaveBeenLastCalledWith('walk', -20);
    const expected = origin.clone().addScaledVector(axis, 34);
    expect(base.position.distanceTo(expected)).toBeCloseTo(0);
    expect(lens.position.distanceTo(camera.addScaledVector(axis, 34))).toBeCloseTo(0);
    expect(pos.project(lens).distanceTo(before)).toBeGreaterThan(.001);
    expect(rig.rigs[id].screen.getWorldPosition(new Vector3()).distanceTo(screen)).toBeGreaterThan(30);
    expect(root.position.distanceTo(expected.clone().addScaledVector(axis, 70))).toBeCloseTo(0);
    expect(person.reach).toHaveBeenCalledWith('l', expect.any(Array));
    expect(person.reach).toHaveBeenCalledWith('r', expect.any(Array));
    for (const [bounds, centre] of [[shadow, base.position], [operator, root.position]] as const) {
      expect((bounds.x[0] + bounds.x[1]) / 2).toBeCloseTo(centre.x);
      expect((bounds.z[0] + bounds.z[1]) / 2).toBeCloseTo(centre.z);
    }
    const behind = base.position.clone().addScaledVector(axis, 98);
    expect(rig.demandNear(behind.x, behind.z, Math.atan2(axis.x, axis.z))?.part.root).toBe(base);
    expect(rig.root.getObjectByName('pedestal-cable')!.visible).toBe(true);
    frame(34);
    expect(person.pose).toHaveBeenLastCalledWith('stand', 0);
    const grip = person.reach.mock.calls.at(-2)![1] as number[];
    frame(34, .5);
    const hand = new Vector3().fromArray(person.reach.mock.calls.at(-2)![1]);
    const lead = rig.root.getObjectByName('pedestal-cable')!.children[1] as InstancedMesh;
    const segment = new Matrix4();
    lead.getMatrixAt(6, segment);
    const cable = new Vector3(0, -.5, 0).applyMatrix4(segment).applyMatrix4(lead.matrixWorld);
    expect(hand.distanceTo(cable)).toBeLessThan(.2);
    expect(hand.distanceTo(new Vector3().fromArray(grip))).toBeGreaterThan(10);
    frame(32);
    expect(person.pose).toHaveBeenLastCalledWith('walk', 20);
    rig.resetDemands(false);
    frame(10);
    expect(lens.position.toArray()).toEqual(shot.at);
    expect(base.position.distanceTo(origin)).toBe(0);
    expect(rig.root.getObjectByName('pedestal-cable')!.visible).toBe(false);
    expect(s.ccu).toEqual(controls);
    expect(rig.cams.cam4.camera.position.toArray()).toEqual(SHOTS.cam4.at);
  });
});
