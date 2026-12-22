// Work bench for src/simulator/laptop: the laptop on a desk with the real LZ Scopes, fed with a known chart.
import '../../src/ui/tokens.css';
import { ACESFilmicToneMapping, AmbientLight, BoxGeometry, Color, Mesh, MeshStandardMaterial, PMREMGenerator, PerspectiveCamera, Scene, SpotLight, Vector3, WebGLRenderer } from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { DESK, DESKS, STATIONS } from '../../src/simulator/contract';
import { createLaptop } from '../../src/simulator/laptop';

const renderer = new WebGLRenderer({ antialias: true, alpha: true }), canvas = renderer.domElement;
renderer.toneMapping = ACESFilmicToneMapping; renderer.setPixelRatio(Math.min(2, devicePixelRatio)); renderer.setClearColor(0x0a0c0f, 1);
const scene = new Scene(), cam = new PerspectiveCamera(40, 1, 1, 3000), env = new PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.background = new Color(0x0a0c0f);
const d = DESKS.shading, desk = new Mesh(new BoxGeometry(d.x[1] - d.x[0], 4, d.z[1] - d.z[0]), new MeshStandardMaterial({ color: 0x4a3a2e, roughness: 0.6 })); desk.position.set(0, DESK - 2, (d.z[0] + d.z[1]) / 2);
const l = new SpotLight(0xffe2c0, 90000, 600, 0.7, 0.8); l.position.set(40, 190, 190); l.target.position.set(80, 0, 95); scene.add(desk, new AmbientLight(0x8fa4c0, 0.7), l, l.target);
const lap = createLaptop({ app: { url: '/index.html' }, env }); scene.add(lap.root); document.body.append(lap.layer, canvas);
/** 8 grey steps with known codes, a red, a green and a blue field; x = seconds moves a line */
const W = 960, H = 540; export const STEPS = [16, 48, 80, 112, 144, 176, 208, 235];
function chart(t: number): ArrayBuffer { const a = new Uint8Array(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4, v = STEPS[(x * 8 / W) | 0], c = (x * 3 / W) | 0; const p = y < H * 0.7 ? [v, v, v] : [c === 0 ? 200 : 40, c === 1 ? 200 : 40, c === 2 ? 200 : 40]; a.set(p, i); a[i + 3] = 255; if (y > H * 0.66 && y < H * 0.7 && x === ((t * 120) | 0) % W) a.set([255, 255, 255], i); } return a.buffer; }
function go(eye: readonly number[], at: readonly number[], fov: number) { cam.position.fromArray(eye); cam.fov = fov; cam.lookAt(new Vector3().fromArray(at)); size(); }
function size() { renderer.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); }
addEventListener('resize', size); const S = STATIONS.laptop; go(S.eye, S.at, S.fov);
let sit = false, n = 0; const t0 = performance.now(), frames: number[] = [];
const use = (on: boolean) => { sit = on; canvas.classList.toggle('off', on); lap.focus(on); }; lap.onLeave = () => use(false);
renderer.setAnimationLoop((now) => { frames.push(now); if (frames.length > 120) frames.shift(); if (n++ % 3 === 0) lap.feed(chart((now - t0) / 1000), W, H, 'Kamera 2'); cam.updateMatrixWorld(); lap.place(cam, innerWidth, innerHeight); renderer.render(scene, cam); });
Object.assign(window, { bench: { lap, go, use, sitting: () => sit, S, fps: () => (1000 * (frames.length - 1)) / (frames[frames.length - 1] - frames[0]) } });
