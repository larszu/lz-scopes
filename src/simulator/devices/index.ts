// Shading simulator: the devices on the desks – vision mixer, router panel and the panels of the four
// cameras – as bodies one can press, turn and pull. What a key does is decided in mixer.ts and router.ts;
// this file knows where things are and how they look.

import { Box3, CylinderGeometry, Group, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Ray, Vector3, type Raycaster, type Texture } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { t, type Key } from '../../i18n';
import { CONTROL_IDS, RANGE, clampControl, type ControlId } from '../camera';
import { CAMS, DEVICE_AT, INPUTS, OUTPUTS, type CamId, type GameState, type Hit, type InputId, type Lamp, type OutputId, type Part, type Place3, type SourceId, type StationId, type Store, type Touchable } from '../contract';
import { contact, type Contact } from '../people/grip';
import { controlName, knobText } from '../knobs';
import * as mix from './mixer';
import { loadClassicParts, loadClassicShell } from './classic';
import { Display, KeyBank, KnobBank, font, housing, type GlowName, type KeyDef, type KnobDef } from './parts';
import * as rt from './router';

type Kind = ReturnType<Touchable['kind']>;
interface Control { box: Box3; /** the point to aim at sits at the front edge, because something stands in front of the middle */ front?: boolean; kind: Kind; label(): string; down?(): void; drag?(dx: number, dy: number): void; up?(): void; step?(n: number): void }

const k = (s: string, p?: Record<string, string | number>) => t(`shdev.${s}` as Key, p);
export const nameOf = (s: SourceId | InputId): string => k(`src.${s}`);
export const outName = (o: OutputId): string => k(`out.${o}`);
/** Lettering on the devices: the same short English words as on real panels, in every language. */
export const SHORT: Record<SourceId | InputId, string> = {
  cam1: 'CAM 1', cam2: 'CAM 2', cam3: 'CAM 3', cam4: 'CAM 4', line1: 'LINE 1', line2: 'LINE 2', gfx: 'GFX', bars: 'BARS', black: 'BLK', pgm: 'PGM', pvw: 'PVW', clean: 'CLEAN', aux: 'AUX', split: 'SPLIT', lyrics: 'LYRICS', studioBg: 'STUDIO',
};
const OUT_SHORT: Record<OutputId, string> = { scope: 'LZ SCOPES', monitor: 'SHADING', floor: 'FLOOR', led: 'LED WALL', rec: 'REC', tx: 'TX' };

/** Iris as an f-number: 32 steps are one stop, the nominal 160 is F 5.6 (camera.ts, exposure). */
/** f-number of an iris setting: 32 steps are one stop. */
export const stopOf = (iris: number) => 5.6 * 2 ** ((160 - iris) / 64);
export function fNumber(iris: number): string {
  if (iris <= 0) return 'CLOSE';
  const f = stopOf(iris);
  return `F ${f < 10 ? f.toFixed(1) : Math.round(f)}`;
}

/** Common to all devices: a deck with controls, found by boxes in its own coordinates. */
class Device implements Touchable {
  readonly controls = new Map<string, Control>();
  constructor(readonly id: string, readonly root: Group, private deck: Group, readonly station: StationId, private onHover: (key: string | null) => void) {}
  private inv = new Matrix4(); private ray = new Ray(); private at = new Vector3();
  add(key: string, x: number, z: number, w: number, d: number, h: number, c: Omit<Control, 'box'>, y = 0) {
    this.controls.set(key, { ...c, box: new Box3(new Vector3(x - w / 2, y, z - d / 2), new Vector3(x + w / 2, y + h, z + d / 2)) });
  }
  pick(rc: Raycaster): Hit | null {
    this.ray.copy(rc.ray).applyMatrix4(this.inv.copy(this.deck.matrixWorld).invert());
    let key = '', dist = Infinity;
    for (const [n, c] of this.controls) {
      if (!this.ray.intersectBox(c.box, this.at)) continue;
      const d = this.at.distanceTo(this.ray.origin); // the devices are not scaled: local length = world length
      if (d < dist) { dist = d; key = n; }
    }
    return key && dist <= rc.far ? { part: this, key, dist } : null;
  }
  label(key: string) { return this.controls.get(key)?.label() ?? ''; }
  kind(key: string) { return this.controls.get(key)?.kind ?? 'press'; }
  down(key: string) { this.controls.get(key)?.down?.(); }
  drag(key: string, dx: number, dy: number) { this.controls.get(key)?.drag?.(dx, dy); }
  up(key: string) { this.controls.get(key)?.up?.(); }
  step(key: string, n: number) { const c = this.controls.get(key); if (c?.step) c.step(n); else if (n > 0) { c?.down?.(); c?.up?.(); } }
  hover(key: string | null) { this.onHover(key); }
  where(key: string, out: Vector3): Vector3 | null { const c = this.controls.get(key); if (!c) return null; c.box.getCenter(out); if (c.front) out.z = c.box.max.z; return out.applyMatrix4(this.deck.matrixWorld); }
}

const place = (g: Group, p: Place3) => { g.position.set(...(p.p as [number, number, number])); g.rotation.y = p.yaw; };
const TALLY: Record<Lamp, GlowName> = { air: 'red', preview: 'green', off: 'off' };

export interface Devices extends Part {
  /** controls the mission needs get an amber ring; null = none is marked */
  setUsable(ids: readonly ControlId[] | null): void;
  /** makes one key blink, e.g. "mixer/fn:cut" (device id / key) */
  highlight(key: string | null): void;
  /** The moving control itself, separate from the enlarged hit area. */
  contact(key: string): Contact | null;
  /** middle of a control in the world, e.g. "rcp/iris:cam2" */
  keyPosition(key: string, out: Vector3): Vector3 | null;
  /** key clicks for the sound: which kind of thing was moved */
  onSound: ((what: 'key' | 'knob' | 'bar', down: boolean) => void) | null;
}

export async function createDevices(store: Store, env: Texture | null = null): Promise<Devices> {
  // the lettering is drawn once, so the font has to be there
  if (document.fonts) await Promise.all([document.fonts.load(font(1, 700)), document.fonts.load(font(1, 600))]).catch(() => undefined);
  const root = new Group(), all: Device[] = [], trash: { dispose(): void }[] = [];
  let sound: Devices['onSound'] = null, blink = 0, lit: string | null = null, usable: readonly ControlId[] | null = null;
  const click = (what: 'key' | 'knob' | 'bar', down = true) => sound?.(what, down);

  // ---------------------------------------------------------------- vision mixer
  const M = DEVICE_AT.mixer, COLS: SourceId[] = ['cam1', 'cam2', 'cam3', 'cam4', 'line1', 'line2', 'gfx', 'bars', 'black', 'lyrics'];
  const col = (i: number) => -40.6 + i * 5.2, keys: KeyDef[] = [];
  COLS.forEach((s, i) => {
    keys.push({ id: `aux:${s}`, x: col(i), z: -11.2, w: 4.7, d: 2.8, text: SHORT[s], size: 0.95 });
    keys.push({ id: `pgm:${s}`, x: col(i), z: 2.2, w: 4.7, d: 4.7, text: SHORT[s], size: 1.15 });
    keys.push({ id: `pvw:${s}`, x: col(i), z: 11.8, w: 4.7, d: 4.7, text: SHORT[s], size: 1.15 });
  });
  const FN: [string, number, number, number, number, string][] = [
    ['fn:mix', 13.6, -11.2, 4.7, 2.8, 'MIX'], ['fn:wipe', 18.8, -11.2, 4.7, 2.8, 'WIPE'], ['fn:dip', 24, -11.2, 4.7, 2.8, 'DIP'],
    ...mix.RATES.map((r, i): [string, number, number, number, number, string] => [`rate:${r}`, 13.6 + i * 5.2, -5.1, 4.7, 2.8, `${r} F`]),
    ['fn:bg', 15, 2.2, 6.2, 4.7, 'BKGD'], ['fn:key', 22.6, 2.2, 6.2, 4.7, 'KEY 1'], ['fn:cut', 15, 11.8, 6.2, 4.7, 'CUT'], ['fn:auto', 22.6, 11.8, 6.2, 4.7, 'AUTO'],
    ['fn:keyCut', 41.4, -11.2, 4.7, 2.8, 'KEY CUT'], ['fn:keyAuto', 41.4, -7.2, 4.7, 2.8, 'KEY AUTO'], ['fn:dsk', 41.4, 2.2, 4.7, 4.7, 'DSK\nLOGO'], ['fn:ftb', 41.4, 11.8, 4.7, 4.7, 'FTB'],
  ];
  for (const [id, x, z, w, d, text] of FN) keys.push({ id, x, z, w, d, text, size: w > 6 ? 1.35 : 1 });
  const BAR = { x: 32, near: 12.4, far: -11.6 };
  const mixHouse = housing(M.w, M.d, 3.4, M.tilt, env, (c) => {
    c.textAlign = 'left'; c.font = font(0.95, 700);
    const row = (text: string, z: number, colour: string) => { c.fillStyle = colour; c.fillRect(-43.4, z - 0.42, 0.34, 0.84); c.fillStyle = '#d6dade'; c.fillText(text, -42.6, z); };
    row('AUX', -14.6, '#c9ced3'); row('PROGRAM', -1.4, '#ff4a3a'); row('PRESET', 8.2, '#3ddc7a');
    c.fillText('TRANSITION', 11.2, -14.6); c.fillText('FRAMES', 11.2, -8.1); c.fillText('NEXT', 11.9, -1.7); c.fillText('KEYER', 39, -14.6);
    c.strokeRect(-43.9, -16.2, 53.4, 32.4); c.strokeRect(10.6, -16.2, 17.2, 32.4); c.strokeRect(28.6, -16.2, 8.9, 32.4); c.strokeRect(38.3, -16.2, 6.2, 32.4);
    c.fillStyle = '#0a0b0c'; c.beginPath(); c.roundRect(BAR.x - 0.45, BAR.far - 0.8, 0.9, BAR.near - BAR.far + 1.6, 0.45); c.fill();
    c.fillStyle = '#d6dade'; for (let i = 0; i <= 10; i++) c.fillRect(BAR.x + 2.4, BAR.far + ((BAR.near - BAR.far) * i) / 10 - 0.04, i % 5 ? 0.6 : 1.1, 0.08);
    c.textAlign = 'right'; c.font = font(0.9, 700); c.fillText('MIX / EFFECT 1', 44.3, 18.6);
    c.textAlign = 'left'; c.font = font(1.5, 800); c.fillText('lz.', -43.6, 18.5);
  });
  place(mixHouse.root, M);
  const mixKeys = new KeyBank(keys, env), info = new Display(34, 3.4, -27, -19, 34), times = new Display(15.6, 3.4, 19.2, -19, 34);
  mixHouse.deck.add(mixKeys.root, info.root, times.root);
  // the T-bar: an arm in the slot with a bar across
  const barArm = new Group(), alu = new MeshStandardMaterial({ color: 0xb9bec4, roughness: 0.32, metalness: 0.9, envMap: env }), grip = new MeshStandardMaterial({ color: 0x141518, roughness: 0.55, metalness: 0.1, envMap: env });
  { const arm = new Mesh(new RoundedBoxGeometry(0.7, 4.2, 1.5, 2, 0.2), alu), across = new Mesh(new CylinderGeometry(0.8, 0.8, 5, 28).rotateZ(Math.PI / 2), grip), ends = new Mesh(new CylinderGeometry(0.86, 0.86, 5.5, 28).rotateZ(Math.PI / 2), alu);
    arm.position.y = 1.7; across.position.y = 3.9; ends.position.y = 3.9; ends.scale.set(1, 0.86, 0.86); barArm.add(arm, across, ends); trash.push(arm.geometry, across.geometry, ends.geometry, alu, grip); }
  mixHouse.deck.add(barArm);
  /** The bar stays where a transition ended: the next one runs the other way. */
  let flipped = false;
  const mixer = new Device('mixer', mixHouse.root, mixHouse.deck, 'mixer', (key) => mixKeys.hover(key));
  const setMixer = (n: GameState['mixer'], what: string) => { if (n === store.s.mixer) return; if (store.s.mixer.pos > 0 && n.pos === 0 && !what.startsWith('back')) flipped = !flipped; store.s.mixer = n; store.changed('mixer', what); };
  const fn: Record<string, [() => GameState['mixer'], () => string]> = {
    'fn:mix': [() => mix.setStyle(store.s.mixer, 'mix'), () => k('fn.mix')], 'fn:wipe': [() => mix.setStyle(store.s.mixer, 'wipe'), () => k('fn.wipe')], 'fn:dip': [() => mix.setStyle(store.s.mixer, 'dip'), () => k('fn.dip')],
    'fn:bg': [() => mix.toggleNext(store.s.mixer, 'bg'), () => k('fn.bg')], 'fn:key': [() => mix.toggleNext(store.s.mixer, 'key'), () => k('fn.key')],
    'fn:cut': [() => mix.cut(store.s.mixer), () => k('fn.cut')], 'fn:auto': [() => mix.auto(store.s.mixer), () => k('fn.auto')],
    'fn:keyCut': [() => mix.keyCut(store.s.mixer), () => k('fn.keyCut')], 'fn:keyAuto': [() => mix.keyAuto(store.s.mixer), () => k('fn.keyAuto')],
    'fn:dsk': [() => mix.dskAuto(store.s.mixer), () => k('fn.dsk')], 'fn:ftb': [() => mix.fadeToBlack(store.s.mixer), () => k('fn.ftb')],
  };
  for (const s of COLS) {
    fn[`pgm:${s}`] = [() => mix.punch(store.s.mixer, s), () => k('pgm', { src: nameOf(s) })];
    fn[`pvw:${s}`] = [() => mix.prepare(store.s.mixer, s), () => k('pvw', { src: nameOf(s) })];
    fn[`aux:${s}`] = [() => mix.setAux(store.s.mixer, s), () => k('aux', { src: nameOf(s) })];
  }
  for (const r of mix.RATES) fn[`rate:${r}`] = [() => mix.setRate(store.s.mixer, r), () => k('fn.rate', { n: r })];
  for (const d of keys) mixer.add(d.id, d.x, d.z, d.w + 0.5, d.d + 0.5, 1.3, {
    kind: 'press', label: fn[d.id][1], down: () => { mixKeys.press(d.id, true); click('key'); setMixer(fn[d.id][0](), d.id); }, up: () => { mixKeys.press(d.id, false); click('key', false); },
  });
  const barZ = (m: GameState['mixer']) => { const at = flipped ? 1 - m.pos : m.pos; return BAR.near + (BAR.far - BAR.near) * at; };
  const pull = (by: number) => {
    const m = store.s.mixer, at = Math.max(0, Math.min(1, (flipped ? 1 - m.pos : m.pos) + by)), pos = flipped ? 1 - at : at;
    setMixer(mix.bar(m, pos), pos <= 0 ? 'back' : 'bar');
  };
  mixer.add('bar', BAR.x, 0, 6.4, 3.4, 5.2, { kind: 'slide', label: () => k('fn.bar'), down: () => { setMixer(mix.bar(store.s.mixer, store.s.mixer.pos), 'back'); click('bar'); }, drag: (_dx, dy) => pull(-dy / 130), up: () => click('bar', false), step: (n) => pull((flipped ? -n : n) * 0.08) });
  const barBox = mixer.controls.get('bar')!.box;
  all.push(mixer); root.add(mixHouse.root); trash.push(mixHouse, mixKeys, info, times);

  // ---------------------------------------------------------------- router
  const R = DEVICE_AT.router, rk: KeyDef[] = [];
  OUTPUTS.forEach((o, i) => rk.push({ id: `out:${o}`, x: -20.6 + i * 5.6, z: -2.7, w: 5, d: 2.7, text: OUT_SHORT[o], size: 0.9 }));
  INPUTS.forEach((s, i) => rk.push({ id: `in:${s}`, x: -20.8 + (i % 8) * 4.45, z: i < 8 ? 2.7 : 6.4, w: 3.95, d: 3, text: SHORT[s], size: 0.95 }));
  rk.push({ id: 'take', x: 18.6, z: 5, w: 7.2, d: 5.4, text: 'TAKE', size: 1.7 }, { id: 'lock', x: 16.6, z: -2.7, w: 3.8, d: 2.7, text: 'LOCK', size: 0.9 }, { id: 'clear', x: 21, z: -2.7, w: 3.8, d: 2.7, text: 'CLEAR', size: 0.9 });
  const rHouse = housing(R.w, R.d, 2.6, R.tilt, env, (c) => {
    c.textAlign = 'left'; c.font = font(0.8, 700); c.fillText('DESTINATION', -23.2, -5.2); c.fillText('SOURCE', -23.2, 0.55);
    c.strokeRect(-23.6, -0.1, 36.1, 8.5); c.strokeRect(14, 1.6, 9.4, 6.8);
  });
  place(rHouse.root, R);
  const rKeys = new KeyBank(rk, env), rInfo = new Display(46, 2.3, 0, -7.9, 36);
  rHouse.deck.add(rKeys.root, rInfo.root);
  const router = new Device('router', rHouse.root, rHouse.deck, 'router', (key) => rKeys.hover(key));
  const setRouter = (n: GameState['router'], what: string) => { if (n !== store.s.router) { store.s.router = n; store.changed('router', what); } };
  for (const d of rk) router.add(d.id, d.x, d.z, d.w + 0.5, d.d + 0.5, 1.3, {
    kind: 'press',
    label: () => {
      const r = store.s.router, [a, b] = d.id.split(':');
      return a === 'out' ? k('r.out', { out: outName(b as OutputId), src: nameOf(r.out[b as OutputId]) }) : a === 'in' ? k('r.in', { src: r.names[b as InputId] ?? nameOf(b as InputId) }) : k(`r.${a}`, { out: outName(r.ask.out) });
    },
    down: () => { rKeys.press(d.id, true); click('key'); setRouter(rt.press(store.s.router, d.id), d.id); }, up: () => { rKeys.press(d.id, false); click('key', false); },
  });
  all.push(router); root.add(rHouse.root); trash.push(rHouse, rKeys, rInfo);

  // ---------------------------------------------------------------- camera panels
  const C = DEVICE_AT.rcp, ck: KeyDef[] = [], kd: KnobDef[] = [], unit = (i: number) => (i - 1.5) * 14.2;
  const KNOBS: [ControlId, string, number, number][] = [
    ['whiteR', 'WHITE R', 0xb3261b, 1], ['whiteB', 'WHITE B', 0x2350b8, 1], ['blackR', 'BLACK R', 0xb3261b, 2], ['blackB', 'BLACK B', 0x2350b8, 2],
    ['masterGamma', 'GAMMA', 0x6b7076, 0], ['knee', 'KNEE', 0x6b7076, 0], ['saturation', 'SAT', 0x6b7076, 0], ['hue', 'HUE', 0x6b7076, 0],
  ];
  const share = (c: ControlId, v: number) => (v - RANGE[c].min) / (RANGE[c].max - RANGE[c].min), knobX = (i: number, n: number) => unit(i) - 4.95 + (n % 4) * 3.3;
  const knobAt = (i: number, n: number, row: number) => ({x: row ? unit(i) + (n % 2 ? 3.3 : -3.3) : knobX(i,n), z: -3.8 + row * 3.5});
  const LEVER = { shut: 16, open: 7.4 }, FUNCS = ['pvw', 'fine', 'cap', 'call'] as const;
  CAMS.forEach((cam, i) => {
    ck.push({ id: `hand:${cam}`, x: unit(i), z: -16.8, w: 12.8, d: 2.7, text: String(i + 1), size: 2.1 });
    FUNCS.forEach((f, n) => ck.push({ id: `${f}:${cam}`, x: knobX(i, n), z: -7.5, w: 2.9, d: 2.1, text: { pvw: 'PVW', fine: 'FINE', cap: 'CAP', call: 'CALL' }[f], size: 0.8 }));
    KNOBS.forEach(([c, , tint, row], n) => kd.push({ id: `${c}:${cam}`, ...knobAt(i, n, row), r: 0.98, tint, centre: c === 'knee' ? 0 : share(c, RANGE[c].centre) }));
  });
  const originalShell = await loadClassicShell(env); if (originalShell) trash.push(originalShell);
  const cHouse = housing(C.w, C.d, 3, C.tilt, env, (c) => {
    CAMS.forEach((_, i) => {
      const x = unit(i);
      c.fillStyle = '#d6dade'; c.strokeRect(x - 6.8, -18.6, 13.6, 37.2);
      c.font = font(0.65, 700); KNOBS.forEach(([id, name, , row], n) => { const p = knobAt(i,n,row); c.fillStyle = id.endsWith('R') ? '#ff7770' : id.endsWith('B') ? '#82b9ff' : '#d6dade'; c.fillText(name,p.x,p.z + 1.45); });
      c.fillStyle = '#0a0b0c'; c.beginPath(); c.roundRect(x - 0.6, LEVER.open - 1.1, 1.2, LEVER.shut - LEVER.open + 2.2, 0.6); c.fill();
      c.fillStyle = '#d6dade'; c.textAlign = 'right';
      for (const [v, text] of [[0, 'C'], [64, '16'], [96, '11'], [128, '8'], [160, '5.6'], [192, '4'], [224, '2.8'], [255, '2']] as const) { const z = LEVER.shut + (LEVER.open - LEVER.shut) * (v / 255); c.fillText(text, x - 3.6, z); c.fillRect(x - 3.3, z - 0.035, 0.7, 0.07); }
      c.textAlign = 'left'; c.fillText('IRIS', x - 6.3, 17.7); c.textAlign = 'right'; c.fillText('M.BLACK', x + 6.3, 17.7); c.textAlign = 'center';
    });
  }, !!originalShell);
  if (originalShell) CAMS.forEach((_,i) => { const shell = originalShell.clone(); shell.position.x = unit(i); cHouse.deck.add(shell); });
  place(cHouse.root, C);
  const classic = await loadClassicParts(); if (classic) trash.push(classic);
  const cKeys = new KeyBank(ck, env), cKnobs = new KnobBank(kd, env, classic), shows = CAMS.map((_, i) => new Display(11.9, 3.9, unit(i), -11.8, 30));
  // The original tutorial console has a continuous camera legend on the front lip.
  // Keep the four camera numbers legible from a low seat, even with a hand on the lever.
  const legend = new Display(C.w - 2, 1.95, 0, 0, 32);
  legend.root.name = 'rcp-front-tally';
  legend.root.position.set(0, 1.55, C.d / 2);
  legend.root.rotation.x = Math.PI / 2 - 0.13;
  cHouse.root.add(legend.root);
  trash.push(legend);
  const balances = CAMS.map((_, i) => {const d = new Display(3.35, 7.0, unit(i)+4.55, 12.6, 48); d.root.name = 'rcp-balance-readout'; return d;});
  cHouse.deck.add(cKeys.root, cKnobs.root, ...shows.map((d) => d.root), ...balances.map(d=>d.root));
  const rcp = new Device('rcp', cHouse.root, cHouse.deck, 'rcp', (key) => { cKeys.hover(key); cKnobs.hover(key); held.hover = key; });
  const held = { hover: null as string | null }, fine: Partial<Record<CamId, boolean>> = {}, rest = { v: 0 };
  /** pushed down: how deep the lever is and how far the hand has moved since */
  const push = Object.fromEntries(CAMS.map((c) => [c, { down: false, depth: 0, moved: 0 }])) as Record<CamId, { down: boolean; depth: number; moved: number }>;
  /** camera to the shading monitor and to LZ Scopes: key PVW and a push on the iris lever */
  const preview = (cam: CamId, by: string) => { hand(cam); setRouter(rt.connect(rt.connect(store.s.router, 'monitor', cam), 'scope', cam), `${by}:${cam}`); };
  const levers = CAMS.map((cam, i) => {
    const g = new Group(), dark = new MeshStandardMaterial({ color: 0x1a1c1f, roughness: 0.4, metalness: 0.6, envMap: env, flatShading: true }), ring = new MeshStandardMaterial({ color: 0x5b6167, roughness: 0.36, metalness: 0.9, envMap: env, flatShading: true });
    const collarG = new CylinderGeometry(2.05, 2.2, 1.25, 44), knobG = new CylinderGeometry(1.55, 1.25, 2.7, 36), topMat = new MeshBasicMaterial({ color: 0x2a2d31, toneMapped: false }), topG = new CylinderGeometry(1.12, 1.12, 0.12, 36), markG = new RoundedBoxGeometry(0.2, 0.1, 0.8, 1, 0.04), mark = new MeshBasicMaterial({ color: 0xf2f4f6 });
    const collar = new Group(), a = new Mesh(collarG, ring), b = new Mesh(markG, mark), knob = new Mesh(knobG, dark), top = new Mesh(topG, topMat), post = new Mesh(new CylinderGeometry(0.5, 0.5, 2, 16), ring);
    a.position.y = 1.25; b.position.set(0, 1.9, -1.75); collar.add(a, b); post.position.y = 0.6; knob.position.y = 3.5; top.position.y = 4.87; g.add(post, collar, knob, top);
    if (classic) {
      // Original engraved grip, with the current independent black collar and live tally kept underneath.
      knob.visible = post.visible = false; const historic = classic.lever(); historic.position.y = 0.02; g.add(historic);
      top.position.y = 5.01; top.scale.set(0.52, 1, 0.52); // small live indicator, do not cover the original grip
    }
    g.position.x = unit(i); cHouse.deck.add(g); trash.push(collarG, knobG, topG, markG, dark, ring, topMat, mark, post.geometry);
    return { cam, g, collar, topMat, z: LEVER.shut };
  });
  const hand = (cam: CamId) => { if (store.s.hand !== cam) { store.s.hand = cam; store.changed('hand', cam); } };
  const turn = (cam: CamId, c: ControlId, by: number) => {
    const u = store.s.ccu[cam], v = clampControl(c, u.controls[c] + by);
    hand(cam);
    if (v === u.controls[c]) return;
    u.controls = { ...u.controls, [c]: v }; click('knob'); store.changed('ccu', `${cam}:${c}`);
  };
  /** Slow movement is fine, fast movement coarse; what is less than a step waits for the next movement. */
  const travel = (cam: CamId, c: ControlId, px: number, gain: number) => {
    rest.v += px * gain * (fine[cam] ? 0.25 : Math.abs(px) > 14 ? 2 : 1);
    const n = Math.trunc(rest.v); if (n) { rest.v -= n; turn(cam, c, n); }
  };
  const control = (cam: CamId, i: number, c: ControlId, gain: number, axis: (dx: number, dy: number) => number): Omit<Control, 'box'> => ({
    kind: c === 'iris' ? 'slide' : 'turn', label: () => k('c.turn', { n: i + 1, what: controlName(c), value: c === 'iris' ? fNumber(store.s.ccu[cam].controls.iris) : knobText(c, store.s.ccu[cam].controls[c]) }),
    down: () => { rest.v = 0; hand(cam); }, drag: (dx, dy) => travel(cam, c, axis(dx, dy), gain), step: (n) => turn(cam, c, n * (fine[cam] || c === 'hue' ? 1 : c === 'iris' ? 3 : 2)),
  });
  CAMS.forEach((cam, i) => {
    const act: Record<string, () => void> = {
      hand: () => hand(cam),
      pvw: () => preview(cam, 'pvw'),
      fine: () => { fine[cam] = !fine[cam]; },
      cap: () => { hand(cam); store.s.ccu[cam].cap = !store.s.ccu[cam].cap; store.changed('ccu', `${cam}:cap`); },
      call: () => store.changed('hand', `call:${cam}`),
    };
    for (const f of ['hand', ...FUNCS]) {
      const id = `${f}:${cam}`, d = ck.find((x) => x.id === id)!;
      rcp.add(id, d.x, d.z, d.w + 0.3, d.d + 0.4, 1.3, { kind: 'press', label: () => k(`c.${f}`, { n: i + 1 }), down: () => { cKeys.press(id, true); click('key'); act[f](); }, up: () => { cKeys.press(id, false); click('key', false); } });
    }
    for (const d of kd.filter((x) => x.id.endsWith(cam))) { const c = d.id.split(':')[0] as ControlId; rcp.add(d.id, d.x, d.z, 3.2, 3.4, 2, control(cam, i, c, c === 'hue' ? 0.2 : 0.5, (dx, dy) => dx - dy)); }
    // as on real panels: a push on the lever shows this camera, pulling it moves the iris
    const iris = control(cam, i, 'iris', 0.9, (_dx, dy) => -dy), p = push[cam];
    rcp.add(`iris:${cam}`, unit(i), LEVER.shut, 3.6, 3.6, 2.9, {
      ...iris, label: () => `${iris.label()} · ${k('c.push')}`,
      down() { iris.down?.(); p.down = true; p.moved = 0; click('key'); },
      drag(dx, dy) { p.moved += Math.abs(dx) + Math.abs(dy); if (p.moved > 4) { p.down = false; iris.drag?.(dx, dy); } },
      up() { if (p.down) preview(cam, 'push'); p.down = false; click('key', false); },
    }, 2.3);
    rcp.add(`masterBlack:${cam}`, unit(i), LEVER.shut, 4.6, 4.6, 2.2, { ...control(cam, i, 'masterBlack', 0.35, (dx) => dx), front: true });
  });
  all.push(rcp); root.add(cHouse.root); trash.push(cHouse, cKeys, cKnobs, ...shows, ...balances);

  // ---------------------------------------------------------------- every frame
  const lampOf = (on: boolean, glow: GlowName = 'white') => (on ? glow : 'off');
  function paint(s: Readonly<GameState>) {
    const m = s.mixer, r = s.router, air = mix.tallies(m, r), on = blink % 0.6 < 0.36, toAir = r.out.tx === 'pgm' || r.out.tx === 'clean';
    for (const c of COLS) {
      // an amber programme key: chosen, but this mixer does not feed the transmitter
      mixKeys.light(`pgm:${c}`, m.pgm === c || (m.pos > 0 && m.next.bg && m.pvw === c) ? (toAir ? 'red' : 'amber') : 'off', m.pgm === c ? 1 : 0.75);
      mixKeys.light(`pvw:${c}`, lampOf(m.pvw === c && !(m.pos > 0 && m.next.bg), 'green')); mixKeys.light(`aux:${c}`, lampOf(m.aux === c), 0.8);
    }
    for (const x of mix.STYLES) mixKeys.light(`fn:${x}`, lampOf(m.style === x, 'amber'), 0.8);
    for (const x of mix.RATES) mixKeys.light(`rate:${x}`, lampOf(m.rate === x, 'amber'), 0.8);
    mixKeys.light('fn:bg', lampOf(m.next.bg, 'amber')); mixKeys.light('fn:key', lampOf(m.next.key, 'amber'));
    mixKeys.light('fn:auto', lampOf(m.auto, 'red'));
    mixKeys.light('fn:keyCut', lampOf(m.key, 'red')); mixKeys.light('fn:keyAuto', lampOf(m.keyPos > 0 && m.keyPos < 1, 'red'));
    mixKeys.light('fn:dsk', lampOf(m.dskPos > 0, 'red')); mixKeys.light('fn:ftb', lampOf(m.ftb > 0 && (m.ftb < 1 || on), 'red'));
    barArm.position.set(BAR.x, 0, barZ(m)); barBox.min.z = barZ(m) - 1.8; barBox.max.z = barZ(m) + 1.8;
    info.show(`${m.pgm} ${m.pvw} ${m.key}`, (c, w, h) => {
      const field = (x: number, name: string, colour: string, text: string) => { c.fillStyle = colour; c.fillRect(x, 0.5, 0.25, h - 1); c.textAlign = 'left'; c.font = font(0.85); c.fillStyle = '#8d949b'; c.fillText(name, x + 0.7, 1); c.font = font(1.45, 700); c.fillStyle = '#eef1f4'; c.fillText(text, x + 0.7, 2.35); };
      field(0.7, 'PROGRAM', '#ff4a3a', SHORT[m.pgm]); field(w * 0.36, 'PRESET', '#3ddc7a', SHORT[m.pvw]); field(w * 0.7, 'KEY 1', m.key ? '#ff4a3a' : '#3a4046', m.key ? 'ON' : 'OFF');
    });
    times.show(`${m.style} ${m.rate} ${m.pos.toFixed(2)}`, (c, w, h) => {
      c.textAlign = 'left'; c.font = font(1.25, 700); c.fillStyle = '#ffb648'; c.fillText(m.style.toUpperCase(), 0.6, 1.15); c.textAlign = 'right'; c.fillText(`${m.rate} F`, w - 0.6, 1.15);
      c.fillStyle = '#262b30'; c.fillRect(0.6, h - 1.1, w - 1.2, 0.5); c.fillStyle = '#ffb648'; c.fillRect(0.6, h - 1.1, (w - 1.2) * m.pos, 0.5);
    });
    const look: Record<rt.KeyLight, [GlowName, number]> = { off: ['off', 0], on: ['green', 0.9], chosen: ['amber', 1], blink: ['white', on ? 0.95 : 0.15], locked: ['red', 0.35] };
    for (const d of rk) { const [g, l] = look[rt.light(r, d.id)]; rKeys.light(d.id, g, l); }
    const no = rt.refused(r);
    rInfo.show(`${r.ask.out} ${r.out[r.ask.out]} ${r.ask.in} ${no} ${no && on}`, (c, w, h) => {
      c.font = font(1.25, 700); c.textAlign = 'left'; c.fillStyle = '#ffb648'; c.fillText(OUT_SHORT[r.ask.out], 0.7, h / 2 + 0.05);
      c.fillStyle = '#8d949b'; c.fillText('◀', w * 0.3, h / 2 + 0.05); c.fillStyle = '#3ddc7a'; c.fillText(SHORT[r.out[r.ask.out]], w * 0.37, h / 2 + 0.05);
      if (r.ask.in) { c.fillStyle = no ? '#ff4a3a' : '#eef1f4'; c.fillText(no ? (on ? 'LOCKED' : '') : `→ ${SHORT[r.ask.in]} ?`, w * 0.66, h / 2 + 0.05); }
    });
    legend.show(CAMS.map(id => air[id]).join('/') + s.hand, (c, w) => {
      c.textAlign = 'center';
      c.font = font(0.9, 700);
      CAMS.forEach((id, i) => {
        const x = w / 2 + unit(i);
        c.fillStyle = s.hand === id ? '#fff' : '#c4ccd4';
        c.fillText('CAM 0' + (i + 1), x, 0.6);
        c.fillStyle = air[id] === 'air' ? '#ff5042' : air[id] === 'preview' ? '#59f39b' : '#242b32';
        c.fillRect(x - 4.9, 1.24, 9.8, 0.48);
      });
    });
    CAMS.forEach((cam, i) => {
      const u = s.ccu[cam], v = u.controls, mine = s.hand === cam;
      cKeys.light(`hand:${cam}`, air[cam] === 'off' && mine ? 'white' : TALLY[air[cam]], air[cam] === 'off' ? 0.35 : 1);
      cKeys.light(`pvw:${cam}`, lampOf(r.out.scope === cam && r.out.monitor === cam, 'green')); cKeys.light(`fine:${cam}`, lampOf(!!fine[cam], 'amber')); cKeys.light(`cap:${cam}`, lampOf(u.cap, 'red')); cKeys.light(`call:${cam}`, 'off');
      for (const [c] of KNOBS) { cKnobs.set(`${c}:${cam}`, share(c, v[c])); cKnobs.need(`${c}:${cam}`, mine && !!usable?.includes(c)); }
      const l = levers[i], z = LEVER.shut + (LEVER.open - LEVER.shut) * share('iris', v.iris), box = rcp.controls.get(`iris:${cam}`)!.box, low = rcp.controls.get(`masterBlack:${cam}`)!.box;
      const deep = push[cam]; deep.depth += ((deep.down ? 0.55 : 0) - deep.depth) * 0.4; l.g.position.y = -deep.depth;
      l.g.position.z = z; l.g.rotation.x = -(share('iris', v.iris) - 0.5) * 0.32; l.collar.rotation.y = -(share('masterBlack', v.masterBlack) - 0.5) * 4.7;
      l.topMat.color.set(air[cam] === 'air' ? 0xff3a28 : air[cam] === 'preview' ? 0x2fd36b : mine && (usable?.includes('iris') || held.hover === `iris:${cam}`) ? 0xd99a3a : 0x3a3f45);
      box.min.z = z - 1.8; box.max.z = z + 1.8; low.min.z = z - 2.3; low.max.z = z + 2.3;
      balances[i].show(`${v.whiteR} ${v.whiteB} ${v.blackR} ${v.blackB}`, (c,w) => {
        c.textAlign = 'center'; c.font = font(0.61,700); c.fillStyle = '#d6dade'; c.fillText('WHITE',w/2,0.65); c.fillText('BLACK',w/2,3.8);
        for (const [id,y,colour] of [['whiteR',1.55,'#ff7770'],['whiteB',2.45,'#82b9ff'],['blackR',4.7,'#ff7770'],['blackB',5.6,'#82b9ff']] as const) {
          c.textAlign='left'; c.fillStyle=colour; c.fillText(id.endsWith('R')?'R':'B',0.28,y); c.textAlign='right'; c.fillText(knobText(id,v[id]),w-0.28,y);
        }
      });
      shows[i].show(`${v.iris} ${v.masterBlack} ${u.cap} ${u.dead} ${u.make} ${mine}`, (c, w, h) => {
        c.textAlign = 'left'; c.font = font(1.7, 700); c.fillStyle = u.dead ? '#ff4a3a' : '#eef1f4'; c.fillText(u.dead ? 'NO SIGNAL' : u.cap ? 'CAPPED' : fNumber(v.iris), 0.55, 1.25);
        c.font = font(0.85); c.fillStyle = '#8d949b'; c.fillText('M.BLACK', 0.55, h - 0.85); c.fillStyle = '#eef1f4'; c.fillText(knobText('masterBlack', v.masterBlack), 5, h - 0.85);
        c.textAlign = 'right'; c.fillStyle = '#8d949b'; c.fillText(`TYPE ${u.make}`, w - 0.5, h - 0.85); if (mine) { c.fillStyle = '#ffb648'; c.fillRect(w - 1.3, 0.6, 0.7, 0.7); }
      });
    });
    if (lit) { const [dev, key] = lit.split('/'), bank = { mixer: mixKeys, router: rKeys, rcp: cKeys }[dev]; if (on) bank?.light(key, 'blue', 0.8); }
  }

  return {
    root, blocks: [], touch: all,
    get onSound() { return sound; }, set onSound(f) { sound = f; },
    setUsable(ids) { usable = ids; }, highlight(key) { lit = key; },
    contact(key) {
      const [dev, name] = key.split('/');
      if (!name) return null;
      if (dev === 'mixer') return name === 'bar' ? contact(barArm, 'bar', new Vector3(0, 3.9, 0), 0.8) : mixKeys.surface(name);
      if (dev === 'router') return rKeys.surface(name);
      if (dev !== 'rcp') return null;
      const [control, id] = name.split(':'), lever = levers.find(l => l.cam === id);
      if (lever && control === 'iris') return contact(lever.g, 'iris', new Vector3(0, 3.9, 0), 1.55);
      if (lever && control === 'masterBlack') return contact(lever.g, 'collar', new Vector3(0, 1.25, 0), 2.15, lever.collar.rotation.y);
      return cKnobs.surface(name) ?? cKeys.surface(name);
    },
    keyPosition(key, out) { const [dev, name] = key.split('/'); return all.find((d) => d.id === dev)?.where(name, out) ?? null; },
    update(dt, s) {
      blink += dt;
      setMixer(mix.step(store.s.mixer, dt), 'run');
      paint(s);
      mixKeys.update(dt); rKeys.update(dt); cKeys.update(dt); cKnobs.update(dt);
    },
    dispose() { for (const x of trash) x.dispose(); root.removeFromParent(); },
  };
}
/** Every control of a camera panel, for tests and the help. */
export const PANEL_CONTROLS = CONTROL_IDS;
