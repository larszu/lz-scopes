import { execFileSync } from 'node:child_process';
import { afterEach, expect, it, vi } from 'vitest';
import { Source } from '../src/sources';
import { applyPeople, production, resetPeople, setTrackingMode } from '../src/peopleTracking';

// Supply the native model's box output at exactly the MediaPipe API boundary.
// The real TS detector postprocessing, matching, hints, selection and ROIs run.
type Sample = { fail?: boolean; w: number; h: number; boxes: number[][]; pixels: string; decode: number; infer: number };
vi.mock('@mediapipe/tasks-vision', () => ({
  FilesetResolver: { forVisionTasks: async () => ({}) },
  FaceDetector: { createFromOptions: async () => ({
    close: () => {},
    detectForVideo: (input: Sample) => {
      if (input.fail) throw Error('detector offline');
      return { detections: input.boxes.map(([originX, originY, width, height]) => ({ boundingBox: { originX, originY, width, height } })) };
    },
  }) },
}));
vi.stubGlobal('document', { createElement: () => ({}) });
vi.stubGlobal('location', { href: 'file:///local/' });
vi.stubGlobal('fetch', vi.fn(() => { throw Error('unexpected network request'); }));
const { trackFaces } = await import('../src/face');

afterEach(() => { production.reset(); vi.restoreAllMocks(); });
function source(id: number) {
  const s = new Source('stream', 'Synthetic ' + id);
  setTrackingMode(s, id % 2 === 0 ? 'people' : 'peopleAuto');
  s.status = 'live';
  return s;
}
function submit(s: Source, frame: Sample) {
  s.frameSeq += 5; s.width = frame.w; s.height = frame.h;
  s.element = frame as unknown as HTMLVideoElement;
  const px = Buffer.from(frame.pixels, 'base64');
  s.cpuFrame = () => ({ w: 128, h: 72, px,
    decode: (p, i) => [p[i] / 255, p[i + 1] / 255, p[i + 2] / 255] });
}

it('keeps production IDs off on a new input until a local confirmation, with no external request', async () => {
  const sources = [source(0), source(1)];
  const frame = { w: 1280, h: 720, boxes: [[280, 160, 140, 140]], pixels: Buffer.alloc(128 * 72 * 4, 96).toString('base64'), decode: 0, infer: 0 };
  sources.forEach(s => submit(s, frame));
  await trackFaces(sources, () => {});
  const [a, b] = sources;
  const person = production.confirm(a.id, a.faces[0].id, 1)!;
  production.want(person, true); sources.forEach(applyPeople);
  expect(a.activeRois()).toEqual([a.faces[0].box]);
  expect(b.activeRois()).toEqual([[0, 0, 0, 0]]);
  expect(fetch).not.toHaveBeenCalled();
  resetPeople(sources);
});

it('drops the measurement and holds the last choice when both delegates fail', async () => {
  const s = source(0);
  const frame = { w: 1280, h: 720, boxes: [[280, 160, 140, 140]], pixels: Buffer.alloc(128 * 72 * 4, 96).toString('base64'), decode: 0, infer: 0 };
  submit(s, frame);
  await trackFaces([s], () => {});
  const id = production.confirm(s.id, s.faces[0].id, 1)!;
  production.want(id, true); applyPeople(s);
  expect(s.activeRois()).toEqual([s.faces[0].box]);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  submit(s, { ...frame, fail: true });
  await trackFaces([s], () => {});
  expect(s.faceMode).toBe('people');
  expect(s.faceTrack).toBe(false);
  expect(s.activeRois()).toEqual([[0, 0, 0, 0]]);
  expect(production.people.get(id)?.trackingWanted).toBe(true);
  setTrackingMode(s, 'people');
  submit(s, frame);
  await trackFaces([s], () => {});
  expect(s.faces).toHaveLength(1);
  expect(s.activeRois()).toEqual([[0, 0, 0, 0]]);
  resetPeople([s]);
});

// Local acceptance exercise. Standard test runners need no Python or native dependencies.
if (process.env.LZS_PEOPLE_REPLAY === '1') it('replays 4 local MJPEG sources through BlazeFace and the production tracker', async () => {
  const rows = execFileSync('python3', ['-B', 'test/peopleReplay.py', '--pipe'], {
    encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 115_000,
  }).trim().split('\n').map(line => JSON.parse(line) as Sample[]);
  expect(rows).toHaveLength(50);
  const sources = [0, 1, 2, 3].map(source);
  const decode: number[] = [], infer: number[] = [], tracker: number[] = [], total: number[] = [];
  let p1 = 0, p2 = 0, detections = 0, confirmed = 0, safe = 0;
  for (const [t, frames] of rows.entries()) {
    expect(frames).toHaveLength(4);
    frames.forEach((frame, i) => submit(sources[i], frame));
    const begin = performance.now();
    await trackFaces(sources, () => {});
    const boxes = sources.map(s => s.activeRois());
    const ms = performance.now() - begin;
    decode.push(frames.reduce((sum, f) => sum + f.decode, 0));
    infer.push(frames.reduce((sum, f) => sum + f.infer, 0));
    tracker.push(ms); total.push(ms + decode[t] + infer[t]);
    if (t === 23) production.stop(); // Both people absent.
    if (t === 30) production.want(p1, true); // Explicit fresh operator action.
    for (const [i, s] of sources.entries()) {
      const blank = (t >= 20 && t < 25) || (i === 0 && t >= 10 && t < 15);
      const occluded = i === 2 && t >= 10 && t < 15;
      const third = t >= 33 && t < 38;
      const check = 'sample ' + t + ', camera ' + i;
      expect(s.faces.length, check).toBe(blank ? 0 : occluded ? 1 : 2);
      detections += s.faces.length;
      const reversed = (i % 2 === 1) !== (t >= 25 || (i % 2 === 0 && t >= 15));
      const first = s.faces[Number(reversed)], second = s.faces[Number(!reversed)];
      if (blank || occluded || third || t === 0 || (t === 15 && i % 2 === 0) || t === 25 || t === 38) {
        expect(boxes[i], check).toEqual([[0, 0, 0, 0]]);
        safe++;
      }
      if (blank || occluded || third) continue;
      if (t === 0 || (t === 15 && i % 2 === 0) || t === 25 || t === 38) {
        const a = production.confirm(s.id, first.id, t * 200, p1 || undefined);
        expect(a, check).toBe(1); p1 = a!;
        if (!production.bound(s.id, second.id)) {
          const b = production.confirm(s.id, second.id, t * 200, p2 || undefined);
          expect(b, check).toBe(2); p2 = b!;
        }
        if (t === 0 && i === 0) production.want(p1, true);
      }
      applyPeople(s);
      expect(production.bound(s.id, first.id)?.id, check).toBe(p1);
      expect(production.bound(s.id, second.id)?.id, check).toBe(p2);
      expect(production.state(p2, s.id), check).toBe('off');
      if (t >= 25 && t < 30) expect(s.activeRois(), check).toEqual([[0, 0, 0, 0]]);
      else { expect(s.activeRois(), check).toEqual([first.box]); confirmed++; }
    }
  }
  expect(fetch).not.toHaveBeenCalled();
  const summary = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    return [.5, .95, 1].map(q => Number(sorted[Math.ceil(sorted.length * q) - 1].toFixed(3)));
  };
  console.info('Offline #414 · 4 × 25 fps · 5 scans/s · median/p95/max ms', {
    detections, confirmed, safe, decode: summary(decode), infer: summary(infer), tracker: summary(tracker), total: summary(total),
  });
  resetPeople(sources);
}, 125_000);
