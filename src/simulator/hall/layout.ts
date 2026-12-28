import { FLOOR, LAYER, ROOMS, type Block, type CamId } from '../contract';
import type { RigSetup } from '../studio/cameraRig';

export const CENTRE = -1480, DECK = FLOOR + 78;
export const STAGE = { x: [CENTRE - 572, CENTRE + 572], z: [-1100, -580], top: 78 } as const;
export const HALL_SHOTS = {
  cam1: { at: [CENTRE, 84, 16], to: [CENTRE, 120, -702], mm: 22 },
  cam2: { at: [CENTRE + 330, 84, -135], to: [CENTRE, 148, -705], mm: 58 },
  cam3: { at: [CENTRE - 356, 80, -150], to: [CENTRE + 248, 108, -827], mm: 47 },
  cam4: { at: [CENTRE - 493, 278, 158], to: [CENTRE, 130, -794], mm: 8.5 },
} as const satisfies RigSetup['shots'];
export const singerX = (t: number) => CENTRE + 6 * Math.sin(t * .62) + 2 * Math.sin(t * 1.91);
export const hallSetup: RigSetup = {
  shots: HALL_SHOTS, layer: LAYER.hall,
  follow(id: CamId, time, point) {
    if (id === 'cam2') point.x = singerX(time);
    if (id === 'cam1') point.x += 36 * Math.sin(time * .25);
    if (id === 'cam3') point.x += 13 * Math.sin(time * .8);
  },
};

export function hallBlocks(): Block[] {
  const h = ROOMS.hall, g = ROOMS.gallery, [lo, hi] = g.z;
  // Extend the returns across the entire gap between buildings. Include the
  // open door leaf and jambs, leaving a clear lane from z 105 to 233.
  return [
    { x: [g.x[0] - 12, g.x[1] + 8], z: [h.z[0] - 10, lo + 13], top: h.h },
    { x: [g.x[0] - 12, g.x[1] + 8], z: [hi - 9, h.z[1] + 10], top: h.h },
    { x: [h.x[0] - 10, h.x[0] + 16], z: h.z, top: h.h },
    { x: h.x, z: [h.z[0] - 10, h.z[0] + 22], top: h.h },
    { x: h.x, z: [h.z[1] - 14, h.z[1] + 10], top: h.h },
    STAGE,
    ...[-1, 1].map<Block>(side => ({
      x: [CENTRE + side * 605 - 44, CENTRE + side * 605 + 44], z: [-720, -530], top: 256,
    })),
  ];
}
