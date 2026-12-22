// Shading simulator: the control room as a walkable 3D scene. Geometry and light come from the
// Blender room of the tutorial films (scripts/simulator3d): the light is baked into textures, so any
// device that has WebGL 2 shows it without calculating lights. The monitors are canvases that
// screens.ts draws; knobs and iris lever of panel 2 can be turned. This file knows no exercises.
//
// Units: centimetres, y up, the seat looks towards −z.

import {
  BufferAttribute, BufferGeometry, CanvasTexture, Color, CylinderGeometry, Group, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial,
  PerspectiveCamera, PlaneGeometry, RingGeometry, Raycaster, SRGBColorSpace, Scene, Texture, Vector2, Vector3, WebGLRenderer, type Object3D,
} from 'three';
import { RANGE, clampControl, type ControlId, type Controls } from './camera';
import { SCREENS, type ScreenId } from './screens';
import { addAvatar, type Avatar } from './avatar';
import { BLOCKS, SEE_FIGURE, STAND, bodyAt, move, shot, step, type Body, type EyeMode } from './player';
import roomBin from './assets/room.bin?url';
import texRoom from './assets/room-room.webp?url';
import texRack from './assets/room-rack.webp?url';
import texDesk from './assets/room-desk.webp?url';
import texRcp from './assets/room-rcp.webp?url';
import texParts from './assets/room-parts.webp?url';

export const PLACES = ['seat', 'monitor', 'scopes', 'panel', 'mixer', 'router', 'laptop', 'room'] as const;
export type Place = (typeof PLACES)[number];
type V3 = [number, number, number];
/** eye, point looked at, field of view that must fit (width and height in degrees) */
const PLACE: Record<Place, { eye: V3; at: V3; w: number; h: number }> = {
  seat: { eye: [-12, 40, 54], at: [-12, 17.5, -4], w: 50, h: 62 },
  monitor: { eye: [-11, 35, 37], at: [-11, 34, -17], w: 48, h: 29 },
  scopes: { eye: [-12, 21, 26], at: [-12, 11, -17], w: 50, h: 25 },
  panel: { eye: [-12.6, 35, 33], at: [-12.6, 1.6, 7.6], w: 24, h: 45 },
  mixer: { eye: [-62.5, 34, 34], at: [-62.5, 3, 6], w: 38, h: 32 },
  router: { eye: [29, 34, 22], at: [29, 33, -17], w: 36, h: 14 },
  laptop: { eye: [39, 27, 38], at: [39, 11, -4], w: 48, h: 34 },
  room: { eye: [-22, 44, 172], at: [-8, 12, -10], w: 60, h: 46 },
};
/** Where the head may go: in front of the desk, not through it. */
const LIMIT = { x: [-96, 82], y: [13, 66], z: [8, 232] } as const;

/** Parts of the panel that turn, by control; the lever does iris (up and down) and black (left and right). */
const KNOB_MESH: Partial<Record<ControlId, string>> = {
  masterGamma: 'knob_gamma', knee: 'knob_knee', saturation: 'knob_sat', hue: 'knob_hue', whiteR: 'knob_whiteR', whiteB: 'knob_whiteB', blackR: 'knob_blackR', blackB: 'knob_blackB',
};
const LEVER_TRAVEL = [2.9, -3.1] as const; // z offset of the lever: closed … open

export interface WorldEvents {
  /** a screen that is operated was pressed, in fractions from its top left corner */
  press(screen: 'mixer' | 'router' | 'laptop', x: number, y: number): void;
  /** a control was turned by hand */
  turn(c: ControlId, v: number): void;
  /** pointer rests on a control (null = none); x, y in CSS pixels inside the canvas */
  point(hit: { ids: ControlId[]; usable: boolean; x: number; y: number } | null): void;
  /** the dividing line in the monitor was moved, 0 … 1 */
  wipe(v: number): void;
  place(p: Place): void;
}

/** What is under the crosshair: controls of the part, those the exercise uses, or a screen and the place on it. */
export interface Aim { ids: ControlId[]; use: ControlId[]; screen?: ScreenId; u: number; v: number }

interface MeshInfo { name: string; tex: string | null; n: number; lo: V3; span: V3; pos: number; idx: number; ni: number; uv?: number; col?: number; at?: V3 }

/** Bytes behind a URL; data: URLs are decoded here, a page under a strict policy may not fetch them. */
async function bytes(url: string): Promise<Uint8Array<ArrayBuffer>> {
  if (!url.startsWith('data:')) { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} ${url}`); return new Uint8Array(await r.arrayBuffer()); }
  return Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0));
}
async function gunzip(b: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer> {
  if (b[0] !== 0x1f || b[1] !== 0x8b) return b.buffer; // a server may already have unpacked it
  return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

function geometry(buf: ArrayBuffer, base: number, m: MeshInfo): BufferGeometry {
  const g = new BufferGeometry(), q = new Uint16Array(buf, base + m.pos, m.n * 3), p = new Float32Array(m.n * 3);
  for (let i = 0; i < p.length; i++) p[i] = m.lo[i % 3] + (q[i] / 65535) * m.span[i % 3];
  g.setAttribute('position', new BufferAttribute(p, 3));
  if (m.uv !== undefined) g.setAttribute('uv', new BufferAttribute(new Uint16Array(buf, base + m.uv, m.n * 2), 2, true));
  if (m.col !== undefined) {
    const c = new Uint8Array(buf, base + m.col, m.n * 3), f = new Float32Array(m.n * 3), t = new Color();
    for (let i = 0; i < m.n; i++) t.setRGB(c[i * 3] / 255, c[i * 3 + 1] / 255, c[i * 3 + 2] / 255, SRGBColorSpace).toArray(f, i * 3);
    g.setAttribute('color', new BufferAttribute(f, 3));
  }
  g.setIndex(new BufferAttribute(new Uint32Array(buf, base + m.idx, m.ni), 1));
  return g;
}

export class World {
  readonly screens = new Map<ScreenId, HTMLCanvasElement>();
  place: Place = 'seat';
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(50, 1, 1, 900);
  private textures = new Map<ScreenId, CanvasTexture>();
  private knobs = new Map<string, Group>();
  private rings = new Map<string, Mesh<RingGeometry, MeshBasicMaterial>>();
  private tallies = new Map<string, MeshBasicMaterial>();
  private hits: Object3D[] = [];
  private usable: readonly ControlId[] = [];
  private values: Partial<Controls> = {};
  private cur = { p: new Vector3(), yaw: 0, pitch: 0, w: 50, h: 50 };
  private goal = { p: new Vector3(), yaw: 0, pitch: 0, w: 50, h: 50 };
  /** Where the player stands. In 'walk' the camera comes from the body, otherwise from the place. */
  private body: Body = bodyAt(STAND.seat.x, STAND.seat.z);
  private mode: 'place' | 'walk' = 'place';
  private eyeMode: EyeMode = 'first';
  /** Over the shoulder: how much lower the camera looks than the head (player.ts, shot), now and wanted. */
  private pitchOff = 0; private pitchTo = 0;
  private avatar: Avatar | null = null;
  /** Distance walked, for the legs; and whether a step was taken in this frame. */
  private way = 0; private stepping = false;
  private size = { w: 1, h: 1, left: 0, bottom: 0, top: 0 };
  private frame = 0; private last = 0; private dirty = true;
  private wiping = false;
  private canWipe = false;
  private alive = true;
  /** Set while the room is covered: no frames are drawn then. */
  private held = false;

  /** Throws when there is no WebGL 2. */
  constructor(readonly canvas: HTMLCanvasElement, private on: WorldEvents) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.scene.background = new Color(0x050608);
    this.jump('seat');
    this.listen();
    canvas.addEventListener('webglcontextrestored', () => this.wake());
  }

  async load(): Promise<void> {
    const image = (url: string) => new Promise<Texture>((ok, no) => {
      const i = new Image();
      i.onload = () => {
        const t = new Texture(i);
        t.colorSpace = SRGBColorSpace; t.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy()); t.minFilter = LinearMipmapLinearFilter; t.needsUpdate = true;
        ok(t);
      };
      i.onerror = () => no(new Error(`picture ${url.slice(0, 60)}`));
      i.src = url;
    });
    const names = { room: texRoom, rack: texRack, desk: texDesk, rcp: texRcp, parts: texParts };
    const [raw, ...maps] = await Promise.all([bytes(roomBin).then(gunzip), ...Object.values(names).map(image)]);
    const baked = Object.fromEntries(Object.keys(names).map((n, i) => [n, new MeshBasicMaterial({ map: maps[i], toneMapped: false })]));
    const len = new DataView(raw).getUint32(0, true), base = 4 + len;
    const { meshes } = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, len))) as { meshes: MeshInfo[] };
    for (const m of meshes) {
      const geo = geometry(raw, base, m);
      if (m.tex === 'live') this.addScreen(m.name.slice(7) as ScreenId, geo);
      else if (m.name.startsWith('tally_')) {
        const mat = new MeshBasicMaterial({ color: 0x202224, toneMapped: false });
        this.tallies.set(m.name.slice(6), mat); this.scene.add(new Mesh(geo, mat));
      } else if (m.at) this.addPart(m, geo, baked[m.tex!]);
      else this.scene.add(new Mesh(geo, m.tex ? baked[m.tex] : new MeshBasicMaterial({ vertexColors: true, toneMapped: false })));
    }
    // the sign above the door behind the seat
    const sign = new PlaneGeometry(33, 11);
    sign.rotateY(Math.PI); sign.translate(-45, 85, 294.5);
    this.addScreen('sign', sign);
    // the two panels beside the paint controls: the mixer lies on the desk, the router sits in the rack
    const mixer = new PlaneGeometry(33, 25.4);
    mixer.rotateX(-Math.PI / 2); mixer.translate(-62.5, 3.35, 6);
    this.addScreen('mixer', mixer);
    const router = new PlaneGeometry(30, 8);
    router.translate(29, 33, -16.8);
    this.addScreen('router', router);
    this.avatar = addAvatar(this.scene);
    this.scene.updateMatrixWorld();
    this.wake();
  }

  private addScreen(id: ScreenId, geo: BufferGeometry) {
    const c = document.createElement('canvas');
    [c.width, c.height] = SCREENS[id];
    const t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace; t.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy()); t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter;
    const mesh = new Mesh(geo, new MeshBasicMaterial({ map: t, toneMapped: false }));
    mesh.userData.screen = id;
    this.screens.set(id, c); this.textures.set(id, t); this.scene.add(mesh); this.hits.push(mesh);
  }

  private addPart(m: MeshInfo, geo: BufferGeometry, mat: MeshBasicMaterial) {
    const g = new Group(), lever = m.name === 'lever', small = /gamma|knee|sat|hue/.test(m.name);
    g.position.set(...m.at!);
    g.add(new Mesh(geo, mat));
    // generous area for the pointer, and a light ring that shows what this exercise needs
    const hit = new Mesh(new CylinderGeometry(lever ? 2.1 : small ? 0.85 : 1.1, lever ? 1.7 : small ? 0.85 : 1.1, lever ? 7.6 : 1.6, 16), new MeshBasicMaterial({ visible: false }));
    hit.position.y = lever ? 3.4 : 0.8; hit.userData.part = m.name;
    if (lever) { hit.position.z = 0.3; hit.rotation.x = 0.16; }
    g.add(hit); this.hits.push(hit);
    const r = lever ? 1.75 : small ? 0.68 : 1.0;
    const ring = new Mesh(new RingGeometry(r, r + (lever ? 0.16 : 0.12), 48), new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, toneMapped: false, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = lever ? 6.62 : small ? 0.06 : 0.27; ring.visible = false;
    if (lever) { ring.rotation.x += 0.16; ring.position.z = 0.55; }
    this.rings.set(m.name, ring); g.add(ring);
    this.knobs.set(m.name, g); this.scene.add(g);
  }

  // ---------------------------------------------------------------- state from the page

  /** Controls this exercise offers. */
  setUsable(ids: readonly ControlId[]) {
    this.usable = ids;
    for (const [n, r] of this.rings) r.visible = this.idsOf(n).some((c) => ids.includes(c));
    this.wake();
  }
  setValues(v: Controls) {
    this.values = v;
    for (const [c, n] of Object.entries(KNOB_MESH) as [ControlId, string][]) {
      const g = this.knobs.get(n), r = RANGE[c];
      if (g) g.rotation.y = -(c === 'knee' ? (v[c] / r.max) * 270 - 135 : ((v[c] - r.centre) / (r.max - r.min)) * 270) * (Math.PI / 180);
    }
    const lever = this.knobs.get('lever');
    if (lever) {
      const f = v.iris / RANGE.iris.max;
      lever.position.z = 14.9 + LEVER_TRAVEL[0] + (LEVER_TRAVEL[1] - LEVER_TRAVEL[0]) * f;
    }
    this.wake();
  }
  setTally(name: string, state: 'air' | 'preview' | 'off') {
    this.tallies.get(name)?.color.set({ air: 0xff3528, preview: 0x4fe07f, off: 0x202224 }[state]);
    this.wake();
  }
  setWipe(on: boolean) { this.canWipe = on; }
  /** The canvas of a monitor was redrawn. */
  touch(id: ScreenId) { const t = this.textures.get(id); if (t) t.needsUpdate = true; this.wake(); }

  /** Size in CSS pixels; `left`, `bottom` and `top` are covered by the page, the view is centred beside them. */
  resize(w: number, h: number, left = 0, bottom = 0, top = 0) {
    if (!w || !h) return;
    this.size = { w, h, left: Math.min(left, w * 0.5), bottom: Math.min(bottom, h * 0.4), top: Math.min(top, h * 0.3) };
    this.renderer.setPixelRatio(this.ratio());
    this.renderer.setSize(w, h, false);
    this.wake();
  }

  private sharp = 1; private slow = 0;
  private ratio() { return Math.min(2, window.devicePixelRatio || 1) * this.sharp; }

  // ---------------------------------------------------------------- moving around

  go(p: Place) {
    this.place = p;
    const { eye, at, w, h } = PLACE[p], d = new Vector3(...at).sub(new Vector3(...eye));
    const stand = STAND[p];
    if (stand) { this.body.x = stand.x; this.body.z = stand.z; this.body.yaw = stand.yaw; this.body.seated = p === 'seat'; this.body.crouch = 0; }
    this.goal.p.set(...eye); this.goal.yaw = Math.atan2(-d.x, -d.z); this.goal.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z)); this.goal.w = w; this.goal.h = h;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) this.settle();
    this.on.place(p); this.wake();
  }

  // ---------------------------------------------------------------- the player

  /** Stand up and take the camera to the body (the walking mode of pilot.ts). */
  enterWalk() {
    if (this.mode === 'walk') return;
    this.mode = 'walk';
    this.body.seated = false;
    // keep looking where the place looked
    this.body.yaw = this.goal.yaw;
    // standing up raises the head, but the work is on the desk: the look stays on the monitors
    // instead of levelling out at the empty wall above them
    for (const v of [this.cur, this.goal]) v.pitch = Math.max(-0.5, Math.min(-0.22, v.pitch));
    this.view3rd();
    this.wake();
  }
  /** Back to the seat view of the current place. */
  leaveWalk() {
    if (this.mode !== 'walk') return;
    this.mode = 'place';
    this.pitchTo = 0;
    this.avatar?.visible(false);
    this.go(this.place);
  }
  get walking(): boolean { return this.mode === 'walk'; }
  get eye(): EyeMode { return this.eyeMode; }
  setEye(m: EyeMode) { this.eyeMode = m; if (this.mode === 'walk') this.view3rd(); this.wake(); }
  /** Over the shoulder needs a wider lens: the room is small and the figure fills it otherwise. */
  private view3rd() {
    const wide = this.eyeMode === 'third';
    this.goal.w = wide ? 68 : 58; this.goal.h = wide ? 54 : 46;
  }
  /** Crouch down (behind the desk, under the rack) and up again. */
  setCrouch(on: boolean) {
    const want = on ? 1 : 0;
    if (this.body.crouch === want) return;
    this.body.crouch = want; this.wake();
  }
  private jump(p: Place) { this.go(p); this.settle(); }
  private settle() { const { cur: c, goal: g } = this; c.p.copy(g.p); c.yaw = g.yaw; c.pitch = g.pitch; c.w = g.w; c.h = g.h; this.pitchOff = this.pitchTo; }

  look(dx: number, dy: number) {
    const k = (this.cur.h * Math.PI) / 180 / this.size.h;
    this.goal.yaw += dx * k; this.goal.pitch = Math.max(-1.35, Math.min(1.1, this.goal.pitch + dy * k));
    this.wake();
  }
  /** Turn the head at once, in radians (mouse look, gamepad). */
  face(yaw: number, pitch: number) {
    for (const v of [this.cur, this.goal]) { v.yaw += yaw; v.pitch = Math.max(-1.35, Math.min(1.1, v.pitch + pitch)); }
    this.wake();
  }
  /** Middle of the part of the canvas that the page does not cover, in CSS pixels. */
  get centre() { const { w, h, left, bottom, top } = this.size; return { x: left + (w - left) / 2, y: top + (h - top - bottom) / 2 }; }
  /** What the crosshair is on. A usable control close by counts as hit: knobs are small from the seat. */
  aim(reach = 34): Aim | null {
    const { x, y } = this.centre, near = this.usable.map((c) => ({ c, at: this.locate(c) })).map(({ c, at }) => ({ c, d: at ? Math.hypot(at.x - x, at.y - y) : Infinity })).sort((a, b) => a.d - b.d)[0];
    const hit = this.pickAt(x, y);
    if (hit.use.length) return { ids: hit.ids, use: hit.use, u: 0, v: 0 };
    if (near && near.d < reach) return { ids: [near.c], use: [near.c], u: 0, v: 0 };
    return hit.ids.length || hit.screen ? { ids: hit.ids, use: [], screen: hit.screen, u: hit.u, v: hit.v } : null;
  }
  /** Steps in centimetres: forward along the view direction on the floor, right, up. */
  walk(forward: number, right: number, up = 0) {
    if (this.mode === 'walk') {
      const b = this.body;
      b.seated = false;
      const { dx, dz } = move(this.goal.yaw, forward, right);
      const to = step(b, dx, dz, BLOCKS);
      const went = Math.hypot(to.x - b.x, to.z - b.z);
      b.x = to.x; b.z = to.z; this.way += went; this.stepping = went > 0.05;
      // the body turns towards where the head looks as soon as it moves
      if (this.stepping) b.yaw = this.goal.yaw;
      this.wake();
      return;
    }
    const { p, yaw } = this.goal, s = Math.sin(yaw), c = Math.cos(yaw);
    p.x += -s * forward + c * right; p.z += -c * forward - s * right; p.y += up;
    this.limit(); this.wake();
  }
  /** Closer to what the view is on (positive) or back. */
  dolly(cm: number) {
    const { p, yaw, pitch } = this.goal, c = Math.cos(pitch);
    p.x -= Math.sin(yaw) * c * cm; p.z -= Math.cos(yaw) * c * cm; p.y += Math.sin(pitch) * cm;
    this.limit(); this.wake();
  }
  private limit() {
    const { p } = this.goal;
    p.x = Math.max(LIMIT.x[0], Math.min(LIMIT.x[1], p.x)); p.y = Math.max(LIMIT.y[0], Math.min(LIMIT.y[1], p.y)); p.z = Math.max(LIMIT.z[0], Math.min(LIMIT.z[1], p.z));
  }

  // ---------------------------------------------------------------- pointer

  private idsOf(part: string): ControlId[] {
    if (part === 'lever') return ['iris', 'masterBlack'];
    return (Object.entries(KNOB_MESH) as [ControlId, string][]).filter(([, n]) => n === part).map(([c]) => c);
  }
  private ray = new Raycaster();
  private pick(e: { clientX: number; clientY: number }) {
    const r = this.canvas.getBoundingClientRect();
    return this.pickAt(e.clientX - r.left, e.clientY - r.top);
  }
  private pickAt(x: number, y: number) {
    this.ray.setFromCamera(new Vector2((x / this.size.w) * 2 - 1, 1 - (y / this.size.h) * 2), this.camera);
    const h = this.ray.intersectObjects(this.hits, false)[0];
    const part = h?.object.userData.part as string | undefined, ids = part ? this.idsOf(part) : [];
    // u and v count from the top left corner of the screen, like its canvas
    return { x, y, ids, use: ids.filter((c) => this.usable.includes(c)), screen: h?.object.userData.screen as ScreenId | undefined, u: h?.uv?.x ?? 0, v: 1 - (h?.uv?.y ?? 1) };
  }

  private listen() {
    const c = this.canvas, fingers = new Map<number, { x: number; y: number }>();
    let grab: { id: ControlId | null; use: ControlId[]; x: number; y: number; v: number } | null = null, moved = 0, down: ReturnType<World['pick']> | null = null, pinch = 0;
    const point = (h: ReturnType<World['pick']> | null, ids = h?.ids ?? []) => this.on.point(h && ids.length ? { ids, usable: h.use.length > 0, x: h.x, y: h.y } : null);
    c.addEventListener('pointerdown', (e) => {
      if (e.button || document.pointerLockElement === c) return;
      c.setPointerCapture(e.pointerId); c.focus({ preventScroll: true }); e.preventDefault();
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size === 2) { grab = null; this.wiping = false; const [a, b] = [...fingers.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); return; }
      moved = 0; down = this.pick(e);
      if (down.use.length) {
        const id = down.use.length === 1 ? down.use[0] : null;
        grab = { id, use: down.use, x: e.clientX, y: e.clientY, v: id ? this.values[id] ?? 0 : 0 };
        point(down, id ? [id] : down.use);
      } else if (down.screen === 'monitor' && this.canWipe) { this.wiping = true; this.on.wipe(down.u); }
    });
    c.addEventListener('pointermove', (e) => {
      const f = fingers.get(e.pointerId);
      if (!f) { if (e.pointerType === 'mouse') { const h = this.pick(e); c.style.cursor = h.use.length ? 'ns-resize' : h.screen ? 'pointer' : 'grab'; point(h, h.use.length ? h.use : h.ids); } return; }
      const dx = e.clientX - f.x, dy = e.clientY - f.y;
      f.x = e.clientX; f.y = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
      if (fingers.size === 2) {
        const [a, b] = [...fingers.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
        this.dolly((d - pinch) * 0.12); pinch = d; return;
      }
      if (this.wiping) { const h = this.pick(e); if (h.screen === 'monitor') this.on.wipe(h.u); return; }
      if (grab) {
        const gx = e.clientX - grab.x, gy = grab.y - e.clientY;
        // the lever has two axes: the first clear movement decides which one is meant
        if (!grab.id) {
          if (Math.hypot(gx, gy) < 5) return;
          grab.id = Math.abs(gy) >= Math.abs(gx) ? 'iris' : 'masterBlack'; grab.v = this.values[grab.id] ?? 0; grab.x = e.clientX; grab.y = e.clientY;
          return;
        }
        const px = grab.id === 'iris' ? gy : grab.id === 'masterBlack' && grab.use.length > 1 ? gx : gx + gy, v = clampControl(grab.id, grab.v + px * (grab.id === 'iris' ? 0.8 : 0.5));
        if (v !== this.values[grab.id]) this.on.turn(grab.id, v);
        const r = c.getBoundingClientRect();
        this.on.point({ ids: [grab.id], usable: true, x: e.clientX - r.left, y: e.clientY - r.top });
        return;
      }
      if (moved > 4) { c.style.cursor = 'grabbing'; this.look(dx, dy); }
    });
    const end = (e: PointerEvent) => {
      if (!fingers.delete(e.pointerId)) return;
      const click = moved <= 6 && e.type === 'pointerup' && !fingers.size && down && !down.use.length ? down : null;
      if (e.pointerType !== 'mouse' || !grab) this.on.point(null);
      grab = null; const wiped = this.wiping; this.wiping = false; down = null; c.style.cursor = 'grab';
      if (!click || wiped) return;
      // a click on a device goes there, a second one goes back to the seat
      if (click.screen === 'mixer' || click.screen === 'router' || click.screen === 'laptop') {
        // at the device a click uses it; from further away it first takes you there
        if (this.place === click.screen || this.mode === 'walk') this.on.press(click.screen, click.u, click.v);
        else this.go(click.screen);
        return;
      }
      const to: Place | null = !click.screen ? (click.ids.length ? 'panel' : null) : click.screen === 'wave' || click.screen === 'vector' ? 'scopes'
        : click.screen === 'monitor' ? 'monitor' : click.screen === 'multiview' ? 'room' : 'panel';
      if (to && to !== 'room') this.go(to === this.place ? 'seat' : to);
    };
    c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
    c.addEventListener('pointerleave', () => { if (!grab) this.on.point(null); });
    c.addEventListener('dblclick', (e) => {
      const h = this.pick(e);
      if (h.use.length === 1 && h.use[0] !== 'iris') this.on.turn(h.use[0], RANGE[h.use[0]].centre);
    });
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const h = this.pick(e), d = e.deltaMode ? e.deltaY * 16 : e.deltaY;
      if (h.use.length && !e.ctrlKey) {
        const id = h.use[0];
        this.on.turn(id, clampControl(id, (this.values[id] ?? 0) - Math.sign(d)));
        point(h, [id]);
      } else this.dolly(-d * 0.06);
    }, { passive: false });
    c.addEventListener('keydown', (e) => {
      const s = 7, m: Record<string, () => void> = {
        ArrowUp: () => this.walk(s, 0), ArrowDown: () => this.walk(-s, 0), ArrowLeft: () => (e.shiftKey ? this.walk(0, -s) : this.look(-60, 0)), ArrowRight: () => (e.shiftKey ? this.walk(0, s) : this.look(60, 0)),
        PageUp: () => this.walk(0, 0, s), PageDown: () => this.walk(0, 0, -s), Home: () => this.go('seat'),
      };
      if (e.ctrlKey || e.metaKey || e.altKey || !m[e.key]) return;
      m[e.key](); e.preventDefault(); e.stopPropagation();
    });
  }

  // ---------------------------------------------------------------- drawing

  wake() {
    this.dirty = true;
    if (!this.frame && this.alive && !this.held) this.frame = requestAnimationFrame((t) => this.tick(t));
  }
  /**
   * Stops drawing while something lies over the room — the open laptop runs the real program in a
   * frame, and that needs the processor more than a picture nobody sees.
   */
  hold(on: boolean) {
    this.held = on;
    if (on) { cancelAnimationFrame(this.frame); this.frame = 0; } else { this.last = 0; this.wake(); }
  }
  private tick(now: number) {
    this.frame = 0;
    const ms = this.last ? now - this.last : 16, dt = Math.min(0.2, ms / 1000), { cur: c, goal: g } = this;
    // walking follows the body at once in the first person and a little later over the shoulder
    const k = this.mode === 'walk' ? (this.eyeMode === 'first' ? 1 : 1 - Math.exp(-dt * 11)) : 1 - Math.exp(-dt * 6.5);
    if (this.mode === 'walk') {
      const s = shot(this.body, g.yaw, g.pitch, this.eyeMode, BLOCKS);
      g.p.set(s.x, s.y, s.z);
      // over the shoulder the camera stands higher than the head and aims back at it; the head keeps
      // its own pitch, so the difference is kept apart and only added when drawing
      this.pitchTo = s.pitch - g.pitch;
      // right at a wall the camera sits in the neck; the figure would only be in the way
      this.avatar?.visible(this.eyeMode === 'third' && s.far >= SEE_FIGURE);
      this.avatar?.pose(this.body, this.way, this.stepping);
      this.stepping = false;
      this.dirty = true;
    }
    // a device that cannot keep up (no graphics chip, old phone) gets fewer pixels instead of jerks
    this.slow = ms > 70 ? this.slow + 1 : ms < 40 ? 0 : this.slow;
    if (this.slow > 3 && this.sharp > 0.45) { this.sharp *= 0.7; this.slow = 0; this.renderer.setPixelRatio(this.ratio()); }
    let turn = g.yaw - c.yaw;
    turn -= Math.round(turn / (2 * Math.PI)) * 2 * Math.PI;
    const rest = c.p.distanceTo(g.p) + (Math.abs(turn) + Math.abs(g.pitch - c.pitch) + Math.abs(this.pitchTo - this.pitchOff)) * 40 + Math.abs(g.w - c.w) + Math.abs(g.h - c.h);
    if (rest < 0.02) this.settle();
    else { c.p.lerp(g.p, k); c.yaw += turn * k; c.pitch += (g.pitch - c.pitch) * k; this.pitchOff += (this.pitchTo - this.pitchOff) * k; c.w += (g.w - c.w) * k; c.h += (g.h - c.h) * k; }
    if (this.dirty || rest >= 0.02) { this.dirty = false; this.draw(); }
    this.last = rest >= 0.02 ? now : 0;
    if (rest >= 0.02 && this.alive) this.wake();
  }
  private draw() {
    const { w, h, left, bottom, top } = this.size, fw = w - left, fh = h - bottom - top, cam = this.camera, rad = Math.PI / 180;
    // the wanted angles fit into the free part of the page; the rest of the canvas shows more room
    const half = Math.max(Math.tan((this.cur.h * rad) / 2), Math.tan((this.cur.w * rad) / 2) / (fw / fh)) * (h / fh);
    cam.fov = Math.min(100, (2 * Math.atan(half)) / rad); cam.aspect = w / h;
    cam.setViewOffset(w, h, -left / 2, (bottom - top) / 2, w, h);
    cam.position.copy(this.cur.p); cam.rotation.set(this.cur.pitch + this.pitchOff, this.cur.yaw, 0, 'YXZ'); cam.updateMatrixWorld();
    this.renderer.render(this.scene, cam);
  }
  /** Where the player stands and looks (tests, saved places). */
  get stance(): { x: number; z: number; yaw: number; crouch: number; seated: boolean; eye: EyeMode; walking: boolean } {
    return { x: this.body.x, z: this.body.z, yaw: this.body.yaw, crouch: this.body.crouch, seated: this.body.seated, eye: this.eyeMode, walking: this.mode === 'walk' };
  }

  /** Where a control is on the canvas, in CSS pixels (tests, labels). */
  locate(c: ControlId): { x: number; y: number } | null {
    const g = this.knobs.get(c === 'iris' || c === 'masterBlack' ? 'lever' : KNOB_MESH[c] ?? '');
    if (!g) return null;
    const v = g.getWorldPosition(new Vector3());
    if (c === 'iris' || c === 'masterBlack') { v.y += 5; v.z += 0.5; } else v.y += 1;
    v.project(this.camera);
    return { x: ((v.x + 1) / 2) * this.size.w, y: ((1 - v.y) / 2) * this.size.h };
  }
  get moving(): boolean { return !!this.last; }

  dispose() {
    this.alive = false; cancelAnimationFrame(this.frame);
    this.avatar?.dispose(); this.avatar = null;
    this.scene.traverse((o) => { if (o instanceof Mesh) { o.geometry.dispose(); (o.material as MeshBasicMaterial).map?.dispose(); (o.material as MeshBasicMaterial).dispose(); } });
    this.renderer.dispose();
  }
}
