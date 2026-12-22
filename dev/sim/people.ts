// Work bench for src/simulator/people: everybody in a row, one pose after the other.
import { AmbientLight, CircleGeometry, Color, DirectionalLight, GridHelper, Mesh, MeshStandardMaterial, NeutralToneMapping, PMREMGenerator, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { ROLES, type Pose, type RoleId } from '../../src/simulator/contract';
import { createPeople } from '../../src/simulator/people';
const r = new WebGLRenderer({ antialias: true }); r.toneMapping = NeutralToneMapping; r.setPixelRatio(Math.min(2, devicePixelRatio)); document.body.append(r.domElement);
const scene = new Scene(), cam = new PerspectiveCamera(35, 1, 5, 4000), env = new PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture; scene.background = new Color(0x6b7178);
const floor = new Mesh(new CircleGeometry(900, 48).rotateX(-Math.PI / 2), new MeshStandardMaterial({ color: 0x50555b, roughness: 0.9 })), sun = new DirectionalLight(0xffffff, 2.4); floor.receiveShadow = true; sun.position.set(-200, 400, -300);
const grid = new GridHelper(1800, 36, 0x333333, 0x44484d); grid.position.y = 0.2; scene.add(floor, grid, sun, new AmbientLight(0xbfd0e8, 0.9));
const people = await createPeople({ env }), all = (ROLES as readonly RoleId[]).map((role, i) => { const p = people.spawn(role); p.root.position.x = (i - 4.5) * 95; scene.add(p.root); return p; });
function view(eye: number[], at: number[], fov = 35) { cam.position.fromArray(eye); cam.fov = fov; cam.lookAt(new Vector3().fromArray(at)); size(); }
function size() { r.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); }
addEventListener('resize', size); view([0, 130, -1250], [0, 90, 0], 26);
let run = true; const ms: number[] = [];
const tick = (dt: number) => { const t = performance.now(); for (const p of all) p.update(dt); ms.push(performance.now() - t); if (ms.length > 200) ms.shift(); };
let last = 0; r.setAnimationLoop((now) => { const dt = Math.min(0.1, (now - last) / 1000); last = now; if (run) tick(dt); r.render(scene, cam); });
Object.assign(window, { bench: { all, view, tick, stop: () => { run = false; }, pose: (p: Pose, v = 0) => { for (const x of all) x.pose(p, v); }, ms: () => [...ms].sort((a, b) => a - b)[ms.length >> 1] } });
