import { describe, expect, it } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { CAMS, SHOTS, viewAngle } from '../src/simulator/contract';
import { newGame } from '../src/simulator/missions';
import { createCameraRig } from '../src/simulator/studio/cameraRig';
import { takeCamera } from '../src/simulator/studio/cameraControl';
import { pushOut } from '../src/simulator/player/walk';
import { asDemand, finderBounds } from '../src/simulator/studio/finder';

describe('Operating a real simulator camera in free practice', () => {
  it.each([false, true])('changes the actual framing, lens and focus, then hands back to the automatic operator (light=%s)', light => {
    const s = newGame(), rig = createCameraRig(null, { s, changed() {} }, light);
    try {
      const [x, , z] = SHOTS.cam1.at;
      const tick = () => { rig.update(1, s, 104); rig.root.updateMatrixWorld(); };
      rig.resetDemands(true);
      tick();
      const demand = asDemand(rig.demandNear(x - 75, z + 66, -Math.PI / 2));
      expect(demand?.optics().id).toBe('cam1');
      const cam = rig.cams.cam1, start = { ...cam.lens }, camera = cam.camera as PerspectiveCamera;
      const before = camera.getWorldDirection(new Vector3());
      const subject = camera.position.clone().addScaledVector(before, start.focus);
      const peer = rig.cams.cam2.camera.matrixWorld.clone();
      const saved = JSON.stringify([s.router, s.mixer, s.ccu, s.view]);
      const op = takeCamera(cam);
      tick();
      expect(camera.getWorldDirection(new Vector3()).distanceTo(before)).toBeLessThan(.0001);
      expect(op.key('ArrowRight', 'ArrowRight')).toBe(true);
      op.key('ArrowUp', 'ArrowUp');
      op.key('Equal', '+');
      op.key('BracketLeft', '[');
      tick();
      const image = subject.clone().project(camera);
      expect(image.x).toBeLessThan(-.06);
      expect(image.y).toBeLessThan(-.06);
      expect(camera.fov).toBeCloseTo(viewAngle(start.mm * 1.075), 4);
      expect(demand?.optics().lens.focus).toBeCloseTo(start.focus / 1.05);
      expect(rig.cams.cam2.camera.matrixWorld.equals(peer)).toBe(true);
      expect(JSON.stringify([s.router, s.mixer, s.ccu, s.view])).toBe(saved);
      op.key('KeyR', 'r');
      tick();
      expect(subject.clone().project(camera).x).toBeCloseTo(0, 4);
      expect(cam.lens).toEqual(start);
      op.aim(.6, -.25); op.adjust('zoom', 12); op.adjust('focus', 12);
      tick();
      expect(camera.fov).toBeLessThan(viewAngle(start.mm) / 2);
      op.release();
      tick();
      expect(cam.manual).toBeUndefined();
      expect(cam.lens).toEqual(start);
      expect(camera.getWorldDirection(new Vector3()).distanceTo(before)).toBeLessThan(.0001);
      expect(asDemand(rig.demandNear(x + 75, z + 66, Math.PI / 2))?.optics().id).toBe('cam1');
    } finally { rig.dispose(); }
  });

  it('offers the crane console only during free practice and turns its actual optical head', () => {
    const s = newGame(), rig = createCameraRig(null, { s, changed() {} }, true);
    try {
      const [x, z] = pushOut(914, 276, rig.blocks);
      const near = () => asDemand(rig.demandNear(x, z, 2.46));
      expect(near()).toBeNull();
      rig.resetDemands(true);
      rig.update(1, s, 104);
      expect(near()?.optics().id).toBe('cam4');
      const cam = rig.cams.cam4, heading = cam.camera.getWorldDirection(new Vector3());
      const op = takeCamera(cam);
      op.aim(.2, .15); op.adjust('zoom', 6); rig.update(.1, s, 104);
      expect(heading.angleTo(cam.camera.getWorldDirection(new Vector3()))).toBeGreaterThan(.1);
      expect(cam.lens.mm).toBeGreaterThan(SHOTS.cam4.mm);
      op.release();
      s.ccu.cam4.dead = true;
      expect(near()).toBeNull();
    } finally { rig.dispose(); }
  });

  it('respects physical stops, fine movement on long lenses and stale input after handoff', () => {
    const s = newGame(), rig = createCameraRig(null, { s, changed() {} }, false);
    try {
      rig.update(1, s, 104);
      for (const id of CAMS) {
        const cam = rig.cams[id], op = takeCamera(cam), start = { ...op.head };
        op.aim(.2, 0);
        const wide = start.pan - op.head.pan;
        op.reset();
        op.adjust('zoom', 1e5); op.adjust('focus', 1e5);
        expect(op.head.mm).toBe(176); expect(op.head.focus).toBe(5000);
        op.aim(.2, 0);
        expect(start.pan - op.head.pan).toBeLessThan(wide);
        op.aim(1e6, -1e6);
        expect(op.head.tilt).toBeCloseTo(Math.PI / 3);
        expect(start.pan - op.head.pan).toBeCloseTo(Math.PI * 75 / 180);
        op.adjust('zoom', -1e5); op.adjust('focus', -1e5);
        expect(op.head.mm).toBe(Math.min(8, start.mm));
        expect(op.head.focus).toBe(80);
        op.aim(NaN, 1); op.adjust('zoom', Infinity);
        expect(Object.values(op.head).every(Number.isFinite)).toBe(true);
        op.release();
        const next = takeCamera(cam);
        op.aim(2, 2); op.release();
        expect(cam.manual).toEqual(start);
        next.release();
      }
    } finally { rig.dispose(); }
  });

  it.each([[320, 640], [568, 320], [1024, 768], [1920, 1080]])('keeps the complete finder between touch controls at %i × %i', (width, height) => {
    const { x, y, w, h } = finderBounds(width, height, true);
    expect(y).toBeGreaterThanOrEqual(60);
    expect(y + h).toBeLessThanOrEqual(height - 60);
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x + w).toBeLessThanOrEqual(width);
    expect(w / h).toBeCloseTo(896 / 632, 2);
  });
});
