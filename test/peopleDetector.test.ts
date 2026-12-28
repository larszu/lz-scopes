import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyPeople, production, setTrackingMode } from '../src/peopleTracking';
import type { Source } from '../src/sources';

// Offline synthetic frame sequence through the actual bounding-box tracker.
let xs: number[] = [];
vi.mock('@mediapipe/tasks-vision', () => ({
  FilesetResolver: { forVisionTasks: async () => ({}) },
  FaceDetector: {
    createFromOptions: async () => ({
      detectForVideo: () => ({ detections: xs.map(originX => ({
        boundingBox: { originX, originY: 100, width: 80, height: 100 },
      })) }),
    }),
  },
}));
vi.stubGlobal('document', { createElement: () => ({}) });
vi.stubGlobal('location', { href: 'http://localhost/' });
const { trackFaces, faceInRect } = await import('../src/face');
function input() {
  return {
    id: 'camera', faceTrack: true, ready: true, status: 'live', element: {},
    width: 640, height: 480, faces: [], faceSel: new Set(), frameSeq: 0,
    faceMode: 'people', cpuFrame: () => null,
  } as unknown as Source;
}
afterEach(() => production.reset());
describe('production measurement through the detector (#414)', () => {
  it('refuses a manual selection spanning two candidates', async () => {
    const s = input();
    xs = [100, 340];
    expect(await faceInRect(s, [0, 0, 640, 480], true)).toBeNull();
    expect(await faceInRect(s, [0, 0, 640, 480])).not.toBeNull();
    expect(await faceInRect(s, [60, 35, 205, 230], true)).not.toBeNull();
  });
  it('does not silently resume after even a single missed detection with a held detector ID', async () => {
    const s = input();
    const tick = async (...positions: number[]) => {
      xs = positions;
      s.frameSeq++;
      await trackFaces([s], () => {});
    };
    await tick(100);
    const track = s.faces[0].id;
    const person = production.confirm(s.id, track, 0)!;
    production.want(person, true);
    applyPeople(s);
    await tick(104);
    expect(s.faceSel).toEqual(new Set([track]));
    await tick();
    expect(s.faceSel.size).toBe(0);
    await tick(109);
    expect(s.faces[0].id).toBe(track);
    expect(s.faceSel.size).toBe(0);
    expect(production.confirm(s.id, track, 1, person)).toBe(person);
    applyPeople(s);
    expect(s.faceSel).toEqual(new Set([track]));
    s.frozen = true;
    await tick(112);
    expect(s.faceSel.size).toBe(0);
    expect(production.state(person, s.id)).toBe('lost');
    setTrackingMode(s, 'off');
    expect(production.candidate(s.id, track)).toBeUndefined();
  });
});
