// Work bench for src/simulator/studio and src/simulator/feeds: ?view=player | feeds | multi1 | cam1 …
import '../../src/ui/tokens.css';
import { AmbientLight, Color, HemisphereLight, Mesh, NeutralToneMapping, OrthographicCamera, PMREMGenerator, PerspectiveCamera, PlaneGeometry, Scene, Vector3, WebGLRenderer } from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { DAY, MATRIX, NEUTRAL, renderCamera } from '../../src/simulator/camera';
import { CAMS, FEED_H, FEED_W, LAYER, type CamId, type GameState, type Store } from '../../src/simulator/contract';
import { newMixer } from '../../src/simulator/devices/mixer';
import { newRouter } from '../../src/simulator/devices/router';
import { createFeeds, screenMaterial, type Concert } from '../../src/simulator/feeds';
import { createPeople } from '../../src/simulator/people';
import { clipped, level } from '../../src/simulator/judge';
import { CHART_LIN, GREY_CARD } from '../../src/simulator/scene';
import { createStudio } from '../../src/simulator/studio';

const q = new URLSearchParams(location.search), renderer = new WebGLRenderer({ antialias: true }); renderer.toneMapping = NeutralToneMapping; renderer.shadowMap.enabled = true; document.body.append(renderer.domElement);
const scene = new Scene(), cam = new PerspectiveCamera(55, 1, 4, 4000); cam.layers.enable(LAYER.studio); scene.background = new Color(0);
const env = new PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
const s: GameState = {
  ccu: Object.fromEntries(CAMS.map((c) => [c, { controls: { ...NEUTRAL }, bias: {}, make: 'A', cap: false, dead: false }])) as GameState['ccu'],
  hand: 'cam2', mixer: newMixer(), router: newRouter(), studio: { light: [1, 1, 1], daylight: 1, lamps: { key: 1, fill: 1, back: 1 }, chart: 'home', act: 'talk', t: 0, air: true },
  split: { a: 'cam1', b: 'cam2', at: 0.5 }, view: { cam1: 'studio', cam2: 'studio', cam3: 'studio', cam4: 'studio' },
};
const store: Store = { s, changed: () => undefined }, people = await createPeople({ env }), studio = createStudio({ people, store, env });
const amb = new HemisphereLight(0xffffff, 0x8a8f98, 0.35); amb.layers.enable(LAYER.studio); scene.add(studio.root, amb, new AmbientLight(0, 0));
// a picture with every value, for the comparison with camera.ts
const test: Concert = { w: FEED_W, h: FEED_H, frame: () => light }, light = new Float32Array(FEED_W * FEED_H * 3); let seed = 9; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (let i = 0; i < light.length; i++) light[i] = i % 6 < 3 ? 1.4 * rnd() : 0.09 * rnd();
const feeds = createFeeds({ renderer, scene, cams: studio.cams, concert: test, noise: 0 });
for (const [id, m] of Object.entries(studio.screens)) (m as Mesh).material = screenMaterial(feeds.texture(s.router.out[id as 'led']), id === 'led' ? 0.55 : 0.9);
const flat = new Scene(), ortho = new OrthographicCamera(-1, 1, 1, -1, -1, 1), tiles = (list: readonly string[], nx: number, ny: number) => { flat.clear(); list.forEach((id, i) => { const m = new Mesh(new PlaneGeometry(2 / nx, 2 / ny), screenMaterial(feeds.texture(id as CamId))); m.position.set(-1 + (2 * (i % nx) + 1) / nx, 1 - (2 * Math.floor(i / nx) + 1) / ny, 0); flat.add(m); }); };
let view = q.get('view') ?? 'player'; const all = new Set([...CAMS, 'pgm', 'pvw', 'clean', 'split'] as const);
function show(v: string, eye?: number[], at?: number[], fov = 55) { view = v; if (v === 'feeds') tiles(CAMS, 2, 2); else if (v !== 'player') tiles([v], 1, 1); if (eye && at) { cam.position.fromArray(eye); cam.fov = fov; cam.lookAt(new Vector3().fromArray(at)); } size(); }
function size() { renderer.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); }
addEventListener('resize', size); show(view, [640, 85, 260], [1030, 20, -420]);
const ms: number[] = []; let last = 0, run = true, clock = 0;
const frame = (now: number, dt: number) => { s.studio.t += dt; studio.update(dt, s); scene.updateMatrixWorld(); feeds.update(now, s, all); if (view === 'player') renderer.render(scene, cam); else { renderer.toneMapping = 0; renderer.render(flat, ortho); renderer.toneMapping = NeutralToneMapping; } };
renderer.setAnimationLoop((now) => { const dt = Math.min(0.1, (now - last) / 1000); last = now; if (!run) return; const t = performance.now(); frame((clock += dt), dt); ms.push(performance.now() - t); if (ms.length > 120) ms.shift(); });
/** Largest and mean difference of the CCU shader to renderCamera(), in codes. */
async function parity(set: Partial<GameState['ccu']['cam1']>) {
  run = false; const keep = s.ccu.cam1; s.ccu.cam1 = { ...keep, ...set, controls: { ...NEUTRAL, ...set.controls } }; s.view.cam1 = 'concert'; for (let k = 0; k < 6; k++) frame((clock += 1), 0);
  const u = s.ccu.cam1, got = await feeds.read('cam1'), sc = { id: 'studio', w: FEED_W, h: FEED_H, data: light } as const, setup = { controls: u.controls, bias: u.bias, matrix: MATRIX[u.make], light: DAY }, want = renderCamera(sc, setup);
  s.view.cam1 = 'studio'; s.ccu.cam1 = keep;
  // the noise of renderCamera is at most `noise` codes; what is left beyond it is the difference of the two ways
  const hist: Record<number, number> = {}; let sum = 0, n = 0, worst = [0, 0, 0, 0];
  for (let i = 0; i < want.length; i += 4) for (let c = 0; c < 3; c++) { const d = got[i + c] - want[i + c]; hist[d] = (hist[d] ?? 0) + 1; sum += d; n++; if (Math.abs(d) > Math.abs(worst[0])) worst = [d, got[i + c], want[i + c], c]; }
  run = true; return { hist, mean: sum / n, worst };
}
/** Levels of all areas in all cameras with the panels as they are. */
async function levels() { const out: Record<string, Record<string, string>> = {}; for (const c of CAMS) { const data = await feeds.read(c), pic = { data, w: FEED_W, h: FEED_H }; out[c] = { clip: (100 * clipped(pic)).toFixed(2) }; for (const a of ['white', 'grey', 'black', 'card', 'skin', 'window'] as const) { const r = studio.area(c, a), l = r && level(pic, r); if (l) out[c][a] = `${[l.r, l.g, l.b].map((x) => x.toFixed(1)).join('/')} Y${l.y.toFixed(1)} @${r!.map((x) => x.toFixed(2)).join(',')}`; } } return out; }
const ref = (lin: readonly number[]) => { const o = renderCamera({ id: 'studio', w: 1, h: 1, data: Float32Array.from(lin) }, { controls: { ...NEUTRAL }, bias: {}, matrix: MATRIX.A, light: DAY }); return [o[0], o[1], o[2]].map((x) => ((x / 255) * 100).toFixed(1)).join('/'); };
Object.assign(window, { bench: { levels, refs: () => ({ white: ref(CHART_LIN[18]), grey: ref(CHART_LIN[21]), black: ref(CHART_LIN[23]), card: ref([GREY_CARD, GREY_CARD, GREY_CARD]) }), s, studio, feeds, show, parity, light, ms: () => [...ms].sort((a, b) => a - b)[ms.length >> 1], calls: () => renderer.info.render.calls, area: (c: CamId, a: 'skin') => studio.area(c, a) } });
