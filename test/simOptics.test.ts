import { readFileSync } from 'node:fs';
import { PerspectiveCamera, Texture, TextureLoader, Vector2, Vector3, Vector4, type WebGLRenderer } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHIP_W, viewAngle } from '../src/simulator/contract';
import { newGame } from '../src/simulator/missions';
import { createPeople } from '../src/simulator/people';
import { createStudio } from '../src/simulator/studio';
import { createCameraRig } from '../src/simulator/studio/cameraRig';
import { asDemand, createFinder, finderBounds, readout } from '../src/simulator/studio/finder';
import { compose, eyeLine, focalForHeight, focalForWidth, focusRange, frameAt, shotHeight } from '../src/simulator/studio/optics';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
function canvasStub() {
  const gradient = () => ({ addColorStop() {} });
  const context = {
    createRadialGradient: gradient, createLinearGradient: gradient, setTransform() {}, fillRect() {}, fillText() {}, putImageData() {},
    beginPath() {}, arc() {}, fill() {}, roundRect() {}, ellipse() {},
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  };
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) });
}

describe('B4 optics and the operator view', () => {
  it('uses the Planner lens reach example for the 16:9 video gate', () => {
    const mm = focalForWidth(3050, 305);
    expect(mm).toBeCloseTo(95.9, 6);
    const field = frameAt(mm, 3050);
    expect(field.horizontal).toBeCloseTo(5.72481, 4);
    expect(field.vertical).toBeCloseTo(3.22204, 3);
    expect(field.width).toBeCloseTo(305);
    expect(field.height).toBeCloseTo(305 * 9 / 16);
    expect(focalForHeight(3050, field.height)).toBeCloseTo(mm);
    expect(frameAt(mm, 6100).width).toBeCloseTo(610);
  });

  it.each([8, 48, 176])('holds the eye line across pan, tilt and zoom at %d mm', mm => {
    const camera = new PerspectiveCamera(viewAngle(mm), 16 / 9, 1, 2000);
    camera.position.set(44, 170, -10);
    for (const point of [new Vector3(-412, 310, -311), new Vector3(56, 20, 710), new Vector3(630, 67, -100)]) {
      const depth = compose(camera, point, mm, .39, .33);
      camera.updateMatrixWorld();
      const p = point.clone().project(camera);
      expect((1 + p.x) / 2).toBeCloseTo(.39, 6);
      expect((1 - p.y) / 2).toBeCloseTo(.33, 6);
      expect(-point.clone().applyMatrix4(camera.matrixWorldInverse).z).toBeCloseTo(depth);
      expect(camera.rotation.z).toBe(0);
    }
  });

  it('gives a physically narrower focus interval at long focal lengths and a useful wheel direction', () => {
    const wide = focusRange(8, 5.6, 500), tight = focusRange(176, 5.6, 500);
    expect(wide.far).toBe(Infinity);
    expect(tight.near).toBeGreaterThan(496);
    expect(tight.far).toBeLessThan(504);
    expect(focusRange(176, 11, 500).far).toBeGreaterThan(tight.far);
    const report = (focus: number, trainingFocusFault = false) => readout({ id: 'cam3', distance: 500, lens: { mm: 176, focus, trainingFocusFault } }, 160);
    expect(report(480).correction).toBe('+');
    expect(report(520).correction).toBe('−');
    expect(report(500).correction).toBe('✓');
    expect(report(480, true).correction).toBe('!');
  });

  it('frames both animated interview partners with looking room, on-axis focus and safe skin measurement', async () => {
    canvasStub();
    vi.stubGlobal('fetch', async () => new Response(new Uint8Array(readFileSync('src/simulator/people/assets/people.bin'))));
    vi.spyOn(TextureLoader.prototype, 'load').mockImplementation(() => new Texture());
    const people = await createPeople(), s = newGame();
    const studio = createStudio({ people, store: { s, changed() {} } });
    try {
      const eyes = [eyeLine(studio.crew.presenter), eyeLine(studio.crew.guest)];
      for (let i = 0; i < 180; i++) {
        s.studio.t += .08;
        studio.update(.08, s);
        if (i < 38) continue;
        for (const [j, id] of (['cam2', 'cam3'] as const).entries()) {
          const eye = eyes[j](new Vector3()), { lens, camera } = studio.cams[id];
          const image = eye.clone().project(camera);
          expect(Math.abs((1 + image.x) / 2 - (j ? .6 : .4))).toBeLessThan(.065);
          expect(Math.abs((1 - image.y) / 2 - .33)).toBeLessThan(.065);
          expect(lens.focus).toBeCloseTo(-eye.applyMatrix4(camera.matrixWorldInverse).z, 4);
          expect(Math.abs(frameAt(lens.mm, lens.focus).height - shotHeight.close)).toBeLessThan(3);
          expect(studio.area(id, 'skin')).not.toBeNull();
        }
      }
      s.studio.chart = 'mark'; s.studio.act = 'lineup';
      for (let j = 0; j < 80; j++) studio.update(.08, s);
      expect(studio.crew.presenter.root.visible).toBe(false);
      for (const cam of Object.values(studio.cams)) {
        expect(cam.lens.mm).toBeCloseTo(CHIP_W * cam.lens.focus / 128, 3);
        expect(studio.area(cam.id, 'white')).not.toBeNull();
      }
      s.studio.chart = 'home'; studio.update(.1, s);
      expect(studio.crew.presenter.root.visible).toBe(false);
      studio.resetDemands(true); studio.update(.1, s);
      expect(studio.crew.presenter.root.visible).toBe(true);
    } finally { studio.dispose(); people.dispose(); }
  });

  it('uses the selected live texture in one extra pass and restores the viewport, including on failure', () => {
    canvasStub();
    const s = newGame(), rig = createCameraRig(null, { s, changed() {} }, false);
    const view = new Vector4(2, 4, 1920, 1080), render = vi.fn(), texture = vi.fn(() => new Texture());
    const renderer = {
      autoClear: true, render, getSize: (v: Vector2) => v.set(1920, 1080), getViewport: (v: Vector4) => v.copy(view),
      setViewport: (x: number | Vector4, y: number, w: number, h: number) => typeof x === 'number' ? view.set(x, y, w, h) : view.copy(x),
    };
    const finder = createFinder(renderer as unknown as WebGLRenderer, { texture });
    try {
      rig.update(1, s, 104);
      const demand = asDemand(rig.demandNear(1085, 136, Math.PI / 2));
      expect(demand?.optics().id).toBe('cam1');
      finder.draw(null, s, 0); expect(render).not.toHaveBeenCalled();
      finder.draw(demand, s, 1);
      expect(render).toHaveBeenCalledTimes(1); expect(texture).toHaveBeenCalledWith('cam1');
      render.mockImplementationOnce(() => { throw new Error('test'); });
      expect(() => finder.draw(demand, s, 2)).toThrow('test');
      expect(renderer.autoClear).toBe(true);
      expect(view.toArray()).toEqual([2, 4, 1920, 1080]);
      for (const [w, h] of [[320, 568], [667, 375], [1366, 768], [2560, 1440]]) {
        const area = finderBounds(w, h);
        expect(Math.min(area.x, area.y, w - area.x - area.w, h - area.y - area.h)).toBeGreaterThanOrEqual(0);
      }
    } finally { finder.dispose(); rig.dispose(); }
  });
});
