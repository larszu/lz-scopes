import { describe, expect, it } from 'vitest';
import { groupSources, shortFormat, sourceGroup } from '../src/sourceList';
import { pickMatches, pickSections, type PickItem } from '../src/ui/picker';

describe('sourceGroup', () => {
  it('sorts sources into the five groups', () => {
    expect(sourceGroup({ kind: 'webcam' })).toBe('devices');
    expect(sourceGroup({ kind: 'stream', url: 'decklink:0' })).toBe('devices');
    expect(sourceGroup({ kind: 'stream', url: 'rtsp://192.0.2.5/x' })).toBe('network');
    expect(sourceGroup({ kind: 'stream', url: 'ndi:CAM' })).toBe('network');
    expect(sourceGroup({ kind: 'stream', url: '' })).toBe('network');
    expect(sourceGroup({ kind: 'stream', url: 'file:clip.mov' })).toBe('files');
    expect(sourceGroup({ kind: 'stream', url: 'test:bars' })).toBe('test');
    expect(sourceGroup({ kind: 'file' })).toBe('files');
    expect(sourceGroup({ kind: 'pattern' })).toBe('test');
    expect(sourceGroup({ kind: 'audio' })).toBe('test');
    expect(sourceGroup({ kind: 'camera', derived: true })).toBe('cameras');
  });
  it('keeps the list position and the group order', () => {
    const g = groupSources([{ kind: 'pattern' }, { kind: 'webcam' }, { kind: 'audio' }], (x) => x);
    expect(g.map((x) => x.group)).toEqual(['devices', 'test']);
    expect(g[1].items.map((x) => x.index)).toEqual([0, 2]);
  });
});

describe('shortFormat', () => {
  it('names size and rate', () => {
    expect(shortFormat({ width: 0, height: 0 })).toBe('');
    expect(shortFormat({ width: 960, height: 540 })).toBe('960×540');
    expect(shortFormat({ width: 960, height: 540, info: { sourceHeight: 1080, sourceFps: 25 } })).toBe('1080p25');
    expect(shortFormat({ width: 960, height: 540, info: { sourceHeight: 1080, sourceFps: 29.97, interlaced: true } })).toBe('1080i59.94');
    expect(shortFormat({ width: 960, height: 540, info: { sourceHeight: 1080, sourceFps: 25, fps: 50, interlaced: true } })).toBe('1080i50');
  });
});

describe('picker sections', () => {
  const items: PickItem[] = ['a', 'b', 'c', 'd', 'e', 'f'].map((v, i) => ({ value: v, label: `${i + 1} Cam ${v}`, group: i < 3 ? 'Netz' : 'Test' }));
  it('puts recent entries first, groups after', () => {
    const s = pickSections(items, '', ['e', 'b', 'zz'], 3, 'Zuletzt');
    expect(s.map((x) => x.heading)).toEqual(['Zuletzt', 'Netz', 'Test']);
    expect(s[0].items.map((x) => x.value)).toEqual(['e', 'b']);
  });
  it('searches every word in label and group, without a recent section', () => {
    expect(pickMatches(items[0], 'cam netz')).toBe(true);
    expect(pickMatches(items[0], 'test')).toBe(false);
    const s = pickSections(items, 'cam d', ['e'], 3, 'Zuletzt');
    expect(s).toHaveLength(1);
    expect(s[0].items.map((x) => x.value)).toEqual(['d']);
  });
});
