import { afterEach, expect, it, vi } from 'vitest';
import { attach, type AppHooks, type SimToApp } from '../src/simFeed';
import { miniMatch } from '../src/simMini';
import { createLaptop } from '../src/simulator/laptop';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('requires exposure and both balances to agree with the five-step reference', () => {
  const match = { iris: 160, whiteR: 86, whiteB: 166 };
  expect(miniMatch({ iris: 140, whiteR: 128, whiteB: 128 }).matched).toBe(false);
  for (const key of ['iris', 'whiteR', 'whiteB']) expect(miniMatch({ ...match, [key]: 128 }).matched).toBe(false);
  const target = miniMatch(match);
  expect(target.matched).toBe(true);
  expect(target.steps).toHaveLength(5);
  for (const [r, g, b] of target.steps) {
    expect(r).toBeCloseTo(g);
    expect(b).toBeCloseTo(g);
  }
  expect(miniMatch({ iris: 192, whiteR: 192, whiteB: 64 }).steps.flat().every(v => v >= 0 && v <= 1)).toBe(true);
});

// The controls, modal, message handlers and laptop run unchanged. Only the
// native elements, browser paint scheduling and the two window ends are stubs.
class El extends EventTarget {
  children: El[] = [];
  style = {};
  dataset: Record<string, string> = {};
  attrs: Record<string, string> = {};
  open = false;
  value = '';
  oninput?: () => void;
  contentWindow = { postMessage: vi.fn() };
  constructor(readonly tag: string) { super(); }
  setAttribute(key: string, value: string) { this.attrs[key] = value; }
  append(...kids: El[]) { this.children.push(...kids.filter(k => k instanceof El)); }
  replaceChildren(...kids: El[]) { this.children = []; this.append(...kids); }
  showModal() { this.open = true; }
  close() { if (this.open) { this.open = false; this.dispatchEvent(new Event('close')); } }
  closest(s: string) { return s.includes('#simulator-side') && this.attrs.id === 'simulator-side' ? this : null; }
  remove() {}
  focus() {}
  getContext() { return { scale() {}, fillText() {} }; }
}

function browser() {
  const parent = { postMessage: vi.fn() };
  const win = Object.assign(new EventTarget(), { parent, top: parent, setTimeout, open: vi.fn() });
  const nodes: El[] = [];
  vi.stubGlobal('window', win);
  vi.stubGlobal('Element', El);
  vi.stubGlobal('document', {
    createElement(tag: string) { const el = new El(tag); nodes.push(el); return el; },
    body: new El('body'), querySelectorAll: () => [], querySelector: () => null,
  });
  const pending = new Map<number, () => void>();
  let seq = 0;
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => { pending.set(++seq, cb); return seq; });
  vi.stubGlobal('cancelAnimationFrame', (n: number) => pending.delete(n));
  const paint = () => { const batch = [...pending.values()]; pending.clear(); batch.forEach(cb => cb()); };
  const message = (source: unknown, data: unknown) => win.dispatchEvent(Object.assign(new Event('message'), { source, data }));
  return { win, nodes, parent, message, paint, pending };
}

it('only lets the seated practice laptop suspend the outer 3D game', () => {
  const { win, nodes, message } = browser();
  const part = createLaptop({ app: { url: './index.html' } });
  try {
    const frame = nodes.find(n => n.tag === 'iframe')!.contentWindow;
    message(frame, { lz: 'ready' });
    part.focus(true);
    message(frame, { lz: 'mini', open: true });
    expect(part.miniPlaying).toBe(false);
    part.focus(true, true);
    expect(frame.postMessage).toHaveBeenLastCalledWith({ lz: 'practice', allowed: true }, '*', []);
    message(win, { lz: 'mini', open: true });
    expect(part.miniPlaying).toBe(false);
    message(frame, { lz: 'mini', open: true });
    expect(part.miniPlaying).toBe(true);
    part.focus(false);
    expect(part.miniPlaying).toBe(false);
    expect(frame.postMessage).toHaveBeenLastCalledWith({ lz: 'practice', allowed: false }, '*', []);
  } finally { part.dispose(); }
});

function laptop() {
  const env = browser();
  const { win, nodes, parent, message } = env;
  const execute = vi.fn(), addSource = vi.fn(() => ({ id: 'router' }));
  attach({ state: { panels: [] }, measureControls: new El('div'), execute, addSource } as unknown as AppHooks);
  const launch = () => {
    const e = new Event('click', { cancelable: true });
    const target = new El('button');
    target.setAttribute('id', 'simulator-side');
    Object.defineProperty(e, 'target', { value: target });
    win.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    return nodes.find(n => n.open)!;
  };
  const send = (data: SimToApp) => message(parent, data);
  const escape = () => win.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
  return { ...env, execute, addSource, launch, send, escape };
}

it('plays once, coalesces input, resets and closes without commands or a second window', async () => {
  const { launch, send, nodes, pending, paint, parent, win, escape, execute, addSource } = laptop();
  send({ lz: 'practice', allowed: true });
  const game = launch();
  expect(launch()).toBe(game);
  await vi.waitFor(() => expect(game.dataset.complete).toBe('false'));
  const adjust = (key: string, value: number) => {
    const input = nodes.find(n => n.attrs['data-mini'] === key)!;
    input.value = String(value); input.oninput!();
  };
  adjust('iris', 160); adjust('whiteR', 86); adjust('whiteB', 166);
  expect(pending.size).toBe(1);
  paint();
  expect(game.dataset.complete).toBe('true');
  expect(pending.size).toBe(0);
  nodes.find(n => 'data-mini-reset' in n.attrs)!.dispatchEvent(new Event('click'));
  expect(game.dataset.complete).toBe('false');
  adjust('iris', 143);
  escape(); paint();
  expect(game.open).toBe(false);
  expect(pending.size).toBe(0);
  expect(win.open).not.toHaveBeenCalled();
  expect(execute).not.toHaveBeenCalled();
  expect(addSource).toHaveBeenCalledTimes(1); // only the existing Router feed
  expect(parent.postMessage.mock.calls.map(([m]) => m)).toEqual([
    { lz: 'ready' }, { lz: 'mini', open: true }, { lz: 'mini', open: false },
  ]);
});

it('rejects a foreign enable message, mandatory missions and nested laptops', () => {
  const { win, parent, message, launch, send, escape, nodes } = laptop();
  message({}, { lz: 'practice', allowed: true });
  launch(); escape();
  send({ lz: 'practice', allowed: false });
  launch(); escape();
  win.top = { postMessage: vi.fn() };
  send({ lz: 'practice', allowed: true });
  launch(); escape();
  expect(nodes.some(n => n.tag === 'input')).toBe(false);
  expect(parent.postMessage.mock.calls.some(([m]) => m.open || m.lz === 'leave')).toBe(false);
});
