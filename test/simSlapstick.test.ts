import { Group } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createSlapstick } from '../src/simulator/crew/slapstick';
import { crewPractice } from '../src/simulator/crew/practice';
import { CAMS, FLOOR, LAYER, SHOTS, type V3 } from '../src/simulator/contract';
import { pushOut } from '../src/simulator/player/walk';
import { newGame } from '../src/simulator/missions';
import { createCameraRig } from '../src/simulator/studio/cameraRig';

function setup() {
  const p = { root: new Group(), eyes: 160, speaking: vi.fn() };
  const me = { root: new Group(), reach: vi.fn<(_hand: 'l' | 'r', _point: V3 | null) => void>() };
  me.root.position.set(0, FLOOR, 52); p.root.position.set(0, FLOOR, 0);
  const gag = createSlapstick([{ id: 'cam1', p }]);
  return { p, me, gag };
}

describe('opt-in studio gag', () => {
  it('starts off and only accepts a deliberate opt-in during free practice', () => {
    const { me, gag } = setup();
    expect(gag.nearby(me, 0)).toBeNull();
    for (const mode of [undefined, 'first', 'white']) {
      gag.enable(true, mode);
      expect(gag.enabled).toBe(false);
      expect(gag.tap(me, 0)).toBe(false);
    }
    gag.enable(true, 'free');
    expect(gag.nearby(me, 0)).toBe('cam1');
    expect(gag.tap(me, Math.PI)).toBe(false);
    me.root.position.z = 75;
    expect(gag.tap(me, 0)).toBe(false);
    me.root.position.z = -52;
    expect(gag.tap(me, Math.PI)).toBe(false);
    gag.dispose();
  });
  it('animates one shoulder contact, releases the hand and resets the operator before cooldown ends', () => {
    const { me, gag, p } = setup();
    gag.enable(true, 'free');
    expect(gag.tap(me, 0)).toBe(true);
    expect(gag.tap(me, 0)).toBe(false);
    expect(gag.update(.18, me, 0)).toBe(false);
    expect(gag.reply).toBeNull();
    expect(gag.update(.18, me, 0)).toBe(true);
    expect(me.reach).toHaveBeenLastCalledWith('r', [17, FLOOR + 139, 10]);
    expect(gag.reply).toBe('cam1');
    expect(gag.update(.15, me, 0)).toBe(false);
    expect(p.speaking).toHaveBeenLastCalledWith(true);
    expect(p.root.rotation.z).not.toBe(0);
    expect(gag.accent.visible).toBe(true);
    gag.accent.traverse(o => expect(o.layers.isEnabled(LAYER.studio)).toBe(false));
    gag.update(.3, me, 0);
    expect(me.reach).toHaveBeenLastCalledWith('r', null);
    gag.update(2, me, 0);
    expect(gag.remaining).toBe(6);
    expect(gag.reply).toBeNull();
    expect(gag.accent.visible).toBe(false);
    expect(p.root.rotation.z).toBe(0);
    expect(p.speaking).toHaveBeenLastCalledWith(false);
    expect(gag.tap(me, 0)).toBe(false);
    gag.update(0, me, 0);
    expect(gag.remaining).toBe(6);
    gag.update(5.19, me, 0);
    expect(gag.tap(me, 0)).toBe(true);
    gag.dispose();
  });
  it('cancels a missed tap, yields both hands to other activities and resets immediately on opt-out', () => {
    const { me, gag, p } = setup();
    gag.enable(true, 'free'); gag.tap(me, 0); gag.update(.2, me, 0);
    expect(gag.update(.2, me, Math.PI)).toBe(false);
    expect(gag.reply).toBeNull();
    expect(me.reach).toHaveBeenLastCalledWith('r', null);
    gag.reset(); gag.enable(true, 'free');
    gag.tap(me, 0); gag.update(.25, me, 0);
    me.reach.mockClear();
    gag.update(.2, null, 0, true);
    expect(me.reach).not.toHaveBeenCalled();
    gag.reset(); gag.enable(true, 'free');
    gag.tap(me, 0); gag.update(.25, me, 0);
    gag.update(.2, null, 0);
    expect(me.reach).toHaveBeenLastCalledWith('r', null);
    gag.reset(); gag.enable(true, 'free');
    gag.tap(me, 0); gag.update(.6, me, 0);
    gag.enable(false, 'free');
    expect(gag.remaining).toBe(0);
    expect(gag.enabled).toBe(false);
    expect(gag.accent.visible).toBe(false);
    expect(p.root.rotation.z).toBe(0);
    expect(p.speaking).toHaveBeenLastCalledWith(false);
    expect(me.reach).toHaveBeenLastCalledWith('r', null);
    gag.dispose();
  });
  it('leaves camera controls, mission data and fault correction independent during a gag', () => {
    const { me, p, gag } = setup(), s = newGame(), before = JSON.stringify(s);
    const rig = createCameraRig(null, { s, changed: vi.fn() }, false);
    const crew = crewPractice(1);
    crew.enable(true); const incident = crew.tick(8)!;
    const shot = SHOTS[CAMS[0]], yaw = Math.atan2(shot.at[0] - shot.to[0], shot.at[2] - shot.to[2]);
    p.root.position.set(shot.at[0] + Math.sin(yaw) * 112, FLOOR, shot.at[2] + Math.cos(yaw) * 112);
    p.root.rotation.y = yaw;
    const { x, z } = p.root.position;
    const [px, pz] = pushOut(x, z + 20, [...rig.blocks, { x: [x - 24, x + 24], z: [z - 24, z + 24], top: 180 }]);
    me.root.position.set(px, FLOOR, pz);
    gag.enable(true, 'free');
    expect(gag.tap(me, yaw)).toBe(true);
    gag.update(.4, me, yaw);
    expect(crew.incident).toBe(incident);
    expect(crew.focus(incident.cam, 500)).toBe(150);
    rig.rigs.cam1.touch.step('zoom', 2);
    rig.update(1, s, 104);
    expect(rig.cams.cam1.lens.mm).toBeGreaterThan(shot.mm);
    expect(crew.correct(incident.cam)).toBe(true);
    expect(crew.focus(incident.cam, 500)).toBe(500);
    expect(JSON.stringify(s)).toEqual(before);
    rig.dispose(); gag.dispose();
  });
});
