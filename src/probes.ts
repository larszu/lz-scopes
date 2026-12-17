// Several measuring points per picture (#305): numbered, set with Shift+click, removed with a right
// click on the point. Positions are source pixels of the picture.

export const MAX_EXTRA_PROBES = 8;
export interface ProbePoint { x: number; y: number }

/** The list with one more point (at most 8 extras; a point on an existing one is not added twice). */
export function addProbe(list: ProbePoint[], p: ProbePoint): ProbePoint[] {
  if (list.some((q) => q.x === p.x && q.y === p.y) || list.length >= MAX_EXTRA_PROBES) return list;
  return [...list, { x: p.x, y: p.y }];
}

/** Index of the point within `radius` (source pixels) of x/y that is nearest, or -1. */
export function nearestProbe(list: ProbePoint[], x: number, y: number, radius: number): number {
  let best = -1, bd = radius;
  list.forEach((q, i) => { const d = Math.hypot(q.x - x, q.y - y); if (d <= bd) { bd = d; best = i; } });
  return best;
}

/** Numbering: 1 is the main point, the extras follow as 2 … 9. */
export const probeNumber = (extraIndex: number) => extraIndex + 2;
