// Shading simulator, the game: puts the parts together – building, people, pictures, devices, laptop with
// the real LZ Scopes, missions, player. The parts do not know each other; what connects them is in here.

import { studioPracticals } from './practicals';
import { Engine } from '@babylonjs/core/Engines/engine';
import { filmView } from './film';
import { Color, HemisphereLight, Mesh, NeutralToneMapping, PMREMGenerator, PerspectiveCamera, Quaternion, Raycaster, Scene, Vector2, Vector3, WebGLRenderer, type Object3D } from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { lang, t, type Key } from '../i18n';
import { h } from '../ui/dom';
import type { LaptopGuide, LaptopMeasureScope } from '../simFeed';
import { dimDecor, plainLight } from './plain';
import { cableRepair } from './player/repair';
import { CAMS, CREW_AT, DEVICE_AT, FLOOR, LAYER, STATIONS, plugOf, type AreaId, type Block, type CamId, type Footage, type Hit, type MissionCard, type MissionRun, type Speaker, type StationId, type Store, type Touchable, type V3 } from './contract';
import { held as heldChart, mounted, patterns, put as putChart, rackX, take as takeChart } from './studio/charts';
import { createDevices } from './devices';
import { createCoffee } from './coffee';
import * as mx from './devices/mixer';
import { connect } from './devices/router';
import { createFeeds, screenMaterial, type Concert } from './feeds';
import { clipped, level } from './judge';
import { createLaptop, type LaptopOptions } from './laptop';
import { laptopView, laptopX, LAPTOP_STEP, canMoveLaptop, seatedLook } from './laptop/layout';
import { cards, freePractice, newGame, startMission, type Results, type Stars } from './missions';
import { createPeople } from './people';
import { laptopContact, type Side } from './people/grip';
import { createHud } from './player/hud';
import { crewPractice } from './crew/practice';
import type { Channel, Command } from './crew/intercom';
import { crewPanel } from './crew/panel';
import { localCrewVoice } from './crew/voice';
import { createSound } from './player/sound';
import { boom, lookDir, playerBodyView, roomAt, speedOf, turnTo, walk, walkerAt, waypoint, type Wish } from './player/walk';
import { createRegie } from './regie';
import { PLATE_H, PLATE_W } from './scene';
import { createStudio } from './studio';
import { asDemand, createFinder, finderBounds, type Demand } from './studio/finder';
import { takeCamera } from './studio/cameraControl';
import { cameraPanel } from './player/cameraPanel';
import { createHall } from './hall';
import { concertPractice, productions, type Production } from './hall/production';

const k = (s: string, p?: Record<string, string | number>) => t(`shplay.${s}` as Key, p);
const SAVE = 'lz-scopes.simulator.game', EYES = 160;
interface Saved { done: Results; female: boolean; muted: boolean; third: boolean }
function load(): Saved {
  const s: Saved = { done: {}, female: false, muted: false, third: true };
  try { const j = JSON.parse(localStorage.getItem(SAVE) ?? '{}'); for (const c of cards({})) { const d = j.done?.[c.id]; if (d && [1, 2, 3].includes(d.stars)) s.done[c.id] = { stars: d.stars, score: Number(d.score) || 0 }; } s.female = !!j.female; s.muted = !!j.muted; s.third = j.third !== false; } catch { /* damaged or no storage: start again */ }
  return s;
}
export interface GameOptions { qualitySwitch?: boolean; onFailure?: (error: unknown) => void; app: LaptopOptions['app']; appUrl: string; footage?: () => Promise<Footage | null>; concert?: () => Promise<Concert | null>; /** without a graphics chip: coarser and without shadows */ light?: boolean }

export async function startGame(host: HTMLElement, opt: GameOptions) {
  if (opt.light) plainLight();
  const saved = load(), save = () => { try { localStorage.setItem(SAVE, JSON.stringify(saved)); } catch { /* private mode */ } };
  const canvas = h('canvas', { class: 'view', tabindex: 0, role: 'application', 'aria-label': k('title') }), renderer = new WebGLRenderer({ canvas, antialias: !opt.light, alpha: true, powerPreference: 'high-performance' });
  renderer.toneMapping = NeutralToneMapping; renderer.shadowMap.enabled = !opt.light; renderer.setClearColor(0x000000, 1); const SHARP = opt.light ? 0.6 : Math.min(devicePixelRatio, 1.5); renderer.setPixelRatio(SHARP);
  // One WebGL context. Babylon schedules the game and composites the player view.
  const engine = new Engine(renderer.getContext(), !opt.light, { doNotHandleContextLost: true, audioEngine: false });
  renderer.resetState();
  const film = filmView(engine, renderer, !opt.light && new URLSearchParams(location.search).get('film') !== 'off');
  const scene = new Scene(), cam = new PerspectiveCamera(58, 1, 3, 3200), env = opt.light ? null : new PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture; scene.background = new Color(0x020203); cam.layers.enable(LAYER.studio);
  const sound = createSound(); sound.muted = saved.muted; const s = newGame(), store: Store = { s, changed: (what, detail) => changed(what, detail) };
  let crew = crewPractice(1), crewMode = false;
  const crewVoice = localCrewVoice(lang); crewVoice.muted = saved.muted;
  const speechStatus = h('small', { role: 'status' });
  const volume = h('input', { type: 'range', min: 0, max: 100, 'aria-label': k('crew.volume') });
  volume.addEventListener('input', () => { crewVoice.volume = Number(volume.value) / 100; });
  const speech = h('div', { class: 'row crew-speech' }, h('label', null, k('crew.volume'), ' ', volume), speechStatus);
  const laptop = createLaptop({ app: opt.app, env }), hud = createHud(canvas, laptop.layer, {
    speech, start: (id) => begin(id),
    // Dispatch the opening call in the user's click, before pointer lock can consume activation.
    go: () => { hud.close(); mission(0); capture(); }, resume: () => { hud.close(); if (!station) capture(); }, menu: () => menu(), hint: () => hint(), review: () => review(), place: (id) => sit(id), stand: () => stand(), use: () => use(), laptopMove: (dir) => moveLaptop(dir), laptopTogether: () => toggleTogether(), resetLook: () => resetLook(),
    who: (f) => { saved.female = f; save(); body(); menu(); }, mute: (on) => { saved.muted = sound.muted = crewVoice.muted = on; save(); menu(); },
  }, opt.appUrl, opt.qualitySwitch ? (opt.light ? 'full' : 'light') : undefined);
  const panel = crewPanel({
    slapstick: on => studio.slapstick.enable(on && crewMode, studioRun?.id), tap: tapOperator,
    enable(on) {
      crew.enable(on && crewMode);
      if (!crew.enabled) { crewVoice.stop(); studio.movePedestal(null); }
    },
    request: crewRequest, volume: v => { crewVoice.volume = v; }});
  function updateSpeech() {
    const message = k('crew.' + crewVoice.state);
    speechStatus.textContent = message;
    volume.value = String(Math.round(crewVoice.volume * 100));
    panel.voice(message, crewVoice.volume);
  }
  updateSpeech(); crewVoice.onVoicesChanged(updateSpeech);
  const sourceButton = h('button', { type: 'button', 'data-production': '', title: k('hall.change'), 'aria-keyshortcuts': 'B',
    onclick: () => changeProduction(desk.active === 'hall' ? 'studio' : 'hall') });
  panel.root.prepend(sourceButton);
  hud.el.append(panel.root);
  host.replaceChildren(hud.el); hud.loading(0.05);

  // ---------------------------------------------------------------- parts
  const people = await createPeople({ env }); hud.loading(0.45);
  const desk = productions(s);
  const localStore = (name: Production): Store => ({ get s() { return desk[name]; }, changed: store.changed });
  const regie = createRegie({ people, env, studioOnAir: () => desk.studio.studio.air, sign: { air: k('air'), off: k('off') } }), studio = createStudio({ people, store: localStore('studio'), env, light: opt.light }); hud.loading(0.7);
  const illuminate = opt.light ? null : studioPracticals(studio.root);
  const venue = createHall(people, localStore('hall'), env, !!opt.light);
  scene.add(venue.corridor, venue.root); venue.root.visible = false;
  const devices = await createDevices(store, env), amb = new HemisphereLight(0xffffff, 0x8a8f98, opt.light ? 4.2 : 0.35); amb.layers.enable(LAYER.studio); amb.layers.enable(LAYER.hall); scene.add(regie.root, studio.root, devices.root, laptop.root, amb); if (opt.light) { dimDecor(scene); scene.add(new HemisphereLight(0xdfe8f2, 0x6a625a, 2)); }
  const footage = await (opt.footage?.() ?? Promise.resolve(null)).catch(() => null); let concert: Concert | null = null;
  const hall: Concert = { w: PLATE_W, h: PLATE_H, frame: (at) => concert?.frame(at) ?? null }; // it arrives later, the show starts without it
  const feeds = createFeeds({ renderer, scene, cams: studio.cams, footage, concert: hall, light: opt.light }); hud.loading(0.9);
  for (const id of CAMS) {
    studio.bindViewfinder(id, screenMaterial(feeds.texture(id), .94));
    venue.cameras.bindViewfinder(id, screenMaterial(feeds.texture(id), .94));
  }
  void opt.concert?.().then((c) => { concert = c; }).catch(() => undefined);
  const blocks: readonly Block[] = [...regie.blocks, ...studio.blocks, ...venue.blocks, ...devices.blocks, ...laptop.blocks];
  const show = (o: Object3D | undefined, level2: number) => { const m = screenMaterial(null, level2); if (o) (o as Mesh).material = m; return m; };
  for (const [n, id] of [['wallL', 'multi1'], ['wallR', 'multi2'], ['pvw', 'pvw'], ['pgm', 'pgm']] as const) show(regie.screens[n], 0.92).map = feeds.texture(id);
  const routed = { monitor: show(regie.screens.shading, 0.95), floor: show(studio.screens.floor, 0.95), led: show(studio.screens.led, 0.6) };
  const stage = { floor: show(venue.floor, .95), led: show(venue.led, .65) };
  // Only the simulated shading desk is affected; never change feed routing or hardware.
  const normalMonitorColor = routed.monitor.color.clone();
  const coffee = createCoffee(on => { if (on) routed.monitor.color.setScalar(0); else routed.monitor.color.copy(normalMonitorColor); }, text => hud.toast(text));
  scene.add(coffee.root); hud.el.append(coffee.panel);
  feeds.onScope = (rgba, w, hh) => laptop.feed(rgba, w, hh, s.router.names[s.router.out.scope] ?? s.router.out.scope.toUpperCase()); laptop.onLeave = () => stand();
  devices.onSound = (what, down) => sound.play(what === 'key' ? (down ? 'key' : 'keyUp') : what === 'knob' ? 'tick' : 'bar');

  // ---------------------------------------------------------------- player
  let me = people.spawn(saved.female ? 'playerF' : 'playerM'), w = walkerAt(40, 250, 0.4), yaw = 0.2, pitch = -0.08, third = saved.third, station: StationId | null = null, reach = 190, side = 1, stepped = 0, busy: { timer: ReturnType<typeof cableRepair>; text: string; done: () => void } | null = null;
  function body() { me.dispose(); me = people.spawn(saved.female ? 'playerF' : 'playerM'); scene.add(me.root); me.layers((1 << LAYER.world) | (1 << LAYER.studio) | (1 << LAYER.hall)); }
  body();
  // from one view to the next the camera flies
  const from = { p: new Vector3(), q: new Quaternion(), fov: 58, at: 1, len: 0.6 }, goal = { p: new Vector3(), q: new Quaternion(), fov: 58 }, fly = (len = 0.65) => { from.p.copy(cam.position); from.q.copy(cam.quaternion); from.fov = cam.fov; from.at = 0; from.len = len; };
  const va = new Vector3(), aimCam = new PerspectiveCamera(), mouse = new Vector2(), ray = new Raycaster(); ray.layers.enable(LAYER.studio);
  const keys = new Set<string>(), pad = { x: 0, y: 0, buttons: [] as boolean[] }; let held: Hit | null = null, over: Hit | null = null, captured = false, noLock = false;
  function capture() { sound.start(); if (!matchMedia('(pointer:coarse)').matches) void Promise.resolve(canvas.requestPointerLock ? canvas.requestPointerLock() : Promise.reject(new Error('no pointer lock'))).then(() => { if (document.pointerLockElement) noLock = false; }, () => { noLock = true; }); canvas.focus({ preventScroll: true }); }
  let together = false, head = { yaw: 0, pitch: 0 };
  let gripDrag: { id: number; x: number; y: number; start: number; dx: number; dy: number } | null = null;
  let headDrag: { id: number; el: HTMLElement; x: number; y: number } | null = null;
  function resetLook() { head = { yaw: 0, pitch: 0 }; hud.looked(false); }
  function shiftLook(dx: number, dy: number) { head = seatedLook(head.yaw, head.pitch, dx, dy); hud.looked(Math.abs(head.yaw) + Math.abs(head.pitch) > 0.01); }
  function updateLaptopLayout() { hud.laptopLayout(laptop.root.position.x, together); }
  function moveLaptop(dir: number) {
    if (!canMoveLaptop(station) || hud.open) return;
    const x = dir === 0 ? DEVICE_AT.laptop.p[0] : laptopX(laptop.root.position.x + Math.sign(dir) * LAPTOP_STEP);
    if (x === laptop.root.position.x) return;
    laptop.root.position.x = x; if (station === 'laptop') fly(0.35); updateLaptopLayout();
  }
  function toggleTogether() {
    if (!canMoveLaptop(station) || hud.open) return;
    sit('laptop', !together);
  }
  const cameraUI = cameraPanel(hud.el, () => handBack(true));
  let operator: { head: ReturnType<typeof takeCamera>; demand: Demand } | null = null;
  function handBack(resume = false) {
    if (!operator) return;
    operator.head.release();
    operator = null;
    cameraUI.set(null);
    keys.clear(); look = stick = null;
    if (resume && !hud.open) capture();
  }
  function operate(demand: Demand) {
    const { id } = demand.optics();
    const camera = (desk.active === 'hall' ? venue.cameras : studio).cams[id];
    operator = { head: takeCamera(camera), demand };
    keys.clear(); look = stick = null; resetHands(); hover(null);
    w.vx = w.vz = 0;
    captured = false;
    document.exitPointerLock?.();
    cameraUI.set(operator.head); cameraUI.update(s);
    canvas.focus({ preventScroll: true });
    sound.play('open');
  }
  function sit(id: StationId, combined = false) {
    handBack();
    hud.tip(null); hover(null); // the control under the pointer stays behind
    resetHands();
    if (station === id && together === combined) return;
    together = combined;
    station = id;
    resetLook(); fly(id === 'wall' ? 0.8 : 0.6); regie.seat(id); document.exitPointerLock?.(); hud.seated(id); size(); updateLaptopLayout(); hud.prompt('E', null); hud.mark(null); sound.play('open'); laptop.focus(id === 'laptop', !together); hover(null);
    // In the wide two-screen framing the operator sits behind the eye,
    // keeping their shoulder out of the picture and the RCP within reach.
    const b = together ? STATIONS.shading.body : STATIONS[id].body; w = { ...walkerAt(b.p[0], b.p[2], b.yaw) };
  }
  function stand() {
    if (operator) { handBack(true); return; }
    if (!station) return;
    const b = STATIONS[together ? 'shading' : station].body;
    together = false; laptop.focus(false); station = null; resetLook(); regie.seat(null); hud.seated(null); size(); hud.tip(null); hover(null); fly(0.5); resetHands();
    // beside the chair, so that nobody stands in it
    w = walkerAt(b.p[0] + 46, b.p[2] + 34, b.yaw); yaw = b.yaw; pitch = -0.08; if (!hud.open) capture();
  }
  function hover(x: Hit | null) { for (const p of parts) p.hover(x?.part === p ? x.key : null); over = x; }

  // ---------------------------------------------------------------- what can be used
  const seat = (id: StationId, what: string): Touchable => ({ id: `seat-${id}`, root: regie.root, station: id, pick: () => null, label: () => k('sit', { what: k(what) }), kind: () => 'use', down: () => id === 'shading' ? sit('laptop', true) : sit(id), drag() {}, up() {}, step() {}, hover() {} });
  const cable: Touchable = { id: 'cable', root: studio.root, pick: () => null, label: (c) => k('cable', { cam: `CAM ${c.slice(3)}` }), kind: () => 'use', down(c) { if (busy) return; busy = { timer: cableRepair(performance.now()), text: cable.label(c), done: () => { s.ccu[c as CamId].dead = false; store.changed('ccu', c); sound.play('done'); } }; sound.play('open'); }, drag() {}, up() {}, step() {}, hover() {} };
  const take: Touchable = { ...studio.touch[0], label: key => k('chart.' + key), down(key) {
    const kind = patterns.find(x => x === key);
    if (kind) { takeChart(s.studio, kind); store.changed('studio', 'chart'); sound.play('key'); }
  } };
  const drop: Touchable = { id: 'drop', root: studio.root, pick: () => null, label: (x) => k('chart.' + (x === 'mark' && mounted(s.studio) ? 'swap' : x)), kind: () => 'use', down(x) { putChart(s.studio, x === 'mark' ? 'mark' : 'home'); store.changed('studio', 'chart'); sound.play('key'); }, drag() {}, up() {}, step() {}, hover() {} };
  const seats = { shading: seat('shading', 'seat'), mixer: seat('mixer', 'p.mixer') }, parts: Touchable[] = [...devices.touch, ...laptop.touch, ...studio.touch.slice(1), coffee.touch];
  /** The nearest thing within reach of a standing player; no need to aim at it exactly. */
  function nearby(): Hit | null {
    const best: { hit: Hit; d: number }[] = [], add = (part: Touchable, key: string, x: number, z: number, max: number) => { const d = Math.hypot(w.x - x, w.z - z); if (d < max && Math.cos(turnTo(yaw, Math.atan2(-(x - w.x), -(z - w.z)))) > (d < 60 ? -1 : 0.1)) best.push({ hit: { part, key, dist: d }, d }); };
    if (s.studio.chart === 'carried') { add(drop, 'mark', CREW_AT.chart.p[0], CREW_AT.chart.p[2], 190); add(drop, 'home', rackX(heldChart(s.studio) ?? 'colour'), CREW_AT.chartHome.p[2], 190); }
    else if (coffee.phase === 'carried') { const cup = coffee.nearby(); if (cup) add(coffee.touch, cup.key, cup.p[0], cup.p[2], 110); } // a held mug must be put down, not compete with the nearby chair
    else { const cup = coffee.nearby(); if (cup) add(coffee.touch, cup.key, cup.p[0], cup.p[2], 110);
      const stand = desk.active === 'studio' ? mounted(s.studio) : null;
      if (stand) add(take, stand, CREW_AT.chart.p[0], CREW_AT.chart.p[2], 120);
      for (const kind of patterns) {
        if (desk.active === 'studio' && kind !== stand && (crewMode || kind === 'colour')) add(take, kind, rackX(kind), CREW_AT.chartHome.p[2], 120);
      }
      for (const c2 of CAMS) if (s.ccu[c2].dead) add(cable, c2, plugOf(c2)[0], plugOf(c2)[2], 170); for (const id of ['shading', 'mixer'] as const) add(seats[id], id, STATIONS[id].body.p[0], STATIONS[id].body.p[2], 125); }
    if (!best.length && s.studio.chart !== 'carried' && coffee.phase !== 'carried' && !busy) return (desk.active === 'hall' ? venue.cameras : studio).demandNear(w.x, w.z, yaw);
    return best.sort((a, b) => a.d - b.d)[0]?.hit ?? null;
  }
  function use() {
    if (hud.open || station) return;
    if (operator) { handBack(true); return; }
    sound.start();
    const x = nearby();
    if (!x) return;
    const demand = crewMode && asDemand(x);
    if (demand) operate(demand);
    else x.part.down(x.key);
    hud.prompt('E', null);
  }

  // ---------------------------------------------------------------- missions
  let run: MissionRun | null = null, now: MissionCard | null = null, clock = 0;
  let guide: {id:number;scope:LaptopMeasureScope;cam:CamId;area:AreaId | null} | null = null, guideId=0, guideAt=-1;
  function clearGuide() { guide=null; laptop.guide(null); }
  function updateGuide() { if (!guide || clock-guideAt<.4)return; guideAt=clock; const {id,scope,cam,area}=guide; const p:LaptopGuide={id,scope,cam:`CAM ${cam.slice(3)}`,roi:area ? studio.area(cam,area) : null, scopeOnly:area === null};laptop.guide(p); }
  const list = () => cards(saved.done), menu = () => { resetCrew(); run = null; clearGuide(); coffee.setEnabled(false); hud.menu(list(), saved.female, sound.muted, footage?.credit); document.exitPointerLock?.(); if (station) stand(); hud.objectives('', []); hud.live(null, null); };
  function begin(id: string) {
    resetHands();
    sound.start(); resetCrew(); clearGuide(); steps = 0; const all = list(), i = now ? now.no : 0; if (id === 'again') id = now?.id ?? all[0].id; if (id === 'next') id = all[i]?.id ?? 'free';
    const startHall = id === 'hall';
    if (startHall) id = 'free';
    studio.resetDemands(id === 'free');
    coffee.setEnabled(id === 'free');
    if (station) { together = false; laptop.focus(false); station = null; regie.seat(null); hud.seated(null); size(); } w = walkerAt(60, 262, 0.35); yaw = 0.35; pitch = -0.08; busy = null; hud.tip(null); hover(null);
    if (id === 'free') { crewMode = true; const seed = Number(new URLSearchParams(location.search).get('crewSeed')); crew = crewPractice(Number.isSafeInteger(seed) && seed > 0 && seed < 2147483647 ? seed : 1 + (Date.now() % 9973)); panel.show(true); now = null; run = freePractice(store, 1 + (Date.now() % 9973)); studioRun = run;
      hud.close(); sit('laptop', true);
      if (startHall) changeProduction('hall'); else { mission(0); hud.toast(k('hall.go')); }
      return;
    }
    now = all.find((c) => c.id === id)!; run = startMission(id, store); hud.live(null, null); hud.brief(now);
  }
  function review() { if (!run || hud.open) return; const result = run.review(); hud.feedback(result.message, result.ok); }
  let studioRun: MissionRun | null = null, concertRun = concertPractice();
  function routeProduction() {
    const live = desk.active === 'hall';
    panel.studioControls(!live);
    feeds.selectProduction(desk.active, live ? venue.cameras.cams : studio.cams);
    // Inactive confidence screens stay dark rather than relabelling another show's pictures.
    studio.showViewfinders(!live); venue.cameras.showViewfinders(live); venue.onAir(live);
    for (const m of [routed.floor, routed.led]) m.color.setScalar(live ? 0 : m === routed.floor ? .95 : .6);
    for (const m of [stage.floor, stage.led]) m.color.setScalar(!live ? 0 : m === stage.floor ? .95 : .65);
    sourceButton.textContent = 'B · ' + k(live ? 'hall.switchStudio' : 'hall.switchHall');
    sourceButton.setAttribute('data-production', desk.active);
  }
  function changeProduction(name: Production) {
    if (!crewMode || !studioRun || hud.open || busy || name === desk.active) return;
    if (s.studio.chart === 'carried' || coffee.phase === 'carried') { hud.toast(k('hall.blocked')); return; }
    resetHands(); hover(null); hud.tip(null); crewVoice.stop();
    handBack();
    desk.select(name);
    run = name === 'hall' ? concertRun : studioRun;
    if (name === 'hall' && concertRun.fault) crewSay(k('hall.focus'), 'director');
    routeProduction(); hud.toast(k(name === 'hall' ? 'hall.name' : 'hall.studio'));
  }
  function resetCrew() {
    handBack();
    crewMode = false; crew.reset(); studio.movePedestal(null); studio.slapstick.reset(); crewVoice.stop(); panel.show(false);
    desk.reset(); studioRun = null; concertRun = concertPractice(); venue.cameras.resetDemands(true);
    routeProduction();
  }
  function carryingProp() { return s.studio.chart === 'carried' || coffee.phase === 'carried'; }
  function canTap() {
    return crewMode && !operator && run?.id === 'free' && !hud.open && !station && !busy && w.crouch < .2 && !carryingProp();
  }
  function tapOperator() {
    if (canTap() && studio.slapstick.tap(me, yaw)) sound.start();
  }
  function animateTap(dt: number) {
    const gag = studio.slapstick;
    if (!gag.enabled || desk.active === 'hall') return;
    const available = canTap();
    if (gag.update(dt, available ? me : null, yaw, carryingProp())) sound.play('bar', .7);
    panel.cue(available ? gag.nearby(me, yaw) : null, gag.remaining, gag.reply);
  }
  function crewSay(text: string, speaker: Speaker = 'operator', urgent = false) {
    sound.play(urgent ? 'urgent' : 'say');
    let release: (() => void) | undefined;
    crewVoice.say(text, urgent, {
      speaker,
      caption(speaking) {
        release = hud.say(k(`who.${speaker}`), text, urgent, speaking);
        if (talking) voices[talking.who]?.speaking(false);
        talking = { who: speaker, until: clock + 0.8 + text.length * 0.055 };
        voices[speaker]?.speaking(true);
      },
      end() { release?.(); },
    });
  }
  function crewRequest(id: Channel, action: Command) {
    if (!crewMode || hud.open) return;
    const line = panel.radio.send(id, action, crew, desk.active === 'hall');
    if (line) { sound.start(); crewSay(line.text, line.speaker); }
  }
  function crewTick(dt: number, physics: number) {
    const hall = desk.active === 'hall' ? concertRun : null;
    const line = panel.radio.tick(dt, crew, hall, id => operator?.head.id !== id && studio.routeClear(id, w.x, w.z), physics);
    if (line) crewSay(line.text, line.speaker);
  }
  function hint() { const x = run?.hint(); if (x) { hud.say(k('hint') + ':', x); sound.play('say'); } }
  const voices: Partial<Record<Speaker, { speaking(on: boolean): void }>> = { director: regie.crew.director, sound: regie.crew.sound, floorManager: studio.crew.floorManager }; let talking: { who: Speaker; until: number } | null = null;
  function changed(what: string, detail?: string) {
    if (what === 'router' && detail === 'take') sound.play('key');
    if (what === 'mixer' && (detail === 'cut' || detail === 'fn:cut')) run?.cut?.(s.mixer);
  }
  const view = { level: (c: CamId, a: AreaId) => { const p = feeds.pixels(c), r = p && studio.area(c, a); return r ? level(p, r) : null; }, clipped: (c: CamId) => { const p = feeds.pixels(c); return p ? clipped(p) : null; } };
  function mission(dt: number) {
    if (!run) return; const r = run;
    for (const e of r.tick({ dt, s, player: { p: [w.x, FLOOR, w.z], room: roomAt(w.x), station, together, walking: speedOf(w) > 10 }, ...view })) {
      if (e.kind === 'say') crewSay(e.text, e.who, e.urgent);
      else if (e.kind === 'step') { if (r.id === 'first' && e.id === 'take' || r.id === 'white' && e.id === 'level' || r.id === 'black' && e.id === 'open') clearGuide(); if (steps++) { sound.play('done'); hud.toast(k('step')); } }
      else if (e.kind === 'preset') {
        if (r.id === 'black' && e.cam === 'cam4') {
          // CAP blacks out the whole frame. Keep the waveform until the player selects RGB Parade.
          guide = { id: ++guideId, scope: 'parade', cam: e.cam, area: null };
          guideAt = -1; updateGuide();
        } else if (r.id === 'white' || r.id === 'first') {
          guide={id:++guideId,scope:r.id==='white'?'parade':'wf-luma',cam:e.cam,area:r.id==='white'?'card':'white'};
          guideAt=-1; updateGuide();
        } else laptop.preset({ scopes: e.scopes, area: e.area ? studio.area(e.cam, e.area) : null });
      }
      else { const c = now!, old = saved.done[c.id]; if (e.won) saved.done[c.id] = { stars: Math.max(old?.stars ?? 0, e.stars) as Stars, score: Math.max(old?.score ?? 0, e.score) }; save(); clearGuide(); sound.play(e.won ? 'won' : 'lost'); if (e.won) sound.play('clap'); run = null; document.exitPointerLock?.(); hud.end(e, c.title, c.no < list().length); hud.mark(null); return; }
    }
    updateGuide(); hud.objectives(now ? `${now.no}  ${now.title}` : k(desk.active === 'hall' ? 'hall.start' : 'free'), r.objectives()); hud.live(r.clock(), r.audience());
  }
  let steps = 0;

  // ---------------------------------------------------------------- input
  const point = (e: PointerEvent) => { const b = canvas.getBoundingClientRect(); mouse.set(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2); return [e.clientX - b.left, e.clientY - b.top] as const; };
  const pick = (): Hit | null => { ray.setFromCamera(mouse, cam); return parts.filter(p => !coffee.blocks(p.id)).map((p) => p.pick(ray)).filter((x): x is Hit => !!x).sort((a, b) => a.dist - b.dist)[0] ?? null; };
  let pointer: { id: number; x: number; y: number } | null = null;
  let touch: { key: string; side: Side; until: number } | null = null;
  function grab(x: Hit) {
    const key = `${x.part.id}/${x.key}`;
    const c = devices.contact(key);
    // Keep the side throughout a drag. A quick tap also gets a complete press.
    touch = c && { key, side: me.root.worldToLocal(c.center).x < 0 ? 'l' : 'r', until: clock + 0.2 };
  }
  function releaseControl() {
    if (held) held.part.up(held.key);
    held = null; pointer = null;
  }
  function resetHands() {
    releaseControl(); touch = null; gripDrag = null; me.resetGrip();
  }
  function animateHands(dt: number) {
    if (!station || hud.open || (!held && touch && clock - dt >= touch.until)) touch = null;
    if (station && !hud.open && gripDrag) me.grip(laptopContact(laptop.root), 'r', 'laptop');
    else if (touch && !coffee.blocks(touch.key.split('/')[0])) me.grip(devices.contact(touch.key), touch.side, touch.key);
    else me.grip(null);
    me.update(dt);
  }
  // Project a dedicated grab handle onto the front edge of the physical laptop base.
  // The actual iframe remains clickable; a captured handle owns only its own drag.
  const projectedGrip = new Vector3(), projectedStep = new Vector3();
  function gripProjection() {
    projectedGrip.set(0, 1.65, 12).applyMatrix4(laptop.root.matrixWorld);
    projectedStep.copy(projectedGrip); projectedStep.x += 1;
    projectedGrip.project(cam); projectedStep.project(cam);
    const W = canvas.clientWidth, H = canvas.clientHeight;
    return { x: (projectedGrip.x + 1) * W / 2, y: (1 - projectedGrip.y) * H / 2,
      dx: (projectedStep.x - projectedGrip.x) * W / 2, dy: (projectedGrip.y - projectedStep.y) * H / 2,
      on: projectedGrip.z > -1 && projectedGrip.z < 1 && Math.abs(projectedGrip.x) < 0.93 && Math.abs(projectedGrip.y) < 0.93 };
  }
  hud.laptopGrip.addEventListener('pointerdown', (e) => {
    if (held || gripDrag || e.button !== 0 || !canMoveLaptop(station) || hud.open) return;
    const g = gripProjection(); if (!g.on || g.dx * g.dx + g.dy * g.dy < 0.04) return;
    e.preventDefault(); e.stopPropagation(); hud.laptopGrip.setPointerCapture(e.pointerId);
    gripDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, start: laptop.root.position.x, dx: g.dx, dy: g.dy };
  });
  hud.laptopGrip.addEventListener('pointermove', (e) => {
    const d = gripDrag; if (!d || d.id !== e.pointerId) return;
    laptop.root.position.x = laptopX(d.start + ((e.clientX - d.x) * d.dx + (e.clientY - d.y) * d.dy) / (d.dx * d.dx + d.dy * d.dy));
    updateLaptopLayout();
  });
  hud.laptopGrip.addEventListener('lostpointercapture', (e) => { if (gripDrag?.id !== e.pointerId) return; gripDrag = null; if (station === 'laptop') fly(0.3); });
  hud.laptopGrip.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); moveLaptop(e.key === 'ArrowLeft' ? -1 : 1); } });
  // Empty-area drag (or explicit secondary/Alt drag) looks around. RCP knobs
  // retain primary dragging and the real Scopes iframe retains its own events.
  hud.el.addEventListener('pointerdown', (e) => {
    if (!station || hud.open || (e.button !== 2 && e.button !== 0)) return;
    if (e.target !== canvas && e.target !== hud.el) return;
    if (e.button === 0 && !e.altKey && e.target === canvas) { point(e); if (pick()) return; }
    e.preventDefault(); e.stopPropagation();
    const el = e.target as HTMLElement; el.setPointerCapture(e.pointerId);
    headDrag = { id: e.pointerId, el, x: e.clientX, y: e.clientY };
  }, true);
  hud.el.addEventListener('pointermove', (e) => {
    const d = headDrag; if (!d || d.id !== e.pointerId) return;
    e.stopPropagation(); shiftLook(e.clientX - d.x, e.clientY - d.y); d.x = e.clientX; d.y = e.clientY;
  }, true);
  hud.el.addEventListener('lostpointercapture', (e) => { if (headDrag?.id === (e as PointerEvent).pointerId) headDrag = null; }, true);
  hud.el.addEventListener('contextmenu', (e) => { if (e.target === canvas || e.target === hud.el) e.preventDefault(); });
  let look: { id: number; x: number; y: number } | null = null, stick: { id: number; x: number; y: number; dx: number; dy: number } | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    sound.start(); if (held || gripDrag || hud.open || e.button !== 0) return; const [x, y] = point(e); canvas.setPointerCapture(e.pointerId);
    if (operator) { look = { id: e.pointerId, x, y }; return; }
    if (station) { const p = pick(); if (!p) return; if (p.part.station === 'laptop' || p.part === laptop.touch[0]) { sit('laptop'); return; } held = p; pointer = { id: e.pointerId, x: e.clientX, y: e.clientY }; p.part.down(p.key); grab(p); return; }
    if (e.pointerType === 'touch') { if (x < canvas.clientWidth * 0.4) stick = { id: e.pointerId, x, y, dx: 0, dy: 0 }; else look = { id: e.pointerId, x, y }; return; }
    if (document.pointerLockElement === canvas || (noLock && nearby())) use(); else { capture(); look = { id: e.pointerId, x, y }; }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (hud.open) return;
    if (operator) {
      if (look?.id === e.pointerId) {
        const [x, y] = point(e), { w } = finderBounds(canvas.clientWidth, canvas.clientHeight, true);
        operator.head.aim((x - look.x) / w, (y - look.y) / (w * 9 / 16));
        look.x = x; look.y = y;
      }
      return;
    }
    if (document.pointerLockElement === canvas && !station) { turn(e.movementX, e.movementY); return; } const [x, y] = point(e);
    if (stick?.id === e.pointerId) { stick.dx = Math.max(-1, Math.min(1, (x - stick.x) / 60)); stick.dy = Math.max(-1, Math.min(1, (y - stick.y) / 60)); return; }
    if (look?.id === e.pointerId) { turn((x - look.x) * 1.4, (y - look.y) * 1.4); look.x = x; look.y = y; return; }
    // a browser that does not hand over the mouse: moving it looks around, at the edge of the picture the view turns on
    if (noLock && !station && e.pointerType === 'mouse') { turn(e.movementX, e.movementY); return; }
    if (held) {
      if (!pointer || pointer.id !== e.pointerId || !(e.buttons & 1)) return;
      // The first movement after pointer lock can include the cursor warp.
      // A seated drag starts at the press, in CSS pixels, even on Retina displays.
      const dx = e.clientX - pointer.x, dy = e.clientY - pointer.y;
      pointer.x = e.clientX; pointer.y = e.clientY;
      held.part.drag(held.key, dx, dy);
      hud.tip(held.part.label(held.key), x, y, station === 'mixer' || station === 'router');
      return;
    }
    if (station) { const p = pick(); hover(p); canvas.style.cursor = p ? (p.part.kind(p.key) === 'slide' ? 'ns-resize' : p.part.kind(p.key) === 'turn' ? 'grab' : 'pointer') : ''; hud.tip(p ? p.part.label(p.key) : null, x, y, station === 'mixer' || station === 'router'); }
  });
  const release = (e: PointerEvent) => { if (stick?.id === e.pointerId) stick = null; if (look?.id === e.pointerId) look = null; if (pointer?.id === e.pointerId) releaseControl(); };
  canvas.addEventListener('pointerup', release); canvas.addEventListener('pointercancel', release); canvas.addEventListener('lostpointercapture', release);
  function adjustDemand(n: number) {
    if (station || hud.open) return false;
    const hit = nearby();
    if (hit?.part.id !== 'cameraDemand') return false;
    hit.part.step(hit.key, n);
    return true;
  }
  canvas.addEventListener('wheel', (e) => {
    if (hud.open) return;
    e.preventDefault();
    if (!e.deltaY && !(operator && e.shiftKey && e.deltaX)) return;
    if (operator) {
      // Some browsers convert Shift + wheel to a horizontal wheel event.
      operator.head.adjust(e.shiftKey ? 'focus' : 'zoom', (e.deltaY || e.deltaX) < 0 ? 1 : -1);
      return;
    }
    const n = e.deltaY < 0 ? 1 : -1, steps = n * (e.shiftKey ? 4 : 1), x = held ?? over;
    if (station && x && !coffee.blocks(x.part.id)) {
      x.part.step(x.key, steps);
      if (!held) grab(x);
      hud.tip(x.part.label(x.key), ((mouse.x + 1) / 2) * canvas.clientWidth, ((1 - mouse.y) / 2) * canvas.clientHeight, station === 'mixer' || station === 'router');
    } else if (!station && !adjustDemand(steps) && third) reach = Math.max(90, Math.min(330, reach - n * 18));
  }, { passive: false });
  function turn(dx: number, dy: number) { yaw -= dx * 0.0024; pitch = Math.max(-1.15, Math.min(1.05, pitch - dy * 0.0021)); }
  document.addEventListener('pointerlockchange', () => { const on = document.pointerLockElement === canvas; if (captured && !on && !station && !operator && !hud.open && run) hud.pause(now?.title ?? k('pause')); captured = on; });
  function camKey(n: number) { if (coffee.outage && station !== 'mixer') return; const c = CAMS[n - 1]; if (station === 'mixer') { s.mixer = mx.prepare(s.mixer, c); store.changed('mixer', `pvw:${c}`); } else { s.hand = c; s.router = connect(connect(s.router, 'monitor', c), 'scope', c); store.changed('router', `push:${c}`); } sound.play('key'); }
  const onKey = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || !hud.el.isConnected) return; const c = e.code;
    if (hud.open) { if (c === 'Escape' && hud.open === 'pause') { hud.close(); if (!station) capture(); e.preventDefault(); } return; }
    if (c === 'Escape' && e.repeat) return;
    if (operator) {
      if (c === 'KeyE' || c === 'Escape') { e.preventDefault(); if (!e.repeat) handBack(true); return; }
      if (e.target instanceof HTMLInputElement && c.startsWith('Arrow')) return;
      if (operator.head.key(c, e.key)) e.preventDefault();
      return;
    }
    if (c === 'KeyR' && crewMode && !station) {
      const current = nearby();
      if (current && asDemand(current)) current.part.down(current.key);
      return;
    }
    // In a seat the visible navigation buttons must keep native keyboard navigation and activation.
    if (station && (c === 'Tab' || ((c === 'Space' || c === 'Enter') && e.target instanceof HTMLButtonElement && hud.el.contains(e.target)))) return;
    if (/^(Key[WASD]|Arrow|Shift|Space|Key[CEVHP]|Tab)/.test(c)) e.preventDefault();
    if (c === 'Escape') { if (station) stand(); else hud.pause(now?.title ?? k('pause')); return; }
    if ((e.key === '+' || e.key === '-') && adjustDemand(e.key === '+' ? 1 : -1)) { e.preventDefault(); return; }
    if (e.repeat) return; keys.add(c);
    if (station && canMoveLaptop(station) && (c === 'ArrowLeft' || c === 'ArrowRight')) { moveLaptop(c === 'ArrowLeft' ? -1 : 1); return; }
    if (station && /^Key[WASD]$/.test(c)) { stand(); return; }
    if (c === 'KeyG' && !station) tapOperator();
    if (c === 'KeyB' && crewMode) { changeProduction(desk.active === 'hall' ? 'studio' : 'hall'); return; }
    if (c === 'KeyE') { if (station) stand(); else use(); } else if (c === 'KeyV' && !station) { third = !third; saved.third = third; save(); fly(0.3); } else if (c === 'KeyH') hint(); else if (c === 'KeyP') review(); else if (/^Digit[1-4]$/.test(c)) camKey(Number(c.slice(5)));
    else if (station === 'mixer' && c === 'Space') { s.mixer = mx.cut(s.mixer); store.changed('mixer', 'cut'); sound.play('key'); } else if (station === 'mixer' && c === 'Enter') { s.mixer = mx.auto(s.mixer); store.changed('mixer', 'auto'); sound.play('key'); }
  };
  addEventListener('keydown', onKey); window.addEventListener('keyup', (e) => keys.delete(e.code)); addEventListener('blur', () => keys.clear());
  /** Gamepad: left stick walks, right stick looks, A uses, B gets up, X hint, Y view, start pauses; while a screen is open only A leads on. */
  function gamepad(dt: number): Wish {
    const g = navigator.getGamepads?.().find((x) => x?.connected && x.mapping === 'standard'), z = (v: number) => (Math.abs(v) < 0.16 ? 0 : v), wish: Wish = { side: 0, ahead: 0, run: false, crouch: false }; if (!g) return wish;
    const was = pad.buttons, hit = (i: number) => g.buttons[i]?.pressed && !was[i]; pad.buttons = g.buttons.map((b) => b.pressed);
    if (hud.open) { if (hit(0)) hud.confirm(); return wish; }
    if (operator) {
      if (hit(0) || hit(1)) handBack(true);
      else {
        operator.head.aim(z(g.axes[2]) * dt, z(g.axes[3]) * dt);
        operator.head.adjust('zoom', -z(g.axes[1]) * dt * 12);
        operator.head.adjust('focus', ((g.buttons[7]?.value ?? 0) - (g.buttons[6]?.value ?? 0)) * dt * 15);
      }
      return wish;
    }
    if (canMoveLaptop(station)) {
      if (hit(4) || hit(5)) moveLaptop(hit(4) ? -1 : 1);
      if (hit(10)) moveLaptop(0);
      if (hit(11)) { toggleTogether(); return wish; }
    }
    if (station === 'laptop') {
      shiftLook(z(g.axes[2]) * dt * 500, z(g.axes[3]) * dt * 500);
      if (hit(1)) { stand(); return wish; }
      const shortcuts: [number, LaptopMeasureScope][] = [[12, 'wf-luma'], [15, 'parade'], [13, 'vector'], [14, 'hist']];
      const selected = shortcuts.find(([b]) => hit(b)); if (selected) laptop.measure(selected[1]);
      return wish;
    }
    if (hit(0)) use(); if (hit(1)) stand(); if (hit(2)) hint(); if (hit(3)) { third = !third; fly(0.3); } if (hit(9)) hud.pause(now?.title ?? k('pause')); for (const [b, n] of [[12, 1], [15, 2], [13, 3], [14, 4]]) if (station && hit(b)) camKey(n);
    if (station) { shiftLook(z(g.axes[2]) * dt * 500, z(g.axes[3]) * dt * 500); const v = z(g.axes[1]); if (station !== 'mixer' && !coffee.outage && v) { pad.y += -v * dt * 50; const n = Math.trunc(pad.y); if (n) { pad.y -= n; const p = devices.touch.find((x) => x.id === 'rcp'); p?.step(`iris:${s.hand}`, n); } } return wish; }
    if (hit(5)) tapOperator();
    if (hit(12) || hit(13)) adjustDemand(hit(12) ? 1 : -1);
    turn(z(g.axes[2]) * dt * 1100, z(g.axes[3]) * dt * 900); wish.side = z(g.axes[0]); wish.ahead = -z(g.axes[1]); wish.run = !!g.buttons[10]?.pressed || (g.buttons[7]?.value ?? 0) > 0.4; wish.crouch = !!g.buttons[4]?.pressed; return wish;
  }

  // ---------------------------------------------------------------- every frame
  let holdingCoffee = false, lastRoom = roomAt(w.x);
  function move(dt: number) {
    const p = gamepad(dt), down = (a: string, b: string) => (keys.has(a) || keys.has(b) ? 1 : 0), free = !station && !operator && !hud.open && !busy;
    const wish: Wish = free ? { side: p.side + down('KeyD', 'KeyD') - down('KeyA', 'KeyA') + (stick?.dx ?? 0), ahead: p.ahead + down('KeyW', 'ArrowUp') - down('KeyS', 'ArrowDown') - (stick?.dy ?? 0), run: p.run || keys.has('ShiftLeft') || keys.has('ShiftRight'), crouch: p.crouch || keys.has('KeyC') } : { side: 0, ahead: 0, run: false, crouch: false };
    if (!station && !operator) w = walk(w, wish, yaw, dt, blocks, !third);
    const location = roomAt(w.x);
    if (location !== lastRoom) {
      lastRoom = location;
      if (location === 'hall' || location === 'studio') changeProduction(location);
    }
    if (free) yaw += (down('ArrowLeft', 'ArrowLeft') - down('ArrowRight', 'ArrowRight')) * dt * 2.2;
    if (free && noLock && Math.abs(mouse.x) > 0.86) yaw -= Math.sign(mouse.x) * dt * 1.6;
    const v = speedOf(w); me.root.position.set(w.x, FLOOR, w.z); me.root.rotation.y = w.yaw;
    if (station) { me.pose(station === 'wall' ? 'stand' : 'sit'); me.lookAt(null); }
    else {
      const carry = s.studio.chart === 'carried'; me.pose(carry ? 'carry' : busy ? 'operate' : w.crouch > 0.5 && v < 12 ? 'crouch' : 'stand', v);
      if (carry) { const f = 44, cx = w.x - Math.sin(w.yaw) * f, cz = w.z - Math.cos(w.yaw) * f; studio.hold([cx, FLOOR, cz], w.yaw + Math.PI); const rx = Math.cos(w.yaw) * 33, rz = -Math.sin(w.yaw) * 33; me.reach('r', [cx + rx, FLOOR + 100, cz + rz]); me.reach('l', [cx - rx, FLOOR + 100, cz - rz]); } else if (!busy) { me.reach('l', null); me.reach('r', null); }
      const d = lookDir(yaw, pitch); me.lookAt([w.x + d[0] * 300, FLOOR + EYES + d[1] * 300, w.z + d[2] * 300]); stepped += v * dt; if (stepped > (v > 260 ? 118 : 74)) { stepped = 0; sound.play('step', roomAt(w.x) === 'studio' ? 0.7 : 0.4); }
    }
    coffee.update(dt, w.x, w.z, w.yaw, !!station);
    const carryingCoffee = coffee.phase === 'carried';
    if (carryingCoffee) { const p = coffee.mug.position; me.reach('r', [p.x + 4, p.y + 4, p.z]); }
    else if (holdingCoffee) me.reach('r', null);
    holdingCoffee = carryingCoffee; sound.room(roomAt(w.x) === 'studio' ? 1 : 0);
  }
  /** Behind the shoulder; walls and ceilings push the camera in at once, afterwards it drifts out again. */
  let arm = reach;
  function eye(dt: number) {
    if (hud.open === 'menu') { const a = clock * 0.06; goal.p.set(120 + 60 * Math.sin(a), 70, 262 - 20 * Math.cos(a)); aimCam.position.copy(goal.p); aimCam.lookAt(-30, 20, -200); goal.q.copy(aimCam.quaternion); goal.fov = 56; }
    else if (station) {
      // Small router keys must stay under the pointer. Deliberate head drag
      // still works, just as on the laptop.
      const fixed = station === 'laptop' || station === 'router';
      const st = station === 'laptop' ? laptopView(gripDrag?.start ?? laptop.root.position.x, together, cam.aspect) : STATIONS[station], [ex, ey, ez] = st.eye; goal.p.set(ex, ey, ez); aimCam.position.copy(goal.p); aimCam.lookAt(st.at[0] + (fixed ? 0 : mouse.x * 9), st.at[1] + (fixed ? 0 : mouse.y * 6), st.at[2]); aimCam.rotateY(head.yaw); aimCam.rotateX(head.pitch); goal.q.copy(aimCam.quaternion); goal.fov = together ? st.fov : st.fov * (cam.aspect < 1.5 ? 1.5 / Math.max(0.7, cam.aspect) : 1); }
    else {
      const d = lookDir(yaw, pitch), high = FLOOR + EYES - 62 * w.crouch; aimCam.rotation.set(pitch, yaw, 0, 'YXZ'); goal.q.copy(aimCam.quaternion); goal.fov = third ? 58 : 66;
      if (!third) goal.p.set(w.x - Math.sin(w.yaw) * 9, high, w.z - Math.cos(w.yaw) * 9);
      else { const head: V3 = [w.x, high - 4, w.z], rt: V3 = [Math.cos(yaw) * side, 0, -Math.sin(yaw) * side], out = boom(head, rt, 36, blocks, 9), sh: V3 = [head[0] + rt[0] * out, head[1], head[2] + rt[2] * out], can = boom(sh, [-d[0], -d[1], -d[2]], reach, blocks, 9); arm = can < arm ? can : arm + (can - arm) * (1 - Math.exp(-dt * 5)); goal.p.set(sh[0] - d[0] * arm, sh[1] - d[1] * arm, sh[2] - d[2] * arm); }
    }
    from.at = Math.min(1, from.at + dt / from.len); const u = from.at, e = u * u * (3 - 2 * u); cam.position.lerpVectors(from.p, goal.p, e); cam.quaternion.slerpQuaternions(from.q, goal.q, e); const fov = from.fov + (goal.fov - from.fov) * e; if (Math.abs(fov - cam.fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); } cam.updateMatrixWorld();
    const bodyView = playerBodyView(third, !!station, from.at < 1, cam.position.distanceTo(me.joint('head', va)), arm);
    me.headless(bodyView.hideHead);
    me.root.visible = bodyView.visible && hud.open !== 'menu';
  }
  const finder = createFinder(renderer, feeds);
  document.addEventListener('visibilitychange', () => busy?.timer.suspend());
  function signs(x: Hit | null, ms: number) {
    if (busy) {
      const fraction = busy.timer.progress(ms, !hud.open && !document.hidden);
      hud.prompt(`${Math.round(100 * fraction)} %`, busy.text);
      if (fraction === 1) { busy.done(); busy = null; hud.prompt('E', null); }
    }
    else if (!station && !hud.open) {
      const demand = crewMode && asDemand(x);
      hud.prompt('E', demand ? k('cam.take', { n: demand.optics().id.slice(3) }) : x ? x.part.label(x.key) : null);
      hud.aim(!!x);
    }
    const o = run?.objectives().find((x) => !x.done), to = o?.where ? (typeof o.where === 'string' ? STATIONS[o.where].body.p : o.where) : null;
    if (to && !station && !hud.open) {
      // through the door first when the goal is next door
      const p: V3 = waypoint(w.x, to), far = Math.hypot(to[0] - w.x, to[2] - w.z); va.set(p[0], FLOOR + 175, p[2]).project(cam); const W = canvas.clientWidth, H = canvas.clientHeight, behind = va.z > 1;
      let x = va.x, y = va.y; if (behind) { x = -x; y = -1; } const m = Math.max(Math.abs(x) / 0.92, Math.abs(y) / 0.8, 1); x /= m; y /= m; hud.mark(far > 90 ? { x: ((x + 1) / 2) * W, y: ((1 - y) / 2) * H, m: far / 100 } : null);
    } else hud.mark(null);
    if (!station) hud.map(w.x, w.z, yaw, blocks, to ? [to[0], to[2]] : null);
  }
  // fewer pixels where the graphics cannot keep up, back again when they can
  let ratio = SHARP, slow = 0;
  function pace(dt: number) {
    slow += ((dt > 0.03 ? 1 : dt < 0.019 ? -0.5 : 0) - slow * 0.02) * Math.min(1, dt * 30);
    const to = slow > 25 ? Math.max(Math.min(0.7, SHARP), ratio - 0.25) : slow < -20 ? Math.min(SHARP, ratio + 0.25) : ratio; if (Math.abs(slow) > 25 || to !== ratio) slow = 0; if (to !== ratio) { ratio = to; renderer.setPixelRatio(ratio); size(); }
  }
  const seen = new Set<Parameters<typeof feeds.texture>[0]>(); let last = 0;
  function frame(ms: number) {
    const elapsed = Math.max(0, (ms - last) / 1000);
    const dt = Math.min(0.1, elapsed); last = ms; clock += dt; pace(dt); const stopped = !!hud.open && hud.open !== 'menu', pdt = stopped ? 0 : dt;
    if (!stopped && s.studio) s.studio.t += dt; if (talking && clock > talking.until) { voices[talking.who]?.speaking(false); talking = null; }
    move(pdt); animateTap(pdt); regie.update(dt, s);
    const concertLive = desk.active === 'hall', inWestWing = w.x < -165;
    if (inWestWing) cam.layers.enable(LAYER.hall); else cam.layers.disable(LAYER.hall);
    venue.root.visible = concertLive || inWestWing;
    if (venue.root.visible) {
      if (!concertLive) desk.hall.studio.t += pdt;
      venue.update(pdt, desk.hall);
    }
    studio.root.visible = !concertLive || w.x > -330;
    // Speech and caption lifetimes use real seconds, even on slow software renderers.
    // Physics stays capped separately, and background tabs cannot skip an exercise.
    if (crewMode && !stopped && !document.hidden) crewTick(Math.min(1, elapsed), pdt);
    const dolly = crewMode ? crew.motion : null;
    const release = !concertLive && dolly?.caught ? panel.radio.release(dolly.cam) : 0;
    studio.movePedestal(release && dolly ? { ...dolly, release } : dolly);
    if (studio.root.visible) { studio.update(pdt, desk.studio); illuminate?.(); }
    for (const id of CAMS) {
      const camera = (concertLive ? venue.cameras.cams : studio.cams)[id], lens = camera.lens;
      // The crew fault stays pending for the operator who takes the camera back.
      if (camera.manual) { lens.trainingFocusFault = false; continue; }
      const fault = concertLive && concertRun.fault === id;
      lens.trainingFocusFault = crewMode && (fault || (!concertLive && crew.incident?.kind === 'focus' && crew.incident.cam === id));
      if (crewMode && (!concertLive || fault)) lens.focus = fault ? lens.focus * .3 : crew.focus(id, lens.focus);
    }
    devices.update(dt, s); laptop.update(dt, s);
    animateHands(pdt); // read the moving control matrices after the current frame's animation
    seen.clear(); for (const x of ['pgm', 'pvw', s.router.out.monitor, s.router.out.floor, s.router.out.led] as const) seen.add(x); routed.monitor.map = feeds.texture(s.router.out.monitor); routed.floor.map = feeds.texture(s.router.out.floor); routed.led.map = feeds.texture(s.router.out.led);
    stage.floor.map = routed.floor.map; stage.led.map = routed.led.map;
    const hit = station || operator || hud.open || busy ? null : nearby(), demand = operator?.demand ?? asDemand(hit);
    if (demand) seen.add(demand.optics().id);
    feeds.watch(run && !concertLive ? CAMS : []); scene.updateMatrixWorld(); feeds.update(clock, s, seen as never);
    if (!stopped && !(concertLive && document.hidden)) mission(concertLive ? Math.min(1, elapsed) : dt);
    if (operator) {
      cameraUI.update(s);
      renderer.clear();
      finder.draw(operator.demand, s, clock, true);
      return;
    }
    eye(dt); signs(hit, ms); const g = gripProjection(); hud.gripAt(g.x, g.y, !!gripDrag || (canMoveLaptop(station) && !hud.open && g.on)); laptop.place(cam, canvas.clientWidth, canvas.clientHeight);
    if (film && !station && ratio >= .85 && canvas.width * canvas.height <= 4200000) film(scene, cam);
    else renderer.render(scene, cam);
    finder.draw(demand, s, clock);
  }
  function size() { hud.tip(null); const W = canvas.clientWidth || innerWidth, H = canvas.clientHeight || innerHeight; renderer.setSize(W, H, false); cam.aspect = W / H; cam.updateProjectionMatrix(); }
  addEventListener('resize', size); size(); eye(0); cam.position.copy(goal.p); cam.quaternion.copy(goal.q); from.at = 1; await renderer.compileAsync(scene, cam).catch(() => undefined);
  menu(); hud.loading(null); engine.runRenderLoop(() => {
    try { frame(performance.now()); }
    catch (error) {
      engine.stopRenderLoop();
      if (!opt.onFailure) throw error;
      opt.onFailure(error);
    }
  });
  return { s, store, hud, cam, feeds, studio, venue, get production() { return desk.active; }, regie, devices, laptop, coffee, get crew() { return crew; }, begin, sit, stand, use, camKey, get run() { return run; }, get player() { return { w, yaw, pitch, third, station, camera: operator?.head.id ?? null, me, arm, travelling: from.at < 1 }; }, put(x: number, z: number, y = 0, p = -0.08) { w = walkerAt(x, z, y); yaw = y; pitch = p; }, setThird(on: boolean) { third = on; }, blocks, info: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles }) };
}
