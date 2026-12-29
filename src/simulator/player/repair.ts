// Plugging a cable takes real play time, independent of the capped physics step.
export function cableRepair(now: number) {
  let previous: number | null = now, elapsed = 0;
  return {
    suspend() { previous = null; },
    progress(ms: number, active: boolean) {
      if (active && previous !== null) elapsed += Math.max(0, ms - previous);
      previous = active ? ms : null;
      return Math.min(1, elapsed / 1600);
    },
  };
}
