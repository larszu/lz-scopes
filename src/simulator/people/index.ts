// Shading simulator: the people in the building – crew, presenter, guest and the player's figure. Meshes,
// skeletons and movements come from Microsoft Rocketbox (MIT, THIRD_PARTY.md), prepared by
// scripts/simulator3d/people.py. All in centimetres; yaw 0 looks towards −z.

import {
  Bone, Box3, BufferAttribute, BufferGeometry, CanvasTexture, Group, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Quaternion, SRGBColorSpace, Skeleton, SkinnedMesh, Sphere, TextureLoader, Vector2, Vector3, DoubleSide, FrontSide, type Texture,
} from 'three';
import type { People, Person, Pose, RoleId, V3 } from '../contract';
import info from './assets/people.json';
import binUrl from './assets/people.bin?url';
import { DeskGrip, tipLengths, type Contact, type Side } from './grip';
import { Clip, POSES, RUN_FROM, blink, mouth, stepRate, type PeopleInfo } from './motion';

const DATA = info as unknown as PeopleInfo, FILES = import.meta.glob<string>('./assets/*.webp', { query: '?url', import: 'default', eager: true });
const ID = (n: string) => DATA.bones.indexOf(`Bip01 ${n}`);
const B = {
  pelvis: ID('Pelvis'), spine: ID('Spine'), spine2: ID('Spine2'), neck: ID('Neck'), head: ID('Head'), jaw: ID('MJaw'), lip: ID('MBottomLip'),
  eyeL: ID('LEye'), eyeR: ID('REye'), lidTL: ID('LEyeBlinkTop'), lidTR: ID('REyeBlinkTop'), lidBL: ID('LEyeBlinkBottom'), lidBR: ID('REyeBlinkBottom'),
  l: { arm: ID('L UpperArm'), fore: ID('L Forearm'), hand: ID('L Hand'), thigh: ID('L Thigh'), foot: ID('L Foot') }, r: { arm: ID('R UpperArm'), fore: ID('R Forearm'), hand: ID('R Hand'), thigh: ID('R Thigh'), foot: ID('R Foot') },
};
/** Bones that follow the lower half of a pose. The thighs hang on the first bone of the spine, so that one belongs to it. */
const LOWER = DATA.bones.map((n, i) => i === B.pelvis || i === B.spine || /Thigh|Calf|Foot|Toe/.test(n));
// Limit the brief transition between grips to the joints the solver controls.
const GRIP_JOINTS = DATA.bones.flatMap((name, i) => /Pelvis|Thigh|UpperArm|Forearm|Hand|Finger/.test(name) ? [i] : []);
/** First bone of the upper half: it keeps the direction in the room which its own clip gives it, whatever the hips do. */
const TRUNK = DATA.bones.findIndex((_, i) => DATA.parents[i] === B.spine && !LOWER[i]);
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), va = new Vector3(), vb = new Vector3(), vc = new Vector3(), vd = new Vector3(), ve = new Vector3(), qa = new Quaternion(), qb = new Quaternion(), qc = new Quaternion(), qd = new Quaternion(), qe = new Quaternion();

interface Layer { clip: Clip; time: number; weight: number; walk: boolean }

function shadowBlob(): Texture {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d')!, g = x.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(0,0,0,.62)'); g.addColorStop(0.45, 'rgba(0,0,0,.3)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  return new CanvasTexture(c);
}

class Figure implements Person {
  readonly root = new Group();
  readonly eyes: number;
  private bones: Bone[] = []; private mesh: SkinnedMesh; private skeleton: Skeleton; private blob: Mesh;
  private speed = 0; private lower: Layer[] = []; private upper: Layer[] = [];
  private look: Vector3 | null = null; private turn = new Vector2(); private talking = 0; private wantTalk = false; private t: number; private leg: number;
  private hands: Record<'l' | 'r', { want: Vector3 | null; at: Vector3; w: number }> = { l: { want: null, at: new Vector3(), w: 0 }, r: { want: null, at: new Vector3(), w: 0 } };
  private desk?: DeskGrip;
  private switching?: { hip: Vector3; rotations: Quaternion[]; age: number };
  private restQ: Quaternion[] = []; private restP: Vector3[] = [];

  constructor(readonly role: string, private clips: Map<string, Clip>, geo: BufferGeometry, mats: MeshStandardMaterial[], blob: Texture, bin: ArrayBuffer, private seed: number) {
    const p = DATA.people[role], rest = new Float32Array(bin, p.rest, DATA.bones.length * 7);
    DATA.bones.forEach((name, i) => {
      const b = new Bone(), k = i * 7; b.name = name;
      b.position.set(rest[k], rest[k + 1], rest[k + 2]); b.quaternion.set(rest[k + 3], rest[k + 4], rest[k + 5], rest[k + 6]);
      this.restP.push(b.position.clone()); this.restQ.push(b.quaternion.clone()); this.bones.push(b);
      if (DATA.parents[i] >= 0) this.bones[DATA.parents[i]].add(b);
    });
    if (role === 'playerM' || role === 'playerF') this.desk = new DeskGrip(tipLengths[role], this.bones[B.l.hand], this.bones[B.r.hand]);
    this.mesh = new SkinnedMesh(geo, mats); this.mesh.add(this.bones[0]); this.root.add(this.mesh); this.root.updateMatrixWorld(true);
    this.skeleton = new Skeleton(this.bones); this.mesh.bind(this.skeleton, new Matrix4());
    this.mesh.boundingSphere = new Sphere(new Vector3(0, 90, 0), 135); this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.eyes = this.bones[B.eyeL].getWorldPosition(va).y; this.t = seed * 3.7;
    this.leg = p.hip / this.clip('idle_neutral_01').hipRest;
    this.blob = new Mesh(new PlaneGeometry(78, 78).rotateX(-Math.PI / 2), new MeshBasicMaterial({ map: blob, transparent: true, depthWrite: false })); this.blob.position.y = 0.4; this.blob.renderOrder = 1; this.root.add(this.blob);
    this.go('stand', true);
  }
  private clip(name: string): Clip { return this.clips.get(name) ?? this.clips.get('idle_neutral_01')!; }
  private go(p: Pose, cut = false) {
    const legs = p === 'stand' || p === 'carry' || p === 'operate' ? (Math.abs(this.speed) > RUN_FROM ? 'run' : Math.abs(this.speed) > 8 ? 'walk' : p) : p;
    for (const [half, list] of [['lower', this.lower], ['upper', this.upper]] as const) {
      const from = half === 'upper' && p === 'carry' ? p : legs, name = POSES[from][half], walk = from === 'walk' || from === 'run', c = this.clip(name);
      if (list[0]?.clip === c) continue;
      // the step goes on where it was: walking and running share their phase
      const old = list.find((l) => l.walk), at = list.findIndex((l) => l.clip === c), l = at >= 0 ? list.splice(at, 1)[0] : { clip: c, time: walk && old ? (old.time / old.clip.length) * c.length : walk ? 0 : this.t % c.length, weight: 0, walk };
      list.unshift(l); if (cut) { l.weight = 1; list.length = 1; }
    }
  }
  pose(p: Pose, speed = 0) { this.speed = p === 'walk' || p === 'run' || p === 'stand' || p === 'carry' ? speed : 0; this.go(p === 'walk' || p === 'run' ? 'stand' : p); }
  lookAt(p: V3 | null) { this.look = p ? (this.look ?? new Vector3()).set(p[0], p[1], p[2]) : null; }
  speaking(on: boolean) { this.wantTalk = on; }
  reach(side: 'l' | 'r', p: V3 | null) { const h = this.hands[side]; h.want = p ? (h.want ?? new Vector3()).set(p[0], p[1], p[2]) : null; }
  grip(c: Contact | null, side: Side = 'r', key = '') {
    if (!this.desk?.set(c, side, key)) return;
    // A second control can be selected before the previous hand has let go.
    // Blend out that exact pose instead of snapping the arm to the seated clip.
    this.switching = { hip: this.bones[B.pelvis].position.clone(), rotations: GRIP_JOINTS.map(i => this.bones[i].quaternion.clone()), age: 0 };
  }
  resetGrip() { this.desk?.reset(); this.switching = undefined; }
  /** Without head, for the view out of the own eyes. */
  headless(on: boolean) { if (on === this.noHead) return; this.noHead = on; this.full ??= this.mesh.material as MeshStandardMaterial[]; if (on) this.withoutHead ??= this.full.map((m, i) => { if (!/head|hair|opacity|glasses/.test(DATA.people[this.role].groups[i][0])) return m; const c = m.clone(); c.visible = false; return c; }); this.mesh.material = on ? this.withoutHead! : this.full; this.mesh.castShadow = !on; }
  get headHidden() { return this.noHead; }
  private noHead = false; private full: MeshStandardMaterial[] | null = null; private withoutHead: MeshStandardMaterial[] | null = null;
  layers(mask: number) { this.root.traverse((o) => { o.layers.mask = mask; }); }

  update(dt: number) {
    this.t += dt;
    const fade = dt / (Math.abs(this.speed) > 8 ? 0.22 : 0.35);
    for (const list of [this.lower, this.upper]) {
      list.forEach((l, i) => { l.weight = Math.max(0, Math.min(1, l.weight + (i ? -fade : fade))); l.time += dt * (l.walk ? stepRate(this.speed, l.clip.pace, this.leg) : 1); });
      for (let i = list.length - 1; i > 0; i--) if (list[i].weight <= 0) list.splice(i, 1);
      if (list.length === 1) list[0].weight = 1;
    }
    // hips: the clip was made for a body of another size
    const hip = this.bones[B.pelvis].position.set(0, 0, 0); let sum = 0;
    for (const l of this.lower) { l.clip.hips(l.time, va); hip.addScaledVector(va, l.weight); sum += l.weight; }
    hip.multiplyScalar(this.leg / (sum || 1));
    for (let i = 0; i < this.bones.length; i++) {
      const list = LOWER[i] ? this.lower : this.upper, q = this.bones[i].quaternion; let w = 0;
      for (const l of list) {
        if (l.weight <= 0 || !l.clip.sample(i, l.time, qa)) continue;
        if (i === TRUNK) for (const k of [B.spine, B.pelvis]) qa.premultiply(l.clip.sample(k, l.time, qe) ? qe : this.restQ[k]);
        w += l.weight; if (w === l.weight) q.copy(qa); else q.slerp(qa, l.weight / w);
      }
      if (!w) q.copy(this.restQ[i]);
      else if (i === TRUNK) q.premultiply(qe.copy(this.bones[B.pelvis].quaternion).multiply(this.bones[B.spine].quaternion).invert());
    }
    this.root.updateMatrixWorld(true);
    const grip = this.desk?.advance(dt);
    let rest: Vector3 | undefined;
    if (grip) {
      const ids = B[grip.side], other = grip.side === 'l' ? 'r' : 'l';
      // Leave the spare hand where the clip put it while the torso leans.
      if (!this.hands[other].want) rest = this.bones[B[other].hand].getWorldPosition(new Vector3());
      const reach = this.restP[ids.fore].length() + this.restP[ids.hand].length() - 1.2;
      if (!this.desk!.lean(this.bones[B.pelvis], this.bones[ids.arm], reach, this.bones[B.l.thigh], this.bones[B.r.thigh])) rest = undefined;
    }
    for (const side of ['l', 'r'] as const) {
      if (grip?.side === side) {
        this.arm(side, dt, grip.wrist);
        this.desk!.finish(this.bones[B[side].hand]);
      } else this.arm(side, dt, rest, true);
    }
    const from = this.switching;
    if (from) {
      from.age += dt;
      const t = Math.min(1, from.age / 0.13), remaining = 1 - t * t * (3 - 2 * t);
      if (remaining > 0) {
        this.bones[B.pelvis].position.lerp(from.hip, remaining);
        GRIP_JOINTS.forEach((joint, i) => this.bones[joint].quaternion.slerp(from.rotations[i], remaining));
        this.root.updateMatrixWorld(true);
      } else this.switching = undefined;
    }
    this.headTo(dt); this.face(dt);
  }
  /** Turns a bone by a rotation given in the directions of the figure (x right, y up, −z ahead). */
  private spin(i: number, by: Quaternion) {
    const b = this.bones[i]; this.root.getWorldQuaternion(qb); b.parent!.getWorldQuaternion(qc); qc.premultiply(qb.invert());
    b.quaternion.premultiply(qd.copy(qc).invert().multiply(by).multiply(qc)); b.updateMatrixWorld(true);
  }
  private headTo(dt: number) {
    let yaw = 0, pitch = 0;
    if (this.look) {
      this.bones[B.head].getWorldPosition(va); va.y += 6; this.root.getWorldQuaternion(qa).invert(); vb.copy(this.look).sub(va).applyQuaternion(qa);
      yaw = Math.atan2(-vb.x, -vb.z); pitch = Math.atan2(vb.y, Math.hypot(vb.x, vb.z));
      if (Math.abs(yaw) > 1.9) yaw = pitch = 0; // behind the back: nobody turns the neck that far
      // what the clip does with the head already counts, except for a rest that keeps it alive
      this.bones[B.head].getWorldQuaternion(qb).multiply(this.headRestInv()); vb.set(0, 0, -1).applyQuaternion(qb).applyQuaternion(qa);
      yaw = Math.max(-1.15, Math.min(1.15, yaw)) - 0.8 * Math.atan2(-vb.x, -vb.z); pitch = Math.max(-0.6, Math.min(0.45, pitch)) - 0.8 * Math.atan2(vb.y, Math.hypot(vb.x, vb.z));
    }
    const k = 1 - Math.exp(-dt * 5); this.turn.x += (yaw - this.turn.x) * k; this.turn.y += (pitch - this.turn.y) * k;
    if (Math.abs(this.turn.x) + Math.abs(this.turn.y) < 0.004) return;
    for (const [i, part] of [[B.neck, 0.4], [B.head, 0.6]] as const) { qa.setFromAxisAngle(Y, this.turn.x * part); this.spin(i, qa); qa.setFromAxisAngle(va.set(Math.cos(this.turn.x * part), 0, -Math.sin(this.turn.x * part)), this.turn.y * part); this.spin(i, qa); }
    for (const i of [B.eyeL, B.eyeR]) if (i >= 0) { qa.setFromAxisAngle(Y, Math.max(-0.4, Math.min(0.4, yaw - this.turn.x))); this.spin(i, qa); }
  }
  private face(dt: number) {
    this.talking += ((this.wantTalk ? 1 : 0) - this.talking) * Math.min(1, dt * 6);
    const open = this.talking * mouth(this.t, this.seed), shut = blink(this.t, this.seed);
    const reset = (i: number) => { if (i >= 0) { this.bones[i].position.copy(this.restP[i]); this.bones[i].quaternion.copy(this.restQ[i]); this.bones[i].updateMatrixWorld(true); } };
    reset(B.jaw);
    if (B.jaw >= 0 && open > 0.01) { this.bones[B.head].getWorldQuaternion(qa).multiply(this.headRestInv()); this.side(qa, va); qa.setFromAxisAngle(va, -0.15 * open); this.spin(B.jaw, qa); }
    // the lids turn around the middle of the eye
    for (const [lid, eye, by] of [[B.lidTL, B.eyeL, -0.62], [B.lidTR, B.eyeR, -0.62], [B.lidBL, B.eyeL, 0.12], [B.lidBR, B.eyeR, 0.12]] as const) {
      reset(lid); if (lid < 0 || eye < 0 || shut <= 0) continue;
      const b = this.bones[lid], par = b.parent!; this.bones[B.head].getWorldQuaternion(qa).multiply(this.headRestInv()); this.side(qa, va);
      this.root.getWorldQuaternion(qb); va.applyQuaternion(qb); par.getWorldQuaternion(qc); va.applyQuaternion(qc.invert()).normalize(); // axis in the space of the parent
      this.bones[eye].getWorldPosition(vb); par.worldToLocal(vb); qa.setFromAxisAngle(va, by * shut);
      b.position.sub(vb).applyQuaternion(qa).add(vb); b.quaternion.premultiply(qa); b.updateMatrixWorld(true);
    }
  }
  private restInv: Quaternion | null = null;
  private headRestInv() { if (!this.restInv) { const q = new Quaternion(); for (let i = B.head; i >= 0; i = DATA.parents[i]) q.premultiply(this.restQ[i]); this.restInv = q.invert(); } return this.restInv; }
  /** Right-hand direction of the head in the space of the figure. */
  private side(head: Quaternion, out: Vector3) { this.root.getWorldQuaternion(qb).invert(); return out.copy(X).applyQuaternion(head).applyQuaternion(qb); }

  /** Two bones reach for a point; the elbow keeps to the side where the clip has it. */
  private arm(side: Side, dt: number, target?: Vector3, support = false) {
    const h = this.hands[side];
    if (!target) {
      h.w += ((h.want ? 1 : 0) - h.w) * Math.min(1, dt * 7);
      if (h.w < 0.01) { if (h.want) h.at.copy(h.want); return; }
      if (h.want) h.at.lerp(h.want, h.w < 0.1 ? 1 : Math.min(1, dt * 14));
    }
    const weight = target ? this.desk!.blend : h.w;
    const ids = B[side], arm = this.bones[ids.arm], fore = this.bones[ids.fore], hand = this.bones[ids.hand], S = arm.getWorldPosition(va), E = fore.getWorldPosition(vb), H = hand.getWorldPosition(vc);
    const a = S.distanceTo(E), b = E.distanceTo(H), T = vd.copy(H).lerp(target ?? h.at, weight);
    if (target && !support) T.y += 32 * weight * (1 - weight); // lift the hand clear of neighbouring controls
    const d = Math.min(a + b - 0.6, Math.max(Math.abs(a - b) + 0.6, S.distanceTo(T))), dir = T.sub(S).normalize();
    // elbow: in the plane through shoulder, target and a point below and outside
    const pole = ve.copy(E).sub(S);
    if (!target) pole.addScaledVector(Y, -a * 0.6);
    else if (!support) pole.lerp(new Vector3(side === 'l' ? -a : a, -a * 0.55, a * 0.25).applyQuaternion(this.root.quaternion), weight);
    pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    const cos = (a * a + d * d - b * b) / (2 * a * d), up = Math.sqrt(Math.max(0, 1 - cos * cos)), elbow = new Vector3().copy(S).addScaledVector(dir, a * cos).addScaledVector(pole, a * up), wrist = new Vector3().copy(S).addScaledVector(dir, d);
    this.aim(arm, S.clone(), E.clone(), elbow); this.aim(fore, elbow, hand.getWorldPosition(new Vector3()), wrist);
  }
  private aim(bone: Bone, from: Vector3, was: Vector3, to: Vector3) {
    qa.setFromUnitVectors(was.sub(from).normalize(), vd.copy(to).sub(from).normalize()); bone.parent!.getWorldQuaternion(qc);
    bone.quaternion.premultiply(qd.copy(qc).invert().multiply(qa).multiply(qc)); bone.updateMatrixWorld(true);
  }
  /** Place of a bone in the world, for things that are held. */
  joint(n: 'handL' | 'handR' | 'head' | 'footL' | 'footR', out: Vector3) { return this.bones[{ handL: B.l.hand, handR: B.r.hand, head: B.head, footL: B.l.foot, footR: B.r.foot }[n]].getWorldPosition(out); }
  dispose() { this.skeleton.dispose(); this.withoutHead?.forEach((m, i) => { if (m !== this.full?.[i]) m.dispose(); }); this.blob.geometry.dispose(); (this.blob.material as MeshBasicMaterial).dispose(); this.root.removeFromParent(); }
}
export { Figure };

// The short hair on the left operator mixes scalp normals with opposing
// card normals. Light both sides as one volume, keeping local detail where
// the authored normals follow the scalp. Longer hairstyles have other bounds.
function smoothShortHair(g: BufferGeometry, material: number) {
  const group = g.groups[material];
  if (!group || !g.index) return;
  const ids = new Set(g.index.array.subarray(group.start, group.start + group.count));
  const position = g.getAttribute('position'), normal = g.getAttribute('normal').clone();
  const bounds = new Box3(), radial = new Vector3(), strand = new Vector3();
  const corners = new Map<string, number[]>();
  for (const i of ids) {
    bounds.expandByPoint(radial.fromBufferAttribute(position, i));
    const key = radial.toArray().join('/');
    if (!corners.has(key)) corners.set(key, []);
    corners.get(key)!.push(i);
  }
  const center = bounds.getCenter(new Vector3()), sum = new Vector3();
  for (const shared of corners.values()) {
    radial.fromBufferAttribute(position, shared[0]).sub(center).normalize();
    sum.copy(radial).multiplyScalar(shared.length);
    for (const i of shared) {
      strand.fromBufferAttribute(normal, i).normalize();
      sum.addScaledVector(strand, strand.dot(radial));
    }
    sum.normalize();
    for (const i of shared) normal.setXYZ(i, sum.x, sum.y, sum.z);
  }
  g.setAttribute('normal', normal);
}

export interface PeopleOptions { env?: Texture | null; /** clip names and speeds for the work bench */ }
export async function createPeople({ env = null }: PeopleOptions = {}): Promise<Omit<People, 'spawn'> & { spawn(role: RoleId): Figure }> {
  const bin = await (await fetch(binUrl)).arrayBuffer(), clips: Record<string, Map<string, Clip>> = {}, geos = new Map<string, BufferGeometry>(), mats = new Map<string, MeshStandardMaterial[]>(), textures: Texture[] = [], blob = shadowBlob(), loader = new TextureLoader();
  for (const [sex, list] of Object.entries(DATA.clips)) clips[sex] = new Map(Object.entries(list).map(([n, c]) => [n, new Clip(n, c, bin, DATA.bones.length)]));
  const tex = (role: string, part: string, colour: boolean) => { const url = FILES[`./assets/${role}-${part}.webp`]; if (!url) return null; const x = loader.load(url); if (colour) x.colorSpace = SRGBColorSpace; x.anisotropy = 4; textures.push(x); return x; };
  const geometry = (role: string) => {
    let g = geos.get(role); if (g) return g;
    const p = DATA.people[role], n = p.verts, raw = new Uint16Array(bin, p.pos, n * 3), pos = new Float32Array(n * 3), uv16 = new Uint16Array(bin, p.uv, n * 2), uv = new Float32Array(n * 2), si = new Uint8Array(bin, p.si, n * 4);
    for (let i = 0; i < n * 3; i++) pos[i] = p.lo[i % 3] + (raw[i] / 65535) * p.size[i % 3];
    for (let i = 0; i < n * 2; i++) uv[i] = p.uvLo[i % 2] + (uv16[i] / 65535) * p.uvSize[i % 2];
    g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(pos, 3)); g.setAttribute('normal', new BufferAttribute(new Int8Array(bin, p.normal, n * 3), 3, true)); g.setAttribute('uv', new BufferAttribute(uv, 2));
    g.setAttribute('skinIndex', new BufferAttribute(si, 4)); g.setAttribute('skinWeight', new BufferAttribute(new Uint8Array(bin, p.sw, n * 4), 4, true)); g.setIndex(new BufferAttribute(new Uint16Array(bin, p.index[0], p.index[1]), 1));
    let at = 0; p.groups.forEach(([, c], i) => { g!.addGroup(at, c, i); at += c; });
    if (role === 'operator3') smoothShortHair(g, p.groups.findIndex(([part]) => part === 'opacity'));
    geos.set(role, g); return g;
  };
  const materials = (role: string) => {
    let m = mats.get(role); if (m) return m;
    m = DATA.people[role].groups.map(([part]) => {
      const name = part.replace(/_/g, '-'), hair = /opacity/.test(part), glass = /glasses/.test(part);
      if (glass) return new MeshStandardMaterial({ map: tex(role, `${name}-opacity-color`, true), transparent: true, depthWrite: false, side: DoubleSide, roughness: 0.15, metalness: 0.2, envMap: env, envMapIntensity: 0.5 });
      // Both operator meshes already carry a separately wound reverse face
      // for every hair triangle. DoubleSide renders coincident cards twice.
      if (hair) {
        const cards = role === 'operator2' || role === 'operator3';
        return new MeshStandardMaterial({
          map: tex(role, `${name}-color`, true), alphaTest: cards ? 0.14 : 0.22, alphaToCoverage: true,
          side: cards ? FrontSide : DoubleSide, roughness: cards ? 0.98 : 0.7,
          envMap: env, envMapIntensity: cards ? 0.12 : 0.5,
        });
      }
      return new MeshStandardMaterial({ map: tex(role, `${name}-color`, true), normalMap: tex(role, `${name}-normal`, false), roughness: part === 'head' ? 0.58 : 0.86, metalness: 0, envMap: env, envMapIntensity: 0.6 });
    });
    mats.set(role, m); return m;
  };
  let seed = 0;
  return {
    spawn: (role: RoleId) => new Figure(role, clips[DATA.people[role].sex], geometry(role), materials(role), blob, bin, ++seed * 1.37),
    dispose() { geos.forEach((g) => g.dispose()); mats.forEach((l) => l.forEach((m) => m.dispose())); textures.forEach((x) => x.dispose()); blob.dispose(); },
  };
}
