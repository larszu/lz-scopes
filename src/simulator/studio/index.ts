// Shading simulator: the studio – a small talk show set with a real window, an LED wall and four cameras
// with their own places and focal lengths. Light is in the unit of contract.ts: 1 = a perfect white at the
// presenter's place. The colour chart is not lit but painted with its measured values times that light, so
// that what LZ Scopes shows of it is exact.

import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, CylinderGeometry, Group, IcosahedronGeometry, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, SRGBColorSpace, SpotLight, Vector3, type Object3D, type Raycaster, type Texture,
} from 'three';
import { t as text } from '../../i18n';
import { CAMS, CREW_AT, FLOOR, LAYER, ROOMS, SCREENS_AT, SHOTS, type Block, type CamId, type Hit, type Person, type People, type Rect, type Store, type StudioPart, type Touchable, type V3 } from '../contract';
import { createCameraRig } from './cameraRig';
import { createSlapstick } from '../crew/slapstick';
import { Kit, dice } from '../kit';
import { CHART_LIN, GREY_CARD } from '../scene';
import { held, mounted, patterns, rackX, reflectance } from './charts';
import { turnAt } from './act';

const R = ROOMS.studio, va = new Vector3(), vb = new Vector3(), m4 = new Matrix4();
/** Where presenter and guest sit and how far they turn to each other. */
const SEAT = { presenter: { p: CREW_AT.presenter.p, yaw: Math.PI + 0.46 }, guest: { p: CREW_AT.guest.p, yaw: Math.PI - 0.46 } } as const;
/** The window of the set: middle, size, direction it looks to. */
const WIN = { p: [1392, 74, -588] as V3, w: 236, h: 212, yaw: -0.62 };
export const CHART = { w: 60, h: 40, card: 11, y: 104 };

function outside(): CanvasTexture {
  const cv = document.createElement('canvas'), c = cv.getContext('2d')!, r = dice(77); cv.width = 1024; cv.height = 900;
  const sky = c.createLinearGradient(0, 0, 0, 560); sky.addColorStop(0, '#9cc0ea'); sky.addColorStop(1, '#eef3f6'); c.fillStyle = sky; c.fillRect(0, 0, 1024, 900);
  c.filter = 'blur(18px)'; for (let i = 0; i < 16; i++) { c.fillStyle = `rgba(255,255,255,${0.25 + 0.4 * r()})`; c.beginPath(); c.ellipse(r() * 1024, 60 + r() * 300, 90 + r() * 150, 20 + r() * 34, 0, 0, 7); c.fill(); }
  c.filter = 'blur(3px)'; for (let i = 0; i < 17; i++) { const w = 50 + r() * 90, h = 70 + r() * 210, x = i * 64 - 30, l = 120 + r() * 70; c.fillStyle = `rgb(${l},${l * 0.98},${l * 0.95})`; c.fillRect(x, 600 - h, w, h + 40); c.fillStyle = `rgba(60,75,95,.55)`; for (let y = 600 - h + 10; y < 600; y += 17) for (let k = x + 7; k < x + w - 10; k += 15) c.fillRect(k, y, 8, 10); }
  c.filter = 'blur(5px)'; for (let i = 0; i < 260; i++) { const g = 60 + r() * 75; c.fillStyle = `rgb(${g * 0.72},${g},${g * 0.42})`; c.beginPath(); c.ellipse(r() * 1024, 610 + r() * 120, 30 + r() * 46, 24 + r() * 40, 0, 0, 7); c.fill(); }
  c.fillStyle = '#8fa468'; c.fillRect(0, 710, 1024, 190); const t = new CanvasTexture(cv); t.colorSpace = SRGBColorSpace; return t;
}

export interface StudioOptions { people: People; store: Store; env?: Texture | null; light?: boolean }
export interface Studio extends StudioPart {
  readonly slapstick: ReturnType<typeof createSlapstick>;
  movePedestal: ReturnType<typeof createCameraRig>['movePedestal'];
  routeClear: ReturnType<typeof createCameraRig>['routeClear'];
  demandNear(x: number, z: number, yaw: number): Hit | null;
  resetDemands(free?: boolean): void;
  showViewfinders(on: boolean): void;
  bindViewfinder(id: CamId, material: MeshBasicMaterial): void;
  /** where the player holds the chart, and which way it faces */
  hold(p: V3, yaw: number): void;
  readonly crew: Record<'presenter' | 'guest' | 'floorManager', Person>;
}

export function createStudio({ people, store, env = null, light = false }: StudioOptions): Studio {
  const kit = new Kit(env, 0.55), root = kit.root, F = FLOOR, blocks: Block[] = [], extra: { dispose(): void }[] = [];
  const block = (x0: number, x1: number, z0: number, z1: number, top: number) => blocks.push({ x: [x0, x1], z: [z0, z1], top });
  kit.mat('floor', 0x34373b, 'concrete', 0.42); kit.mat('dark', 0x1a1c1f, 'fabric', 0.95); kit.mat('wall', 0x3a3e44, 'plaster', 0.9); kit.mat('slat', 0x9a6a43, 'wood', 0.55); kit.mat('slatback', 0x1c1a19, 'plain', 0.9); kit.mat('teal', 0x2f5661, 'plaster', 0.85); kit.mat('rug', 0xb9b2a4, 'carpet', 1); kit.mat('chair', 0x53727a, 'fabric', 0.95); kit.mat('oak', 0xb88a5c, 'wood', 0.5); kit.mat('white', 0xdedcd6, 'plaster', 0.7);
  kit.mat('body', 0x202327, 'plain', 0.5, 0.2); kit.mat('steel', 0x8b9096, 'plain', 0.35, 0.85); kit.mat('grip', 0x101113, 'plain', 0.8); kit.mat('glass', 0x101a2a, 'plain', 0.06, 0.4); kit.mat('green', 0x4c7a3f, 'plain', 0.75); kit.mat('pot', 0xc9c2b6, 'plaster', 0.8); kit.mat('frame', 0x2a2d31, 'plain', 0.5, 0.4); kit.mat('mug', 0xe8e6e0, 'plain', 0.25); kit.mat('water', 0xcfe2ea, 'plain', 0.05, 0, { transparent: true, opacity: 0.35 });
  ['#7b2d26', '#d9a441', '#2f5d73', '#e8e1d3', '#3f5b43', '#1f2430', '#b7643b', '#8d9aa5'].forEach((c, i) => kit.mat(`book${i}`, Number(`0x${c.slice(1)}`), 'plain', 0.75)); kit.glow('bulb', 0xffc98a, 1.5);
  // shell: floor, curtains all round, a rig of pipes under the ceiling
  const [X0, X1] = R.x, [Z0, Z1] = R.z, W = X1 - X0, D = Z1 - Z0, cx = (X0 + X1) / 2, cz = (Z0 + Z1) / 2;
  kit.plane('floor', W, D, m4.makeRotationX(-Math.PI / 2).setPosition(cx, F, cz)).plane('dark', W, D, m4.makeRotationX(Math.PI / 2).setPosition(cx, F + R.h, cz));
  for (const [a, b, z, dir] of [[X0, X1, Z0 + 14, 1], [X0, X1, Z1 - 14, -1]] as const) for (let x = a; x < b; x += 17) kit.rod('dark', 8.5, 8.5, R.h - 40, x, F, z + dir * 3 * Math.sin(x), 10);
  for (let z = Z0; z < Z1; z += 17) kit.rod('dark', 8.5, 8.5, R.h - 40, X1 - 14 + 3 * Math.sin(z), F, z, 10);
  // wall to the control room, with the window (−190 … 60) and the door (195 … 305)
  const west = (z0: number, z1: number, y: number, h: number) => kit.box('wall', 6, h, z1 - z0, X0 + 3, y, (z0 + z1) / 2);
  west(Z0, -190, F, R.h); west(-190, 60, F, 95); west(-190, 60, F + 215, R.h - 215); west(60, 195, F, R.h); west(195, 305, F + 225, R.h - 225); west(305, Z1, F, R.h);
  block(X0 - 10, X0 + 12, Z0, 195, 600); block(X0 - 10, X0 + 12, 305, Z1, 600); block(X0, X1, Z0, Z0 + 40, 600); block(X0, X1, Z1 - 34, Z1, 600); block(X1 - 34, X1, Z0, Z1, 600);
  for (const x of [700, 900, 1100, 1300]) kit.bar('frame', 2.6, [x, F + 520, -640], [x, F + 520, 180]); for (const z of [-520, -250, 20]) kit.bar('frame', 2.6, [560, F + 526, z], [1480, F + 526, z]);
  const r = dice(5); for (const x of [700, 900, 1100, 1300]) for (const z of [-600, -420, -230, -60, 90]) { const k = 0.5 + r(); kit.box('body', 20, 26, 26, x + 18 * (r() - 0.5), F + 480, z, { r: 2, turn: 6.28 * r(), tilt: 0.6 * k }); }
  // set: rug, wooden wall with shelves on the left, LED wall in the middle, wall with the window on the right
  kit.add('rug', new CylinderGeometry(212, 214, 1.6, 72), m4.makeTranslation(1020, F + 0.8, -425));
  const wall = (x: number, z: number, yaw: number) => new Matrix4().makeRotationY(yaw).setPosition(x, F, z), L = wall(655, -575, 0.5), put = (M: Matrix4, mat: string, w: number, h: number, d: number, x: number, y: number, z: number, rr = 0) => { const b = new Kit(null); b.mat('x', 0); b.box('x', w, h, d, x, y, z, { r: rr }); const g = (b.build().children[0] as Mesh).geometry; kit.add(mat, g, M); };
  put(L, 'slatback', 300, 330, 6, 0, 0, -10); for (let x = -147; x <= 147; x += 7) put(L, 'slat', 4, 326, 5, x, 2, -4);
  for (const y of [88, 138, 188]) put(L, 'oak', 210, 3.4, 27, 22, y, 13);
  for (const y of [91.4, 141.4, 191.4]) { let x = -74; while (x < 112) { const u = r(); if (u < 0.13) { x += 12 + 16 * r(); continue; } if (u < 0.2) { put(L, 'pot', 13, 16, 13, x + 7, y, 13, 5); x += 19; continue; } const w = 2.2 + 3.4 * r(), hh = 19 + 11 * r(); put(L, `book${(r() * 8) | 0}`, w, hh, 15 + 5 * r(), x + w / 2, y, 14); x += w + 0.25; } }
  put(L, 'bulb', 3, 1, 200, 300, 0, 0); // light behind the wall edge is not seen; keeps the material alive
  const led = SCREENS_AT.led; kit.box('frame', led.w + 16, led.h + 16, 12, led.p[0], led.p[1] - led.h / 2 - 8, led.p[2] - 9, { r: 1 }).box('teal', led.w + 40, led.p[1] - led.h / 2 - 8 - F, 16, led.p[0], F, led.p[2] - 6);
  const WM = new Matrix4().makeRotationY(WIN.yaw).setPosition(WIN.p[0], F, WIN.p[2]), wy = WIN.p[1] - F - WIN.h / 2, ww = WIN.w, wh = WIN.h;
  put(WM, 'teal', 70, 340, 14, -ww / 2 - 35, 0, 0); put(WM, 'teal', 120, 340, 14, ww / 2 + 60, 0, 0); put(WM, 'teal', ww, wy, 14, 0, 0, 0); put(WM, 'teal', ww, 340 - wy - wh, 14, 0, wy + wh, 0); put(WM, 'white', ww + 14, 4, 30, 0, wy - 4, 6);
  for (const x of [-ww / 2, -ww / 6, ww / 6, ww / 2]) put(WM, 'white', 6, wh, 9, x, wy, 2); for (const y of [wy - 1, wy + wh * 0.68, wy + wh - 5]) put(WM, 'white', ww + 6, 6, 9, 0, y, 2);
  const view = outside(), glassMat = new MeshBasicMaterial({ map: view }), pane = new Mesh(new PlaneGeometry(ww, wh), glassMat); pane.position.set(WIN.p[0] - Math.sin(WIN.yaw) * 30 * -1, WIN.p[1], WIN.p[2] - 26); pane.rotation.y = WIN.yaw; pane.scale.setScalar(1.28); pane.matrixAutoUpdate = true; extra.push(view, glassMat, pane.geometry);
  block(500, 830, Z0, -520, 340); block(740, 1260, Z0, -610, 340); block(1230, 1560, Z0, -470, 340);
  // furniture: two armchairs, a table with cups, a floor lamp and plants
  for (const { p, yaw } of Object.values(SEAT)) {
    const C = new Matrix4().makeRotationY(yaw).setPosition(p[0], F + 1.6, p[2]);
    put(C, 'chair', 64, 20, 62, 0, 25, 3, 7); put(C, 'chair', 60, 10, 56, 0, 38, 0, 5); put(C, 'chair', 66, 62, 17, 0, 26, 35, 8); for (const s of [-1, 1]) { put(C, 'chair', 13, 33, 62, s * 37, 24, 4, 6); for (const z of [-22, 28]) put(C, 'oak', 4, 25, 4, s * 34, 0, z); }
    kit.shade(84, 78, p[0], F + 1.6, p[2], yaw); block(p[0] - 48, p[0] + 48, p[2] - 48, p[2] + 48, 88);
  }
  kit.rod('oak', 29, 29, 3, 1020, F + 43, -392, 48).rod('frame', 2.4, 2.4, 42, 1020, F + 2, -392).rod('frame', 17, 17, 1.6, 1020, F + 1.6, -392, 32).shade(58, 58, 1020, F + 1.6, -392); block(990, 1050, -422, -362, 46);
  // The coffee module owns the moving cup on the front-right edge. Keep only the second decorative cup here.
  kit.rod('mug', 3.6, 4.2, 9.5, 1035, F + 46, -399, 24);
  kit.add('water', new CylinderGeometry(3.4, 3.1, 12, 20), m4.makeTranslation(1046, F + 52, -390));
  kit.rod('frame', 13, 13, 2, 792, F, -512, 32).rod('frame', 1, 1, 150, 792, F, -512).rod('white', 21, 14, 24, 792, F + 146, -512, 32).rod('bulb', 9, 6, 20, 792, F + 148, -512, 20).shade(30, 30, 792, F, -512);
  for (const [px, pz, s] of [[1252, -540, 1.25], [838, -565, 0.9], [560, -420, 1.1]]) {
    kit.rod('pot', 13 * s, 17 * s, 28 * s, px, F, pz, 28).shade(38 * s, 38 * s, px, F, pz); const leaf = new IcosahedronGeometry(1, 1);
    for (let i = 0; i < 70; i++) { const a = 6.28 * r(), h = 30 + 95 * r(), o = (12 + 26 * r()) * (1 - Math.abs(h - 80) / 130); m4.makeScale(6 + 5 * r(), 1.1, 2.6 + 1.5 * r()).premultiply(new Matrix4().makeRotationZ(0.9 * (r() - 0.3))).premultiply(new Matrix4().makeRotationY(a)).setPosition(px + Math.cos(a) * o * s, F + h * s, pz - Math.sin(a) * o * s); kit.add('green', leaf, m4.clone().scale(va.set(s, s, s))); }
    for (let i = 0; i < 5; i++) kit.bar('green', 0.7, [px, F + 20 * s, pz], [px + 26 * s * (r() - 0.5), F + 95 * s, pz + 26 * s * (r() - 0.5)], 6);
  }
  kit.build();

  // screens
  const screen = (s: { p: V3; w: number; h: number; yaw: number; pitch: number }) => { const x = new Mesh(new PlaneGeometry(s.w, s.h), new MeshBasicMaterial({ color: 0x050607 })); x.position.set(...(s.p as [number, number, number])); x.rotation.set(-s.pitch, s.yaw, 0, 'YXZ'); return x; };
  const ledMesh = screen(SCREENS_AT.led), floorMesh = screen(SCREENS_AT.floor), stand = new Kit(env, 0.5); stand.mat('frame', 0x1b1d20, 'plain', 0.5, 0.3);
  { const s = SCREENS_AT.floor; stand.box('frame', s.w + 5, s.h + 5, 5, 0, -s.h / 2 - 2.5, -3.2, { r: 1 }).bar('frame', 2, [0, 0, -7], [0, -58, -20]).box('frame', 60, 3, 50, 0, -66, -14, { r: 1 }); const g = stand.build({ into: new Group() }); floorMesh.add(g); block(s.p[0] - 46, s.p[0] + 46, s.p[2] - 40, s.p[2] + 40, 100); }

  // the chart on its stand
  const chart = new Group(), chartMat = new MeshBasicMaterial({ vertexColors: true }), field = { p: [] as number[], c: [] as number[] }, quad = (x0: number, y0: number, x1: number, y1: number, rgb: readonly number[]) => { field.p.push(x0, y0, 0, x1, y0, 0, x1, y1, 0, x0, y0, 0, x1, y1, 0, x0, y1, 0); for (let i = 0; i < 6; i++) field.c.push(rgb[0], rgb[1], rgb[2]); };
  const { w: cw, h: ch, card } = CHART, cell = cw / 6, gap = 0.55;
  CHART_LIN.forEach((rgb, i) => { const x = -cw / 2 + (i % 6) * cell, y = ch / 2 - Math.floor(i / 6) * (ch / 4); quad(x + gap, y - ch / 4 + gap, x + cell - gap, y - gap, rgb); }); quad(-cw / 2 + gap, -ch / 2 - card - 1.5, cw / 2 - gap, -ch / 2 - 1.5, [GREY_CARD, GREY_CARD, GREY_CARD]);
  const fg = new BufferGeometry(); fg.setAttribute('position', new BufferAttribute(new Float32Array(field.p), 3)); fg.setAttribute('color', new BufferAttribute(new Float32Array(field.c), 3)); const fields = new Mesh(fg, chartMat); fields.position.set(0, CHART.y, 1.15);
  const ck = new Kit(env, 0.4); ck.mat('board', 0x0c0d0e, 'plain', 0.9); ck.mat('steel', 0x777c82, 'plain', 0.4, 0.8); ck.box('board', cw + 5, ch + card + 6, 2, 0, CHART.y - ch / 2 - card - 4, 0, { r: 0.8 });
  const legs = new Kit(env, 0.4); legs.mat('steel', 0x777c82, 'plain', 0.4, 0.8); legs.bar('steel', 1.1, [0, 20, -2], [0, CHART.y, -2]); for (const a of [0.5, 2.6, 4.7]) legs.bar('steel', 0.9, [0, 34, -2], [Math.cos(a) * 34, 0, Math.sin(a) * 34 - 2]);
  const legsRoot = legs.build({ into: new Group() });
  const board = ck.build({ into: new Group() });
  chart.add(board, fields);
  extra.push(fg, chartMat);
  const boards = patterns.map(kind => {
    const panel = kind === 'colour' ? chart : new Group();
    panel.name = 'chart-' + kind;
    if (panel !== chart) {
      // Continuous grey and full-height bars avoid false black joints on the waveform.
      field.p.length = field.c.length = 0;
      const count = kind === 'grey' ? 1 : 6;
      for (let i = 0; i < count; i++) {
        const x = -cw / 2 + i * cw / count;
        quad(x, -ch / 2, x + cw / count, ch / 2, reflectance(kind, i));
      }
      quad(-cw / 2, -ch / 2 - card - 1.5, cw / 2, -ch / 2 - 1.5, [GREY_CARD, GREY_CARD, GREY_CARD]);
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(new Float32Array(field.p), 3));
      geometry.setAttribute('color', new BufferAttribute(new Float32Array(field.c), 3));
      const patches = new Mesh(geometry, chartMat);
      patches.position.copy(fields.position);
      panel.add(board.clone(), patches);
      extra.push(geometry);
    }
    return panel;
  });
  const [rx, , rz] = CREW_AT.chartHome.p;
  kit.box('steel', 226, 4, 24, rx, F + 64, rz).box('body', 226, 8, 4, rx, F + 92, rz - 5);
  for (const x of [-110, -37, 37, 110]) kit.box('steel', 3, 135, 8, rx + x, F, rz - 6);
  block(rx - 113, rx + 113, rz - 12, rz + 12, 135);
  kit.build();

  // light: E = light on a white surface at the seats
  const lamp = (from: V3, to: V3, angle: number, soft: number, shadow = false) => { const l = new SpotLight(0xffffff, 1, 0, angle, soft, 2); l.position.set(...(from as [number, number, number])); l.target.position.set(...(to as [number, number, number])); if (shadow) { l.castShadow = true; l.shadow.mapSize.set(2048, 2048); l.shadow.camera.near = 120; l.shadow.camera.far = 1100; l.shadow.bias = -0.0006; l.shadow.normalBias = 1.2; l.shadow.radius = 5; } root.add(l, l.target); return { l, full: Math.PI * va.set(...(from as [number, number, number])).distanceToSquared(vb.set(...(to as [number, number, number]))) }; };
  const seat: V3 = [1020, 20, -430], rig = {
    key: lamp([800, 330, -40], seat, 0.5, 0.7, true), fill: lamp([1330, 250, 40], seat, 0.55, 0.9), backL: lamp([760, 380, -700], [950, 30, -430], 0.35, 0.8), backR: lamp([1240, 380, -700], [1090, 30, -430], 0.35, 0.8),
    wood: lamp([800, 380, -280], [650, 60, -580], 0.62, 1), teal: lamp([1230, 390, -260], [1430, 50, -590], 0.6, 1), day: lamp([1470, 150, -640], [1080, 20, -420], 0.62, 1), floor: lamp([1010, 500, 80], [1010, -78, 60], 0.9, 1),
  };
  for (const n of ['backL', 'backR', 'wood', 'teal', 'floor'] as const) rig[n].l.userData.decor = true;
  const set = (x: { l: SpotLight; full: number }, e: number, c: readonly [number, number, number]) => { x.l.intensity = x.full * e; x.l.color.setRGB(c[0], c[1], c[2]); };

  // cameras
  const cameras = createCameraRig(env, store, light, undefined, people), { cams, demandNear, resetDemands, bindViewfinder, showViewfinders } = cameras;
  blocks.push(...cameras.blocks);
  for (const { root: stand } of cameras.touch) {
    const shadow = kit.shade(74, 74, 0, 0, 0).build({ into: new Group(), cast: false });
    shadow.traverse(o => { o.layers.set(LAYER.studio); if (o instanceof Mesh) extra.push(o.geometry); });
    stand.add(shadow);
  }

  // people
  const crew = { presenter: people.spawn('presenter'), guest: people.spawn('guest'), floorManager: people.spawn('floorManager') }, ops = (['operator1', 'operator2', 'operator3'] as const).map((o, i) => { const p = people.spawn(o), id = CAMS[i], s = SHOTS[id], yaw = Math.atan2(s.at[0] - s.to[0], s.at[2] - s.to[2]); p.root.position.set(s.at[0] + Math.sin(yaw) * 112, F, s.at[2] + Math.cos(yaw) * 112); p.root.rotation.y = yaw; p.pose('stand'); root.add(p.root); return { p, id }; });
  for (const w of ['presenter', 'guest'] as const) { crew[w].root.position.set(SEAT[w].p[0], F + 1.6, SEAT[w].p[2]); crew[w].root.rotation.y = SEAT[w].yaw; root.add(crew[w].root); }
  { const { p, yaw } = CREW_AT.floorManager; crew.floorManager.root.position.set(p[0], p[1], p[2]); crew.floorManager.root.rotation.y = yaw; root.add(crew.floorManager.root); block(p[0] - 24, p[0] + 24, p[2] - 24, p[2] + 24, 180); }
  cameras.rigs.cam2.framePerson(crew.presenter, 'close', .4);
  cameras.rigs.cam3.framePerson(crew.guest, 'close', .6);
  const eyeOf = (w: 'presenter' | 'guest'): V3 => [SEAT[w].p[0], F + 118, SEAT[w].p[2]];
  // a touch of light in the air under the lamps
  const hazeMat = new MeshBasicMaterial({ color: 0x141618, blending: AdditiveBlending, transparent: true, depthWrite: false }); extra.push(hazeMat);

  root.add(pane, ledMesh, floorMesh, legsRoot, ...boards); root.traverse((o) => { o.layers.set(LAYER.studio); });
  // Two real red tape X marks on the player-visible floor. Excluded from the studio-camera
  // layer so a navigation cue cannot modify the measured chart/image pixels.
  const tapeGeo = new PlaneGeometry(66, 8), tapeMat = new MeshBasicMaterial({ color: 0xf04435, toneMapped: false });
  function tape(name: string, position: V3) {
    const group = new Group(); group.name = name; group.position.set(position[0], position[1] + 2.1, position[2]);
    for (const angle of [-Math.PI / 4, Math.PI / 4]) { const strip = new Mesh(tapeGeo, tapeMat); strip.rotation.set(-Math.PI / 2, 0, angle); group.add(strip); }
    group.traverse(o => o.layers.set(LAYER.world)); group.visible = false; root.add(group); return group;
  }
  const chartMark = tape('chart-floor-mark', CREW_AT.chart.p), chartHomeMark = tape('chart-home-mark', CREW_AT.chartHome.p); extra.push(tapeGeo, tapeMat);
  let carried: { p: V3; yaw: number } | null = null;
  const slapstick = createSlapstick(ops);
  extra.push(slapstick);
  root.add(cameras.root, slapstick.accent);
  const chartTouch: Touchable = {
    id: 'chart', root: chart,
    pick(ray: Raycaster): Hit | null { const hit = ray.intersectObject(chart, true)[0]; return hit && store.s.studio.chart !== 'carried' ? { part: chartTouch, key: 'chart', dist: hit.distance } : null; },
    label: () => text('shplay.chart.take'), kind: () => 'use', down() { store.s.studio.chart = 'carried'; store.changed('studio', 'chart'); }, drag() {}, up() {}, step() {}, hover() {},
  };
  // rays of the player have to meet things on the layer of the studio
  const rect = (camera: PerspectiveCamera, pts: readonly Vector3[], shrink: number): Rect | null => {
    let x0 = 9, y0 = 9, x1 = -9, y1 = -9; for (const p of pts) { p.project(camera); if (p.z > 1 || p.z < -1) return null; x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, hw = ((x1 - x0) / 2) * shrink, hh = ((y1 - y0) / 2) * shrink; if (mx - hw < -1 || mx + hw > 1 || my - hh < -1 || my + hh > 1) return null;
    return [(mx - hw + 1) / 2, (1 - my - hh) / 2, (mx + hw + 1) / 2, (1 - my + hh) / 2];
  };
  const pts = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  const standMatrix = () => boards[patterns.indexOf(mounted(store.s.studio) ?? 'colour')].matrixWorld;
  const onChart = (c: number, rr: number) => { const x = -cw / 2 + c * cell, y = CHART.y + ch / 2 - rr * (ch / 4); pts[0].set(x, y, 1.2); pts[1].set(x + cell, y, 1.2); pts[2].set(x, y - ch / 4, 1.2); pts[3].set(x + cell, y - ch / 4, 1.2); for (const p of pts) p.applyMatrix4(standMatrix()); return pts; };

  const studio: Studio = {
    root, blocks, slapstick, movePedestal: cameras.movePedestal, routeClear: cameras.routeClear, touch: [chartTouch, ...cameras.touch], cams, demandNear, resetDemands, bindViewfinder, showViewfinders, screens: { led: ledMesh, floor: floorMesh } as Partial<Record<'led' | 'floor', Object3D>>, crew,
    hold(p, yaw) { carried = { p, yaw }; },
    area(id, a) {
      const camera = cams[id].camera as PerspectiveCamera, st = store.s.studio;
      if (store.s.view[id] !== 'studio') return null;
      if (a === 'skin') {
        if (!cameras.interview(st)) return null;
        const who = SHOTS[id].frame === 'guest' ? 'guest' : 'presenter', head = (crew[who] as Person & { joint(n: 'head', o: Vector3): Vector3 }).joint('head', va); camera.getWorldDirection(vb).setY(0).normalize();
        // the cheeks: below the eyes, as wide as the face without its edges
        const sx = -vb.z, sz = vb.x; pts.forEach((p, i) => p.set(head.x + sx * (i & 1 ? 5 : -5) - vb.x * 8, head.y + (i & 2 ? 1 : 6), head.z + sz * (i & 1 ? 5 : -5) - vb.z * 8)); return rect(camera, pts, 0.9);
      }
      if (a === 'window') { pts.forEach((p, i) => p.set((i & 1 ? 1 : -1) * ww * 0.12, wy + (i & 2 ? wh * 0.55 : wh * 0.9), 0).applyMatrix4(WM)); return rect(camera, pts, 0.8); }
      if (!mounted(st)) return null;
      if (a === 'card') { const y = CHART.y - ch / 2 - 1.5; pts[0].set(-cw / 2, y, 1.2); pts[1].set(cw / 2, y, 1.2); pts[2].set(-cw / 2, y - card, 1.2); pts[3].set(cw / 2, y - card, 1.2); for (const p of pts) p.applyMatrix4(standMatrix()); return rect(camera, pts, 0.7); }
      const at = { white: [0, 3], grey: [3, 3], black: [5, 3] }[a as 'white' | 'grey' | 'black']; return rect(camera, onChart(at[0], at[1]), 0.6);
    },
    update(dt, s) {
      const st = s.studio, L3 = st.light, { key, fill, back } = st.lamps, day = st.daylight;
      set(rig.key, 0.78 * key, L3); set(rig.fill, 0.3 * fill, L3); set(rig.backL, 0.75 * back, L3); set(rig.backR, 0.75 * back, L3); set(rig.wood, 0.5 * fill, [L3[0] * 1.06, L3[1] * 0.98, L3[2] * 0.85]); set(rig.teal, 0.42 * fill, L3); set(rig.day, 0.3 * day, [0.86, 0.97, 1.12]); set(rig.floor, 0.12, [1, 1, 1]);
      glassMat.color.setRGB(2.6 * day, 2.75 * day, 3 * day); const c = 0.88 * key + 0.12 * fill; chartMat.color.setRGB(L3[0] * c, L3[1] * c, L3[2] * c);
      const hand = held(st), stand = mounted(st);
      chartMark.visible = !!hand;
      chartHomeMark.visible = !!hand;
      if (hand) chartHomeMark.position.x = rackX(hand);
      legsRoot.position.set(...CREW_AT.chart.p);
      legsRoot.visible = !!stand;
      patterns.forEach((kind, i) => {
        const panel = boards[i];
        if (kind === hand && carried) {
          panel.position.set(...carried.p);
          panel.rotation.y = carried.yaw;
        } else {
          panel.position.fromArray(kind === stand ? CREW_AT.chart.p : CREW_AT.chartHome.p);
          if (kind !== stand) panel.position.x = rackX(kind);
          panel.rotation.y = 0;
        }
        panel.updateMatrixWorld(true);
      });
      // the act
      const seated = cameras.interview(st), turn = turnAt(st.t); crew.presenter.root.visible = crew.guest.root.visible = seated;
      if (seated) {
        const talk = st.act !== 'end', p = talk && (turn.who === 'p' || turn.who === 'greet'), g = talk && turn.who === 'g', c1 = SHOTS.cam1.at;
        crew.presenter.pose(p ? 'talkSit' : 'listenSit'); crew.presenter.speaking(p); crew.presenter.lookAt(turn.who === 'greet' || !talk ? c1 : eyeOf('guest')); crew.guest.pose(g ? 'talkSit' : 'listenSit'); crew.guest.speaking(g); crew.guest.lookAt(talk ? eyeOf('presenter') : c1);
        crew.presenter.update(dt); crew.guest.update(dt);
      }
      crew.floorManager.pose(st.act === 'end' ? 'clap' : 'stand'); crew.floorManager.lookAt(eyeOf('presenter')); crew.floorManager.update(dt);
      cameras.update(dt, s, CHART.y);
      for (const { p, id } of ops) cameras.rigs[id].operator(p, dt);
    },
    dispose() { cameras.dispose(); kit.dispose(); ck.dispose(); legs.dispose(); stand.dispose(); for (const x of extra) x.dispose(); for (const p of [...Object.values(crew), ...ops.map((o) => o.p)]) p.dispose(); root.removeFromParent(); },
  };
  return studio;
}
