import { afterEach, expect, it, vi } from 'vitest';
import { attach, inSimulator, SIM_QUERY, type AppHooks } from '../src/simFeed';
import { buildMenu, dispatch, openSimulator, type MenuActions, type MenuState } from '../src/menu/appMenu';
import { commandIds } from '../src/menu/model';
import { createLaptop } from '../src/simulator/laptop';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const state: MenuState = {
  sidebar: true, frozen: false, layout: 'l4', layouts: [], stage: 'signal', stages: [], scopes: [], hasPattern: false,
};

it.each([
  { parent: {}, location: { search: SIM_QUERY } },
  { parent: {}, location: { search: '' }, __lzSimFeed: true },
])('has no recursive launch path in a web or standalone laptop (%j)', env => {
  const open = vi.fn();
  vi.stubGlobal('window', { ...env, open });
  const commands = () => commandIds(buildMenu({ ...state, simulatorLaptop: inSimulator() }));
  expect(commands()).toEqual(commandIds(buildMenu(state)).filter(id => id !== 'simulator'));
  expect(commands()).toContain('settings:keys');
  openSimulator();
  dispatch('simulator', {} as MenuActions);
  expect(open).not.toHaveBeenCalled();
});

it('preserves the regular simulator command even if the top-level URL has a feed parameter', () => {
  const win = { location: { search: SIM_QUERY }, open: vi.fn() };
  vi.stubGlobal('window', Object.assign(win, { parent: win }));
  expect(commandIds(buildMenu({ ...state, simulatorLaptop: inSimulator() }))).toContain('simulator');
  dispatch('simulator', {} as MenuActions);
  expect(win.open).toHaveBeenCalledWith('./simulator.html', '_blank', 'noopener');
});

// Real app and 3D laptop message handlers. Only the two window ends and native elements are stubs.
class El extends EventTarget {
  children: El[] = [];
  style = {};
  classList = { toggle: vi.fn() };
  dataset: Record<string, string> = {};
  attrs: Record<string, string> = {};
  contentWindow = { postMessage: vi.fn() };
  constructor(readonly tag: string) { super(); }
  setAttribute(key: string, value: string) { this.attrs[key] = value; }
  append(...kids: El[]) { this.children.push(...kids.filter(k => k instanceof El)); }
  replaceChildren(...kids: El[]) { this.children = []; this.append(...kids); }
  remove() {}
  focus() {}
  getContext() { return { scale() {}, fillText() {} }; }
}

function browser() {
  const parent = { postMessage: vi.fn() };
  const win = Object.assign(new EventTarget(), { parent, top: parent, setTimeout, open: vi.fn() });
  const nodes: El[] = [];
  vi.stubGlobal('window', win);
  const querySelector = vi.fn((): El | null => null);
  vi.stubGlobal('document', {
    createElement(tag: string) { const el = new El(tag); nodes.push(el); return el; },
    querySelector,
  });
  const message = (source: unknown, data: unknown) => win.dispatchEvent(Object.assign(new Event('message'), { source, data }));
  return { win, nodes, parent, message, querySelector };
}

it('never enables a mini-game on focus and only accepts commands from the seated laptop', () => {
  const { win, nodes, message } = browser();
  const part = createLaptop({ app: { url: './index.html' } });
  try {
    const frame = nodes.find(n => n.tag === 'iframe')!.contentWindow;
    const leave = part.onLeave = vi.fn();
    message(win, { lz: 'ready' });
    part.focus(true);
    part.measure('hist');
    expect(frame.postMessage).not.toHaveBeenCalled();
    message(frame, { lz: 'ready' });
    message(frame, { lz: 'mini', open: true });
    message(win, { lz: 'leave' });
    expect(leave).not.toHaveBeenCalled();
    part.measure('hist');
    message(frame, { lz: 'leave' });
    part.focus(false);
    message(frame, { lz: 'leave' });
    part.measure('parade');
    expect(leave).toHaveBeenCalledTimes(1);
    expect(frame.postMessage.mock.calls).toEqual([[{ lz: 'measure', scope: 'hist' }, '*', []]]);
  } finally { part.dispose(); }
});

it('ignores obsolete practice messages while measurement, panel popovers and Escape still work', () => {
  const { win, parent, message, nodes, querySelector } = browser();
  const execute = vi.fn(), addSource = vi.fn(() => ({ id: 'router' }));
  attach({
    state: { panels: [{ scope: 'picture' }, { scope: 'wf-luma' }] }, visiblePanels: () => [0, 1],
    measureControls: new El('div'), execute, addSource,
  } as unknown as AppHooks);
  message(parent, { lz: 'practice', allowed: true });
  message({}, { lz: 'measure', scope: 'vector' });
  expect(execute).not.toHaveBeenCalled();
  message(parent, { lz: 'measure', scope: 'parade' });
  expect(execute.mock.calls).toEqual([[{ cmd: 'panel.scope', panel: 2, scope: 'parade' }]]);
  expect(nodes.some(n => n.tag === 'dialog')).toBe(false);
  expect(win.open).not.toHaveBeenCalled();
  expect(addSource).toHaveBeenCalledTimes(1);
  win.dispatchEvent(new Event('pointerdown'));
  const escape = (repeat = false) => win.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape', repeat }));
  querySelector.mockReturnValueOnce(new El('dialog'));
  escape();
  escape(true);
  expect(parent.postMessage.mock.calls.map(([m]) => m.lz)).toEqual(['ready', 'touched']);
  escape();
  expect(parent.postMessage.mock.calls.map(([m]) => m.lz)).toEqual(['ready', 'touched', 'leave']);
});
