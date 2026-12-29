import { readFileSync, writeFileSync } from 'node:fs';
import { Box3, BufferAttribute, BufferGeometry, Group, Matrix4, Mesh, Quaternion, Raycaster, SkinnedMesh, Texture, TextureLoader, Triangle, Vector3 } from 'three';
import { expect, it, vi, afterAll, beforeAll, beforeEach } from 'vitest';
import { Figure } from '../src/simulator/people';
import { Clip, type PeopleInfo } from '../src/simulator/people/motion';
import data from '../src/simulator/people/assets/people.json';
import { createDevices, PANEL_CONTROLS, type Devices } from '../src/simulator/devices';
import { newGame } from '../src/simulator/missions';
import { laptopContact, type Contact, type Side } from '../src/simulator/people/grip';
import { LAPTOP_MIN_X, LAPTOP_MAX_X } from '../src/simulator/laptop/layout';
import { CAMS, DEVICE_AT, STATIONS, type StationId } from '../src/simulator/contract';

const info = data as unknown as PeopleInfo;
// Optional evidence for the local art review. Never replace a previous run.
const report = process.env.LZS_HAND_REPORT;
const contacts: Record<string, unknown>[] = [], triangles: Record<string, unknown>[] = [];
afterAll(() => {
  if (report) writeFileSync(report, JSON.stringify({ contacts, triangles }, null, 2), { flag: 'wx' });
});
const bin = new Uint8Array(readFileSync('src/simulator/people/assets/people.bin')).buffer;
function seated(role: 'playerM' | 'playerF', seat: StationId = 'rcp') {
  const clips = new Map(Object.entries(info.clips[info.people[role].sex]).map(([k, c]) => [k, new Clip(k, c, bin, info.bones.length)]));
  const p = info.people[role], geom = new BufferGeometry();
  const raw = new Uint16Array(bin, p.pos, p.verts * 3);
  const pos = Float32Array.from(raw, (v, i) => p.lo[i % 3] + v / 65535 * p.size[i % 3]);
  geom.setAttribute('position', new BufferAttribute(pos, 3));
  geom.setAttribute('skinIndex', new BufferAttribute(new Uint8Array(bin, p.si, p.verts * 4), 4));
  geom.setAttribute('skinWeight', new BufferAttribute(new Uint8Array(bin, p.sw, p.verts * 4), 4, true));
  const figure = new Figure(role, clips, geom, [], new Texture(), bin, 1);
  const body = STATIONS[seat].body;
  figure.root.position.fromArray(body.p);
  figure.root.rotation.y = body.yaw;
  figure.pose('sit');
  figure.update(1);
  return figure;
}

let devices: Devices;
const shellBounds: Box3[] = [];
const toDeck = new Matrix4();
const s = newGame();
beforeAll(async () => {
  const ctx = new Proxy({}, { get: (_, k) => k === 'measureText' ? () => ({ width: 1 }) : () => {} });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
  // Keep the original Blender meshes, including the moving controls. Stub
  // only canvas drawing and the image itself, which require a browser.
  vi.spyOn(TextureLoader.prototype, 'loadAsync').mockResolvedValue(new Texture());
  vi.stubGlobal('fetch', (url: string) => {
    const file = url.includes('historic-shell') ? 'historic-shell.glb' : 'historic-parts.bin';
    return Promise.resolve(new Response(new Uint8Array(readFileSync('src/simulator/devices/assets/' + file))));
  });
  devices = await createDevices({ s, changed: () => {} });
  devices.root.updateMatrixWorld(true);
  // The actual Blender deck and cradle form a conservative upper bound for
  // skin clearance. All four strips share the same tilted deck coordinates.
  for (const shell of devices.root.getObjectsByProperty('name', 'historic-rcp-shell')) {
    toDeck.copy(shell.parent!.matrixWorld).invert();
    shell.traverse(part => {
      if (!(part instanceof Mesh)) return;
      part.geometry.computeBoundingBox();
      shellBounds.push(part.geometry.boundingBox.clone().applyMatrix4(toDeck.clone().multiply(part.matrixWorld)));
    });
  }
});
beforeEach(() => {
  Object.assign(s, newGame());
  devices.update(1, s);
  devices.root.updateMatrixWorld(true);
});
afterAll(() => { devices?.dispose(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

// Skin the actual vertices. Distances use the finite contact ring in the
// moving part's own frame, or the centre of the pressed key cap.
function skin(f: Figure, side: Side, c: Contact) {
  const mesh = f.root.children[0] as SkinnedMesh;
  const pos = mesh.geometry.getAttribute('position'), si = mesh.geometry.getAttribute('skinIndex');
  const inv = c.frame.clone().invert(), match = 'Bip01 ' + side.toUpperCase() + ' ';
  const deck = new Vector3();
  let index = Infinity, thumb = Infinity, clearance = Infinity, housing = Infinity;
  for (let i = 0; i < pos.count; i++) {
    const bone = info.bones[si.getX(i)];
    if (!bone.startsWith(match) || !/Hand|Finger/.test(bone)) continue;
    const v = mesh.applyBoneTransform(i, new Vector3().fromBufferAttribute(pos, i))
      .applyMatrix4(mesh.matrixWorld);
    deck.copy(v).applyMatrix4(toDeck);
    for (const { min, max } of shellBounds) {
      if (deck.x >= min.x && deck.x <= max.x && deck.z >= min.z && deck.z <= max.z) housing = Math.min(housing, deck.y - max.y);
    }
    v.sub(c.center).applyQuaternion(inv);
    const radial = Math.hypot(v.x, v.z) - c.radius;
    const cross = Math.hypot(v.y, v.z) - c.radius;
    const d = c.kind === 'bar' ? Math.hypot(Math.max(0, Math.abs(v.x) - 2.5), cross) : Math.hypot(v.y, radial);
    // The upper iris grip must also clear the hand turning its lower collar.
    if (c.kind === 'collar' && v.y > 0.9 && v.y < 3.7) clearance = Math.min(clearance, Math.hypot(v.x, v.z) - 1.6);
    if (c.kind === 'bar') {
      if (Math.abs(v.x) <= 2.5) clearance = Math.min(clearance, cross);
    } else if (!c.radius) clearance = Math.min(clearance, v.y);
    else if (v.y < (c.kind === 'collar' ? 0.625 : c.kind === 'iris' ? 1.1 : 0.47)) {
      clearance = Math.min(clearance, radial);
    }
    if (bone.includes('Finger1')) index = Math.min(index, d);
    if (bone.includes('Finger0')) thumb = Math.min(thumb, d);
  }
  return { index, thumb, clearance, housing };
}

function checkGrip(f: Figure, c: Contact, label: string, dt = 0.25, side: Side = f.root.worldToLocal(c.center.clone()).x < 0 ? 'l' : 'r') {
  f.grip(c, side, label);
  f.update(dt);
  const n = 'Bip01 ' + side.toUpperCase();
  const arm = f.root.getObjectByName(n + ' Forearm')!, hand = f.root.getObjectByName(n + ' Hand')!;
  const forearm = hand.getWorldPosition(new Vector3()).sub(arm.getWorldPosition(new Vector3()));
  const palm = new Vector3(1, 0, 0).applyQuaternion(hand.getWorldQuaternion(new Quaternion()));
  const wristDeg = forearm.angleTo(palm) * 180 / Math.PI;
  expect(wristDeg, label + ' wrist bend').toBeLessThan(65);
  const { index, thumb, clearance, housing } = skin(f, side, c);
  if (report) contacts.push({ test: expect.getState().currentTestName, key: label, role: f.role, side,
    frame: contacts.length, kind: c.kind, dt, wristDeg, indexCm: index, thumbCm: c.radius ? thumb : null,
    clearanceCm: clearance, housingCm: Number.isFinite(housing) ? housing : null });
  expect(clearance, label + ' penetration').toBeGreaterThanOrEqual(0);
  expect(housing, label + ' shell/cradle clearance').toBeGreaterThanOrEqual(0);
  expect(index, label + ' index').toBeLessThan(1.5);
  if (c.radius) expect(thumb, label + ' thumb').toBeLessThan(1.5);
}

it('uses the four original Blender shells and moving controls', () => {
  const count = (name: string) => devices.root.getObjectsByProperty('name', name).length;
  expect(count('rcp-front-tally')).toBe(1);
  expect(count('historic-rcp-shell')).toBe(4);
  expect(shellBounds.length).toBeGreaterThan(4);
  for (const name of ['RCP-Gunmetal','RCP-Inset','RCP-Satin']) expect(count(name)).toBe(4);
  expect(count('historic-rcp:lever')).toBe(4);
  expect(count('historic-rcp:knob_whiteR')).toBe(4);
  expect(devices.contact('rcp/unassigned:cam4')).toBeNull();
});

for (const role of ['playerM', 'playerF'] as const) {
  for (const seat of ['rcp', 'shading', 'mixer', 'router'] as const) {
    it(role + ' meets the visible control at ' + seat, () => {
      const f = seated(role, seat);
      const keys = seat === 'mixer' ? ['mixer/bar', 'mixer/aux:cam1', 'mixer/fn:ftb', 'mixer/fn:keyCut'] :
        seat === 'router' ? ['router/take', 'router/in:cam1', 'router/out:scope', 'router/clear'] :
        CAMS.flatMap(cam => [...PANEL_CONTROLS, 'cap', 'hand', 'fine', 'call', 'pvw'].map(k => 'rcp/' + k + ':' + cam));
      for (const key of keys) checkGrip(f, devices.contact(key)!, key);
      f.dispose();
    });
  }

  it(role + ' follows the front edge of the moving laptop', () => {
    const f = seated(role, 'laptop');
    const base = new Group();
    base.position.fromArray(DEVICE_AT.laptop.p);
    base.rotation.y = DEVICE_AT.laptop.yaw;
    for (const x of [LAPTOP_MIN_X, DEVICE_AT.laptop.p[0], LAPTOP_MAX_X]) {
      base.position.x = x;
      checkGrip(f, laptopContact(base), 'laptop', 0.25, 'r');
    }
    f.dispose();
  });

  it(role + ' follows the T-bar to the far end of its slot', () => {
    const f = seated(role, 'mixer');
    const mixer = devices.touch.find(d => d.id === 'mixer')!;
    const start = devices.contact('mixer/bar')!;
    mixer.down('bar');
    checkGrip(f, start, 'bar');
    for (let i = 0; i < 13; i++) {
      mixer.drag('bar', 0, -10);
      devices.update(1 / 60, s);
      checkGrip(f, devices.contact('mixer/bar')!, 'bar', 1 / 60);
    }
    expect(devices.contact('mixer/bar')!.center.distanceTo(start.center)).toBeCloseTo(24);
    mixer.up('bar');
    f.dispose();
  });

  it(role + ' follows a depressed button, then blends back into the original seated clip', () => {
    const f = seated(role), reference = seated(role);
    const rcp = devices.touch.find(d => d.id === 'rcp')!;
    const key = 'hand:cam1', start = devices.contact('rcp/' + key)!;
    const pick = devices.keyPosition('rcp/' + key, new Vector3())!;
    const ray = new Raycaster(pick.clone().add(new Vector3(0, 10, 0)), new Vector3(0, -1, 0));
    const hit = rcp.pick(ray)!;
    expect(hit.key).toBe(key);
    hit.part.down(hit.key);
    devices.update(0.25, s);
    const pressed = devices.contact('rcp/' + key)!;
    expect(pressed.center.distanceTo(start.center)).toBeCloseTo(0.42);
    expect(devices.keyPosition('rcp/' + key, new Vector3())!.distanceTo(pick)).toBe(0);
    checkGrip(f, pressed, key);
    reference.update(0.25);
    const finger = 'Bip01 L Finger12';
    const gap = () => f.root.getObjectByName(finger)!.getWorldPosition(new Vector3())
      .distanceTo(reference.root.getObjectByName(finger)!.getWorldPosition(new Vector3()));
    const distance = gap();
    expect(distance).toBeGreaterThan(10);
    hit.part.up(hit.key);
    f.grip(null);
    f.update(0.1); reference.update(0.1);
    expect(gap()).toBeGreaterThan(0.1);
    expect(gap()).toBeLessThan(distance);
    f.update(0.12); reference.update(0.12);
    expect(gap()).toBeCloseTo(0, 6);
    checkGrip(f, pressed, key);
    reference.update(0.25);
    f.resetGrip();
    f.update(1 / 60); reference.update(1 / 60);
    expect(gap()).toBeCloseTo(0, 6);
    f.dispose(); reference.dispose();
  });
}

it.each(['iris', 'masterBlack', 'whiteR', 'whiteB'] as const)('locks to moving %s on CAM 4 without affecting other cameras', control => {
  const f = seated('playerF', 'shading');
  const rcp = devices.touch.find(d => d.id === 'rcp')!;
  const key = control + ':cam4';
  const before = structuredClone(s.ccu);
  const start = devices.contact('rcp/' + key)!;
  rcp.down(key);
  checkGrip(f, start, key);
  const hand = f.root.getObjectByName('Bip01 R Hand')!;
  const rotation = hand.getWorldQuaternion(new Quaternion());
  const elbow = f.root.getObjectByName('Bip01 R Forearm')!;
  const previous = elbow.getWorldPosition(new Vector3());
  for (let i = 0; i < 60; i++) {
    if (i < 8) rcp.drag(key, 6, -6);
    devices.update(1 / 60, s);
    const current = devices.contact('rcp/' + key)!;
    checkGrip(f, current, key, 1 / 60);
    const pos = elbow.getWorldPosition(new Vector3());
    expect(pos.distanceTo(previous)).toBeLessThan(3);
    previous.copy(pos);
  }
  rcp.up(key);
  const end = devices.contact('rcp/' + key)!;
  if (control === 'iris') expect(end.center.distanceTo(start.center)).toBeGreaterThan(1);
  else expect(Math.abs(end.turn - start.turn)).toBeGreaterThan(0.1);
  expect(hand.getWorldQuaternion(new Quaternion()).angleTo(rotation)).toBeGreaterThan(0.01);
  expect(s.hand).toBe('cam4');
  expect(s.ccu.cam4.controls[control]).not.toBe(before.cam4.controls[control]);
  for (const id of ['cam1', 'cam2', 'cam3'] as const) expect(s.ccu[id]).toEqual(before[id]);
  f.dispose();
});

it('keeps wrists and skin contact within bounds at both stops of every RCP control', () => {
  const rcp = devices.touch.find(d => d.id === 'rcp')!;
  for (const seat of ['rcp', 'shading'] as const) {
    for (const role of ['playerM', 'playerF'] as const) {
      const f = seated(role, seat);
      for (const cam of CAMS) for (const control of PANEL_CONTROLS) for (const step of [-255, 255]) {
        const key = control + ':' + cam;
        rcp.step(key, step);
        devices.update(1, s);
        checkGrip(f, devices.contact('rcp/' + key)!, seat + ' ' + key + ' ' + step);
      }
      f.dispose();
    }
  }
});

it('changes hands without snapping to the idle pose on rapid consecutive taps', () => {
  const f = seated('playerF', 'shading');
  const first = 'rcp/hand:cam1', next = 'rcp/hand:cam4';
  checkGrip(f, devices.contact(first)!, first);
  const position = f.joint('handL', new Vector3());
  f.grip(devices.contact(next), 'r', next);
  f.update(1 / 60);
  expect(f.joint('handL', new Vector3()).distanceTo(position)).toBeLessThan(4);
  checkGrip(f, devices.contact(next)!, next, 0.18);
  f.dispose();
});

// Independent of the hand solver and the nominal radii above: sample the
// deformed fingertip vertices against the original triangles from Blender.
function distanceToMesh(f: Figure, name: string, part: Mesh) {
  const mesh = f.root.children[0] as SkinnedMesh;
  const pos = mesh.geometry.getAttribute('position'), si = mesh.geometry.getAttribute('skinIndex');
  const index = part.geometry.getIndex()!, points = part.geometry.getAttribute('position');
  const triangle = new Triangle(), near = new Vector3();
  const finger = [];
  for (let i = 0; i < pos.count; i++) {
    if (info.bones[si.getX(i)] !== name) continue;
    finger.push(mesh.applyBoneTransform(i, new Vector3().fromBufferAttribute(pos, i)).applyMatrix4(mesh.matrixWorld));
  }
  let best = Infinity;
  for (let i = 0; i < index.count; i += 3) {
    triangle.a.fromBufferAttribute(points, index.getX(i)).applyMatrix4(part.matrixWorld);
    triangle.b.fromBufferAttribute(points, index.getX(i + 1)).applyMatrix4(part.matrixWorld);
    triangle.c.fromBufferAttribute(points, index.getX(i + 2)).applyMatrix4(part.matrixWorld);
    for (const v of finger) best = Math.min(best, triangle.closestPointToPoint(v, near).distanceTo(v));
  }
  return best;
}

it.each(['playerM', 'playerF'] as const)('%s contacts the moving Blender iris and knobs on each panel', role => {
  const f = seated(role, 'shading');
  const rcp = devices.touch.find(d => d.id === 'rcp')!;
  for (const [i, cam] of CAMS.entries()) {
    const xs: number[] = [];
    for (const [control, model] of [['whiteR', 'knob_whiteR'], ['whiteB', 'knob_whiteB'], ['iris', 'lever'],
      ['blackR', 'knob_blackR'], ['blackB', 'knob_blackB'], ['masterGamma', 'knob_gamma'], ['knee', 'knob_knee'],
      ['saturation', 'knob_sat'], ['hue', 'knob_hue']]) {
      const part = devices.root.getObjectsByProperty('name', 'historic-rcp:' + model)[i] as Mesh;
      const key = 'rcp/' + control + ':' + cam;
      const hand = i < 2 ? 'L' : 'R';
      xs.push(part.getWorldPosition(new Vector3()).x);
      rcp.down(control + ':' + cam);
      for (const step of [0, 1, 2]) {
        if (step) rcp.drag(control + ':' + cam, 6, -6);
        devices.update(1 / 60, s);
        devices.root.updateMatrixWorld(true);
        checkGrip(f, devices.contact(key)!, key, step ? 1 / 60 : .25);
        for (const tip of ['12', '02']) {
          const d = distanceToMesh(f, 'Bip01 ' + hand + ' Finger' + tip, part);
          if (report) triangles.push({ role, key, hand, step, model, finger: tip === '12' ? 'index' : 'thumb', distanceCm: d });
          expect(d, role + ' ' + key + ' ' + tip + ' step ' + step).toBeLessThan(1.5);
        }
      }
      rcp.up(control + ':' + cam);
    }
    expect(xs[0]).toBeLessThan(xs[2]); // red is left of the iris
    expect(xs[1]).toBeGreaterThan(xs[2]);
  }
  f.dispose();
});
