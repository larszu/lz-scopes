import { afterEach, describe, expect, it } from 'vitest';
import { ProductionPeople, MAX_PEOPLE, type Tint } from '../src/productionPeople';
import { applyPeople, failDetection, freshPicture, production, resetPeople, setTrackingMode, updatePeople } from '../src/peopleTracking';
import { Source } from '../src/sources';
import { CameraSource, SplitSource } from '../src/derived';
import type { Face } from '../src/face';

const red: Tint = [0.8, 0.1, 0.1], blue: Tint = [0.1, 0.1, 0.8], dimRed: Tint = [0.76, 0.11, 0.13];
function pair() {
  const people = new ProductionPeople();
  people.observe('a', [{ track: 1, tint: red }, { track: 2, tint: blue }], 100);
  const a = people.confirm('a', 1, 100)!;
  const b = people.confirm('a', 2, 100)!;
  expect(people.selected('a')).toEqual(new Set());
  people.want(a, true);
  return { people, a, b };
}
describe('production-local assignment across inputs (#414)', () => {
  it.each([100, 10000, 3600000])('retains the operator decision after %d ms away and reversed positions', delay => {
    const { people, a, b } = pair();
    people.observe('a', [], 200);
    expect(people.state(a, 'a')).toBe('lost');
    expect(people.people.get(a)?.sources.get('a')).toMatchObject({ visible: false, lastSeen: 100 });
    people.observe('a', [{ track: 1, tint: blue }, { track: 2, tint: dimRed }], 200 + delay);
    expect(people.state(a, 'a')).toBe('reacquiring');
    expect(people.candidate('a', 1)?.suggestion).toBe(b);
    expect(people.candidate('a', 2)?.suggestion).toBe(a);
    expect(people.selected('a').size).toBe(0);
    expect(people.confirm('a', 2, 201 + delay, a)).toBe(a);
    expect(people.confirm('a', 1, 201 + delay, b)).toBe(b);
    expect(people.selected('a')).toEqual(new Set([2]));
    expect(people.state(a, 'a')).toBe('tracking');
    expect(people.state(b, 'a')).toBe('off');
  });
  it('supports simultaneous views, explicit stop while away and undo of a reassignment', () => {
    const { people, a } = pair();
    people.observe('b', [{ track: 40, tint: red }], 200);
    expect(people.selected('b').size).toBe(0);
    people.confirm('b', 40, 200, a);
    expect(people.selected('a')).toEqual(new Set([1]));
    expect(people.selected('b')).toEqual(new Set([40]));
    people.undo();
    expect(people.selected('b').size).toBe(0);
    expect(people.selected('a')).toEqual(new Set([1]));
    people.observe('a', [], 300);
    people.stop();
    people.confirm('b', 40, 301, a);
    expect(people.state(a, 'b')).toBe('off');
    expect(people.people.get(a)?.trackingWanted).toBe(false);
    people.detach('b');
    expect(people.candidate('b', 40)).toBeUndefined();
    expect(people.people.get(a)?.sources.has('b')).toBe(false);
  });
  it('never promotes weak or ambiguous hints and rejects stale dialogs on reused track IDs', () => {
    const { people, a, b } = pair();
    const token = people.candidate('a', 1)!.continuity;
    people.observe('a', [{ track: 1, tint: red, ambiguous: true }], 150);
    expect(people.state(a, 'a')).toBe('uncertain');
    expect(people.confirm('a', 1, 150, a)).toBeUndefined();
    people.observe('a', [{ track: 1, tint: red }, { track: 2, tint: dimRed }], 210);
    expect(people.candidate('a', 1)?.suggestion).toBeUndefined();
    expect(people.state(a, 'a')).toBe('uncertain');
    expect(people.confirm('a', 1, 220, a, token)).toBeUndefined();
    expect(people.selected('a').size).toBe(0);
    people.confirm('a', 1, 221, a);
    expect(people.confirm('a', 2, 222, a)).toBeUndefined();
    expect(people.confirm('a', 1, 222, b)).toBeUndefined();
    people.observe('a', [{ track: 1, tint: blue }], 250);
    expect(people.selected('a').size).toBe(0);
    people.remove(a);
    expect(people.confirm('a', 1, 251, a)).toBeUndefined();
    expect(people.canUndo).toBe(false);
  });
  it('does not silently bind identical clothing or an unexpected third person', () => {
    const people = new ProductionPeople();
    people.observe('a', [{ track: 3, tint: red }, { track: 4, tint: red }], 0);
    const first = people.confirm('a', 3, 0)!;
    people.confirm('a', 4, 0);
    people.want(first, true);
    people.observe('b', [{ track: 22, tint: dimRed }, { track: 23, tint: blue }], 1200);
    expect(people.candidate('b', 22)?.uncertain).toBe(true);
    expect(people.candidate('b', 23)?.suggestion).toBeUndefined();
    expect(people.selected('b').size).toBe(0);
    people.unlink(first, 'a');
    expect(people.selected('a').size).toBe(0);
    expect(people.preferences()).toEqual([{ id: 1, trackingWanted: true }, { id: 2, trackingWanted: false }]);
  });
  it('loses an initially uncoloured track after its first reliable garment cue is replaced', () => {
    const people = new ProductionPeople();
    people.observe('a', [{ track: 42 }], 1);
    const id = people.confirm('a', 42, 2)!;
    people.want(id, true);
    people.observe('a', [{ track: 42, tint: red }], 3);
    people.observe('a', [{ track: 42 }], 4);
    people.observe('a', [{ track: 42, tint: blue }], 5);
    expect(people.state(id, 'a')).toBe('lost');
    expect(people.selected('a')).toEqual(new Set());
  });
  it('bounds enrolment without reassigning existing numbers', () => {
    const people = new ProductionPeople();
    people.reset(Array.from({ length: MAX_PEOPLE }, (_, i) => ({ id: i + 1, trackingWanted: false })));
    people.observe('a', [{ track: 1 }], 0);
    expect(people.confirm('a', 1, 0)).toBeUndefined();
    people.remove(1);
    expect(people.confirm('a', 1, 0)).toBe(MAX_PEOPLE + 1);
    people.undo();
    expect(people.people.size).toBe(MAX_PEOPLE - 1);
  });
});

function fixture(id: string, width: number, colour: Tint, scale = 1): Source {
  const height = width * 9 / 16;
  const box: Face['box'] = [0.35, 0.1, 0.5, 0.3].map(x => Math.round(x * width)) as Face['box'];
  box[3] = Math.floor(0.23 * width);
  return {
    id, width, height, faceMode: 'people', faces: [{ id: 20, box }], faceSel: new Set(), frameSeq: 1,
    status: 'live', ready: true, cpuFrame: () => ({ w: width, h: height, px: [], decode: () => colour.map(v => scale * v) }),
  } as unknown as Source;
}
afterEach(() => production.reset());
describe('measurement boxes, offline synthetic pictures', () => {
  it('keeps only confirmed subjects, rejects occlusion and clears stale or stopped frames', () => {
    const a = fixture('a', 1920, red);
    const b = fixture('b', 640, dimRed, 0.4);
    b.faceMode = 'peopleAuto';
    updatePeople(a);
    const id = production.confirm('a', 20, Date.now())!;
    production.want(id, true);
    applyPeople(a);
    expect(a.faceSel.has(20)).toBe(true);
    updatePeople(b);
    expect(b.faces[0].productionLabel).toBe('P1?');
    expect(b.faceSel.size).toBe(0);
    production.confirm('b', 20, Date.now(), id);
    applyPeople(b);
    expect(b.faceSel.has(20)).toBe(true);
    a.faces.push({ id: 21, box: [...a.faces[0].box] });
    updatePeople(a);
    expect(a.faceSel.size).toBe(0);
    expect(production.state(id, 'a')).toBe('uncertain');
    expect(freshPicture(b, 0)).toBe(true);
    expect(freshPicture(b, 100)).toBe(false);
    expect(freshPicture(b, 1200)).toBe(false);
    expect(b.faceSel.size).toBe(0);
    expect(b.faces).toHaveLength(0);
    setTrackingMode(a, 'detect');
    expect(a.faces).toHaveLength(0);
    expect(production.candidate('a', 21)).toBeUndefined();
    resetPeople([a,b]);
    expect(a.faceMode).toBe('detect');
    expect(b.faceMode).toBe('off');
    expect(production.preferences()).toEqual([]);
  });
  it('does not switch to a new camera or whole-frame measurement when a tile is replaced', () => {
    const camera = new CameraSource(live());
    camera.sync();
    setTrackingMode(camera, 'people');
    expect(freshPicture(camera, 0)).toBe(true);
    camera.faces = [{ id: 9, box: [10, 10, 30, 30] }];
    updatePeople(camera);
    const id = production.confirm(camera.id, 9, 0)!;
    production.want(id, true);
    applyPeople(camera);
    expect(camera.activeRois()).toEqual([[10,10,30,30]]);
    camera.rehang(live());
    camera.sync();
    // Between two detector scans, even same-resolution replacements must
    // not inherit active measurements.
    expect(camera.activeRois()).toEqual([[0,0,0,0]]);
    expect(freshPicture(camera, 100)).toBe(true);
    expect(camera.activeRois()).toEqual([[0,0,0,0]]);
    expect(production.state(id, camera.id)).toBe('lost');
    setTrackingMode(camera, 'off');
    expect(camera.activeRois()).toEqual([]);
  });
  it('uses temporary IDs without recording a reference for an unselected track', () => {
    const s = fixture('a', 3840, [0.33, 0.33, 0.34]);
    s.faceMode = 'peopleAuto';
    updatePeople(s);
    expect(s.faces[0].productionLabel).toBe('T20');
    expect(production.candidate('a', 20)?.tint).toBeUndefined();
    expect(production.preferences()).toEqual([]);
    resetPeople([s]);
    expect(production.candidate('a', 20)).toBeUndefined();
  });
});

function live() {
  const s = new Source('stream');
  s.width = s.height = 64;
  s.depth = 8; s.status = 'live'; s.frameSeq = 1;
  s.data = new Uint8Array(64 * 64 * 4).fill(150);
  return s;
}

function bind(s: Source) {
  setTrackingMode(s, 'people');
  expect(freshPicture(s, performance.now())).toBe(true);
  s.faces = [{ id: 8, box: [12, 12, 30, 30] }];
  updatePeople(s);
  const p = production.confirm(s.id, 8, 0)!;
  production.want(p, true);
  applyPeople(s);
  expect(s.activeRois()).toEqual([[12, 12, 30, 30]]);
  return p;
}

describe('fail-closed measurement (#414)', () => {
  it('keeps an empty measurement on detector failure, without losing the wish or changing the manual fallback', () => {
    const s = live();
    s.roi = [4, 8, 32, 48];
    const p = bind(s);
    failDetection(s);
    expect(s.faceTrack).toBe(false);
    expect(s.activeRois()).toEqual([[0, 0, 0, 0]]);
    s.updateStats(.2126, .0722);
    expect(s.stats?.samples).toBe(0);
    expect(production.state(p, s.id)).toBe('lost');
    expect(production.people.get(p)?.trackingWanted).toBe(true);
    setTrackingMode(s, 'people');
    expect(s.faceTrack).toBe(true);
    expect(s.activeRois()).toEqual([[0, 0, 0, 0]]);
    setTrackingMode(s, 'off');
    expect(s.activeRois()).toEqual([[4, 8, 32, 48]]);
    expect(freshPicture(s, 0)).toBe(true);
  });
  it.each(['frozen', 'ended', 'resized'])('loses a %s input before another scan', action => {
    const parent = live(), s = new CameraSource(parent); s.sync();
    const p = bind(s);
    if (action === 'frozen') parent.frozen = true;
    if (action === 'ended') parent.status = 'ended';
    if (action === 'resized') s.width++;
    expect(s.activeRois()).toEqual([[0, 0, 0, 0]]);
    expect(production.state(p, s.id)).toBe('lost');
  });
  it('requires fresh confirmation on split source or divider changes', () => {
    const s = new SplitSource(0);
    s.input = { a: live(), b: live(), pos: .5, stageB: false }; s.sync();
    bind(s); s.input.b = live();
    expect(s.activeRois()).toEqual([[0, 0, 0, 0]]);
    s.sync(); bind(s); s.input.pos = .3;
    expect(s.activeRois()).toEqual([[0, 0, 0, 0]]);
  });
});
