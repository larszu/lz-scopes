import { describe, expect, it } from 'vitest';
import { CREW_AT, DESKS, FLOOR, ROOMS, type Block, type V3 } from '../src/simulator/contract';
import { RADIUS, SPEED, blocked, boom, lookDir, playerBodyView, pushOut, roomAt, speedOf, turnTo, walk, walkerAt, type Walker } from '../src/simulator/player/walk';

// walls with the passage as the rooms build them, and the desks
const wall = (x: [number, number], z: [number, number]): Block => ({ x, z, top: 400 });
const BLOCKS: Block[] = [
  wall([-330, 330], [-310, -288]), wall([-330, 330], [318, 340]), wall([-340, -322], [-300, 330]), wall([322, 478], [-300, 199]), wall([322, 478], [293, 340]), wall([460, 482], [-750, 195]), wall([460, 482], [305, 450]),
  wall([470, 1670], [-760, -710]), wall([470, 1670], [416, 460]), wall([1636, 1680], [-750, 450]), ...Object.values(DESKS).map((d) => ({ x: d.x, z: d.z, top: 78 })),
];
const still = { side: 0, ahead: 0, run: false, crouch: false };
const inside = (x: number, z: number) => BLOCKS.some((b) => x > b.x[0] - RADIUS + 0.5 && x < b.x[1] + RADIUS - 0.5 && z > b.z[0] - RADIUS + 0.5 && z < b.z[1] + RADIUS - 0.5 && Math.hypot(x - Math.max(b.x[0], Math.min(b.x[1], x)), z - Math.max(b.z[0], Math.min(b.z[1], z))) < RADIUS - 0.5);

describe('walking', () => {
  it('goes where the camera looks and reaches the walking speed', () => {
    let w = walkerAt(0, 230); for (let i = 0; i < 40; i++) w = walk(w, { ...still, side: 1 }, 0, 1 / 60, []);
    expect(speedOf(w)).toBeGreaterThan(SPEED.walk * 0.97); expect(w.x).toBeGreaterThan(40); expect(Math.abs(w.z - 230)).toBeLessThan(0.01);
    expect(turnTo(w.yaw, -Math.PI / 2)).toBeCloseTo(0, 1); // the body faces the way it goes
  });
  it('stops within a quarter of a second', () => { let w: Walker = { ...walkerAt(0, 0), vx: SPEED.walk }; for (let i = 0; i < 24; i++) w = walk(w, still, 0, 1 / 60, []); expect(speedOf(w)).toBeLessThan(4); });
  it('never gets into a wall or a desk, not even in slow frames', () => {
    let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; let w = walkerAt(0, 230), look = 0, far = 0;
    for (let i = 0; i < 30000; i++) { if (i % 40 === 0) look = r() * 7; w = walk(w, { side: 0, ahead: 1, run: r() < 0.6, crouch: false }, look, i % 3 ? 1 / 60 : 0.1, BLOCKS); if (inside(w.x, w.z)) throw new Error(`inside at ${w.x} ${w.z}`); far = Math.max(far, w.x); }
    expect(far).toBeGreaterThan(-330);
  });
  it('gets from the control room through the passage into the studio', () => {
    let w = walkerAt(0, 230); for (let i = 0; i < 600; i++) { const to = w.x < 300 ? [330, 246] : [700, 246]; w = walk(w, { ...still, ahead: 1 }, Math.atan2(-(to[0] - w.x), -(to[1] - w.z)), 1 / 60, BLOCKS); }
    expect(roomAt(w.x)).toBe('studio');
  });
  it('is put beside a block when it starts inside one', () => { const [x, z] = pushOut(0, -100, BLOCKS); expect(inside(x, z)).toBe(false); });
});
describe('camera behind the shoulder', () => {
  it('stays out of walls, desks and ceilings from every place in every direction', () => {
    let bad = 0, n = 0, short = 0;
    for (let x = -280; x <= 280; x += 40) for (let z = -240; z <= 280; z += 40) {
      const [px, pz] = pushOut(x, z, BLOCKS); if (inside(px, pz)) continue; const from: V3 = [px, FLOOR + 158, pz];
      for (let yaw = 0; yaw < 6.28; yaw += 0.4) for (const pitch of [-0.6, -0.2, 0.3]) { const d = lookDir(yaw, pitch), back: V3 = [-d[0], -d[1], -d[2]], l = boom(from, back, 200, BLOCKS); n++; if (l < 60) short++; if (l > 0 && blocked(from[0] + back[0] * l, from[1] + back[1] * l, from[2] + back[2] * l, BLOCKS, 11)) bad++; }
    }
    expect(bad).toBe(0); expect(n).toBeGreaterThan(5000); expect(short / n).toBeLessThan(0.45);
  });
  it('has its full length in the middle of the studio', () => { const d = lookDir(0, 0); expect(boom([900, 80, 0], [-d[0], -d[1], -d[2]], 230, BLOCKS)).toBe(230); });
  it('knows the crew stands inside the rooms', () => { for (const c of Object.values(CREW_AT)) { const r = ROOMS[roomAt(c.p[0])]; expect(c.p[0]).toBeGreaterThan(r.x[0]); expect(c.p[2]).toBeGreaterThan(r.z[0]); } });
});


describe('avatar visibility during camera flights (#382)', () => {
  it('keeps the head while the third-person camera flies to or away from a desk', () => {
    for (const seated of [true, false]) {
      expect(playerBodyView(true, seated, true, 80, 190)).toEqual({ hideHead: false, visible: true });
      expect(playerBodyView(true, seated, true, 10, 190)).toEqual({ hideHead: false, visible: false });
    }
  });
  it('keeps hands visible without rendering a head in the settled eye view', () => {
    expect(playerBodyView(true, true, false, 10, 190)).toEqual({ hideHead: true, visible: true });
    expect(playerBodyView(false, false, false, 10, 190)).toEqual({ hideHead: true, visible: true });
  });
  it('never draws the headless walking avatar, even against a wall', () => {
    expect(playerBodyView(true, false, false, 120, 190)).toEqual({ hideHead: false, visible: true });
    expect(playerBodyView(true, false, false, 15, 20)).toEqual({ hideHead: false, visible: false });
  });
});

describe('frame-independent motion and sliding', () => {
  const sprint = { ...still, run: true, side: 1 };
  const diagonal = { ...sprint, ahead: 1 };
  function advance(w: Walker, input: typeof still, seconds: number, fps: number, blocks: Block[] = []) {
    const count = Math.round(fps * seconds);
    for (let i = 0; i < count; i++) w = walk(w, input, 0, seconds / count, blocks);
    return w;
  }

  it.each([10, 24, 30, 60, 120, 144, 240])('integrates acceleration, a direction change and braking at %i fps', fps => {
    const started = advance(walkerAt(0, 0), sprint, .5, fps);
    const reached = SPEED.run * (1 - Math.exp(-9 * .5));
    expect(started.vx).toBeCloseTo(reached, 8);
    expect(started.x).toBeCloseTo(SPEED.run * .5 - reached / 9, 8);
    const turned = advance(started, { ...still, ahead: .5, crouch: true }, .5, fps);
    expect(turned.x).toBeCloseTo(started.x + reached * (1 - Math.exp(-4.5)) / 9, 8);
    expect(turned.z).toBeCloseTo(-SPEED.crouch * .5 * (.5 - (1 - Math.exp(-4.5)) / 9), 8);
    expect(turned.crouch).toBeCloseTo(1 - Math.exp(-5), 8);
    const stopped = advance(turned, still, 1, fps);
    expect(speedOf(stopped)).toBe(0);
    expect(Math.hypot(stopped.x - turned.x, stopped.z - turned.z)).toBeCloseTo((speedOf(turned) - 1.5) / 13, 8);
  });

  it('uses the entire tangent displacement after touching a wall, without storing inward speed', () => {
    const fence = [wall([100, 100.1], [-900, 900])];
    const free = advance(walkerAt(0, 0), diagonal, 1, 60);
    for (const fps of [10, 24, 60, 144]) {
      const along = advance(walkerAt(0, 0), diagonal, 1, fps, fence);
      expect(along.x).toBeCloseTo(100 - RADIUS, 8);
      expect(along.vx).toBeCloseTo(0, 8);
      expect(along.z).toBeCloseTo(free.z, 8);
      expect(along.vz).toBeCloseTo(free.vz, 8);
      const away = walk(along, { ...sprint, side: -1 }, 0, 1 / fps, fence);
      expect(away.vx).toBeLessThan(0);
      expect(away.x).toBeLessThan(along.x);
    }
  });

  it('slides into an inside corner in either block order, stops immediately and can back out', () => {
    const a = wall([100, 100.05], [-200, 200]), b = wall([-200, 200], [-100.05, -100]);
    for (const blocks of [[a, b], [b, a]]) {
      const corner = walk(walkerAt(0, 0), diagonal, 0, .45, blocks);
      expect(corner.x).toBeCloseTo(100 - RADIUS, 8);
      expect(corner.z).toBeCloseTo(-100 + RADIUS, 8);
      expect(speedOf(corner)).toBeCloseTo(0, 8);
      const back = walk(corner, { ...diagonal, ahead: -1, side: -1 }, 0, .1, blocks);
      expect(back.x).toBeLessThan(corner.x);
      expect(back.z).toBeGreaterThan(corner.z);
    }
  });

  it('rounds a convex corner instead of snagging on a rectangular clearance box', () => {
    const obstacle = [wall([0, 75], [0, 100])];
    const paths = [10, 30, 60, 144].map(fps => {
      let w = walkerAt(-50, -19);
      for (let i = 0; i < fps; i++) {
        w = walk(w, sprint, 0, 1 / fps, obstacle);
        const dx = w.x - Math.max(0, Math.min(75, w.x)), dz = w.z - Math.max(0, Math.min(100, w.z));
        expect(Math.hypot(dx, dz)).toBeGreaterThanOrEqual(RADIUS - .00001);
      }
      return w;
    });
    for (const w of paths) {
      expect(w.x).toBeGreaterThan(240);
      expect(w.z).toBeLessThan(-RADIUS);
      expect(Math.hypot(w.x - paths[0].x, w.z - paths[0].z)).toBeLessThan(.5);
    }
  });

  it('does not cross a thin wall even when one time slice travels farther than a body width', () => {
    const obstacle = [wall([32, 32.02], [-100, 100])];
    const moving = { ...walkerAt(0, 0), vx: 10_000 };
    const w = walk(moving, sprint, 0, .1, obstacle);
    expect(w.x).toBeCloseTo(32 - RADIUS, 8);
    expect(speedOf(w)).toBeCloseTo(0);
    expect(walk(moving, sprint, 0, .1, [{ ...obstacle[0], top: 5 }]).x).toBeGreaterThan(100);
  });

  it('recovers even a tiny initial overlap before testing for the next impact', () => {
    const fence = [wall([100, 100.1], [-100, 100])];
    const start = walkerAt(100 - RADIUS + 1e-7, 0);
    const w = walk(start, sprint, 0, .1, fence);
    expect(w.x).toBeCloseTo(100 - RADIUS, 9);
    expect(w.vx).toBe(0);
  });

  it('keeps the full width of a passage with parallel walls and a flush seam', () => {
    const passage = [
      wall([-100, 0], [RADIUS, 100]), wall([0, 100], [RADIUS, 100]),
      wall([-100, 100], [-100, -RADIUS]),
    ];
    const start = walkerAt(-150, 0);
    const open = advance(start, sprint, 1, 12);
    const through = advance(start, sprint, 1, 12, passage);
    expect(through.x).toBeCloseTo(open.x, 8);
    expect(through.vx).toBeCloseTo(open.vx, 8);
    expect(through.z).toBeCloseTo(0, 8);
  });

  it('does not turn depenetration into momentum or move during paused and invalid frames', () => {
    const solid = [wall([-5, 5], [-80, 80])];
    const w = walk(walkerAt(0, 0), still, 0, .1, solid);
    expect(Math.abs(w.x)).toBe(5 + RADIUS);
    expect(speedOf(w)).toBe(0);
    const running = { ...w, vx: SPEED.run };
    for (const dt of [0, -1, NaN, Infinity]) expect(walk(running, sprint, 1.4, dt, solid)).toEqual(running);
    const turning = walk(w, { ...still, crouch: true }, 1.4, .1, solid, true);
    expect(turning.yaw).toBeCloseTo(1.4 * (1 - Math.exp(-3)));
    expect(turning.crouch).toBeCloseTo(1 - Math.exp(-1));
  });
});
