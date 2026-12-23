// Shading simulator: building blocks for rooms. Everything of one material becomes one mesh; the surface
// textures are drawn here (no files) and laid on in centimetres, so that wood and fabric keep their size.

import { BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, CylinderGeometry, Group, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, RepeatWrapping, SRGBColorSpace, type MeshStandardMaterialParameters, type Texture } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Repeatable random numbers. */
export function dice(seed: number) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let x = Math.imul(s ^ (s >>> 15), 1 | s); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 2 ** 32; }; }

type Look = 'plain' | 'wood' | 'fabric' | 'carpet' | 'plaster' | 'foam' | 'concrete';
const drawn = new Map<string, HTMLCanvasElement>();
/** Grey tile around 1 for a surface; the colour comes from the material. */
function tile(look: Look): HTMLCanvasElement {
  let cv = drawn.get(look); if (cv) return cv;
  const N = 512, r = dice(look.length * 7919 + look.charCodeAt(0)), c = (cv = document.createElement('canvas')).getContext('2d')!; cv.width = cv.height = N;
  c.fillStyle = '#dcdcdc'; c.fillRect(0, 0, N, N);
  const dots = (n: number, size: number, a: number) => { for (let i = 0; i < n; i++) { const l = r() < 0.5 ? 0 : 255; c.fillStyle = `rgba(${l},${l},${l},${a * r()})`; c.fillRect(r() * N, r() * N, size, size); } };
  if (look === 'wood') {
    for (let y = 0; y < N; y++) { const w = Math.sin(y * 0.11 + Math.sin(y * 0.031) * 4) * 0.5 + Math.sin(y * 0.53) * 0.2; c.fillStyle = `rgba(40,20,5,${0.1 + 0.12 * w * w + r() * 0.12})`; c.fillRect(0, y, N, 1); }
    for (let i = 0; i < 900; i++) { c.fillStyle = `rgba(30,15,5,${0.05 + 0.12 * r()})`; c.fillRect(r() * N, r() * N, 30 + 130 * r(), 1); }
  } else if (look === 'fabric') { for (let y = 0; y < N; y += 4) for (let x = 0; x < N; x += 4) { const u = ((x + y) / 4) & 1; c.fillStyle = `rgba(0,0,0,${(u ? 0.04 : 0.16) + 0.08 * r()})`; c.fillRect(x, y, 4, 4); } dots(9000, 2, 0.12); }
  else if (look === 'carpet') dots(90000, 2, 0.4);
  else if (look === 'plaster') { dots(16000, 3, 0.05); for (let i = 0; i < 60; i++) { const g = c.createRadialGradient(0, 0, 0, 0, 0, 90); g.addColorStop(0, `rgba(0,0,0,${0.05 * r()})`); g.addColorStop(1, 'rgba(0,0,0,0)'); c.setTransform(1, 0, 0, 1, r() * N, r() * N); c.fillStyle = g; c.fillRect(-90, -90, 180, 180); } c.setTransform(1, 0, 0, 1, 0, 0); }
  else if (look === 'concrete') { dots(40000, 2, 0.09); for (let i = 0; i < 90; i++) { const g = c.createRadialGradient(0, 0, 0, 0, 0, 70); g.addColorStop(0, `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${0.1 * r()})`); g.addColorStop(1, 'rgba(128,128,128,0)'); c.setTransform(1, 0, 0, 1, r() * N, r() * N); c.fillStyle = g; c.fillRect(-70, -70, 140, 140); } c.setTransform(1, 0, 0, 1, 0, 0); }
  else if (look === 'foam') { for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const s = N / 8, h = (x + y) & 1; for (let k = 0; k < 8; k++) { const l = Math.round(215 - 130 * Math.abs(k / 7 - 0.35)); c.fillStyle = `rgb(${l},${l},${l})`; if (h) c.fillRect(x * s, y * s + (k * s) / 8, s, s / 8 + 1); else c.fillRect(x * s + (k * s) / 8, y * s, s / 8 + 1, s); } } }
  drawn.set(look, cv); return cv;
}
const SIZE: Record<Look, number> = { plain: 100, wood: 90, fabric: 26, carpet: 120, plaster: 240, foam: 120, concrete: 260 };

const m4 = new Matrix4(), yaw4 = new Matrix4();
/** Collects parts per material and turns them into as few meshes as possible. */
export class Kit {
  readonly root = new Group();
  private mats = new Map<string, MeshStandardMaterial | MeshBasicMaterial>(); private parts = new Map<string, BufferGeometry[]>(); private textures: Texture[] = [];
  constructor(private env: Texture | null, private envLevel = 1) {}
  /** Names a material: colour as seen, and what the surface is like. */
  mat(name: string, colour: number, look: Look = 'plain', roughness = 0.7, metalness = 0, more: MeshStandardMaterialParameters = {}): string {
    let map: CanvasTexture | null = null;
    if (look !== 'plain') { map = new CanvasTexture(tile(look)); map.colorSpace = SRGBColorSpace; map.wrapS = map.wrapT = RepeatWrapping; map.anisotropy = 8; this.textures.push(map); }
    const m = new MeshStandardMaterial({ color: colour, map, bumpMap: map, bumpScale: look === 'plain' ? 0 : look === 'foam' ? 14 : 1.4, roughness, metalness, envMap: this.env, envMapIntensity: this.envLevel, ...more });
    m.userData.size = SIZE[look]; this.mats.set(name, m); this.parts.set(name, []); return name;
  }
  /** A surface that shines by itself: light in the unit of the scene. */
  glow(name: string, colour: number, level = 1): string { const m = new MeshBasicMaterial({ color: new Color(colour).multiplyScalar(level) }); m.userData.size = 100; this.mats.set(name, m); this.parts.set(name, []); return name; }
  get(name: string) { return this.mats.get(name)!; }
  /** Adds a geometry; its texture is laid on along the nearest axis, in centimetres. */
  add(mat: string, g: BufferGeometry, m?: Matrix4, keepUv = false): this {
    const list = this.parts.get(mat); if (!list) throw new Error(`material ${mat}`);
    let q = g.index ? g.toNonIndexed() : g; const s = this.mats.get(mat)!.userData.size as number;
    if (!keepUv) {
      const p = q.getAttribute('position'), n = q.getAttribute('normal'), uv = new Float32Array(p.count * 2);
      for (let i = 0; i < p.count; i++) { const x = Math.abs(n.getX(i)), y = Math.abs(n.getY(i)), z = Math.abs(n.getZ(i)); const [a, b] = y > x && y > z ? [p.getX(i), p.getZ(i)] : x > z ? [p.getZ(i), p.getY(i)] : [p.getX(i), p.getY(i)]; uv[i * 2] = a / s; uv[i * 2 + 1] = b / s; }
      if (q === g) q = g.clone(); q.setAttribute('uv', new BufferAttribute(uv, 2));
    }
    for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(k)) q.deleteAttribute(k);
    q.clearGroups(); if (m) q.applyMatrix4(m); list.push(q); return this;
  }
  /** Box with its middle at x, z and its underside at y; `r` rounds the edges, `turn` = yaw. */
  box(mat: string, w: number, h: number, d: number, x: number, y: number, z: number, { r = 0, turn = 0, tilt = 0 }: { r?: number; turn?: number; tilt?: number } = {}): this {
    const g = r ? new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.01, h / 2.01, d / 2.01)) : new BoxGeometry(w, h, d);
    m4.makeRotationX(tilt).premultiply(yaw4.makeRotationY(turn)).setPosition(x, y + h / 2, z); return this.add(mat, g, m4);
  }
  /** Upright cylinder or cone. */
  rod(mat: string, r1: number, r2: number, h: number, x: number, y: number, z: number, seg = 20): this { return this.add(mat, new CylinderGeometry(r2, r1, h, seg), m4.makeTranslation(x, y + h / 2, z)); }
  /** Round bar between two points. */
  bar(mat: string, r: number, a: readonly number[], b: readonly number[], seg = 12): this {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d), g = new CylinderGeometry(r, r, l, seg);
    const y = d.map((v) => v / l), q = Math.abs(y[1]) > 0.99 ? [1, 0, 0] : [0, 1, 0], x = [q[1] * y[2] - q[2] * y[1], q[2] * y[0] - q[0] * y[2], q[0] * y[1] - q[1] * y[0]], n = Math.hypot(...x), X = x.map((v) => v / n), Z = [X[1] * y[2] - X[2] * y[1], X[2] * y[0] - X[0] * y[2], X[0] * y[1] - X[1] * y[0]];
    return this.add(mat, g, new Matrix4().set(X[0], y[0], Z[0], (a[0] + b[0]) / 2, X[1], y[1], Z[1], (a[1] + b[1]) / 2, X[2], y[2], Z[2], (a[2] + b[2]) / 2, 0, 0, 0, 1));
  }
  /** Flat rectangle that faces +z before it is turned; for floors and walls. */
  plane(mat: string, w: number, h: number, m: Matrix4): this { return this.add(mat, new PlaneGeometry(w, h), m); }
  /** Meshes for everything collected so far. */
  build({ cast = true, receive = true, into = this.root }: { cast?: boolean; receive?: boolean; into?: Group } = {}): Group {
    for (const [name, list] of this.parts) {
      if (!list.length) continue;
      const g = mergeGeometries(list, false)!, mesh = new Mesh(g, this.mats.get(name)!); g.computeBoundingSphere(); mesh.name = name; mesh.castShadow = cast; mesh.receiveShadow = receive; mesh.matrixAutoUpdate = false; into.add(mesh); list.forEach((x) => x.dispose()); list.length = 0;
    }
    return into;
  }
  /** Rectangle of soft darkness on a floor, where furniture stands (nothing is baked here). */
  shade(w: number, d: number, x: number, y: number, z: number, turn = 0, dark = 0.55): this {
    if (!this.mats.has('shade')) {
      const cv = document.createElement('canvas'); cv.width = cv.height = 128; const c = cv.getContext('2d')!, im = c.createImageData(128, 128);
      for (let i = 0; i < 128 * 128; i++) { const u = Math.abs((i % 128) / 63.5 - 1), v = Math.abs(((i / 128) | 0) / 63.5 - 1), f = (t: number) => { const k = Math.max(0, Math.min(1, (1 - t) / 0.42)); return k * k * (3 - 2 * k); }; im.data[i * 4 + 3] = 255 * f(u) * f(v); }
      c.putImageData(im, 0, 0); const t = new CanvasTexture(cv); this.textures.push(t);
      this.mats.set('shade', new MeshBasicMaterial({ map: t, color: 0, transparent: true, depthWrite: false, opacity: dark, polygonOffset: true, polygonOffsetFactor: -2 })); this.parts.set('shade', []); this.mats.get('shade')!.userData.size = 1;
    }
    return this.add('shade', new PlaneGeometry(w * 1.5, d * 1.5).rotateX(-Math.PI / 2), m4.makeRotationY(turn).setPosition(x, y + 0.3, z), true);
  }
  dispose() { this.root.traverse((o) => { if (o instanceof Mesh) o.geometry.dispose(); }); this.mats.forEach((m) => m.dispose()); this.textures.forEach((t) => t.dispose()); this.root.removeFromParent(); }
}
