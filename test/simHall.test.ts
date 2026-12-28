import { readFileSync } from 'node:fs';
import { Texture, TextureLoader, Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NEUTRAL } from '../src/simulator/camera';
import { CAMS, FLOOR, LAYER, type MissionView } from '../src/simulator/contract';
import { cut, prepare } from '../src/simulator/devices/mixer';
import { createHall } from '../src/simulator/hall';
import { CENTRE, HALL_SHOTS, hallBlocks } from '../src/simulator/hall/layout';
import { concertPractice, productions } from '../src/simulator/hall/production';
import { newGame } from '../src/simulator/missions';
import { createPeople } from '../src/simulator/people';
import { createRegie } from '../src/simulator/regie';
import { blocked, roomAt, walk, walkerAt, waypoint } from '../src/simulator/player/walk';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Concert hall', () => {
  it('walks both ways through the west passage and stops at jambs, the rear wall and stage', () => {
    const blocks = hallBlocks();
    let w = walkerAt(46, 170);
    const move = (yaw: number, frames: number) => {
      for (let i = 0; i < frames; i++) w = walk(w, { ahead: 1, side: 0, run: true, crouch: false }, yaw, .05, blocks);
    };
    move(Math.PI / 2, 25);
    expect(roomAt(w.x)).toBe('gallery');
    expect(waypoint(w.x, [CENTRE, FLOOR, 0])[0]).toBeLessThan(-710);
    expect(waypoint(w.x, [0, FLOOR, 0])[0]).toBeGreaterThan(-330);
    move(Math.PI / 2, 33);
    expect(roomAt(w.x)).toBe('hall');
    move(-Math.PI / 2, 50);
    expect(roomAt(w.x)).toBe('regie');
    for (const z of [40, 240]) {
      w = walkerAt(-210, z); move(Math.PI / 2, 50);
      expect(w.x).toBeGreaterThan(-330);
    }
    w = walkerAt(CENTRE, -300); move(0, 60);
    expect(w.z).toBeCloseTo(-557);
    move(Math.PI, 90); expect(w.z).toBeCloseTo(583);
    expect(blocked(-520, FLOOR + 160, 170, blocks, 11)).toBe(false);
    expect(blocked(-520, FLOOR + 240, 170, blocks, 11)).toBe(true);
    expect(waypoint(400, [1005, FLOOR, -380])[0]).toBeGreaterThan(400);
  });

  it('keeps router, camera, mixer and chart state separate through multiple selections and resets', () => {
    const s = newGame(), desk = productions(s), ref = s;
    s.studio.chart = 'mark'; s.router.out.led = 'line2'; s.ccu.cam2.controls.iris = 98;
    const initial = structuredClone(s);
    expect(desk.select('hall')).toBe(true);
    expect(s).toBe(ref);
    expect(s.studio.chart).toBe('home');
    expect(s.router.out.led).toBe('lyrics');
    expect(s.ccu.cam2.controls.iris).toBe(NEUTRAL.iris + 38);
    s.mixer = cut(prepare(s.mixer, 'cam3')); s.router.out.led = 'gfx'; s.ccu.cam2.controls.iris = 151;
    const live = structuredClone(s);
    expect(desk.select('hall')).toBe(false);
    desk.select('studio'); expect(s).toEqual(initial);
    desk.select('hall'); expect(s).toEqual(live);
    desk.reset(); expect(s).toEqual(initial); expect(desk.active).toBe('studio');
    expect(desk.hall.router.out.led).toBe('lyrics');
    expect(desk.hall.mixer.pgm).toBe('cam1');
  });

  it('requires intercom, iris and an on-time preview-to-program cut on the live transmission', () => {
    const s = productions(newGame()).hall, task = concertPractice();
    const tick = (dt = .1) => task.tick({ s, dt, player: { p: [0, 0, 0], room: 'regie', station: 'mixer', walking: false },
      level: () => null, clipped: () => null } satisfies MissionView);
    expect(task.correct('cam3')).toBe(false);
    expect(tick()).toEqual([]);
    expect(task.correct('cam2')).toBe(true);
    expect(tick()).toEqual([]);
    s.ccu.cam2.controls.iris = NEUTRAL.iris;
    expect(tick()[0].kind).toBe('say');
    tick(); s.router.out.tx = 'bars'; s.mixer = cut(s.mixer); task.cut(s.mixer); tick(8);
    expect(task.review().ok).toBe(false);
    s.router.out.tx = 'pgm'; s.mixer = prepare(s.mixer, 'cam3'); tick();
    s.mixer = cut(s.mixer); task.cut(s.mixer); tick(8.1);
    expect(task.review().ok).toBe(false);
    s.mixer = prepare(s.mixer, 'cam4'); tick();
    s.mixer.pgm = 'cam4'; tick(); // A direct programme punch is not a CUT.
    expect(task.review().ok).toBe(false);
    s.mixer.pgm = 'cam3';
    s.mixer = cut(s.mixer); task.cut(s.mixer); expect(tick()[0].kind).toBe('say');
    expect(task.review().ok).toBe(true);
  });

  it('coaches the signal path, counts eight cuts and shortens the next round', () => {
    const s = productions(newGame()).hall, task = concertPractice();
    const tick = (dt = .1) => task.tick({ s, dt, player: { p: [0, 0, 0], room: 'regie', station: 'mixer', walking: false },
      level: () => null, clipped: () => null });
    task.correct('cam2'); s.ccu.cam2.controls.iris = NEUTRAL.iris; tick();
    s.router.out.tx = 'bars'; tick(); expect(task.review().message).toContain('TX');
    s.router.out.tx = 'pgm'; s.mixer.ftbOn = true; tick(); expect(task.review().message).toContain('FTB');
    s.mixer.ftbOn = false;
    for (const id of ['cam2','cam3','cam4','cam1','cam3','cam2','cam1','cam4'] as const) {
      s.mixer = cut(prepare(s.mixer,id)); task.cut(s.mixer); tick();
      expect(task.review().ok).toBe(true);
    }
    expect(task.review().message).toMatch(/8 (of|von) 8/);
    expect(task.review().message).toContain('7 s');
    tick(7.1); expect(task.review().ok).toBe(false);
  });

  it('builds the real band, four isolated lenses and physical tally lights without a GPU', async () => {
    const context = {
      createRadialGradient: () => ({ addColorStop() {} }), setTransform() {}, fillRect() {}, fillText() {}, putImageData() {}, beginPath() {}, arc() {}, fill() {}, roundRect() {},
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    };
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) });
    vi.stubGlobal('fetch', async () => new Response(new Uint8Array(readFileSync('src/simulator/people/assets/people.bin'))));
    vi.spyOn(TextureLoader.prototype, 'load').mockImplementation(() => new Texture());
    const people = await createPeople(), s = productions(newGame()).hall;
    const regie = createRegie({ people, sign: { air: 'AIR', off: 'OFF' } });
    const cast = vi.spyOn(people, 'spawn');
    const hall = createHall(people, { s, changed() {} }, null, false);
    try {
      const blocks = [...regie.blocks, ...hall.blocks];
      let w = walkerAt(46, 194); // The actual standing position beside the RCP chair.
      for (const yaw of [Math.PI / 2, -Math.PI / 2]) {
        for (let i = 0; i < 50; i++) w = walk(w, { ahead: 1, side: 0, run: true, crouch: false }, yaw, .05, blocks);
        expect(roomAt(w.x)).toBe(yaw > 0 ? 'hall' : 'regie');
      }
      s.studio.t = 3;
      hall.update(.1, s); hall.root.updateMatrixWorld(true);
      for (const id of CAMS) {
        const c = hall.cameras.cams[id].camera, shot = HALL_SHOTS[id];
        expect(c.layers.isEnabled(LAYER.hall)).toBe(true);
        expect(c.layers.isEnabled(LAYER.studio)).toBe(false);
        expect(c.position.toArray()).toEqual(shot.at);
        const point = new Vector3(...shot.to).project(c);
        expect(Math.max(Math.abs(point.x), Math.abs(point.y))).toBeLessThan(.25);
        expect(point.z).toBeLessThan(1);
      }
      // Verify the live subjects in addition to the calibrated marks. Let
      // the drummer finish sitting, then sample over ten seconds of stage movement.
      const closeups = (['cam2', 'cam3'] as const).map(id => {
        const role = id === 'cam2' ? 'presenter' : 'sound';
        const person = cast.mock.results[cast.mock.calls.findIndex(([who]) => who === role)].value;
        return { id, left: person.root.getObjectByName('Bip01 LEye')!, right: person.root.getObjectByName('Bip01 REye')! };
      });
      for (let i = 0; i < 128; i++) {
        s.studio.t += .1; hall.update(.1, s); hall.root.updateMatrixWorld(true);
        if (i < 20) continue;
        for (const { id, left, right } of closeups) {
          const { camera, lens } = hall.cameras.cams[id];
          const eye = left.getWorldPosition(new Vector3()).lerp(right.getWorldPosition(new Vector3()), .5);
          const image = eye.clone().project(camera);
          expect(Math.abs((1 + image.x) / 2 - (id === 'cam2' ? .5 : .56))).toBeLessThan(.035);
          expect(Math.abs((1 - image.y) / 2 - (id === 'cam2' ? .33 : .30))).toBeLessThan(.035);
          expect(lens.focus).toBeCloseTo(-eye.applyMatrix4(camera.matrixWorldInverse).z, 4);
          expect(Math.abs(lens.mm - HALL_SHOTS[id].mm)).toBeLessThan(3);
        }
      }
      const rigs = hall.cameras.rigs;
      expect(rigs.cam1.tally.material.color.r).toBeGreaterThan(1);
      s.mixer = cut(prepare(s.mixer, 'cam3')); s.studio.t += .5;
      hall.update(.1, s); hall.root.updateMatrixWorld(true);
      expect(rigs.cam1.tally.material.color.r).toBeLessThan(.1);
      expect(rigs.cam3.tally.material.color.r).toBeGreaterThan(1);
      let skinned = 0;
      hall.root.traverse(node => {
        if (node.type === 'SkinnedMesh') skinned++;
        if (!node.matrixWorld.elements.every(Number.isFinite)) throw new Error('Invalid pose ' + node.name);
      });
      expect(skinned).toBeGreaterThanOrEqual(6);
    } finally { hall.dispose(); regie.dispose(); people.dispose(); }
  });
});
