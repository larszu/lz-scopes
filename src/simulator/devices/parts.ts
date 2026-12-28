// Shading simulator: what the devices on the desk are made of – illuminated keys that travel, knobs with a
// ring of LEDs, housings with engraved plates, small displays. Many equal parts are one draw call each
// (instancing); the lettering of all keys of a device is one texture. Centimetres, y = up from the deck.

import {
  BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide, DynamicDrawUsage, ExtrudeGeometry, Group, InstancedBufferAttribute,
  InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Quaternion, SRGBColorSpace, ShaderMaterial, Shape, Texture, Vector2, Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { contact } from '../people/grip';
import type { ClassicParts } from './classic';

const FONT = "'Public Sans', system-ui, sans-serif";
const X = new Vector3(1, 0, 0), UP = new Vector3(0, 1, 0), ONE = new Vector3(1, 1, 1);
const m4 = new Matrix4(), q4 = new Quaternion(), v3 = new Vector3();

export const GLOW = {
  off: new Color(0, 0, 0), red: new Color(0.86, 0.012, 0.008), green: new Color(0.008, 0.56, 0.075), amber: new Color(0.88, 0.29, 0.012), white: new Color(0.7, 0.74, 0.8), blue: new Color(0.12, 0.4, 1),
} as const;
export type GlowName = keyof typeof GLOW;

// ------------------------------------------------------------------ keys

export interface KeyDef { id: string; x: number; z: number; w: number; d: number; text: string; /** letter height in cm */ size?: number }
const CAP_H = 1.5, TRAVEL = 0.42, CELL_W = 256, CELL_H = 192;

/** All keys of a device. `light` and `press` only set the goal; `update` lets caps and lamps run there. */
export class KeyBank {
  readonly root = new Group();
  private at = new Map<string, { mesh: InstancedMesh; i: number; def: KeyDef; down: number; want: number; glow: Color; goal: Color; hover: boolean }>();
  private legend: CanvasTexture; private mat: MeshStandardMaterial;
  constructor(readonly defs: readonly KeyDef[], env: Texture | null) {
    const cols = 8, rows = Math.ceil(defs.length / cols), cv = document.createElement('canvas');
    cv.width = cols * CELL_W; cv.height = rows * CELL_H;
    const c = cv.getContext('2d')!;
    c.fillStyle = '#000'; c.fillRect(0, 0, cv.width, cv.height); c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
    defs.forEach((k, i) => {
      // drawn in centimetres of the cap, so that letters keep their shape on keys of any size
      c.setTransform(CELL_W / k.w, 0, 0, CELL_H / k.d, (i % cols) * CELL_W, Math.floor(i / cols) * CELL_H);
      const lines = k.text.split('\n'), size = k.size ?? 1;
      c.font = `700 ${size}px ${FONT}`;
      const wide = Math.max(...lines.map((l) => c.measureText(l).width)), fit = Math.min(1, (k.w - 0.7) / wide);
      c.font = `700 ${size * fit}px ${FONT}`;
      lines.forEach((l, n) => c.fillText(l, k.w / 2, k.d / 2 + (n - (lines.length - 1) / 2) * size * fit * 1.12 + size * 0.04));
    });
    this.legend = new CanvasTexture(cv); this.legend.anisotropy = 8;
    this.mat = new MeshStandardMaterial({ color: 0x24272b, roughness: 0.42, metalness: 0, envMap: env, envMapIntensity: 0.6 });
    this.mat.onBeforeCompile = (s) => {
      s.uniforms.uLegend = { value: this.legend };
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
        attribute vec4 aCell; attribute vec3 aGlow; varying vec2 vCell, vCap; varying vec3 vGlow; varying float vTop;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
        vCell = aCell.xy + uv * aCell.zw; vCap = uv * 2.0 - 1.0; vGlow = aGlow; vTop = step(0.6, normal.y);`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        uniform sampler2D uLegend; varying vec2 vCell, vCap; varying vec3 vGlow; varying float vTop;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
        float ink = vTop * texture2D(uLegend, vCell).r, lit = smoothstep(0.08, 0.26, max(vGlow.r, max(vGlow.g, vGlow.b)));
        diffuseColor.rgb = mix(mix(diffuseColor.rgb, vec3(0.7), ink), mix(vec3(0.02), vec3(0.004), ink), lit);`)
        // the lamp sits below the middle of the cap: edges and sides are darker
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float bulb = mix(0.34, 1.0 - 0.38 * dot(vCap, vCap) * 0.5, vTop);
        totalEmissiveRadiance += vGlow * bulb * (1.0 - 0.94 * ink) + vec3(0.17, 0.18, 0.19) * ink * (1.0 - lit);`)
        // print on a lit cap stays black, whatever the cap reflects
        .replace('#include <opaque_fragment>', `outgoingLight *= 1.0 - 0.9 * ink * lit;
        #include <opaque_fragment>`);
    };
    const sizes = new Map<string, KeyDef[]>();
    for (const k of defs) { const n = `${k.w}×${k.d}`; sizes.set(n, [...(sizes.get(n) ?? []), k]); }
    for (const list of sizes.values()) {
      const { w, d } = list[0], g = new RoundedBoxGeometry(w, CAP_H, d, 3, Math.min(0.34, d * 0.16)), p = g.getAttribute('position'), uv = new Float32Array(p.count * 2);
      for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i) / w + 0.5; uv[i * 2 + 1] = p.getZ(i) / d + 0.5; }
      g.setAttribute('uv', new BufferAttribute(uv, 2));
      const cell = new InstancedBufferAttribute(new Float32Array(list.length * 4), 4), glow = new InstancedBufferAttribute(new Float32Array(list.length * 3), 3);
      glow.setUsage(DynamicDrawUsage);
      const mesh = new InstancedMesh(g, this.mat, list.length);
      list.forEach((def, i) => {
        const n = defs.indexOf(def);
        // canvas rows count from the top, texture rows from the bottom
        cell.setXYZW(i, (n % cols) / cols, 1 - Math.floor(n / cols) / rows, 1 / cols, -1 / rows);
        this.at.set(def.id, { mesh, i, def, down: 0, want: 0, glow: new Color(0, 0, 0), goal: new Color(0, 0, 0), hover: false });
      });
      g.setAttribute('aCell', cell); g.setAttribute('aGlow', glow);
      this.root.add(mesh);
    }
    this.update(1, true);
    for (const m of this.root.children as InstancedMesh[]) m.computeBoundingSphere();
  }
  light(id: string, glow: GlowName, level = 1) { this.at.get(id)?.goal.copy(GLOW[glow]).multiplyScalar(level); }
  surface(id: string) {
    const k = this.at.get(id); if (!k) return null;
    k.mesh.getMatrixAt(k.i, m4);
    return contact(k.mesh, 'press', new Vector3(0, CAP_H / 2, 0).applyMatrix4(m4));
  }
  press(id: string, down: boolean) { const k = this.at.get(id); if (k) k.want = down ? 1 : 0; }
  hover(id: string | null) { for (const [n, k] of this.at) k.hover = n === id; }
  update(dt: number, all = false) {
    const fast = 1 - Math.exp(-dt * 38), lamp = 1 - Math.exp(-dt * 24);
    for (const k of this.at.values()) {
      const move = Math.abs(k.want - k.down) > 0.002;
      if (move || all) {
        k.down += (k.want - k.down) * (all ? 1 : fast);
        k.mesh.setMatrixAt(k.i, m4.makeTranslation(k.def.x, CAP_H / 2 - 0.35 - k.down * TRAVEL, k.def.z)); k.mesh.instanceMatrix.needsUpdate = true;
      }
      const rim = k.hover ? 0.1 : 0, g = k.mesh.geometry.getAttribute('aGlow') as InstancedBufferAttribute;
      k.glow.lerp(k.goal, lamp);
      const r = k.glow.r + rim, gr = k.glow.g + rim, b = k.glow.b + rim;
      if (Math.abs(r - g.getX(k.i)) + Math.abs(gr - g.getY(k.i)) + Math.abs(b - g.getZ(k.i)) > 0.002) { g.setXYZ(k.i, r, gr, b); g.needsUpdate = true; }
    }
  }
  dispose() { for (const m of this.root.children as InstancedMesh[]) { m.geometry.dispose(); m.dispose(); } this.mat.dispose(); this.legend.dispose(); }
}

// ------------------------------------------------------------------ knobs

export interface KnobDef { id: string; x: number; z: number; r: number; tint: number; /** where the LED ring starts to light, 0 … 1 */ centre: number }
const SWEEP = (270 * Math.PI) / 180, KNOB_H = 1.25;

function knurled(r: number, h: number): BufferGeometry {
  const g = new CylinderGeometry(r * 0.94, r, h, 60, 1), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getZ(i), p.getX(i)), l = Math.hypot(p.getX(i), p.getZ(i));
    if (l > r * 0.5) { const k = 1 - 0.045 * (Math.round((a / (2 * Math.PI)) * 60) & 1); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
  }
  const flat = g.toNonIndexed(); flat.computeVertexNormals(); flat.translate(0, h / 2, 0);
  return flat;
}

export class KnobBank {
  readonly root = new Group();
  private body: InstancedMesh; private cap: InstancedMesh; private mark: InstancedMesh; private ring: InstancedMesh;
  private at = new Map<string, { i: number; def: KnobDef; now: number; goal: number; need: number; hover: number }>();
  private led: InstancedBufferAttribute;
  private historic = new Map<number, Mesh>();
  constructor(defs: readonly KnobDef[], env: Texture | null, classic: ClassicParts | null = null) {
    const n = defs.length, metal = new MeshStandardMaterial({ color: 0x17191c, roughness: 0.38, metalness: 0.75, envMap: env, envMapIntensity: 1.1, flatShading: true });
    this.body = new InstancedMesh(knurled(1, KNOB_H), metal, n);
    this.cap = new InstancedMesh(new CylinderGeometry(0.78, 0.82, 0.16, 40), new MeshStandardMaterial({ roughness: 0.45, metalness: 0.35, envMap: env }), n);
    this.mark = new InstancedMesh(new BoxGeometry(0.15, 0.06, 0.62), new MeshBasicMaterial({ color: 0xf2f4f6 }), n);
    const plane = new PlaneGeometry(1, 1); plane.rotateX(-Math.PI / 2);
    this.led = new InstancedBufferAttribute(new Float32Array(n * 4), 4); this.led.setUsage(DynamicDrawUsage); plane.setAttribute('aLed', this.led);
    this.ring = new InstancedMesh(plane, new ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: 'attribute vec4 aLed; varying vec4 vLed; varying vec2 vP; void main() { vLed = aLed; vP = vec2(uv.x * 2.0 - 1.0, uv.y * 2.0 - 1.0); gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
      // 27 LEDs over 270 degrees; lit from the centre of the control to its value. z = needed by the mission
      fragmentShader: `varying vec4 vLed; varying vec2 vP;
        void main() {
          float r = length(vP), a = (atan(vP.x, vP.y) / 6.2831853) * (360.0 / 270.0) + 0.5;
          if (a < -0.01 || a > 1.01) discard;
          float n = floor(a * 26.0 + 0.5), f = n / 26.0, dot1 = (1.0 - smoothstep(0.26, 0.44, abs(a * 26.0 - n))) * (1.0 - smoothstep(0.08, 0.13, abs(r - 0.84)));
          float lo = min(vLed.x, vLed.y) - 0.012, hi = max(vLed.x, vLed.y) + 0.012, on = step(lo, f) * step(f, hi);
          vec3 c = mix(vec3(0.045, 0.05, 0.055), mix(vec3(0.75, 0.8, 0.86), vec3(1.0), vLed.w), on);
          c = mix(c, on > 0.5 ? vec3(1.0, 0.72, 0.28) : vec3(0.5, 0.2, 0.015), vLed.z);
          gl_FragColor = vec4(c, dot1); 
          #include <colorspace_fragment>
        }`,
    }), n);
    const tint = new Color();
    defs.forEach((def, i) => {
      this.at.set(def.id, { i, def, now: def.centre, goal: def.centre, need: 0, hover: 0 });
      m4.makeScale(def.r, 1, def.r).setPosition(def.x, 0, def.z); this.cap.setColorAt(i, tint.set(def.tint)); this.body.setMatrixAt(i, m4);
      m4.makeScale(def.r * 3.35, 1, def.r * 3.35).setPosition(def.x, 0.065, def.z); this.ring.setMatrixAt(i, m4);
    });
    this.root.add(this.ring, this.body, this.cap, this.mark);
    this.update(1, true);
    for (const m of this.root.children as InstancedMesh[]) m.computeBoundingSphere();
    if (classic) {
      defs.forEach((def, i) => { const m = classic.knob(def.id.split(':')[0]); if (m) { m.scale.set(def.r, 1, def.r); this.historic.set(i, m); this.root.add(m); } });
      if (this.historic.size === n) { this.body.visible = this.cap.visible = false; this.update(1, true); }
      else { for (const m of this.historic.values()) m.removeFromParent(); this.historic.clear(); }
    }
  }
  surface(id: string) {
    const k = this.at.get(id); if (!k) return null;
    const historic = this.historic.get(k.i);
    if (historic) { historic.updateMatrix(); m4.copy(historic.matrix); }
    else this.body.getMatrixAt(k.i, m4);
    return contact(this.root, 'pinch', new Vector3(0, KNOB_H * 0.72, 0).applyMatrix4(m4),
      k.def.r, Math.atan2(-m4.elements[2], m4.elements[0]));
  }
  /** Value of a knob, 0 … 1. */
  set(id: string, f: number) { const k = this.at.get(id); if (k) k.goal = f; }
  need(id: string, on: boolean) { const k = this.at.get(id); if (k) k.need = on ? 1 : 0; }
  hover(id: string | null) { for (const [n, k] of this.at) k.hover = n === id ? 1 : 0; }
  update(dt: number, all = false) {
    const k1 = all ? 1 : 1 - Math.exp(-dt * 30);
    for (const k of this.at.values()) {
      if (Math.abs(k.goal - k.now) > 1e-4 || all) {
        k.now += (k.goal - k.now) * k1;
        const { x, z, r } = k.def, a = -(k.now - 0.5) * SWEEP;
        q4.setFromAxisAngle(UP, a);
        const historic = this.historic.get(k.i); if (historic) { historic.position.set(x, 0, z); historic.rotation.y = a; }
        this.body.setMatrixAt(k.i, m4.compose(v3.set(x, 0, z), q4, ONE).scale(v3.set(r, 1, r)));
        this.cap.setMatrixAt(k.i, m4.compose(v3.set(x, KNOB_H + 0.02, z), q4, ONE).scale(v3.set(r, 1, r)));
        this.mark.setMatrixAt(k.i, m4.compose(v3.set(x - Math.sin(a) * r * 0.42, (historic ? 1.41 : KNOB_H + 0.12), z - Math.cos(a) * r * 0.42), q4, ONE).scale(v3.set(1, 1, r)));
        for (const m of [this.body, this.cap, this.mark]) m.instanceMatrix.needsUpdate = true;
      }
      const l = this.led, c = k.def.centre;
      if (Math.abs(l.getX(k.i) - c) + Math.abs(l.getY(k.i) - k.now) + Math.abs(l.getZ(k.i) - k.need) + Math.abs(l.getW(k.i) - k.hover) > 1e-4) { l.setXYZW(k.i, c, k.now, k.need, k.hover); l.needsUpdate = true; }
    }
  }
  dispose() { for (const m of [this.body, this.cap, this.mark, this.ring]) { m.geometry.dispose(); (m.material as MeshStandardMaterial).dispose(); m.dispose(); } for (const m of this.historic.values()) m.removeFromParent(); this.historic.clear(); }
}

// ------------------------------------------------------------------ housing, plate, display

export interface Housing { root: Group; /** the tilted working surface: x right, z towards the player, y = 0 on the plate */ deck: Group; dispose(): void }

/** Wedge shaped housing `w` × `d` with a plate on it; `print` draws the engraving in centimetres from the middle of the plate. */
export function housing(w: number, d: number, front: number, tilt: number, env: Texture | null, print: (c: CanvasRenderingContext2D) => void, transparentPlate = false): Housing {
  const root = new Group(), deck = new Group(), rise = Math.sin(tilt) * d, run = Math.cos(tilt) * d, r = 0.45;
  const side = new Shape([[-d / 2, 0], [d / 2, 0], [d / 2, front - r], [d / 2 - r * 0.6, front - 0.06], [d / 2 - run + r, front + rise - r * Math.tan(tilt) - 0.06], [d / 2 - run, front + rise - r], [-d / 2, r]].map(([a, b]) => new Vector2(a, b)));
  const body = new ExtrudeGeometry(side, { depth: w - 0.6, bevelEnabled: true, bevelSize: 0.3, bevelThickness: 0.3, bevelOffset: -0.3, bevelSegments: 3 });
  // the profile was drawn with z to the right: turn it so that it runs along x
  body.translate(0, 0, -(w - 0.6) / 2); body.rotateY(-Math.PI / 2);
  const shell = new MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.6, metalness: 0.35, envMap: env, side: DoubleSide });
  root.add(new Mesh(body, shell));
  const px = Math.min(28, 2600 / w), cv = document.createElement('canvas'); cv.width = Math.round(w * px); cv.height = Math.round(d * px);
  const c = cv.getContext('2d')!;
  if (!transparentPlate) { c.fillStyle = '#33373c'; c.fillRect(0, 0, cv.width, cv.height); }
  // brushed along the long side
  for (let i = 0; !transparentPlate && i < cv.height * 1.6; i++) { c.fillStyle = `rgba(${i & 1 ? '255,255,255' : '0,0,0'},${0.012 + ((i * 7919) % 13) / 700})`; c.fillRect(((i * 104729) % cv.width) - cv.width / 2, (i * 7907) % cv.height, cv.width * (0.4 + ((i * 31) % 10) / 16), 1); }
  c.setTransform(px, 0, 0, px, cv.width / 2, cv.height / 2);
  c.fillStyle = '#d6dade'; c.strokeStyle = 'rgba(214,218,222,.38)'; c.lineWidth = 0.07; c.textAlign = 'center'; c.textBaseline = 'middle';
  print(c);
  const tex = new CanvasTexture(cv); tex.colorSpace = SRGBColorSpace; tex.anisotropy = 8;
  const plateMat = new MeshStandardMaterial({ transparent: transparentPlate, alphaTest: transparentPlate ? 0.1 : 0, map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.05, roughness: 0.5, metalness: 0.45, envMap: env, envMapIntensity: 0.8 });
  const plate = new Mesh(new PlaneGeometry(w - 1, d - 1).rotateX(-Math.PI / 2), plateMat);
  { const uv = plate.geometry.getAttribute('uv'); for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5 + (uv.getX(i) - 0.5) * ((w - 1) / w), 0.5 + (uv.getY(i) - 0.5) * ((d - 1) / d)); }
  plate.position.y = 0.035;
  const screw = new InstancedMesh(mergeGeometries([new CylinderGeometry(0.3, 0.34, 0.12, 20), new CylinderGeometry(0.13, 0.13, 0.13, 6)])!, new MeshStandardMaterial({ color: 0x8d9298, roughness: 0.35, metalness: 0.9, envMap: env, flatShading: true }), 4);
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([a, b], i) => screw.setMatrixAt(i, m4.makeTranslation(a * (w / 2 - 1.1), 0.06, b * (d / 2 - 1.1))));
  const inner = new Group(); inner.position.z = -d / 2; inner.add(plate, screw); screw.visible = !transparentPlate;
  deck.position.set(0, front, d / 2); deck.quaternion.setFromAxisAngle(X, tilt); deck.add(inner);
  root.add(deck);
  return { root, deck: inner, dispose() { body.dispose(); shell.dispose(); plate.geometry.dispose(); plateMat.dispose(); tex.dispose(); screw.geometry.dispose(); (screw.material as MeshStandardMaterial).dispose(); screw.dispose(); } };
}

/** Small display in a recess. `draw` is called only when `key` has changed. */
export class Display {
  readonly root = new Group();
  private cv = document.createElement('canvas'); private tex: CanvasTexture; private last = '';
  constructor(w: number, d: number, x: number, z: number, readonly px = 40) {
    this.cv.width = Math.round(w * px); this.cv.height = Math.round(d * px);
    this.tex = new CanvasTexture(this.cv); this.tex.colorSpace = SRGBColorSpace; this.tex.anisotropy = 8;
    const rim = new Mesh(new RoundedBoxGeometry(w + 0.7, 0.5, d + 0.7, 2, 0.2), new MeshStandardMaterial({ color: 0x0b0c0d, roughness: 0.3 }));
    const glass = new Mesh(new PlaneGeometry(w, d).rotateX(-Math.PI / 2), new MeshBasicMaterial({ map: this.tex, toneMapped: false }));
    rim.position.set(x, 0, z); glass.position.set(x, 0.262, z); this.root.add(rim, glass);
  }
  show(key: string, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void) {
    if (key === this.last) return;
    this.last = key;
    const c = this.cv.getContext('2d')!, w = this.cv.width / this.px, h = this.cv.height / this.px;
    c.setTransform(this.px, 0, 0, this.px, 0, 0); c.fillStyle = '#07090b'; c.fillRect(0, 0, w, h);
    c.textBaseline = 'middle'; draw(c, w, h); this.tex.needsUpdate = true;
  }
  dispose() { this.tex.dispose(); this.root.traverse((o) => { if (o instanceof Mesh) { o.geometry.dispose(); (o.material as MeshBasicMaterial).dispose(); } }); }
}
export const font = (size: number, weight = 600) => `${weight} ${size}px ${FONT}`;
