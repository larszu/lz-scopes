// The laptop of the shading simulator: its own memory, and the frame lies exactly on the screen.
import { describe, expect, it } from 'vitest';
import { Matrix4, PerspectiveCamera, Vector3 } from 'three';
import { inSimulator, roiMatches, laptopMeasurementPanel, laptopStorage, stayHome } from '../src/simFeed';
import { DEVICE_AT, DESKS, STATIONS } from '../src/simulator/contract';
import { laptopView, laptopX, LAPTOP_MIN_X, LAPTOP_MAX_X, canMoveLaptop, seatedLook, HEAD_TURN_MAX, HEAD_PITCH_MAX } from '../src/simulator/laptop/layout';
import { cssMatrix, screenMatrix } from '../src/simulator/laptop';

describe('memory of the laptop', () => {
  const real = () => { const m = new Map([['lz-scopes.lang', 'de'], ['lz-scopes.v1', '{"sources":[{"url":"rtsp://camera"}]}'], ['lzs.lizenz', 'key']]); return { m, getItem: (k: string) => m.get(k) ?? null }; };
  it('reads language and licence of the real app, never its inputs', () => {
    const s = laptopStorage(real(), { 'lz-scopes.v1': '{"sources":[]}' });
    expect(s.getItem('lz-scopes.lang')).toBe('de'); expect(s.getItem('lzs.lizenz')).toBe('key');
    expect(s.getItem('lz-scopes.v1')).toBe('{"sources":[]}');
    expect(laptopStorage(real()).getItem('lz-scopes.v1')).toBeNull();
  });
  it('keeps what is written to itself', () => {
    const r = real(), s = laptopStorage(r);
    s.setItem('lz-scopes.lang', 'en'); s.setItem('x', '1'); s.removeItem('lzs.lizenz');
    expect([s.getItem('lz-scopes.lang'), s.getItem('x'), s.getItem('lzs.lizenz'), s.length]).toEqual(['en', '1', null, 2]);
    s.clear(); expect([s.getItem('lz-scopes.lang'), s.length]).toEqual([null, 0]);
    expect([...r.m.keys()]).toEqual(['lz-scopes.lang', 'lz-scopes.v1', 'lzs.lizenz']); expect(r.m.get('lz-scopes.lang')).toBe('de');
  });
  it('asks nobody in the single file, but still reads what the file holds', async () => {
    const asked: string[] = [], w = { fetch: (async (u: RequestInfo | URL) => { asked.push(String(u)); return new Response('here'); }) as typeof fetch, WebSocket: globalThis.WebSocket };
    stayHome(w);
    for (const u of ['http://api/health', new URL('https://example.com/x'), '/api/record/roots']) await expect(w.fetch(u)).rejects.toThrow(TypeError);
    expect(await (await w.fetch('data:text/plain,here')).text()).toBe('here'); expect(asked).toEqual(['data:text/plain,here']);
    const s = new w.WebSocket('ws://control'), heard: string[] = []; s.onerror = () => heard.push('error'); s.addEventListener('close', (e) => heard.push(`close ${(e as CloseEvent).code}`));
    await new Promise((r) => setTimeout(r, 5)); expect(heard).toEqual(['error', 'close 1006']); expect(s.readyState).toBe(w.WebSocket.CLOSED);
  });
  it('is on only inside a frame of the game', () => {
    const top = { location: { search: '?simfeed=1' } } as unknown as Window; (top as { parent: Window }).parent = top;
    expect(inSimulator(top)).toBe(false);
    expect(inSimulator({ parent: top, location: { search: '?simfeed=1' } } as unknown as Window)).toBe(true);
    expect(inSimulator({ parent: top, location: { search: '' } } as unknown as Window)).toBe(false);
    expect(inSimulator({ parent: top, location: { search: '' }, __lzSimFeed: true } as unknown as Window)).toBe(true);
  });
});

describe('perspective of the screen', () => {
  const cam = new PerspectiveCamera(41, 16 / 9, 1, 3000); cam.position.set(30, 40, 90); cam.lookAt(5, 3, 0); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  const plane = new Matrix4().makeRotationY(0.4).setPosition(4, 2, -3);
  it('puts page points where the camera sees them', () => {
    const css = cssMatrix(screenMatrix(plane, cam, 1440, 810))!, e = css.slice(9, -1).split(',').map(Number);
    for (const [x, y] of [[0, 0], [20, 0], [0, -12], [20, -12], [7, -5]]) {
      const w = e[3] * x + e[7] * y + e[15], sx = (e[0] * x + e[4] * y + e[12]) / w, sy = (e[1] * x + e[5] * y + e[13]) / w;
      const v = new Vector3(x, y, 0).applyMatrix4(plane).project(cam);
      expect(sx).toBeCloseTo(((v.x + 1) / 2) * 1440, 3); expect(sy).toBeCloseTo(((1 - v.y) / 2) * 810, 3);
    }
  });
});


describe('laptop gamepad measurement target', () => {
  const panels = [{ scope: 'picture' }, { scope: 'wf-luma' }, { scope: 'vector' }] as const;
  it('uses the first visible measurement without touching picture or hidden panel', () => {
    expect(laptopMeasurementPanel(panels, [0, 2])).toBe(2);
    expect(laptopMeasurementPanel(panels, [1])).toBe(1);
    expect(laptopMeasurementPanel(panels, [0])).toBeUndefined();
  });
  it('keeps one picture when all visible panes are picture, rejects missing indices', () => {
    expect(laptopMeasurementPanel([{ scope: 'picture' }, { scope: 'picture' }], [0, 1])).toBe(1);
    expect(laptopMeasurementPanel(panels, [99, -1, 0])).toBeUndefined();
  });
});

it('keeps the web simulator laptop off bridge routes without blocking static assets', async () => {
  const asked: string[] = [];
  const w = { fetch: (async (u: RequestInfo | URL) => { asked.push(String(u)); return new Response('asset'); }) as typeof fetch, WebSocket: globalThis.WebSocket };
  stayHome(w, 'https://larszu.github.io');
  for (const url of ['/api/health', new URL('https://larszu.github.io/api/ndi?scan=extended')]) {
    await expect(w.fetch(url)).rejects.toThrow('no bridge on Pages');
  }
  expect(await (await w.fetch('/lz-scopes/assets/sample.webp')).text()).toBe('asset');
  expect(asked).toEqual(['/lz-scopes/assets/sample.webp']);
});

describe('laptop desk movement', () => {
  it('keeps the panel and screen in frame throughout the laptop travel', () => {
    for (const aspect of [390/844, 4/3, 16/10, 16/9]) for (const x of [LAPTOP_MIN_X, 84, LAPTOP_MAX_X]) {
      const view = laptopView(x, true, aspect);
      const camera = new PerspectiveCamera(view.fov, aspect, .1, 1000);
      camera.position.fromArray(view.eye);
      camera.lookAt(new Vector3(...view.at));
      camera.updateMatrixWorld();
      for (const point of [new Vector3(-29, 0, 118), new Vector3(x+18, 24, 92)]) {
        const projected = point.project(camera);
        expect(Math.max(Math.abs(projected.x), Math.abs(projected.y))).toBeLessThan(1);
      }
    }
  });
  it('limits the laptop footprint to a clear strip of the shading desk', () => {
    // The full rotated footprint stays outside the camera panel and paper stack,
    // within the tabletop, and away from lamp at [54,64] and cup at [128,76].
    const {w,d,yaw,p}=DEVICE_AT.laptop;
    const halfX=(Math.abs(Math.cos(yaw))*w+Math.abs(Math.sin(yaw))*d)/2;
    const halfZ=(Math.abs(Math.sin(yaw))*w+Math.abs(Math.cos(yaw))*d)/2;
    expect(LAPTOP_MIN_X-halfX).toBeGreaterThan(43); // paper and RCP far edge
    expect(LAPTOP_MAX_X+halfX).toBeLessThan(123.8); // cup left edge
    expect(p[2]-halfZ).toBeGreaterThan(68.2); // lamp base back edge
    expect(p[2]+halfZ).toBeLessThan(DESKS.shading.z[1]);
    expect(laptopX(-1000)).toBe(LAPTOP_MIN_X);expect(laptopX(1000)).toBe(LAPTOP_MAX_X);
    expect(laptopView(p[0],false).eye).toEqual(STATIONS.laptop.eye);
    expect(laptopView(LAPTOP_MAX_X,false).eye[0]-STATIONS.laptop.eye[0]).toBe(16);
    expect(laptopView(LAPTOP_MAX_X,true).eye[2]).toBeGreaterThan(STATIONS.laptop.eye[2]);
  });
});

describe('seated head motion and laptop access', () => {
  it('lets every shading desk seat move the laptop, but not remote or standing stations', () => {
    expect(['shading','rcp','router','laptop'].map(s=>canMoveLaptop(s as keyof typeof STATIONS))).toEqual([true,true,true,true]);
    expect([canMoveLaptop('mixer'),canMoveLaptop('wall'),canMoveLaptop(null)]).toEqual([false,false,false]);
  });
  it('allows substantial sideways movement in both directions and clamps realistic limits', () => {
    expect(seatedLook(0,0,10000,10000)).toEqual({yaw:-HEAD_TURN_MAX,pitch:-HEAD_PITCH_MAX});
    expect(seatedLook(0,0,-10000,-10000)).toEqual({yaw:HEAD_TURN_MAX,pitch:HEAD_PITCH_MAX});
    expect(seatedLook(0,0,150,0).yaw).toBeCloseTo(-0.6);
  });
});


describe('real ROI tutorial matches the selected area',()=>{
  it('only accepts a matching actual pixel region, not a wrong or full-frame rectangle',()=>{
    const target=[.2,.3,.4,.5];
    expect(roiMatches([200,150,400,250],target,1000,500)).toBe(true);
    expect(roiMatches([205,155,395,247],target,1000,500)).toBe(true);
    expect(roiMatches([0,0,1000,500],target,1000,500)).toBe(false);
    expect(roiMatches([400,250,600,350],target,1000,500)).toBe(false);
    expect(roiMatches(null,target,1000,500)).toBe(false);
  });
});
