// Shading simulator: the control room – monitor wall, front desk with the vision mixer, second desk with
// router, camera panels and laptop, racks, window and passage to the studio. There are no hardware scopes in
// here: the scopes are LZ Scopes on the laptop.

import { CanvasTexture, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, PointLight, SRGBColorSpace, SpotLight, Color, CylinderGeometry, type Object3D, type Texture } from 'three';
import { CREW_AT, DESK, DESKS, FLOOR, ROOMS, SCREENS_AT, STATIONS, WINDOW, type Block, type GameState, type People, type Person, type RegiePart, type StationId, type V3 } from '../contract';
import { practicals, strips } from './lighting';
import { Kit, dice } from '../kit';
import { bounceLight, lamps, rundown } from './surfaces';

const m4 = new Matrix4(), F = FLOOR, R = ROOMS.regie, P = ROOMS.passage, H = R.h;
type FlatScreen = 'wallL' | 'wallR' | 'pvw' | 'pgm' | 'shading' | 'clock';
export interface Regie extends RegiePart { /** the player sits down here, null = got up */ seat(at: StationId | null): void; readonly crew: Record<'director' | 'sound', Person>; readonly screens: Record<FlatScreen, Object3D> }
export interface RegieOptions { people: People; studioOnAir?: () => boolean; env?: Texture | null; /** text on the sign over the wall and the door */ sign: { air: string; off: string } }

/** Fronts of the machines in a rack: plates, keys, displays – drawn, not named after anybody. */
function rackFront(seed: number): CanvasTexture {
  const cv = document.createElement('canvas'), c = cv.getContext('2d')!, r = dice(seed); cv.width = 512; cv.height = 1536; c.fillStyle = '#0d0e10'; c.fillRect(0, 0, 512, 1536);
  for (let y = 12; y < 1500;) {
    const u = [1, 1, 2, 1, 3][(r() * 5) | 0], h = Math.min(1520 - y, u * 36 - 3), kind = r(), g = 24 + r() * 26; c.fillStyle = `rgb(${g},${g + 2},${g + 5})`; c.fillRect(22, y, 468, h); c.fillStyle = 'rgba(255,255,255,.08)'; c.fillRect(22, y, 468, 2);
    c.fillStyle = '#050506'; for (const x of [32, 474]) for (const k of [8, h - 9]) { c.beginPath(); c.arc(x, y + k, 3, 0, 7); c.fill(); }
    if (kind < 0.3) { for (let x = 60; x < 440; x += 7) { c.fillStyle = '#08090a'; c.fillRect(x, y + 7, 4, h - 14); } }
    else if (kind < 0.55) { for (let x = 60; x < 450; x += 17) { c.fillStyle = '#0a0b0c'; c.fillRect(x, y + 6, 12, 10); if (h > 30) c.fillRect(x, y + 19, 12, 10); } }
    else if (kind < 0.8) { c.fillStyle = '#10243a'; c.fillRect(64, y + 7, 96, h - 14); c.fillStyle = '#9fd0ff'; for (let k = 0; k < 3; k++) c.fillRect(70, y + 11 + k * 7, 30 + r() * 50, 3); for (let x = 190; x < 430; x += 24) { c.fillStyle = '#3a3e44'; c.fillRect(x, y + 10, 16, h - 20); } }
    else { c.fillStyle = '#17191c'; c.fillRect(56, y + 5, 400, h - 10); for (let x = 64; x < 440; x += 30) { c.fillStyle = '#26292d'; c.fillRect(x, y + 8, 24, h - 16); } }
    y += u * 36;
  }
  const t = new CanvasTexture(cv); t.colorSpace = SRGBColorSpace; t.anisotropy = 4; return t;
}

export function createRegie({ people, env = null, sign, studioOnAir }: RegieOptions): Regie {
  const kit = new Kit(env, 0.4), root = kit.root, blocks: Block[] = [], bin: { dispose(): void }[] = [], block = (x0: number, x1: number, z0: number, z1: number, top: number) => blocks.push({ x: [x0, x1], z: [z0, z1], top });
  const script = rundown(); bin.push(script);
  kit.mat('carpet', 0x353d49, 'carpet', 1, 0, { bumpScale: .42 }); kit.mat('wall', 0x344354, 'plaster', .87); kit.mat('foam', 0x2c3541, 'foam', 1, 0, { bumpScale: 6 }); kit.mat('slat', 0xaf7448, 'wood', .56, 0, { bumpScale: .3 }); kit.mat('slatback', 0x141210, 'plain', 1); kit.mat('ceiling', 0x202327, 'plaster', 1); kit.mat('top', 0x906543, 'wood', .53, 0, { bumpScale: .32 }); kit.mat('shadingTop', 0x283544, 'plain', .5, .15); kit.mat('desk', 0x24272b, 'plain', 0.55, 0.1);
  kit.mat('metal', 0x7d8289, 'plain', 0.35, 0.8); kit.mat('black', 0x111214, 'plain', 0.6); kit.mat('bezel', 0x17191c, 'plain', 0.35, 0.2); kit.mat('seat', 0x2c343b, 'fabric', 0.95); kit.mat('paper', 0xedece4, 'plain', .94, 0, { map: script }); kit.mat('mug', 0xc65a3c, 'plain', 0.3); kit.mat('mug2', 0x3f7f8f, 'plain', 0.3); kit.mat('cone', 0x2b2e33, 'plain', 0.8); kit.mat('frame', 0x54595f, 'plain', 0.5, 0.5); kit.mat('green', 0x47763c, 'plain', 0.8); kit.mat('pot', 0xc3bcae, 'plaster', 0.85);
  kit.glow('strip', 0xffddbc, 1.23); kit.glow('lamp', 0xffdcb0, 2.4);
  const [X0, X1] = R.x, [Z0, Z1] = R.z, W = X1 - X0, D = Z1 - Z0, cz = (Z0 + Z1) / 2;
  // floor and ceiling run through the passage
  kit.plane('carpet', W, D, m4.makeRotationX(-Math.PI / 2).setPosition(0, F, cz)).plane('carpet', P.x[1] - P.x[0], P.z[1] - P.z[0], m4.makeRotationX(-Math.PI / 2).setPosition(400, F, 250));
  kit.plane('ceiling', W, D, m4.makeRotationX(Math.PI / 2).setPosition(0, F + H, cz)).plane('ceiling', 140, 110, m4.makeRotationX(Math.PI / 2).setPosition(400, F + P.h, 250));
  // walls: front behind the monitors, back with slats, left behind the racks, right with window and door
  kit.box('wall', W, H, 6, 0, F, Z0 - 3).box('foam', W, H - 40, 3, 0, F + 20, Z0 + 1.5).box('wall', W, H, 6, 0, F, Z1 + 3);
  // A second, continuously walkable exit between the racks and the sofa.
  const [west0, west1] = ROOMS.gallery.z;
  kit.box('wall', 6, H, west0 - Z0, X0 - 3, F, (west0 + Z0) / 2)
    .box('wall', 6, H, Z1 - west1, X0 - 3, F, (west1 + Z1) / 2)
    .box('wall', 6, H - ROOMS.gallery.h, west1 - west0, X0 - 3, F + ROOMS.gallery.h, (west0 + west1) / 2);
  kit.box('slatback', 420, H - 30, 2, -60, F + 14, Z1 - 1); for (let x = -268; x <= 148; x += 8) kit.box('slat', 4.4, H - 34, 4, x, F + 16, Z1 - 4);
  const east = (z0: number, z1: number, y: number, h: number, x = X1 + 3) => kit.box('wall', 6, h, z1 - z0, x, y, (z0 + z1) / 2), [w0, w1] = WINDOW.z, [y0, y1] = WINDOW.y, [d0, d1] = P.z;
  east(Z0, w0, F, H); east(w0, w1, F, y0 - F); east(w0, w1, y1, F + H - y1); east(w1, d0, F, H); east(d0, d1, F + P.h, H - P.h); east(d1, Z1, F, H);
  // the box of the window goes through to the studio
  kit.box('frame', 142, 3, w1 - w0, 400, y0 - 3, (w0 + w1) / 2).box('frame', 142, 3, w1 - w0, 400, y1, (w0 + w1) / 2).box('foam', 142, y1 - y0, 3, 400, y0, w0 - 1.5).box('foam', 142, y1 - y0, 3, 400, y0, w1 + 1.5);
  for (const z of [w0 + 2, (w0 + w1) / 2, w1 - 2]) kit.box('frame', 5, y1 - y0, 5, X1 + 4, y0, z);
  // passage with a door that stands open, foam on its walls
  kit.box('foam', 140, P.h, 4, 400, F, d0 - 2).box('foam', 140, P.h, 4, 400, F, d1 + 2); for (const z of [d0 + 3, d1 - 3]) kit.box('frame', 10, P.h, 6, X1 + 2, F, z).box('frame', 10, P.h, 6, 466, F, z); kit.box('frame', 10, 6, d1 - d0, X1 + 2, F + P.h - 6, 250);
  kit.box('black', 96, 212, 7, X1 + 52, F + 1, d1 - 6).bar('metal', 1.3, [X1 + 88, F + 98, d1 - 13], [X1 + 88, F + 124, d1 - 13]);
  block(X0, X1, Z0 - 10, Z0 + 12, 400); block(X0, X1, Z1 - 12, Z1 + 10, 400); block(X1 - 8, P.x[1] + 8, Z0, d0 + 4, 400); block(X1 - 8, P.x[1] + 8, d1 - 12, Z1 + 10, 400);
  // light: strips along the ceiling
  for (const x of strips) kit.box('black', 8, 5, 420, x, F + H - 7, 40).box('strip', 4.4, 1, 412, x, F + H - 8, 40);

  // ---- monitor wall
  for (const n of ['wallL', 'wallR', 'pvw', 'pgm'] as const) { const s = SCREENS_AT[n]; kit.box('bezel', s.w + 4, s.h + 4, 5, s.p[0], s.p[1] - s.h / 2 - 2, s.p[2] - 3.4, { r: 0.8 }); }
  // Recess the clock housing behind the display. The plinth also clears the
  // bottom of PVW and PGM so the on-air frame is visible in its entirety.
  const [cx, cy, czClock] = SCREENS_AT.clock.p;
  kit.box('black', 72, 22, 5, cx, cy - 11, czClock - 2.85, { r: 1.5 })
    .box('desk', 420, 22, 22, 0, F, -286, { r: 1 });
  // Slotted timber absorbers and recessed luminous reveals flank the speaker pair.
  // All trim shares the room's existing material batches, including in software mode.
  for (const side of [-1, 1]) {
    kit.box('slatback', 51, H - 40, 1, side * 302, F + 20, Z0 + 4)
      .box('strip', 1.2, 168, .7, side * 273, F + 46, Z0 + 5.5);
    for (let i = 0; i < 7; i++) kit.box('slat', 4.6, H - 42, 4, side * (280 + 7.4 * i), F + 21, Z0 + 6);
    kit.box('slat', 7, P.h, 6, X1 - 4, F, 250 + side * 59)
      .box('strip', 1.2, P.h - 18, .8, X1 - 7.6, F + 9, 250 + side * 56);
  }
  kit.box('slat', 7, 7, 124, X1 - 4, F + P.h, 250);
  for (const s of [-1, 1]) { kit.box('black', 27, 46, 25, s * 226, 8, -270, { r: 1.5, turn: -s * 0.32 }).rod('metal', 2, 2, 74, s * 226, F, -270).rod('black', 17, 17, 2, s * 226, F, -270, 32); const c = new CylinderGeometry(9, 7, 2.4, 32).rotateX(Math.PI / 2); m4.makeRotationY(-s * 0.32).setPosition(s * 226 - s * Math.sin(0.32) * 12.8, 23, -270 + 12.4); kit.add('cone', c, m4).add('cone', new CylinderGeometry(3, 2, 2, 24).rotateX(Math.PI / 2), m4.clone().setPosition(s * 226 - s * Math.sin(0.32) * 12.8, 43, -270 + 12.4)); block(s * 226 - 20, s * 226 + 20, -290, -250, 135); }

  // ---- desks
  for (const [name, d] of Object.entries(DESKS)) {
    const w = d.x[1] - d.x[0], dd = d.z[1] - d.z[0], x = (d.x[0] + d.x[1]) / 2, z = (d.z[0] + d.z[1]) / 2; kit.box(name === 'shading' ? 'shadingTop' : 'top', w, 4, dd, x, DESK - 4, z, { r: 1.2 }).box('desk', w - 8, 38, 3, x, DESK - 44, d.z[0] + 6);
    for (const s of [-1, 1]) kit.box('desk', 5, DESK - 4 - F, dd - 8, x + s * (w / 2 - 6), F, z, { r: 0.6 }); if (w > 380) for (const s of [-62, 62]) kit.box('desk', 5, DESK - 4 - F, dd - 14, s, F, z, { r: 0.6 });
    // A recessed work light below the desk edge. Its spill is baked into the carpet.
    kit.box('black', w - 24, 2.6, 3.2, x, DESK - 7, d.z[1] - 6)
      .box('strip', w - 29, .45, .55, x, DESK - 6, d.z[1] - 4.25);
    // Thin satin edge from the original dark Blender desk; geometry and hit boxes unchanged.
    if(name==='shading')kit.box('metal', w-4, .45, .55, x, DESK-1.6, d.z[1]-.5, {r:.15});
    kit.shade(w, dd, x, F, z, 0, 0.7); block(d.x[0], d.x[1], d.z[0], d.z[1], 78);
  }
  // picture monitor of the shading place on its foot
  { const s = SCREENS_AT.shading; kit.box('bezel', s.w + 3.4, s.h + 3.4, 3.6, s.p[0], s.p[1] - s.h / 2 - 1.7, s.p[2] - 2.6, { r: 0.7, tilt: -s.pitch }).bar('metal', 1.6, [0, DESK, 56], [0, 12, 58.6]).box('black', 26, 1.6, 16, 0, DESK, 60, { r: 0.7 }); }
  // talkback panels, running orders, cups, lamps with a bent neck
  const panel = (x: number, z: number, turn: number) => { kit.box('black', 24, 7, 13, x, DESK, z, { r: 0.8, turn }); for (let i = 0; i < 8; i++) kit.box(i === 2 ? 'strip' : 'metal', 1.9, 0.6, 1.9, x - 8 + i * 2.3, DESK + 7, z + 2); kit.bar('black', 0.5, [x - 9, DESK + 7, z - 4], [x - 9, DESK + 26, z + 2]).add('black', new CylinderGeometry(1.2, 1.2, 4, 12), m4.makeTranslation(x - 9, DESK + 27, z + 2.5)); };
  panel(-166, -126, 0.15); panel(178, -126, -0.15); panel(-28, 72, 0);
  for (const [x, z, a] of [[-132, -104, 0.1], [-108, -108, -0.12], [112, -104, 0.06], [30, 122, -0.2]]) for (let k = 0; k < 3; k++) kit.box('paper', 21, 0.12, 29.7, x + k * 0.5, DESK + k * 0.12, z, { turn: a + k * 0.03 });
  for (const [x, z, glaze] of [[-192, -112, 'mug'], [134, -132, 'mug2'], [128, 76, 'mug']] as const) {
    const s = Math.sign(x);
    kit.rod(glaze, 3.7, 4.2, 9.4, x, DESK, z, 24).rod('black', 3.8, 3.8, .08, x, DESK + 9.4, z, 24)
      .bar(glaze, .58, [x + 3.8 * s, DESK + 7.8, z], [x + 6.4 * s, DESK + 7.1, z])
      .bar(glaze, .58, [x + 6.4 * s, DESK + 7.1, z], [x + 6.4 * s, DESK + 3.5, z])
      .bar(glaze, .58, [x + 6.4 * s, DESK + 3.5, z], [x + 3.7 * s, DESK + 2.4, z]);
  }
  for (const [x, z] of lamps) kit.rod('black', 4.2, 4, 2, x, DESK, z).bar('black', 0.6, [x, DESK, z], [x, DESK + 34, z]).bar('black', 0.6, [x, DESK + 34, z], [x - Math.sign(x) * 13, DESK + 40, z + 11]).box('black', 7, 2, 4, x - Math.sign(x) * 15, DESK + 38.2, z + 12.5, { r: 0.8 }).box('lamp', 5.6, 0.3, 3, x - Math.sign(x) * 15, DESK + 38, z + 12.5);
  // small audio console in front of the sound engineer
  kit.box('black', 78, 6, 34, 140, DESK, -112, { r: 1.2, tilt: 0.09 }); for (let i = 0; i < 16; i++) { kit.box('metal', 1.6, 1.4, 3, 106 + i * 4.5, DESK + 6.4, -101 - 6 * Math.abs(Math.sin(i * 1.9)), { r: 0.4 }); for (let k = 0; k < 3; k++) kit.rod(k ? 'metal' : 'mug2', 0.8, 0.7, 1.5, 106 + i * 4.5, DESK + 7, -113 - k * 4.4, 10); }

  // ---- racks along the left wall
  const fronts = [11, 23, 37].map(rackFront); fronts.forEach((map, i) => {
    const z = -120 + i * 66; kit.box('black', 78, 206, 62, X0 + 40, F, z, { r: 1 }); const m = new MeshStandardMaterial({ map, roughness: 0.45, metalness: 0.35, envMap: env, envMapIntensity: 0.5 }), p = new Mesh(new PlaneGeometry(56, 190), m); p.position.set(X0 + 79.4, F + 105, z); p.rotation.y = Math.PI / 2; root.add(p); bin.push(map, m, p.geometry);
  });
  kit.shade(90, 210, X0 + 40, F, -54, 0, 0.7); block(X0, X0 + 84, -156, 46, 206);
  // chairs, also those that wait for the player; a plant and a sofa at the back
  const chair = (x: number, z: number, yaw: number, kit: Kit) => {
    const put = (mat: string, w: number, h: number, d: number, dx: number, y: number, dz: number, r = 0, tilt = 0) => kit.box(mat, w, h, d, x + Math.cos(yaw) * dx + Math.sin(yaw) * dz, y, z - Math.sin(yaw) * dx + Math.cos(yaw) * dz, { r, turn: yaw, tilt });
    put('seat', 48, 8, 46, 0, F + 43, 0, 3.6); put('seat', 44, 52, 7, 0, F + 58, 25, 3.2, 0.12); for (const s of [-1, 1]) { put('black', 5, 3, 26, s * 28, F + 66, 2, 1.4); put('metal', 2.4, 20, 3, s * 27, F + 47, 5); }
    kit.rod('metal', 2.6, 2.6, 34, x, F + 9, z); for (let k = 0; k < 5; k++) { const a = yaw + (k * 2 * Math.PI) / 5; kit.bar('black', 1.7, [x, F + 9, z], [x + Math.sin(a) * 30, F + 5.4, z + Math.cos(a) * 30]).rod('black', 2.6, 2.6, 5, x + Math.sin(a) * 30, F, z + Math.cos(a) * 30, 12); } kit.shade(52, 52, x, F, z);
  };
  chair(CREW_AT.director.p[0], CREW_AT.director.p[2] + 2, 0, kit); chair(CREW_AT.sound.p[0], CREW_AT.sound.p[2] + 2, 0, kit); block(-168, -112, -62, -6, 100); block(112, 168, -62, -6, 100);
  kit.box('seat', 190, 26, 78, -170, F + 16, Z1 - 58, { r: 8 }).box('seat', 190, 46, 20, -170, F + 34, Z1 - 26, { r: 8 }); for (const s of [-1, 1]) kit.box('seat', 18, 36, 78, -170 + s * 96, F + 18, Z1 - 58, { r: 7 }); kit.shade(220, 88, -170, F, Z1 - 56, 0, 0.7); block(-276, -64, Z1 - 100, Z1, 80);
  kit.rod('pot', 17, 22, 36, 268, F, 296, 28).shade(50, 50, 268, F, 296); { const r = dice(3); for (let i = 0; i < 60; i++) { const a = 6.28 * r(), h = 40 + 110 * r(), o = 10 + 26 * r(); m4.makeScale(9 + 6 * r(), 1.2, 3.6 + r()).premultiply(new Matrix4().makeRotationZ(0.8 * (r() - 0.25))).premultiply(new Matrix4().makeRotationY(a)).setPosition(268 + Math.cos(a) * o, F + h, 296 - Math.sin(a) * o); kit.add('green', new CylinderGeometry(1, 1, 1, 8), m4); } } block(240, 296, 270, 330, 60);
  kit.build();
  bin.push(bounceLight(root));
  // two chairs wait for the player and roll to the place where they work
  const rest = { front: [0, -34], back: [0, 186] } as const, seats = Object.fromEntries((['front', 'back'] as const).map((n) => { const c = new Kit(env, 0.4); c.mat('seat', 0x2c343b, 'fabric', 0.95); c.mat('metal', 0x7d8289, 'plain', 0.35, 0.8); c.mat('black', 0x111214, 'plain', 0.6); chair(0, 0, 0, c); c.build(); c.root.position.set(rest[n][0], 0, rest[n][1]); root.add(c.root); bin.push(c); return [n, c.root]; })) as Record<'front' | 'back', Group>; let sits: StationId | null = null;

  // glass of the window: a breath of reflection
  const glass = new MeshStandardMaterial({ color: 0x9fb4c0, transparent: true, opacity: 0.07, roughness: 0.04, metalness: 0.1, envMap: env, envMapIntensity: 1.1, depthWrite: false }), pane = new Mesh(new PlaneGeometry(w1 - w0, y1 - y0), glass); pane.rotation.y = -Math.PI / 2; pane.position.set(X1 + 5, (y0 + y1) / 2, (w0 + w1) / 2); root.add(pane); bin.push(glass, pane.geometry);
  // lamps of the machines
  const led = new PlaneGeometry(0.9, 0.9), ledMat = new MeshBasicMaterial({ color: 0xffffff }), N = 130, leds = new InstancedMesh(led, ledMat, N), rl = dice(91), rate: number[] = [], base: Color[] = [], tint = new Color();
  for (let i = 0; i < N; i++) { m4.makeRotationY(Math.PI / 2).setPosition(X0 + 79.9, F + 18 + ((rl() * 176) | 0), -120 + ((i % 3) * 66) - 24 + 48 * rl()); leds.setMatrixAt(i, m4); base.push(new Color([0x35ff6a, 0x35ff6a, 0x3fa0ff, 0xffa030][(rl() * 4) | 0])); rate.push(rl() < 0.45 ? 1.5 + rl() * 9 : 0); leds.setColorAt(i, base[i]); } leds.frustumCulled = false; root.add(leds); bin.push(led, ledMat);

  // screens
  const screens = {} as Record<FlatScreen, Mesh>; for (const n of ['wallL', 'wallR', 'pvw', 'pgm', 'shading', 'clock'] as const) { const s = SCREENS_AT[n], x = new Mesh(new PlaneGeometry(s.w, s.h), new MeshBasicMaterial({ color: 0x050607 })); x.position.set(...(s.p as unknown as [number, number, number])); x.rotation.set(-s.pitch, s.yaw, 0, 'YXZ'); x.name = n; root.add(x); screens[n] = x; bin.push(x.geometry); }
  // clock and sign; the same sign over the door
  const cc = document.createElement('canvas'), c = cc.getContext('2d')!; cc.width = 960; cc.height = 224; const ct = new CanvasTexture(cc); ct.colorSpace = SRGBColorSpace; const cm = new MeshBasicMaterial({ map: ct, toneMapped: false }); screens.clock.material = cm; bin.push(ct, cm);
  const dc = document.createElement('canvas'), dx = dc.getContext('2d')!; dc.width = 512; dc.height = 160; const dt3 = new CanvasTexture(dc); dt3.colorSpace = SRGBColorSpace; const dm = new MeshBasicMaterial({ map: dt3, toneMapped: false }), door = new Mesh(new PlaneGeometry(48, 15), dm); door.position.set(X1 - 1, F + P.h + 16, 250); door.rotation.y = -Math.PI / 2; root.add(door); bin.push(dt3, dm, door.geometry);
  let shown = '';
  function signs(on: boolean, east: boolean) {
    const now = new Date(), time = now.toTimeString().slice(0, 8), key = `${time}${on}:${east}`; if (key === shown) return; const flip = !shown.endsWith(':' + east); shown = key;
    c.fillStyle = '#060708'; c.fillRect(0, 0, 960, 224); c.textBaseline = 'middle'; c.textAlign = 'left'; c.font = "600 132px 'JetBrains Mono', ui-monospace, monospace"; c.fillStyle = '#ff5a3c'; c.fillText(time, 24, 118); c.fillStyle = on ? '#e2281a' : '#1c1f23'; c.beginPath(); c.roundRect(690, 38, 246, 148, 18); c.fill(); c.fillStyle = on ? '#fff' : '#6d747c'; c.textAlign = 'center'; c.font = "800 56px 'Public Sans', system-ui, sans-serif"; c.fillText(on ? sign.air : sign.off, 813, 116, 226); ct.needsUpdate = true;
    if (flip) { dx.fillStyle = east ? '#e2281a' : '#17191c'; dx.fillRect(0, 0, 512, 160); dx.fillStyle = east ? '#fff' : '#5c636b'; dx.textAlign = 'center'; dx.textBaseline = 'middle'; dx.font = "800 92px 'Public Sans', system-ui, sans-serif"; dx.fillText(east ? sign.air : sign.off, 256, 86, 470); dt3.needsUpdate = true; }
  }
  // light: warm pools on the desks, the cool light of the monitors, red at the door while on air
  const spot = (from: V3, to: V3, e: number, col: number, angle: number, shadow = false) => { const l = new SpotLight(col, 0, 620, angle, 0.85, 1.6); l.intensity = e * 1e4; l.position.set(...(from as [number, number, number])); l.target.position.set(...(to as [number, number, number])); if (shadow) { l.castShadow = true; l.shadow.mapSize.set(1024, 1024); l.shadow.camera.near = 20; l.shadow.camera.far = 420; l.shadow.bias = -0.0008; l.shadow.normalBias = 1; l.shadow.autoUpdate = true; } root.add(l, l.target); return l; };
  spot([0, 186, 30], [0, DESK, -110], 0.46, 0xffdfba, 0.85); spot([-55, 188, 210], [0, DESK, 90], 0.56, 0xcbe1f4, 0.8, true); const decor = [spot([100, 86, 190], [42, DESK, 105], .19, 0xffca98, .83), spot([-120, 186, 190], [-240, F, 60], 0.35, 0xffe6cc, 0.9), spot([200, 188, 160], [290, F, 250], 0.4, 0xffe0c0, 0.8)];
  const glow = new PointLight(0x9cc4ff, 4800, 440, 1.5); glow.position.set(-78, 70, -248); root.add(glow); const red = new PointLight(0xff2a18, 0, 240, 1.8); red.position.set(X1 - 26, F + P.h + 8, 250); root.add(red); for (const l of [...decor, glow, red]) l.userData.decor = true;

  const fixtures = env ? practicals(root) : null;
  if (fixtures) bin.push(fixtures);
  // crew
  const crew = { director: people.spawn('director'), sound: people.spawn('sound') }; for (const w of ['director', 'sound'] as const) { const { p, yaw } = CREW_AT[w]; crew[w].root.position.set(p[0], p[1], p[2]); crew[w].root.rotation.y = yaw; crew[w].pose('sit'); root.add(crew[w].root); }
  let t = 0, blink = 0;
  return {
    root, blocks, touch: [], screens, crew, seat(at) { sits = at; },
    update(dt, s: Readonly<GameState>) {
      const k = 1 - Math.exp(-dt * 7); for (const n of ['front', 'back'] as const) { const on = sits && sits !== 'wall' && (sits === 'mixer') === (n === 'front') ? STATIONS[sits].body : null, g = seats[n]; g.position.x += ((on ? on.p[0] : rest[n][0]) - g.position.x) * k; g.position.z += ((on ? on.p[2] + 2 : rest[n][1]) - g.position.z) * k; g.rotation.y += ((on?.yaw ?? 0.35) - g.rotation.y) * k; }
      t += dt; fixtures?.update(t); const east = studioOnAir?.() ?? s.studio.air; signs(s.studio.air, east); red.intensity = east ? 2600 : 0;
      if (t - blink > 0.09) { blink = t; for (let i = 0; i < N; i++) if (rate[i]) leds.setColorAt(i, tint.copy(base[i]).multiplyScalar(Math.sin(t * rate[i] * 3 + i * 7) > 0.1 ? 1 : 0.08)); leds.instanceColor!.needsUpdate = true; }
      // the director watches the wall, now and then the preview
      const d = Math.sin(t * 0.31) + Math.sin(t * 0.83); crew.director.lookAt(d > 0.7 ? [-98, 62, -292] : d > -0.4 ? [52, -24, -288] : [98, 62, -292]); crew.sound.lookAt(d > 0.2 ? [140, 0, -112] : [52, -24, -288]); crew.director.update(dt); crew.sound.update(dt);
    },
    dispose() { kit.dispose(); for (const x of bin) x.dispose(); leds.dispose(); crew.director.dispose(); crew.sound.dispose(); root.removeFromParent(); },
  };
}
