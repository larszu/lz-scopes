// Shading simulator: the studio – a small talk show set with a real window, an LED wall and four cameras
// with their own places and focal lengths. Light is in the unit of contract.ts: 1 = a perfect white at the
// presenter's place. The colour chart is not lit but painted with its measured values times that light, so
// that what LZ Scopes shows of it is exact.

import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, CylinderGeometry, Group, IcosahedronGeometry, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, SRGBColorSpace, SpotLight, Vector3, type Object3D, type Raycaster, type Texture,
} from 'three';
import { t as text } from '../../i18n';
import { CHIP_W, CAMS, CREW_AT, FLOOR, LAYER, ROOMS, SCREENS_AT, SHOTS, viewAngle, type Block, type CamId, type Hit, type Person, type People, type Rect, type Store, type StudioCam, type StudioPart, type Touchable, type V3 } from '../contract';
import { tallies } from '../devices/mixer';
import { Kit, dice } from '../kit';
import { CHART_LIN, GREY_CARD } from '../scene';
import { sway, turnAt } from './act';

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

/** Studio camera on a pedestal; the front of its lens is at the origin, it looks to −z. */
function cameraBody(kit: Kit, crane: boolean): Group {
  const g = new Group();
  kit.box('body', 17, 20, 34, 0, -9, 30, { r: 1.6 }).box('body', 15, 15, 30, 0, -7.5, 4, { r: 2 }).add('glass', new CylinderGeometry(6.2, 6.2, 0.6, 32).rotateX(Math.PI / 2), m4.makeTranslation(0, 0, -11.2)).add('body', new CylinderGeometry(8.6, 7.6, 7, 32, 1, true).rotateX(Math.PI / 2), m4.makeTranslation(0, 0, -11));
  if (!crane) {
    kit.box('body', 25, 17, 9, 0, 13, 32, { r: 1 }).box('steel', 15, 7, 22, 0, -16, 28, { r: 1 });
    kit.bar('steel', 1.2, [-6, -14, 38], [-23, -26, 74]).bar('steel', 1.2, [6, -14, 38], [23, -26, 74]).bar('grip', 1.8, [-20, -24, 68], [-23.4, -26.3, 78]).bar('grip', 1.8, [20, -24, 68], [23.4, -26.3, 78]);
  }
  kit.build({ into: g }); return g;
}

export interface StudioOptions { people: People; store: Store; env?: Texture | null }
export interface Studio extends StudioPart {
  /** where the player holds the chart, and which way it faces */
  hold(p: V3, yaw: number): void;
  readonly crew: Record<'presenter' | 'guest' | 'floorManager', Person>;
}

export function createStudio({ people, store, env = null }: StudioOptions): Studio {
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
  for (const [x, z] of [[1006, -386], [1035, -399]]) { if (x !== 1006) kit.rod('mug', 3.6, 4.2, 9.5, x, F + 46, z, 24); kit.add('water', new CylinderGeometry(3.4, 3.1, 12, 20), m4.makeTranslation(x + 11, F + 52, z + 9)); } // the interactive coffee module owns the first cup only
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
  const legsRoot = legs.build({ into: new Group() }); chart.add(fields, ck.build({ into: new Group() }), legsRoot); extra.push(fg, chartMat);

  // light: E = light on a white surface at the seats
  const lamp = (from: V3, to: V3, angle: number, soft: number, shadow = false) => { const l = new SpotLight(0xffffff, 1, 0, angle, soft, 2); l.position.set(...(from as [number, number, number])); l.target.position.set(...(to as [number, number, number])); if (shadow) { l.castShadow = true; l.shadow.mapSize.set(2048, 2048); l.shadow.camera.near = 120; l.shadow.camera.far = 1100; l.shadow.bias = -0.0006; l.shadow.normalBias = 1.2; l.shadow.radius = 5; } root.add(l, l.target); return { l, full: Math.PI * va.set(...(from as [number, number, number])).distanceToSquared(vb.set(...(to as [number, number, number]))) }; };
  const seat: V3 = [1020, 20, -430], rig = {
    key: lamp([800, 330, -40], seat, 0.5, 0.7, true), fill: lamp([1330, 250, 40], seat, 0.55, 0.9), backL: lamp([760, 380, -700], [950, 30, -430], 0.35, 0.8), backR: lamp([1240, 380, -700], [1090, 30, -430], 0.35, 0.8),
    wood: lamp([800, 380, -280], [650, 60, -580], 0.62, 1), teal: lamp([1230, 390, -260], [1430, 50, -590], 0.6, 1), day: lamp([1470, 150, -640], [1080, 20, -420], 0.62, 1), floor: lamp([1010, 500, 80], [1010, -78, 60], 0.9, 1),
  };
  for (const n of ['backL', 'backR', 'wood', 'teal', 'floor'] as const) rig[n].l.userData.decor = true;
  const set = (x: { l: SpotLight; full: number }, e: number, c: readonly [number, number, number]) => { x.l.intensity = x.full * e; x.l.color.setRGB(c[0], c[1], c[2]); };

  // cameras
  const bodies = {} as Record<CamId, Group>, cams = {} as Record<CamId, StudioCam>, zoom = {} as Record<CamId, { mm: number; to: Vector3 }>, lampsOn = {} as Record<CamId, MeshBasicMaterial>;
  const bk = new Kit(env, 0.6); bk.mat('body', 0x23262a, 'plain', 0.5, 0.2); bk.mat('steel', 0x8b9096, 'plain', 0.35, 0.85); bk.mat('grip', 0x101113, 'plain', 0.8); bk.mat('glass', 0x101a2a, 'plain', 0.06, 0.4); bk.mat('foot', 0x3b3f44, 'plain', 0.55, 0.3);
  CAMS.forEach((id) => {
    const s = SHOTS[id], g = cameraBody(bk, id === 'cam4'), red = new MeshBasicMaterial({ color: 0x120404 }), tl = new Mesh(new PlaneGeometry(13, 4.4), red), camera = new PerspectiveCamera(viewAngle(s.mm), 16 / 9, 14, 2600); camera.layers.set(LAYER.studio);
    tl.position.set(0, id === 'cam4' ? 12.5 : 25, id === 'cam4' ? 14.8 : 27.4); tl.rotation.y = Math.PI; g.add(tl); g.position.set(...(s.at as unknown as [number, number, number])); root.add(g); bodies[id] = g; lampsOn[id] = red; cams[id] = { id, camera, lens: { mm: s.mm, focus: 500 } }; zoom[id] = { mm: s.mm, to: new Vector3(...(s.to as unknown as [number, number, number])) }; extra.push(red, tl.geometry);
    const [x, y, z] = s.at, yaw = Math.atan2(x - s.to[0], z - s.to[2]), fx = x + Math.sin(yaw) * 28, fz = z + Math.cos(yaw) * 28;
    if (id !== 'cam4') { const f = new Kit(env, 0.5); f.mat('foot', 0x3b3f44, 'plain', 0.55, 0.3); f.mat('steel', 0x8b9096, 'plain', 0.35, 0.85); f.rod('steel', 5, 5, y - F - 46, fx, F + 26, fz).rod('foot', 10, 8, 40, fx, F + 14, fz).box('foot', 74, 14, 74, fx, F + 3, fz, { r: 6, turn: yaw + 0.78 }).shade(80, 80, fx, F, fz, yaw + 0.78); f.build(); root.add(f.root); extra.push(f); block(fx - 42, fx + 42, fz - 42, fz + 42, 140); }
    else { const f = new Kit(env, 0.5); f.mat('foot', 0x3b3f44, 'plain', 0.55, 0.3); f.bar('foot', 5, [x, y - 14, z + 26], [x - 70, F + 128, z + 260]).bar('foot', 6, [x - 70, F + 128, z + 260], [x - 88, F + 104, z + 318]).box('foot', 34, 34, 34, x - 90, F + 88, z + 316, { r: 3 }).rod('foot', 9, 7, 126, x - 70, F, z + 258).box('foot', 90, 12, 90, x - 70, F, z + 258, { r: 5 }); f.build(); root.add(f.root); extra.push(f); block(x - 120, x - 20, z + 205, z + 326, 230); }
  });

  // people
  const crew = { presenter: people.spawn('presenter'), guest: people.spawn('guest'), floorManager: people.spawn('floorManager') }, ops = (['operator1', 'operator2', 'operator3'] as const).map((o, i) => { const p = people.spawn(o), id = CAMS[i], s = SHOTS[id], yaw = Math.atan2(s.at[0] - s.to[0], s.at[2] - s.to[2]); p.root.position.set(s.at[0] + Math.sin(yaw) * 112, F, s.at[2] + Math.cos(yaw) * 112); p.root.rotation.y = yaw; p.pose('stand'); root.add(p.root); block(p.root.position.x - 24, p.root.position.x + 24, p.root.position.z - 24, p.root.position.z + 24, 180); return { p, id }; });
  for (const w of ['presenter', 'guest'] as const) { crew[w].root.position.set(SEAT[w].p[0], F + 1.6, SEAT[w].p[2]); crew[w].root.rotation.y = SEAT[w].yaw; root.add(crew[w].root); }
  { const { p, yaw } = CREW_AT.floorManager; crew.floorManager.root.position.set(p[0], p[1], p[2]); crew.floorManager.root.rotation.y = yaw; root.add(crew.floorManager.root); block(p[0] - 24, p[0] + 24, p[2] - 24, p[2] + 24, 180); }
  const eyeOf = (w: 'presenter' | 'guest'): V3 => [SEAT[w].p[0], F + 118, SEAT[w].p[2]];
  // a touch of light in the air under the lamps
  const hazeMat = new MeshBasicMaterial({ color: 0x141618, blending: AdditiveBlending, transparent: true, depthWrite: false }); extra.push(hazeMat);

  root.add(pane, ledMesh, floorMesh, chart); root.traverse((o) => { o.layers.set(LAYER.studio); });
  let carried: { p: V3; yaw: number } | null = null;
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
  const onChart = (c: number, rr: number) => { const x = -cw / 2 + c * cell, y = CHART.y + ch / 2 - rr * (ch / 4); pts[0].set(x, y, 1.2); pts[1].set(x + cell, y, 1.2); pts[2].set(x, y - ch / 4, 1.2); pts[3].set(x + cell, y - ch / 4, 1.2); for (const p of pts) p.applyMatrix4(chart.matrixWorld); return pts; };

  const studio: Studio = {
    root, blocks, touch: [chartTouch], cams, screens: { led: ledMesh, floor: floorMesh } as Partial<Record<'led' | 'floor', Object3D>>, crew,
    hold(p, yaw) { carried = { p, yaw }; },
    area(id, a) {
      const camera = cams[id].camera as PerspectiveCamera, st = store.s.studio;
      if (store.s.view[id] !== 'studio') return null;
      if (a === 'skin') {
        if (st.act !== 'talk' && st.act !== 'end') return null;
        const who = SHOTS[id].frame === 'guest' ? 'guest' : 'presenter', head = (crew[who] as Person & { joint(n: 'head', o: Vector3): Vector3 }).joint('head', va); camera.getWorldDirection(vb).setY(0).normalize();
        // the cheeks: below the eyes, as wide as the face without its edges
        const sx = -vb.z, sz = vb.x; pts.forEach((p, i) => p.set(head.x + sx * (i & 1 ? 5 : -5) - vb.x * 8, head.y + (i & 2 ? 1 : 6), head.z + sz * (i & 1 ? 5 : -5) - vb.z * 8)); return rect(camera, pts, 0.9);
      }
      if (a === 'window') { pts.forEach((p, i) => p.set((i & 1 ? 1 : -1) * ww * 0.12, wy + (i & 2 ? wh * 0.55 : wh * 0.9), 0).applyMatrix4(WM)); return rect(camera, pts, 0.8); }
      if (st.chart !== 'mark') return null;
      if (a === 'card') { const y = CHART.y - ch / 2 - 1.5; pts[0].set(-cw / 2, y, 1.2); pts[1].set(cw / 2, y, 1.2); pts[2].set(-cw / 2, y - card, 1.2); pts[3].set(cw / 2, y - card, 1.2); for (const p of pts) p.applyMatrix4(chart.matrixWorld); return rect(camera, pts, 0.7); }
      const at = { white: [0, 3], grey: [3, 3], black: [5, 3] }[a as 'white' | 'grey' | 'black']; return rect(camera, onChart(at[0], at[1]), 0.6);
    },
    update(dt, s) {
      const st = s.studio, L3 = st.light, { key, fill, back } = st.lamps, day = st.daylight;
      set(rig.key, 0.78 * key, L3); set(rig.fill, 0.3 * fill, L3); set(rig.backL, 0.75 * back, L3); set(rig.backR, 0.75 * back, L3); set(rig.wood, 0.5 * fill, [L3[0] * 1.06, L3[1] * 0.98, L3[2] * 0.85]); set(rig.teal, 0.42 * fill, L3); set(rig.day, 0.3 * day, [0.86, 0.97, 1.12]); set(rig.floor, 0.12, [1, 1, 1]);
      glassMat.color.setRGB(2.6 * day, 2.75 * day, 3 * day); const c = 0.88 * key + 0.12 * fill; chartMat.color.setRGB(L3[0] * c, L3[1] * c, L3[2] * c);
      const place = st.chart === 'carried' && carried ? carried : st.chart === 'mark' ? { p: CREW_AT.chart.p, yaw: CREW_AT.chart.yaw - Math.PI } : { p: CREW_AT.chartHome.p, yaw: CREW_AT.chartHome.yaw - 0.9 };
      chart.position.set(...(place.p as [number, number, number])); chart.rotation.y = place.yaw; legsRoot.visible = st.chart !== 'carried'; chart.updateMatrixWorld(true);
      // the act
      const seated = st.act === 'talk' || st.act === 'end', turn = turnAt(st.t); crew.presenter.root.visible = crew.guest.root.visible = seated;
      if (seated) {
        const talk = st.act === 'talk', p = talk && (turn.who === 'p' || turn.who === 'greet'), g = talk && turn.who === 'g', c1 = SHOTS.cam1.at;
        crew.presenter.pose(p ? 'talkSit' : 'listenSit'); crew.presenter.speaking(p); crew.presenter.lookAt(turn.who === 'greet' || !talk ? c1 : eyeOf('guest')); crew.guest.pose(g ? 'talkSit' : 'listenSit'); crew.guest.speaking(g); crew.guest.lookAt(talk ? eyeOf('presenter') : c1);
        crew.presenter.update(dt); crew.guest.update(dt);
      }
      crew.floorManager.pose(st.act === 'end' ? 'clap' : 'stand'); crew.floorManager.lookAt(eyeOf('presenter')); crew.floorManager.update(dt);
      const red = tallies(s.mixer, s.router);
      for (const id of CAMS) {
        const shot = SHOTS[id], z = zoom[id], line = st.chart === 'mark', [x, y, zz] = shot.at, k = 1 - Math.exp(-dt * 1.8);
        va.set(...(shot.to as unknown as [number, number, number])); let mm: number = shot.mm;
        // lining up: every camera frames the chart, whatever its place
        if (line) { va.set(CREW_AT.chart.p[0], F + CHART.y - 5, CREW_AT.chart.p[2]); mm = (CHIP_W * va.distanceTo(vb.set(x, y, zz))) / 128; }
        z.to.lerp(va, k); z.mm += (mm - z.mm) * k; const camera = cams[id].camera as PerspectiveCamera, [a, b] = id === 'cam4' ? [0.02 * Math.sin(st.t * 0.11), 0] : sway(st.t, x);
        camera.position.set(x, y, zz); camera.lookAt(z.to); camera.rotateY(a * Math.min(1, 40 / z.mm)); camera.rotateX(b * Math.min(1, 40 / z.mm)); const fov = viewAngle(z.mm); if (Math.abs(fov - camera.fov) > 1e-4) { camera.fov = fov; camera.updateProjectionMatrix(); }
        camera.updateMatrixWorld(); bodies[id].quaternion.copy(camera.quaternion); cams[id].lens.mm = z.mm; cams[id].lens.focus = z.to.distanceTo(camera.position) - (line ? 0 : 6);
        const on = red[id] === 'air'; lampsOn[id].color.setRGB(on ? 2.2 : 0.02, on ? 0.09 : 0.02, on ? 0.05 : 0.02);
      }
      for (const { p, id } of ops) { const b = bodies[id]; b.updateMatrixWorld(true); va.set(-22.5, -26, 73).applyMatrix4(b.matrixWorld); p.reach('l', [va.x, va.y, va.z]); va.set(22.5, -26, 73).applyMatrix4(b.matrixWorld); p.reach('r', [va.x, va.y, va.z]); va.set(0, 14, 30).applyMatrix4(b.matrixWorld); p.lookAt([va.x, va.y, va.z]); p.update(dt); }
    },
    dispose() { kit.dispose(); bk.dispose(); ck.dispose(); legs.dispose(); stand.dispose(); for (const x of extra) x.dispose(); for (const p of [...Object.values(crew), ...ops.map((o) => o.p)]) p.dispose(); root.removeFromParent(); },
  };
  return studio;
}
