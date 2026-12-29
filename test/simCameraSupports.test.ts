import { readFileSync } from 'node:fs';
import { Box3, InstancedMesh, LOD, Matrix4, MeshBasicMaterial, Raycaster, Texture, TextureLoader, Vector2, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { CAMS, FLOOR, LAYER, SHOTS, type People } from '../src/simulator/contract';
import { hallSetup } from '../src/simulator/hall/layout';
import { newGame } from '../src/simulator/missions';
import { createPeople } from '../src/simulator/people';
import { blocked } from '../src/simulator/player/walk';
import { createCameraRig } from '../src/simulator/studio/cameraRig';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function setup(hall = false, people?: People) {
  const s = newGame(), rig = createCameraRig(null, { s, changed() {} }, false, hall ? hallSetup : undefined, people);
  const frame = (dt = .1) => { rig.update(dt, s, 104); rig.root.updateMatrixWorld(true); };
  frame();
  return { rig, frame };
}

it('slides two nested column stages with a fixed 53.3 cm steering ring, keeping the skid grounded', () => {
  const { rig, frame } = setup();
  try {
    const base = rig.root.getObjectByName('cam1')!;
    const wheel = base.getObjectByName('steering-ring') as LOD;
    const collar = base.getObjectByName('pedestal-collar')!;
    const bottom = base.getObjectByName('pedestal-skid') as LOD;
    const bounds = new Box3().setFromObject(bottom);
    expect(bounds.min.y).toBeCloseTo(FLOOR);
    expect(bounds.max.y).toBeCloseTo(FLOOR + 63);
    expect(new Box3().setFromObject(wheel, true).getSize(new Vector3()).x).toBeCloseTo(53.3, 1);
    const top = wheel.position.y, middle = collar.position.y;
    const lift = rig.rigs.cam1.touch;
    for (const [steps, delta] of [[20, 18], [-30, -14]]) {
      lift.step('lift', steps);
      frame(5);
      expect(wheel.position.y - top).toBeCloseTo(delta);
      expect(collar.position.y - middle).toBeCloseTo(delta / 2);
      expect(new Box3().setFromObject(bottom).equals(bounds)).toBe(true);
    }
  } finally { rig.dispose(); }
});

it('rotates all three hubs by the distance rolled in both directions', () => {
  const { rig, frame } = setup();
  try {
    rig.resetDemands(true);
    const hubs = rig.root.getObjectByName('pedestal-hubs') as InstancedMesh;
    const axle = new Matrix4();
    expect(hubs.count).toBe(3);
    for (const cm of [0, 6.25, 12.5, 6.25, 0]) {
      rig.movePedestal({ cam: 'cam1', cm, caught: false });
      frame();
      for (let i = 0; i < hubs.count; i++) {
        hubs.getMatrixAt(i, axle);
        expect(axle.elements[13]).toBeCloseTo(6.25);
        expect(Math.atan2(axle.elements[6], axle.elements[5])).toBeCloseTo(cm / 6.25, 5);
      }
    }
  } finally { rig.dispose(); }
});

it.each([false, true])('keeps the jib out of the picture and synchronises pan, monitor and demand (hall %s)', hall => {
  const { rig, frame } = setup(hall);
  try {
    const cam = rig.cams.cam4, jib = rig.rigs.cam4.jib!;
    const tripod = rig.root.getObjectByName('jib-dolly')!, yoke = tripod.getObjectByName('jib-yoke')!;
    const shoe = rig.rigs.cam4.screen.parent!.parent!;
    const layer = hall ? LAYER.hall : LAYER.studio;
    const standing = tripod.position;
    expect(blocked(standing.x, FLOOR + 130, standing.z, rig.blocks, 12)).toBe(true);
    const ray = new Raycaster();
    ray.layers.set(layer);
    for (const id of CAMS) {
      for (const x of [-.9, 0, .9]) for (const y of [-.9, 0, .9]) {
        ray.setFromCamera(new Vector2(x, y), rig.cams[id].camera);
        expect(ray.intersectObject(tripod).length, id + ' ' + x + '/' + y).toBe(0);
      }
    }
    const panel = new MeshBasicMaterial();
    rig.bindViewfinder('cam4', panel);
    expect(jib.monitor.material).toBe(panel);
    expect(jib.monitor.layers.isEnabled(layer)).toBe(false);
    rig.showViewfinders(false);
    expect(jib.monitor.visible).toBe(false);
    rig.showViewfinders(true);
    expect(jib.monitor.visible).toBe(true);
    expect(yoke.getWorldPosition(new Vector3()).distanceTo(shoe.getWorldPosition(new Vector3()))).toBeLessThan(.001);
    const [x, , z] = jib.controls;
    const spot = (side: number) => {
      const px = x + Math.cos(jib.yaw) * side, pz = z - Math.sin(jib.yaw) * side;
      expect(blocked(px, FLOOR + 100, pz, rig.blocks, 23)).toBe(false);
      return rig.demandNear(px, pz, Math.atan2(px - x, pz - z));
    };
    expect(spot(92)).toBeNull();
    rig.resetDemands(true);
    expect(spot(92)).toMatchObject({ key: 'zoom', part: { id: 'cameraDemand' } });
    expect(spot(-92)?.key).toBe('focus');
    cam.manual = { pan: -.83, tilt: -.27, mm: 25, focus: 923 };
    frame();
    const axis = new Vector3(0, 0, 1).transformDirection(yoke.matrixWorld);
    expect(Math.atan2(axis.x, axis.z)).toBeCloseTo(cam.manual.pan);
    expect(axis.y).toBeCloseTo(0);
    expect(cam.lens).toEqual({ mm: 25, focus: 923 });
    expect(cam.camera.position.toArray()).toEqual((hall ? hallSetup.shots : SHOTS).cam4.at);
  } finally { rig.dispose(); }
});

it('places a skinned operator behind the counterweights with both hands on the controls', async () => {
  const blob = readFileSync('src/simulator/people/assets/people.bin');
  vi.stubGlobal('fetch', async () => new Response(new Uint8Array(blob)));
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({
    createRadialGradient: () => ({ addColorStop() {} }), fillRect() {},
  }) }) });
  vi.spyOn(TextureLoader.prototype, 'load').mockImplementation(() => new Texture<HTMLImageElement>());
  const people = await createPeople(), spawn = vi.spyOn(people, 'spawn');
  const { rig, frame } = setup(false, people);
  try {
    const operator = spawn.mock.results[0].value;
    expect(operator.root).toBe(rig.root.getObjectByName('jib-operator'));
    expect(operator.root.position.y).toBe(FLOOR);
    expect(blocked(operator.root.position.x, FLOOR + 120, operator.root.position.z, rig.blocks, 12)).toBe(true);
    const { controls, yaw } = rig.rigs.cam4.jib!;
    for (let i = 0; i < 50; i++) {
      frame();
      if (i < 10) continue;
      for (const side of [-1, 1]) {
        const grip = new Vector3(...controls).add(new Vector3(side * 20 * Math.cos(yaw), 1, -side * 20 * Math.sin(yaw)));
        const name = side === -1 ? 'Bip01 L Finger' : 'Bip01 R Finger';
        const finger = (n: number) => operator.root.getObjectByName(name + n)!.getWorldPosition(new Vector3());
        const palm = finger(0).lerp(finger(2), .5);
        expect(palm.distanceTo(grip)).toBeLessThan(3);
      }
    }
  } finally { rig.dispose(); people.dispose(); }
});
