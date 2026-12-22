import { describe, expect, it } from 'vitest';
import { BLOCKS, EYE, FLOOR, ROOM, SEE_FIGURE, STAND, bodyAt, eyeY, free, gait, move, shot, step } from '../src/simulator/player';

const at = (x: number, z: number, yaw = 0) => ({ ...bodyAt(x, z, yaw), seated: false });

describe('the player in the control room', () => {
  it('keeps the body inside the walls and out of the desk', () => {
    expect(free(0, 150)).toBe(true);
    expect(free(ROOM.x[0] - 1, 150)).toBe(false);
    expect(free(0, ROOM.z[1] + 1)).toBe(false);
    // the middle of the desk and its edge plus the shoulders
    expect(free(-12, 0)).toBe(false);
    expect(free(-12, 40)).toBe(false);
    expect(free(-12, 60)).toBe(true);
  });
  it('slides along the desk instead of stopping dead', () => {
    const b = at(-12, 60);
    // straight towards the desk: nothing moves
    expect(step(b, 0, -20)).toEqual({ x: -12, z: 60 });
    // sideways and into the desk: the sideways part stays
    expect(step(b, 20, -20)).toEqual({ x: 8, z: 60 });
  });
  it('every station is a spot the player can stand on', () => {
    for (const [name, s] of Object.entries(STAND)) expect([name, free(s.x, s.z)]).toEqual([name, true]);
  });
  it('turns steps into room axes', () => {
    const f = move(0, 10, 0);
    expect(f.dx).toBeCloseTo(0); expect(f.dz).toBeCloseTo(-10); // looking at the desk is towards −z
    const r = move(0, 0, 10);
    expect(r.dx).toBeCloseTo(10); expect(r.dz).toBeCloseTo(0);
    const turned = move(Math.PI / 2, 10, 0);
    expect(turned.dx).toBeCloseTo(-10); expect(turned.dz).toBeCloseTo(0);
  });
  it('sits lower than it stands and crouches lower still', () => {
    expect(eyeY(bodyAt(0, 0))).toBe(FLOOR + EYE.seat);
    expect(eyeY(at(0, 0))).toBe(FLOOR + EYE.stand);
    expect(eyeY({ ...at(0, 0), crouch: 1 })).toBe(FLOOR + EYE.crouch);
  });

  it('puts the first person camera in the eye and the third behind the shoulder', () => {
    const b = at(0, 150);
    const first = shot(b, 0, 0, 'first');
    expect([first.x, first.y, first.z]).toEqual([0, FLOOR + EYE.stand, 150]);
    const third = shot(b, 0, 0, 'third');
    expect(third.z).toBeGreaterThan(first.z); // looking at −z means standing back towards +z
    expect(third.y).toBeGreaterThan(first.y);
    expect(third.x).not.toBe(0); // over the shoulder, not in the neck
    expect(third.yaw).toBe(0);
  });
  it('pulls the third person camera closer instead of through the back wall', () => {
    const far = shot(at(0, 150), 0, 0, 'third'), tight = shot(at(0, ROOM.z[1] - 30), 0, 0, 'third');
    expect(tight.z - (ROOM.z[1] - 30)).toBeLessThan(far.z - 150);
    expect(tight.z).toBeLessThan(ROOM.z[1]);
  });
  it('may look over the desk but not stand in it', () => {
    // in front of the desk looking at it: the camera behind the player stays in the room
    const s = shot(at(-12, 60), 0, -0.2, 'third', BLOCKS);
    expect(free(s.x, s.z) || s.z > 60).toBe(true);
  });
  it('stays behind the figure when the player looks down at the desk', () => {
    // a glance down used to swing the camera up to the ceiling: the player then saw the room from
    // above and no longer their own back
    const b = at(-12, 120), head = eyeY(b);
    for (const pitch of [-0.3, -0.6, -1]) {
      const s = shot(b, 0, pitch, 'third', BLOCKS);
      expect(s.y - head, `pitch ${pitch}`).toBeLessThan(60);
      expect(s.y, `pitch ${pitch}`).toBeGreaterThan(head);
      expect(s.far, `pitch ${pitch}`).toBeGreaterThanOrEqual(SEE_FIGURE);
    }
  });
  it('never tips the picture over, however far down the player looks', () => {
    for (const pitch of [-1.2, -1.35]) expect(shot(at(-12, 120), 0, pitch, 'third', BLOCKS).pitch).toBeGreaterThan(-Math.PI / 2);
  });
  it('shows the figure at every station of the room', () => {
    for (const [name, p] of Object.entries(STAND)) {
      const s = shot({ ...at(p.x, p.z, p.yaw), seated: name === 'seat' }, p.yaw, -0.1, 'third', BLOCKS);
      expect(s.far, name).toBeGreaterThanOrEqual(SEE_FIGURE);
    }
  });
  it('counts the walking cycle', () => {
    expect(gait(0)).toBe(0);
    expect(gait(75)).toBeCloseTo(0.5);
    expect(gait(150)).toBeCloseTo(0);
  });
});
