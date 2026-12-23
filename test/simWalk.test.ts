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
