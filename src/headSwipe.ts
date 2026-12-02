// Swipe on a panel head = full screen and back (#185): a finger (or pen) pulled up from the
// free part of the head enlarges the panel to the whole dock, pulled down on the enlarged
// panel's head brings the layout back. The ⤢ button and Esc do the same. Controls in the head
// (scope, source, ⚙, buttons) keep their taps; the tab beside it is the drag handle of the
// docking (long press, then drag), so the two never compete: the swipe starts on the head only.

/** Pull distance and the steepness a swipe needs (vertical share of the movement). */
export const SWIPE_PX = 36, SWIPE_SLOPE = 1.5;

/** Direction of a finger movement; null while too short or too flat. */
export function swipeDir(dx: number, dy: number): 'up' | 'down' | null {
  if (Math.abs(dy) < SWIPE_PX || Math.abs(dy) < Math.abs(dx) * SWIPE_SLOPE) return null;
  return dy < 0 ? 'up' : 'down';
}

const CONTROLS = 'button, select, input, textarea, a, label, .pop-trigger';

/**
 * Wire the swipe to a panel head. `isMax` tells whether the panel is enlarged; `toggle` enlarges
 * or restores it. Mouse is left alone (double click on the body and ⤢ exist).
 */
export function attachHeadSwipe(head: HTMLElement, isMax: () => boolean, toggle: () => void) {
  let start: { id: number; x: number; y: number } | null = null;
  head.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || !e.isPrimary || (e.target as HTMLElement).closest(CONTROLS)) return;
    start = { id: e.pointerId, x: e.clientX, y: e.clientY };
    try { head.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  });
  head.addEventListener('pointermove', (e) => {
    if (!start || start.id !== e.pointerId) return;
    const d = swipeDir(e.clientX - start.x, e.clientY - start.y);
    if (!d) return;
    start = null;
    if ((d === 'up') !== isMax()) toggle();
  });
  const end = (e: PointerEvent) => { if (start?.id === e.pointerId) start = null; };
  head.addEventListener('pointerup', end);
  head.addEventListener('pointercancel', end);
}
