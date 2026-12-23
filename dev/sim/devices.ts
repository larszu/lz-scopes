// Work bench for src/simulator/devices: the three devices on grey desks, operated with the mouse.
import '../../src/ui/tokens.css';
import { NeutralToneMapping, AmbientLight, BoxGeometry, Color, Mesh, MeshStandardMaterial, PMREMGenerator, PerspectiveCamera, Raycaster, Scene, SpotLight, Vector2, Vector3, WebGLRenderer } from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { NEUTRAL } from '../../src/simulator/camera';
import { CAMS, DESK, DESKS, STATIONS, type GameState, type Hit, type StationId, type Store } from '../../src/simulator/contract';
import { createDevices } from '../../src/simulator/devices';
import { newMixer } from '../../src/simulator/devices/mixer';
import { newRouter } from '../../src/simulator/devices/router';

const canvas = document.getElementById('c') as HTMLCanvasElement, renderer = new WebGLRenderer({ canvas, antialias: true });
renderer.toneMapping = NeutralToneMapping; renderer.setPixelRatio(Math.min(2, devicePixelRatio));
const scene = new Scene(), cam = new PerspectiveCamera(50, 1, 1, 3000); scene.background = new Color(0x0a0c0f);
const env = new PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
const desk = new MeshStandardMaterial({ color: 0x3a2f27, roughness: 0.6 });
for (const d of Object.values(DESKS)) { const m = new Mesh(new BoxGeometry(d.x[1] - d.x[0], 4, d.z[1] - d.z[0]), desk); m.position.set((d.x[0] + d.x[1]) / 2, DESK - 2, (d.z[0] + d.z[1]) / 2); scene.add(m); }
scene.add(new AmbientLight(0x8fa4c0, 0.5));
for (const [x, z] of [[-90, 60], [120, -160], [0, 190]]) { const l = new SpotLight(0xffe2c0, 60000, 600, 0.7, 0.8); l.position.set(x, 190, z); l.target.position.set(x * 0.3, 0, z > 100 ? 90 : -20); scene.add(l, l.target); }
const s: GameState = {
  ccu: Object.fromEntries(CAMS.map((c, i) => [c, { controls: { ...NEUTRAL, whiteR: NEUTRAL.whiteR + i * 14, blackB: NEUTRAL.blackB - i * 8 }, bias: {}, make: i === 1 ? 'B' : 'A', cap: false, dead: false }])) as GameState['ccu'],
  hand: 'cam2', mixer: newMixer(), router: newRouter(), studio: { light: [1, 1, 1], daylight: 1, lamps: { key: 1, fill: 1, back: 1 }, chart: 'home', act: 'talk', t: 0, air: true },
  split: { a: 'cam1', b: 'cam2', at: 0.5 }, view: { cam1: 'studio', cam2: 'studio', cam3: 'studio', cam4: 'studio' },
};
const log: string[] = [], store: Store = { s, changed: (w, d) => { if (d !== 'run') log.push(`${w} ${d}`); } };
const dev = await createDevices(store, env); scene.add(dev.root); dev.setUsable(['iris', 'whiteR', 'whiteB']);
function go(id: StationId) { const { eye, at, fov } = STATIONS[id]; cam.position.set(...(eye as unknown as [number, number, number])); cam.fov = fov; cam.lookAt(new Vector3(...(at as unknown as [number, number, number]))); size(); }
function size() { renderer.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); cam.updateMatrixWorld(); }
addEventListener('resize', size); go((new URLSearchParams(location.search).get('at') ?? 'mixer') as StationId);
const rc = new Raycaster(), hitAt = (e: PointerEvent): Hit | null => { rc.setFromCamera(new Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2), cam); return dev.touch.map((x) => x.pick(rc)).filter((x) => x !== null).sort((a, b) => a.dist - b.dist)[0] ?? null; };
const mid = (l: number[]) => [...l].sort((a, b) => a - b)[l.length >> 1];
let held: Hit | null = null;
canvas.onpointerdown = (e) => { canvas.setPointerCapture(e.pointerId); held = hitAt(e); held?.part.down(held.key); };
canvas.onpointermove = (e) => { if (held) held.part.drag(held.key, e.movementX, e.movementY); else { const h = hitAt(e); for (const x of dev.touch) x.hover(h?.part === x ? h.key : null); } };
canvas.onpointerup = () => { held?.part.up(held.key); held = null; };
let last = 0; const times: number[] = [], part: number[] = [];
renderer.setAnimationLoop((now) => { const dt = Math.min(0.1, (now - last) / 1000); last = now; const t0 = performance.now(); dev.update(dt, s); const t1 = performance.now(); renderer.render(scene, cam); times.push(performance.now() - t0); part.push(t1 - t0); if (part.length > 200) part.shift(); if (times.length > 200) times.shift(); });
Object.assign(window, { bench: { s, store, log, dev, go, info: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, ms: mid(times), update: mid(part) }),
  spot: (key: string) => { const v = dev.keyPosition(key, new Vector3()); if (!v) return null; v.project(cam); return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight }; } } });
