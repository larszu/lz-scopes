import type { DockviewApi } from 'dockview-core';

type Zone = 'left' | 'right' | 'top' | 'bottom' | 'center';

/** A short edge zone creates a split. The centre exchanges the two visible scopes. */
export function dropZone(u: number, v: number): Zone {
  const edge = Math.min(u, 1 - u, v, 1 - v);
  if (edge >= 0.22) return 'center';
  return edge === u ? 'left' : edge === 1 - u ? 'right' : edge === v ? 'top' : 'bottom';
}

function swap(api: DockviewApi, from: string, to: string) {
  // Moving the sole panel removes its group. Exchange identifiers in one restore
  // instead, keeping split dimensions, tab order, source assignments and zoom.
  const layout = api.toJSON();
  const exchange = (id: string) => id === from ? to : id === to ? from : id;
  const visit = (node: typeof layout.grid.root) => {
    if (Array.isArray(node.data)) return node.data.forEach(visit);
    const group = node.data;
    group.views = group.views.map(exchange);
    if (group.activeView) group.activeView = exchange(group.activeView);
    if (group.activeView === from) layout.activeGroup = group.id;
  };
  visit(layout.grid.root);
  api.fromJSON(layout);
}

/** Keep Dockview's native tab docking and the scope's measuring gestures independent. */
export function enableHeaderDrag(root: HTMLElement, api: DockviewApi) {
  root.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'mouse' || !e.isPrimary || e.button !== 0 || root.querySelector('.lzs-dock.compact') || root.classList.contains('compact') || api.hasMaximizedGroup()) return;
    if (!(e.target instanceof Element) || e.target.closest('button, a, select, input, label, [role=button], [role=combobox], [contenteditable]')) return;
    const head = e.target.closest<HTMLElement>('.phead[data-panel]');
    if (!head || !root.contains(head)) return;
    const from = 'p' + head.dataset.panel;
    const marker = document.createElement('div');
    marker.className = 'scope-drop';
    marker.setAttribute('aria-hidden', 'true');
    const events = new AbortController();
    const opts = { signal: events.signal, capture: true };
    let active = false;
    const cancel = () => {
      events.abort();
      marker.remove();
      root.classList.remove('dragging-scope');
      if (root.hasPointerCapture(e.pointerId)) root.releasePointerCapture(e.pointerId);
    };
    const locate = (p: PointerEvent) => {
      const target = document.elementFromPoint(p.clientX, p.clientY)?.closest<HTMLElement>('.panel[data-panel], .phead[data-panel]');
      if (!target || !root.contains(target)) return;
      const to = 'p' + target.dataset.panel;
      if (from === to) return;
      const dest = api.getPanel(to);
      if (!dest) return;
      const rect = dest.group.element.getBoundingClientRect();
      const zone = dropZone((p.clientX - rect.x) / rect.width, (p.clientY - rect.y) / rect.height);
      return { dest, zone, rect };
    };
    window.addEventListener('pointermove', p => {
      if (e.pointerId !== p.pointerId) return;
      if (!active && Math.hypot(p.clientX - e.clientX, p.clientY - e.clientY) < 6) return;
      if (!active) {
        active = true;
        root.setPointerCapture(p.pointerId);
        root.classList.add('dragging-scope');
        document.body.append(marker);
      }
      const hit = locate(p);
      marker.hidden = !hit;
      if (!hit) return;
      const { zone, rect: r } = hit;
      const w = zone === 'left' || zone === 'right' ? r.width / 2 : r.width;
      const h = zone === 'top' || zone === 'bottom' ? r.height / 2 : r.height;
      marker.textContent = zone === 'center' ? '⇄' : ({ top: '↑', bottom: '↓', left: '←', right: '→' })[zone];
      Object.assign(marker.style, {
        left: (zone === 'right' ? r.right - w : r.left) + 'px', top: (zone === 'bottom' ? r.bottom - h : r.top) + 'px',
        width: w + 'px', height: h + 'px',
      });
    }, opts);
    window.addEventListener('pointerup', p => {
      if (e.pointerId !== p.pointerId) return;
      const hit = active && locate(p);
      cancel();
      const panel = api.getPanel(from);
      if (!panel || !hit || root.querySelector('.lzs-dock.compact') || root.classList.contains('compact')) return;
      if (hit.zone === 'center') swap(api, from, hit.dest.id);
      else panel.api.moveTo({ group: hit.dest.group, position: hit.zone });
    }, opts);
    window.addEventListener('keydown', k => { if (k.key === 'Escape') { k.stopPropagation(); cancel(); } }, opts);
    window.addEventListener('pointercancel', cancel, opts);
    window.addEventListener('blur', cancel, { signal: events.signal });
  }, { capture: true });
}
