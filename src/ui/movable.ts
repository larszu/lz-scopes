// Drag the title, never its controls. Pointer capture belongs to the stable window
// because a camera status update can replace its title while a drag is in flight.
export function movable(box: HTMLElement, header: string, key: string) {
  type Point = { x: number; y: number };
  let pos: Point | null = null;
  let drag: { id: number; dx: number; dy: number; previous: Point | null } | null = null;
  const store = 'lz-scopes.position.' + key;
  try {
    const saved = JSON.parse(localStorage.getItem(store) || 'null');
    if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) pos = saved;
  } catch { /* private browsing */ }
  function place() {
    if (!pos) {
      for (const prop of ['left', 'top', 'bottom', 'right', 'margin']) box.style.removeProperty(prop);
      return;
    }
    if (!box.offsetWidth) return;
    const clamp = (v: number, room: number) => Math.round(Math.max(0, Math.min(v, room)));
    Object.assign(box.style, { margin: '0', bottom: 'auto', right: 'auto',
      left: clamp(pos.x, innerWidth - box.offsetWidth) + 'px',
      top: clamp(pos.y, innerHeight - box.offsetHeight) + 'px' });
  }
  function save() {
    try {
      if (pos) localStorage.setItem(store, JSON.stringify(pos));
      else localStorage.removeItem(store);
    } catch { /* transient */ }
  }
  const reset = () => { pos = null; place(); save(); };
  const title = (e: Event) => e.target instanceof Element && e.target.closest(header)
    && !e.target.closest('button,input,select,a,textarea,summary');
  box.addEventListener('pointerdown', e => {
    if (!title(e) || e.button !== 0 || !e.isPrimary || drag) return;
    const b = box.getBoundingClientRect();
    drag = { id: e.pointerId, dx: e.clientX - b.left, dy: e.clientY - b.top, previous: pos };
    box.setPointerCapture(e.pointerId);
    box.classList.add('moving');
    e.preventDefault();
  });
  box.addEventListener('pointermove', e => {
    if (!drag || drag.id !== e.pointerId) return;
    pos = { x: e.clientX - drag.dx, y: e.clientY - drag.dy };
    place();
  });
  function finish(cancel: boolean) {
    if (!drag) return;
    const { id, previous } = drag;
    drag = null;
    if (cancel) pos = previous;
    if (box.hasPointerCapture(id)) box.releasePointerCapture(id);
    box.classList.remove('moving');
    place(); save();
  }
  for (const event of ['pointercancel', 'pointerup', 'lostpointercapture'] as const) {
    box.addEventListener(event, e => { if (drag?.id === e.pointerId) finish(event !== 'pointerup'); });
  }
  box.addEventListener('dblclick', e => {
    // Capture retargets the synthesized click to the box, even over the title.
    const underPointer = document.elementFromPoint(e.clientX, e.clientY);
    if (title(e) || (e.target === box && underPointer?.closest(header) === box.querySelector(header))) reset();
  });
  const escape = (e: KeyboardEvent) => {
    if (!drag || e.key !== 'Escape') return;
    e.preventDefault(); e.stopImmediatePropagation(); finish(true);
  };
  window.addEventListener('keydown', escape, true);
  window.addEventListener('resize', place);
  const observer = new ResizeObserver(place);
  observer.observe(box);
  place();
  box.addEventListener('close', () => {
    observer.disconnect();
    window.removeEventListener('keydown', escape, true);
    window.removeEventListener('resize', place);
  }, { once: true });
  return reset;
}
