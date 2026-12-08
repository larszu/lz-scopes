// Swipe on a panel head = full screen and back (#185): a finger (or pen) pulled up from the
// free part of the head enlarges the panel to the whole dock, pulled down on the enlarged
// panel's head brings the layout back. The ⤢ button and Esc do the same. Controls in the head
// (scope, source, ⚙, buttons) keep their taps; the tab beside it is the drag handle of the
// docking (long press, then drag), so the two never compete: the swipe starts on the head only.
// Lists and fields (select, input) never start a swipe; buttons do, their tap stays a tap.

/** Pull distance and the steepness a swipe needs (vertical share of the movement). */
export const SWIPE_PX = 36, SWIPE_SLOPE = 1.5;

/** Direction of a finger movement; null while too short or too flat. */
export function swipeDir(dx: number, dy: number): 'up' | 'down' | null {
  if (Math.abs(dy) < SWIPE_PX || Math.abs(dy) < Math.abs(dx) * SWIPE_SLOPE) return null;
  return dy < 0 ? 'up' : 'down';
}

/** Controls that use the finger themselves (lists, text, sliders): a swipe never starts there. */
const FIELDS = 'select, input, textarea, a, label';

/**
 * Wire the swipe to a panel head. `isMax` tells whether the panel is enlarged; `toggle` enlarges
 * or restores it. Mouse is left alone (double click on the body and ⤢ exist).
 */
export function attachHeadSwipe(head: HTMLElement, isMax: () => boolean, toggle: () => void) {
  let start: { id: number; x: number; y: number } | null = null;
  // A narrow head (two panels side by side on a tablet) is all buttons: the swipe may start on a
  // button too. A tap stays a tap; once the finger has swiped, the click that follows is dropped.
  let swallow = false;
  head.addEventListener('click', (e) => { if (swallow) { swallow = false; e.stopPropagation(); e.preventDefault(); } }, true);
  head.addEventListener('pointerdown', (e) => {
    swallow = false;
    const on = e.target as HTMLElement;
    if (e.pointerType === 'mouse' || !e.isPrimary || on.closest(FIELDS)) return;
    start = { id: e.pointerId, x: e.clientX, y: e.clientY };
    // capture on the head only from its free part: a button keeps its own (implicit) capture,
    // so that its click still reaches it
    if (!on.closest('button')) try { head.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  });
  head.addEventListener('pointermove', (e) => {
    if (!start || start.id !== e.pointerId) return;
    const d = swipeDir(e.clientX - start.x, e.clientY - start.y);
    if (!d) return;
    start = null;
    swallow = true;
    setTimeout(() => { swallow = false; }, 1000);
    if ((d === 'up') !== isMax()) toggle();
  });
  const end = (e: PointerEvent) => { if (start?.id === e.pointerId) start = null; };
  head.addEventListener('pointerup', end);
  head.addEventListener('pointercancel', end);
}
