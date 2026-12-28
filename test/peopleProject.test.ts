import { describe, expect, it, vi } from 'vitest';
import { eraseProject, loadProject, projectRevision, projects, saveProject } from '../src/peopleProject';
import { ProductionPeople } from '../src/productionPeople';

function local(): Storage {
  const items = new Map<string, string>();
  return {
    key(i) { return [...items.keys()][i] ?? null; },
    get length() { return items.size; },
    clear() { items.clear(); },
    setItem(k, v) { items.set(k, v); },
    getItem(k) { return items.get(k) ?? null; },
    removeItem(k) { items.delete(k); },
  };
}

const pass = 'synthetic-only-1234';
const now = 1760000000000;
const day = 86400000;
describe('encrypted opt-in project snapshots (#414)', () => {
  it('stores only preferences, reloads without any binding and removes expired project data only', async () => {
    const storage = local();
    storage.setItem('other-setting', 'untouched');
    const people = new ProductionPeople();
    people.observe('cameraA', [{ track: 9, tint: [0.6, 0.3, 0.1] }], now);
    people.confirm('cameraA', 9, now);
    people.want(1, true);
    const id = await saveProject(storage, [...people.people.values()], pass, now);
    expect(projects(storage, now)).toEqual([id]);
    const raw = storage.getItem(storage.key(1)!)!;
    expect(raw).not.toMatch(/trackingWanted|synthetic-only|cameraA|tint/);
    const saved = await loadProject(storage, id, pass, now);
    expect(saved).toEqual([{ id: 1, trackingWanted: true }]);
    people.reset(saved);
    expect(people.selected('cameraA').size).toBe(0);
    expect(people.state(1, 'cameraA')).toBe('lost');
    expect(people.people.get(1)?.tint).toBeUndefined();
    expect(people.canUndo).toBe(false);
    await expect(loadProject(storage, id, pass, now + day)).rejects.toThrow('expired');
    expect(storage.length).toBe(1);
    expect(storage.getItem('other-setting')).toBe('untouched');
  }, 10000);
  it('updates one project without extending retention or carrying data to another project', async () => {
    const storage = local();
    const list = [{ id: 2, trackingWanted: false }, { id: 3, trackingWanted: true }];
    const a = await saveProject(storage, list, pass, now);
    const b = await saveProject(storage, [list[1]], pass, now + day / 2);
    await saveProject(storage, [list[0]], pass, now + 100, a);
    expect(await loadProject(storage, a, pass, now + 101)).toEqual([list[0]]);
    expect(await loadProject(storage, b, pass, now + day / 2)).toEqual([list[1]]);
    expect(projects(storage, now + day)).toEqual([b]);
    eraseProject(storage, b);
    expect(projects(storage, now + day)).toEqual([]);
  }, 15000);
  it('rejects stale copies after another window removes one subject or the entire project', async () => {
    const storage = local();
    const people = [{ id: 1, trackingWanted: true }, { id: 2, trackingWanted: false }];
    const id = await saveProject(storage, people, pass, now);
    const first = projectRevision(storage, id);
    expect(first.current()).toBe(true);
    await saveProject(storage, [people[1]], pass, now + 1, id);
    expect(first.current()).toBe(false);
    await expect(saveProject(storage, people, pass, now + 2, id, first.current)).rejects.toThrow('cancelled');
    expect(await loadProject(storage, id, pass, now + 3)).toEqual([people[1]]);
    const second = projectRevision(storage, id);
    eraseProject(storage, id);
    expect(second.current()).toBe(false);
    expect(() => projectRevision(storage, id)).toThrow('project');
  }, 15000);
  it('cancels a pending save on edits, close or deletion, even on first save', async () => {
    const storage = local();
    const people = [{ id: 1, trackingWanted: true }];
    let unchanged = true;
    const pending = saveProject(storage, people, pass, now, undefined, () => unchanged);
    unchanged = false;
    await expect(pending).rejects.toThrow('cancelled');
    expect(storage.length).toBe(0);
    const id = await saveProject(storage, people, pass, now);
    const update = saveProject(storage, people, pass, now + 1, id);
    eraseProject(storage, id);
    await expect(update).rejects.toThrow();
    expect(storage.length).toBe(0);
  }, 15000);
  it('rechecks the expiry when a slow open completes without touching another project', async () => {
    const storage = local();
    const a = await saveProject(storage, [], pass, now);
    const b = await saveProject(storage, [], pass, now + 1);
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + day - 1);
    try {
      const opening = loadProject(storage, a, pass);
      clock.mockReturnValue(now + day);
      await expect(opening).rejects.toThrow('expired');
      expect(projects(storage)).toEqual([b]);
    } finally { clock.mockRestore(); }
  }, 15000);
  it('keeps locked data untouched on rejected access and refuses invalid or duplicate entries', async () => {
    const storage = local();
    const list = [{ id: 1, trackingWanted: false }];
    await expect(saveProject(storage, list, 'short', now)).rejects.toThrow();
    await expect(saveProject(storage, [...list, ...list], pass, now)).rejects.toThrow();
    expect(storage.length).toBe(0);
    const a = await saveProject(storage, list, pass, now);
    await expect(loadProject(storage, a, 'another-test-key', now)).rejects.toThrow();
    await expect(saveProject(storage, [], 'another-test-key', now, a)).rejects.toThrow();
    expect(await loadProject(storage, a, pass, now)).toEqual(list);
    expect(() => eraseProject(storage, '../outside')).toThrow();
    eraseProject(storage, a);
    await expect(saveProject(storage, list, pass, now, a)).rejects.toThrow();
  }, 15000);
});

describe('offline session lifetime (#414)', () => {
  it('clears unsaved tracking on pagehide even without Web Crypto, storage or network', async () => {
    const { production } = await import('../src/peopleTracking');
    const { initPeople } = await import('../src/peopleUi');
    const browser = new EventTarget();
    const refresh = vi.fn(), request = vi.fn();
    vi.stubGlobal('window', browser);
    vi.stubGlobal('document', { querySelector: () => null });
    vi.stubGlobal('crypto', undefined);
    vi.stubGlobal('localStorage', undefined);
    vi.stubGlobal('fetch', request);
    vi.useFakeTimers();
    try {
      initPeople([], refresh);
      production.observe('a', [{ track: 42, tint: [0.2, 0.6, 0.2] }], now);
      production.want(production.confirm('a', 42, now)!, true);
      vi.advanceTimersByTime(60_000);
      expect(production.selected('a')).toEqual(new Set([42]));
      browser.dispatchEvent(new Event('pagehide'));
      expect(production.preferences()).toEqual([]);
      expect(production.candidate('a', 42)).toBeUndefined();
      expect(production.canUndo).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
      browser.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
      expect(refresh).toHaveBeenCalledOnce();
      expect(production.selected('a').size).toBe(0);
      expect(request).not.toHaveBeenCalled();
    } finally {
      production.reset();
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});
