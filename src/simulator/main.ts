// Shading simulator (simulator.html): a game around the paint model of Touch Shading for practising
// without a camera. The page keeps the state, draws picture and scopes and shows the exercises; what
// counts as solved is decided in levels.ts, the picture is calculated in camera.ts and scene.ts.
//
// Two ways to look at the same exercise: the control room in 3D (world.ts, screens.ts) and a flat page
// with picture, scope and knobs. The flat page is also what a device without WebGL 2 gets.

import '../ui/tokens.css';
import '../ui/components.css';
import './simulator.css';
import { button, field, segmented, select } from '../ui/controls';
import { filePicker, h, type Kid } from '../ui/dom';
import { LANGS, LANG_NAMES, lang, num, setLangPref, t, type Key, type Lang } from '../i18n';
import { SIGNET, neutralInterface } from '../theme';
import {
  CONTROL_IDS, DAY, NEUTRAL, exposure, referenceSetup, renderCamera, type ControlId, type Controls, type Light,
} from './camera';
import {
  FOLLOW, LEVELS, LIVE, RUNS, changed, followFair, followRun, freeExercise, grade, levelById, liveStars, measure, setupOf, starsFor,
  type Criterion, type Exercise, type Grade, type LevelId, type Run, type ScopeKind,
} from './levels';
import { controlName, knobText, makeKnob, type Knob } from './knobs';
import { makeGame, type Game } from './game';
import { Pilot } from './pilot';
import { loadProgress, record, saveProgress } from './progress';
import { PLATE_H as H, PLATE_W as W, REGIONS, makeScene, type Rect, type Scene, type SceneId } from './scene';
import { drawScope } from './scopes';
import { audienceBehind, placeRig } from './rig';
import { drawScreens } from './screens';
import { ShowfileError, readShowfile, type ShowRig } from './showfile';
import { showPanel, type LoadedCameras, type LoadedRig, type Note } from './showpanel';
import { cutPoses, mixStage, type StagePictures } from './stage';
import { say, type TalkEvent } from './talk';
import {
  MIXER_KEYS, ROUTER_KEYS, keyAt, lamps, measured, newMixer, newRouter, patch, pressMixer, pressRouter, run as runMix, take as takeMix,
  type Mixer, type Router, type SrcId,
} from './vision';
import type { Place, World } from './world';
import plateStudio from './assets/plate-studio.png?url';
import plateWindow from './assets/plate-window.png?url';
import stagePano from './assets/stage.webp?url';
import stageSpot from './assets/stage-spot.webp?url';

/** Set by vite.simulator.config.ts for the single-file build. */
declare const __SIM_STANDALONE__: boolean | undefined;
const STANDALONE = typeof __SIM_STANDALONE__ !== 'undefined' && __SIM_STANDALONE__;
const APP_URL = STANDALONE ? 'https://larszu.github.io/lz-scopes/' : './index.html';

type View = 'cam1' | 'cam2' | 'split';
const k = (s: string) => t(`shsim.${s}` as Key);

// ------------------------------------------------------------------ state

let progress = loadProgress();
let ex: Exercise = LEVELS[0];
let controls: Controls = { ...ex.start };
let view: View = 'cam2', scope: ScopeKind = 'wave', loupe = false, ghost = false, wipe = 0.5;
/** The two devices of the control room: what is on air and where the pictures go. */
let mixer: Mixer = newMixer(), router: Router = newRouter();
let mixAnim = 0, mixLast = 0;
let hintsShown = 0, solutionShown = false;
let result: Grade | null = null;
let free = { seed: Date.now() % 1e9, camera: 'B' as 'B' | 'C', scene: 'studio' as SceneId };
interface LiveRun { t: number; good: number; last: number; demo: boolean; done: boolean; level: boolean; neutral: boolean }
let live: LiveRun | null = null;
let anim = 0;
/** Loaded show files: lamps for the stage and names for the cameras. They stay in this page. */
let rig: (LoadedRig & { run: Run }) | null = null, cameras: LoadedCameras | null = null, notes: Note[] = [];

const scenes = new Map<SceneId, Scene>();
/** The pictures of the scene, undefined while they are loading. */
const sceneOf = (id: SceneId): Scene | undefined => (id === 'stage' ? stageNow() : scenes.get(id));
async function pixels(url: string): Promise<ImageData> {
  const i = new Image();
  i.src = url; await i.decode();
  const c = h('canvas', { width: i.naturalWidth, height: i.naturalHeight }).getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' })!;
  c.drawImage(i, 0, 0);
  return c.getImageData(0, 0, i.naturalWidth, i.naturalHeight);
}
const loadScene = async (id: SceneId, url: string) => { scenes.set(id, makeScene(id, (await pixels(url)).data)); };

/** The stage is only loaded when its exercise is opened, and mixed again whenever the time has moved on. */
const STAGE_FILES = import.meta.glob<string>('./assets/stage-poses-*.webp', { query: '?url', import: 'default', eager: true });
let concert: StagePictures | null = null, stageLoads = false, stageT = -1;
const stageScene: Scene = { id: 'stage', w: W, h: H, data: new Float32Array(W * H * 3) };
function stageNow(): Scene | undefined {
  if (!concert) { void loadStage(); return undefined; }
  const now = live?.t ?? 0;
  if (now !== stageT) { mixStage(concert, now, stageScene, rig?.stage.lamps); stageT = now; }
  return stageScene;
}
async function loadStage() {
  if (stageLoads) return;
  stageLoads = true;
  try {
    const pano = (await pixels(stagePano)).data, spot = (await pixels(stageSpot)).data, poses: StagePictures['poses'] = [];
    for (const [, url] of Object.entries(STAGE_FILES).sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))) { const s = await pixels(url); poses.push(...cutPoses(s.data, s.width, poses.length)); }
    concert = { pano, spot, poses };
    invalidate();
  } catch (e) { console.warn('stage pictures not available:', e); stageLoads = false; }
}
const px1 = new Uint8ClampedArray(W * H * 4), px2 = new Uint8ClampedArray(W * H * 4), shown = new Uint8ClampedArray(W * H * 4);
let refKey = '';

const run = () => (ex.id === 'follow' && rig ? rig.run : RUNS[ex.id]);
/** Stars of a run; under a loaded light that cannot be ridden it stays practice. */
const scored = () => ex.id !== 'follow' || !rig || rig.fair;
const runStars = () => (live && !live.demo && scored() ? liveStars(live.good / runTime()) : 0);
const cameraName = (c: 0 | 1) => cameras?.list[cameras.pick[c]]?.name ?? '';
const runTime = () => run()?.duration ?? LIVE.duration;
const light = (): Light => (live ? run()!.light(live.t) : DAY);
/** Measuring areas in the picture; on the stage the face, wherever it is. */
const focusRects = (): Rect[] => { const f = run()?.focus; return f ? [f(live?.t ?? 0)] : ex.focus.map((r) => REGIONS[r]); };
const running = () => !!live && !live.done;

// ------------------------------------------------------------------ page

const picture = h('canvas', { class: 'pic', width: W, height: H, role: 'img', 'aria-label': k('picture') });
const wipeLine = h('div', { class: 'wipe', role: 'slider', tabindex: 0, 'aria-label': k('wipe'), 'aria-valuemin': 0, 'aria-valuemax': 100 });
const marks = h('div', { class: 'marks', 'aria-hidden': 'true' });
const tag1 = h('span', { class: 'tag tag1' }), tag2 = h('span', { class: 'tag tag2' }), air = h('span', { class: 'air', hidden: true }, k('onAir'));
const picBox = h('div', { class: 'picbox' }, picture, marks, wipeLine, tag1, tag2, air);
const scopeCanvas = h('canvas', { class: 'scope', role: 'img' });
const viewBar = h('div', { class: 'bar2' }), scopeBar = h('div', { class: 'bar2' }), explain = h('p', { class: 'explain' });
const levelBar = h('nav', { class: 'levels', 'aria-label': k('levels') });
const task = h('div', { class: 'task' }), showBox = h('div', { class: 'showbox', hidden: true }), dock = h('div', { class: 'dock' }), results = h('div', { class: 'results', 'aria-live': 'polite' }), panel = h('section', { class: 'rcp', 'aria-label': k('panel') });
const actionRow = h('div', { class: 'actions' });
dock.append(actionRow, results);
const liveBar = h('div', { class: 'livebar', hidden: true });
const knobs = new Map<ControlId, Knob>();

// ------------------------------------------------------------------ the room in 3D

const VIEW_KEY = 'lz-scopes.simulator.view', EYE_KEY = 'lz-scopes.simulator.eye';
const wanted = () => { const q = new URLSearchParams(location.search).get('view'); if (q) return q; try { return localStorage.getItem(VIEW_KEY); } catch { return null; } };
let world: World | null = null, in3d = wanted() !== '2d', worldFailed = false;
const savedEye = (() => { try { return localStorage.getItem(EYE_KEY); } catch { return null; } })();
let eyeMode: 'first' | 'third' = savedEye === 'third' ? 'third' : 'first';
let game: Game | null = null;
/** The mission whose briefing the player has seen. */
let briefed = '';
const roomCanvas = h('canvas', { class: 'world', tabindex: 0, role: 'application', 'aria-label': k('w.room') });
const roomTip = h('div', { class: 'roomtip', 'aria-hidden': 'true', hidden: true }), roomLoad = h('p', { class: 'roomload', role: 'status' }, k('w.loading'));
const placeBar = h('div', { class: 'bar2 places' });
const cross = h('div', { class: 'cross', 'aria-hidden': 'true', hidden: true });

// ------------------------------------------------------------------ the laptop on the desk
// It runs the real LZ Scopes, not a picture of it: in the app the page next door, as a single file
// the published one. Nothing is loaded before the lid is opened.

const appFrame = h('iframe', { class: 'lapframe', title: 'LZ Scopes' }) as HTMLIFrameElement;
const appLoad = button(k('lap.load'), () => { appFrame.src = APP_URL; appBox.classList.add('loaded'); }, { variant: 'primary' });
const appBox = h('div', { class: 'lapbox', hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-label': k('lap.open') },
  h('div', { class: 'lapbar' },
    h('b', null, 'LZ Scopes'), h('span', null, STANDALONE ? k('lap.offline') : k('lap.note')), h('span', { class: 'spacer' }),
    button(k('lap.close'), () => closeApp(), { attrs: { 'data-act': 'lap-close' } })),
  h('div', { class: 'lapscreen' }, STANDALONE ? appLoad : null, appFrame));
function openApp() {
  if (!STANDALONE && !appFrame.src) { appFrame.src = APP_URL; appBox.classList.add('loaded'); }
  appBox.hidden = false;
  if (pilot.on) pilot.stop();
  world?.hold(true);
  appBox.querySelector('button')?.focus({ preventScroll: true });
}
function closeApp() { appBox.hidden = true; world?.hold(false); roomCanvas.focus({ preventScroll: true }); }
// over everything: the room sits in its own stacking context, the open laptop must not
document.body.append(appBox);
const room = h('section', { class: 'room', 'aria-label': k('w.room') });
const stage = h('div', { class: 'stage' });

async function startWorld() {
  if (world || worldFailed) return;
  try {
    const { World } = await import('./world');
    world = new World(roomCanvas, {
      turn: (c, v) => { turn(c, v); syncKnobs(); game?.knobs(true); },
      wipe: setWipe,
      press: (panel, x, y) => pressPanel(panel, x, y),
      place: () => renderPlaces(),
      point: (hit) => {
        roomTip.hidden = !hit;
        if (!hit) return;
        roomTip.replaceChildren(...hit.ids.map((c) => h('span', null, controlName(c), ' ', h('b', null, knobText(c, controls[c])))), ...(hit.usable ? [] : [h('span', { class: 'off' }, k('w.unused'))]));
        roomTip.style.transform = `translate(${Math.round(Math.min(hit.x + 18, room.clientWidth - 190))}px, ${Math.round(Math.max(8, hit.y - 46))}px)`;
      },
    });
    // the tests look into the room and at the two devices from outside
    if (import.meta.env.DEV || new URLSearchParams(location.search).has('probe')) {
      Object.assign(window, { simWorld: world, simVision: () => ({ mixer, router, view, free: !running() }) });
    }
    layoutWorld();
    world.setEye(eyeMode);
    await world.load();
    roomLoad.hidden = true;
    world.setUsable(ex.controls);
    invalidate();
  } catch (e) {
    console.warn('3D room not available:', e);
    world?.dispose(); world = null; worldFailed = true;
    set3d(false, false);
  }
}
function set3d(on: boolean, keep = true) {
  if (!on) pilot.stop();
  in3d = on;
  if (keep) try { localStorage.setItem(VIEW_KEY, on ? '3d' : '2d'); } catch { /* private mode */ }
  build(); renderAll();
  if (on) void startWorld();
}
/** The room fills the window. */
function layoutWorld() {
  if (!in3d || !world) return;
  const r = room.getBoundingClientRect();
  // nothing covers the room any more: the whole canvas is the picture
  world.resize(r.width, r.height, 0, 0, 0);
  cross.style.transform = `translate(${Math.round(world.centre.x)}px, ${Math.round(world.centre.y)}px)`;
}
const PLACE_KEYS: [string, Place][] = [['4', 'seat'], ['5', 'monitor'], ['6', 'scopes'], ['7', 'panel'], ['8', 'mixer'], ['9', 'router'], ['0', 'laptop'], ['', 'room']];
function renderPlaces() {
  keepFocus(placeBar, () => placeBar.replaceChildren(segmented(world?.place ?? 'seat', PLACE_KEYS.map(([key, p]) => [p, k(`w.p.${p}`), key ? `${k(`w.p.${p}`)} (${key})` : k(`w.p.${p}`)] as const), (p) => world?.go(p as Place), k('w.places')),
    button(k('g.walk'), () => pilot.toggle(), { pressed: pilot.on, title: k('g.walkTitle'), attrs: { 'data-act': 'walk' } }),
    segmented(eyeMode, [['first', k('g.first'), k('g.firstTitle')], ['third', k('g.third'), k('g.thirdTitle')]], (m) => setEye(m as 'first' | 'third'), k('g.eye'))));
}
/** First person or over the shoulder; picking it starts walking, because that is where it shows. */
function setEye(m: 'first' | 'third') {
  eyeMode = m;
  try { localStorage.setItem(EYE_KEY, m); } catch { /* private mode */ }
  world?.setEye(m);
  if (!pilot.on) pilot.start();
  renderPlaces();
}

/** Walking with keyboard and mouse or a gamepad. */
const VIEWS: View[] = ['cam1', 'cam2', 'split'], SCOPES: ScopeKind[] = ['wave', 'parade', 'vector'];
const pilot = new Pilot(roomCanvas, {
  world: () => (in3d && roomLoad.hidden ? world : null), values: () => controls, usable: () => ex.controls,
  turn: (c, v) => { turn(c, v); syncKnobs(); },
  nextView: () => setView(VIEWS[(VIEWS.indexOf(view) + 1) % 3]), setCam: (n) => setView(n === 1 ? 'cam1' : 'cam2'),
  nextScope: () => setScope(SCOPES[(SCOPES.indexOf(scope) + 1) % 3]), loupe: () => { loupe = !loupe; renderBars(); invalidate(); },
  // Esc while walking: the game pauses and keeps the player where they stand
  menu: () => { if (!game) return false; game.escape(); return true; },
  waiting: () => !!game?.open, confirm: () => game?.confirm(),
  check: () => actionRow.querySelector<HTMLButtonElement>('.btn-primary, .primary, [data-act="next"], [data-act="check"], [data-act="start"]')?.click(), hint: () => { if (ex.hints && !running()) showHint(); },
  eye: (m) => { eyeMode = m; try { localStorage.setItem(EYE_KEY, m); } catch { /* private mode */ } renderPlaces(); },
  press: (panel, x, y) => pressPanel(panel, x, y),
  state: (on) => { cross.hidden = !on; roomTip.hidden = true; room.classList.toggle('walking', on); renderPlaces(); layoutWorld(); },
  target: (a, held) => {
    const ids = held ? [held] : a?.use.length ? a.use : a?.ids ?? [], screen = !held && a?.screen;
    cross.classList.toggle('on', !!(held || a?.use.length)); cross.classList.toggle('held', !!held);
    const what = screen === 'laptop' ? k('lap.use')
      : screen === 'monitor' || screen === 'wave' || screen === 'vector' || screen === 'multiview' ? k(`g.${screen === 'vector' ? 'wave' : screen}`) : '';
    roomTip.hidden = !ids.length && !what;
    if (roomTip.hidden || !world) return;
    roomTip.replaceChildren(...ids.map((c) => h('span', null, controlName(c), ' ', h('b', null, knobText(c, controls[c])))), ...(what ? [h('span', null, what)] : []),
      ...(ids.length && !held && !a?.use.length ? [h('span', { class: 'off' }, k('w.unused'))] : []));
    roomTip.style.transform = `translate(${Math.round(world.centre.x + 22)}px, ${Math.round(world.centre.y - 18)}px)`;
  },
});

/** Language, flat view and the way to the app: in the game they live in the pause menu. */
const settingsRow = (): Kid => [
  !worldFailed && segmented(in3d ? '3d' : '2d', [['3d', '3D', k('w.to3d')], ['2d', '2D', k('w.to2d')]], (v) => set3d(v === '3d'), k('w.mode')),
  segmented(lang(), LANGS.map((l) => [l, l.toUpperCase(), LANG_NAMES[l]] as const), (l) => setLangPref(l as Lang), k('lang')),
  h('a', { class: 'toapp', href: APP_URL }, k('toApp')),
];

function build() {
  document.title = `${k('title')} · LZ Scopes`;
  neutralInterface({});
  const sim = document.getElementById('sim')!;
  world?.hold(false); // the flat view may be picked in the pause menu, which holds the room
  if (in3d) {
    // the game: the room fills the screen, the rest is a head-up display (game.ts)
    room.replaceChildren(roomCanvas, roomLoad, cross);
    stage.replaceChildren(room);
    game = makeGame({
      room: stage, tip: roomTip, missions: levelBar, task, panel, show: showBox, places: placeBar,
      bars: [viewBar, scopeBar], help, dock, settings: settingsRow,
    }, {
      stopped: (on) => { pilot.freeze(on); world?.hold(on); if (!on) roomCanvas.focus({ preventScroll: true }); },
      go: () => roomCanvas.focus({ preventScroll: true }),
      ready: () => readyButton()?.click(),
    });
    sim.replaceChildren(game.el);
  } else {
    game = null;
    sim.replaceChildren(
      h('header', { class: 'top' },
        h('img', { class: 'signet', src: SIGNET, alt: 'LZ' }),
        h('div', { class: 'names' }, h('h1', null, k('title')), h('span', { class: 'tagline' }, k('tagline'))),
        h('span', { class: 'spacer' }), settingsRow()),
      levelBar,
      h('main', null, h('section', { class: 'side' }, task, talkBox, dock, showBox), stage, h('div', { class: 'below' }, explain, panel, help())));
    stage.replaceChildren(h('section', { class: 'box', 'aria-label': k('view') }, viewBar, picBox), h('section', { class: 'box', 'aria-label': k('scope') }, scopeBar, scopeCanvas), liveBar);
  }
  sim.classList.toggle('w3d', in3d);
  layoutWorld();
}
const help = () => h('details', { class: 'disclosure keys' }, h('summary', null, k('keys')),
  h('p', null, k('keysText')), h('p', null, KEYS.filter(([key]) => !in3d || key !== 'S').map(([key, c]) => [h('kbd', null, key.length > 1 ? `${k('shiftKey')} ${key.slice(1)}` : key), ` ${controlName(c)}  `])),
  h('p', null, k(in3d ? 'g2.keysView' : 'keysView')), in3d && h('p', null, k('w.keys')), in3d && h('p', null, k('g.keys')), in3d && h('p', null, k('g.pad')), h('p', null, k('centreHint')), h('p', { class: 'hint note' }, k('note')));

/** Letters that pick a knob; '^X' = with Shift. */
const KEYS: [string, ControlId][] = [
  ['I', 'iris'], ['M', 'masterBlack'], ['R', 'whiteR'], ['B', 'whiteB'], ['^R', 'blackR'], ['^B', 'blackB'], ['G', 'masterGamma'], ['K', 'knee'], ['S', 'saturation'], ['H', 'hue'],
];

function starRow(n: number) {
  return h('span', { class: 'stars', role: 'img', 'aria-label': t('shsim.starsLabel', { n }) }, [1, 2, 3].map((i) => h('i', { class: i <= n ? 'on' : '' }, '★')));
}

function renderLevels() {
  const item = (id: string, no: string, name: string, stars: number | null) => h('button', {
    type: 'button', 'data-level': id, 'aria-current': ex.id === id ? 'step' : null, class: stars ? 'done' : '',
    title: stars === null ? name : `${name}: ${stars ? t('shsim.starsLabel', { n: stars }) : k('notDone')}`, onclick: () => open(id),
  }, no && h('b', null, no), h('span', { class: 'lname' }, name), stars !== null && starRow(stars));
  levelBar.replaceChildren(
    ...LEVELS.map((l, i) => item(l.id, String(i + 1), k(`l.${l.id}.name`), progress[l.id as LevelId]?.stars ?? 0)),
    item('free', '', k('free'), null));
  // keep the current exercise in view on narrow screens without moving the page
  const cur = levelBar.querySelector<HTMLElement>('[aria-current]');
  if (cur) levelBar.scrollLeft = cur.offsetLeft - (levelBar.clientWidth - cur.offsetWidth) / 2;
}

/** Loading a show file belongs to the exercise on the stage. */
function renderShow() {
  showBox.hidden = ex.id !== 'follow';
  if (showBox.hidden) return;
  showBox.replaceChildren(showPanel({ rig, cameras, notes }, { load: showPicker.pick, turn: () => { if (rig) { useRig(rig.file, rig.rig, !rig.turned); open('follow', true); } }, reset: resetShow, pick: pickCamera }));
}

function renderTask() {
  const no = LEVELS.findIndex((l) => l.id === ex.id) + 1;
  const goal = t(`shsim.l.${ex.id}.goal` as Key, { s: runTime() });
  task.replaceChildren(
    h('p', { class: 'kick' }, no ? t('shsim.levelN', { n: no }) : k('free')),
    h('h2', null, no ? k(`l.${ex.id}.name`) : k('free')),
    h('p', { class: 'story' }, k(ex.id === 'follow' && rig ? 'show.story' : `l.${ex.id}.story`)),
    h('div', { class: 'goal' }, h('b', null, k('goal')), h('p', null, goal),
      run() && h('ul', null,
        h('li', null, ex.id === 'follow' ? t('shsim.follow.goalLevel', { lo: FOLLOW.skin - FOLLOW.level, hi: FOLLOW.skin + FOLLOW.level }) : t('shsim.live.goalLevel', { lo: 90 - LIVE.level, hi: 90 + LIVE.level })),
        h('li', null, ex.id === 'follow' ? k('follow.goalTone') : t('shsim.live.goalNeutral', { tol: LIVE.neutral })),
        scored() && h('li', null, t('shsim.live.need', { n: LIVE.pass * 100 })))),
    ...(ex.id === 'free' ? [h('div', { class: 'freeopts' },
      field(k('freeCam'), select(free.camera, [['B', k('makeB')], ['C', k('makeC')]], (v) => { free.camera = v as 'B' | 'C'; open('free', true); }, k('freeCam'))),
      field(k('freeScene'), select(free.scene, [['studio', k('sceneStudio')], ['window', k('sceneWindow')]], (v) => { free.scene = v as SceneId; open('free', true); }, k('freeScene'))))] : []));
}

const unit = (c: Criterion, v: number, digits?: number) => `${num(Math.abs(v) < 0.05 ? 0 : v, digits).replace('-', '−')}${c.unit === '%' ? ' %' : c.unit}`;
function rangeText(c: Criterion): string {
  if (c.unit === '') return k('result.yes');
  return t(`shsim.range.${c.mode}`, { target: c.mode === 'both' ? num(c.target) : unit(c, c.target), tol: unit(c, c.tol) });
}

function resultTable(g: Grade) {
  return h('table', null,
    h('thead', null, h('tr', null, h('th', null, k('result.item')), h('th', null, k('result.value')), h('th', null, k('result.target')))),
    h('tbody', null, g.results.map((r) => h('tr', { class: r.ok ? 'ok' : 'bad', 'data-crit': r.c.id },
      h('td', null, h('i', { class: 'tick', role: 'img', 'aria-label': k(r.ok ? 'result.inRange' : 'result.outRange') }, r.ok ? '✓' : '✗'), k(`crit.${r.c.id}`)),
      h('td', null, r.c.unit === '' ? k(r.value ? 'result.yes' : 'result.no') : unit(r.c, r.value, 1)),
      h('td', null, rangeText(r.c))))));
}

function renderDock() {
  const isLive = !!run(), isFree = ex.id === 'free', busy = running();
  const solvedNow = result?.solved || (isLive && live?.done && runStars() > 0);
  const actions: Kid[] = [];
  if (isLive) actions.push(busy ? button(k('stop'), () => open(ex.id), { attrs: { 'data-act': 'stop' } }) : button(k('start'), () => startLive(false), { variant: solvedNow ? 'default' : 'primary', attrs: { 'data-act': 'start' } }));
  else actions.push(button(k('check'), check, { variant: solvedNow ? 'default' : 'primary', attrs: { 'data-act': 'check' } }));
  if (ex.hints && !busy) actions.push(button(hintsShown ? `${k('hint')} ${hintsShown}/${ex.hints}` : k('hint'), showHint, { attrs: { 'data-act': 'hint' } }));
  if (!busy) actions.push(button(k('solve'), solve, { attrs: { 'data-act': 'solve' } }));
  if (isFree) actions.push(button(k('shuffle'), () => { free.seed++; open('free'); }, { attrs: { 'data-act': 'shuffle' } }));
  else if (!isLive) actions.push(button(k('reset'), () => open(ex.id), { attrs: { 'data-act': 'reset' } }));
  if (solvedNow && !isFree) {
    const next = LEVELS[LEVELS.findIndex((l) => l.id === ex.id) + 1];
    actions.unshift(button(next ? k('next') : k('toFree'), () => open(next?.id ?? 'free'), { variant: 'primary', attrs: { 'data-act': 'next' } }));
  }
  const parts: Kid[] = [];
  if (isLive && live?.done) {
    const share = live.good / runTime(), stars = runStars();
    parts.push(h('div', { class: ['verdict', stars && 'win'] },
      h('b', null, stars ? k('result.solved') : k('live.done')), !live.demo && scored() && starRow(stars),
      h('p', null, t('shsim.live.share', { n: Math.round(share * 100) }), stars ? null : `. ${!scored() ? k('show.free') : live.demo ? k('result.noStars') : t('shsim.live.need', { n: LIVE.pass * 100 })}`),
      stars > 0 && h('p', { class: 'learn' }, k(`l.${ex.id}.learn`))));
  }
  if (result) {
    const stars = result.solved && !isFree ? starsFor(hintsShown, solutionShown) : 0;
    parts.push(h('div', { class: ['verdict', result.solved && 'win'] },
      h('b', null, result.solved ? k('result.solved') : t('shsim.result.some', { ok: result.ok, of: result.results.length })),
      result.solved && !isFree && !solutionShown && starRow(stars),
      h('span', { class: 'score' }, t('shsim.result.score', { n: result.score })),
      result.solved && solutionShown && !isFree && h('p', null, k('result.noStars')),
      result.solved && !isFree && h('p', { class: 'learn' }, k(`l.${ex.id}.learn`))),
    resultTable(result),
    ex.criteria.some((c) => c.startsWith('m')) && h('p', { class: 'hint' }, k('vsRef')));
  }
  if (solutionShown) parts.push(solutionBox());
  for (let i = hintsShown; i > 0; i--) parts.push(h('div', { class: 'tip' }, h('b', null, t('shsim.hintN', { n: i, of: ex.hints })), h('p', null, k(`l.${ex.id}.h${i}`))));
  actions.push(button('✕', () => dock.classList.add('folded'), { title: k('fold'), attrs: { class: 'btn fold', 'aria-label': k('fold') } }));
  dock.classList.remove('folded');
  results.replaceChildren(...(parts.flat().filter(Boolean) as Node[]));
  keepFocus(actionRow, () => actionRow.replaceChildren(...(actions as Node[])));
  results.scrollTop = 0;
  game?.ready(readyButton()?.textContent ?? null);
}
/** The button in the dock that starts the show or reports ready; the game presses it for the player. */
const readyButton = () => actionRow.querySelector<HTMLButtonElement>('[data-act="start"], [data-act="check"]');

let solutionFrom: Controls = NEUTRAL;
function solutionBox() {
  if (run()) return h('div', { class: 'sol' }, h('b', null, k('sol.title')), h('p', null, k('sol.live')));
  const ids = changed(solutionFrom, ex.solution, ex.controls);
  return h('div', { class: 'sol' }, h('b', null, k('sol.title')),
    ids.length ? h('ul', null, ids.map((c) => h('li', { 'data-sol': c }, h('b', null, controlName(c)), h('span', { class: 'fromto' }, `${knobText(c, solutionFrom[c])} → ${knobText(c, ex.solution[c])}`),
      h('span', null, k(`why.${c === 'iris' && exposure(ex.solution.iris) === 0 ? 'irisClosed' : c}`))))) : h('p', null, k('sol.nothing')));
}

function renderPanel() {
  knobs.clear();
  for (const c of CONTROL_IDS) if (ex.controls.includes(c)) knobs.set(c, makeKnob(c, (v) => turn(c, v)));
  const iris = knobs.get('iris'), rest = [...knobs].filter(([c]) => c !== 'iris').map(([, n]) => n.el);
  panel.replaceChildren(h('h3', { class: 'kicker' }, k('panel')), h('div', { class: ['desk', !iris && 'no-iris', !rest.length && 'only-iris'] }, iris?.el, rest.length > 0 && h('div', { class: 'knobs' }, ...rest)));
  syncKnobs();
}
const syncKnobs = () => { for (const [c, n] of knobs) n.set(controls[c]); };

/** Rebuilt button rows: the button at the same place gets the keyboard focus back. */
function keepFocus(row: HTMLElement, rebuild: () => void) {
  const at = [...row.querySelectorAll('button')].indexOf(document.activeElement as HTMLButtonElement);
  rebuild();
  if (at >= 0) { const b = row.querySelectorAll('button'); b[Math.min(at, b.length - 1)]?.focus({ preventScroll: true }); }
}

function renderBars() {
  keepFocus(viewBar, () => viewBar.replaceChildren(segmented(view, [['cam1', k('viewCam1')], ['cam2', k('viewCam2')], ['split', k('viewSplit')]], (v) => setView(v as View), k('view'))));
  const loupeBtn = button(k('loupe'), () => { loupe = !loupe; renderBars(); invalidate(); }, { pressed: loupe, title: k('loupeTitle'), attrs: { 'data-act': 'loupe' } });
  const ghostBtn = button([h('span', { class: 'long' }, k('ghost')), h('span', { class: 'short' }, k('ghostShort'))], () => { ghost = !ghost; renderBars(); invalidate(); }, { pressed: ghost, title: k('ghostTitle'), attrs: { 'data-act': 'ghost', 'aria-label': k('ghost') } });
  keepFocus(scopeBar, () => scopeBar.replaceChildren(segmented(scope, (['wave', 'parade', 'vector'] as const).map((s) => [s, k(`scope.${s}`)] as const), (v) => setScope(v as ScopeKind), k('scope')), h('span', { class: 'spacer' }), loupeBtn, ghostBtn));
  explain.textContent = k(`see.${scope}`);
  scopeCanvas.setAttribute('aria-label', k(`scope.${scope}`));
  tag1.replaceChildren(h('b', null, titled(k('cam1'), 0)), ` ${k('cam1Sub')}`);
  tag2.replaceChildren(h('b', null, titled(k('cam2'), 1)), ` ${t('shsim.cam2Sub', { make: ex.camera })}`);
  tag1.hidden = view === 'cam2'; tag2.hidden = view === 'cam1';
  wipeLine.hidden = view !== 'split';
  renderMarks();
  picBox.style.setProperty('--wipe', `${wipe * 100}%`);
  wipeLine.setAttribute('aria-valuenow', String(Math.round(wipe * 100)));
}
const titled = (camera: string, c: 0 | 1) => (cameraName(c) ? `${camera} · ${cameraName(c)}` : camera);
const renderMarks = () => marks.replaceChildren(...focusRects().map((r) => h('i', { style: { left: `${r[0] * 100}%`, top: `${r[1] * 100}%`, width: `${(r[2] - r[0]) * 100}%`, height: `${(r[3] - r[1]) * 100}%` } })));
const setView = (v: View) => { view = v; router = patch(router, 'scope', v); renderBars(); invalidate(); };
/** The instruments measure what the router puts on them; a bus follows the mixer. */
function followRouter() {
  const m = measured(router, mixer);
  if (m !== view) { view = m; renderBars(); }
  invalidate();
}
/** A key on one of the two panels in the room, or the laptop. While the show runs, the director has the mixer. */
function pressPanel(panel: 'mixer' | 'router' | 'laptop', x: number, y: number) {
  if (panel === 'laptop') { openApp(); return; }
  const key = keyAt(panel === 'mixer' ? MIXER_KEYS : ROUTER_KEYS, x, y);
  if (!key) return;
  if (panel === 'router') router = pressRouter(router, key);
  else if (running()) return;
  else { mixer = pressMixer(mixer, key); runMixer(); }
  followRouter();
}
/** Lets a dissolve run; it is the only thing on the mixer that moves by itself. */
function runMixer() {
  if (!mixer.going || mixAnim) return;
  mixLast = performance.now();
  const step = (now: number) => {
    mixer = runMix(mixer, Math.max(0, Math.min(0.1, (now - mixLast) / 1000)));
    mixLast = now;
    mixAnim = mixer.going ? requestAnimationFrame(step) : 0;
    followRouter();
  };
  mixAnim = requestAnimationFrame(step);
}
/** What the director does at the panel: takes a camera on air. */
function director(to: SrcId) {
  if (mixer.pgm === to) return;
  mixer = takeMix(mixer.pvw === to ? mixer : { ...mixer, pvw: to });
  runMixer(); followRouter();
}
const setScope = (s: ScopeKind) => { scope = s; renderBars(); invalidate(); };

// ------------------------------------------------------------------ actions

/** `stay`: something in the pause menu changed the exercise, so the menu stays where it is. */
function open(id: string, stay = false) {
  cancelAnimationFrame(anim); anim = 0;
  live = null;
  ex = id === 'free' ? freeExercise(free.seed, free.camera, free.scene) : levelById(id) ?? LEVELS[0];
  controls = { ...ex.start };
  hintsShown = 0; solutionShown = false; result = null;
  view = 'cam2'; scope = ex.scope; ghost = ex.ghost; loupe = !!ex.loupe;
  try { history.replaceState(null, '', `#${ex.id}`); } catch { /* file:// in some browsers */ }
  air.hidden = true; liveBar.hidden = true;
  world?.setUsable(ex.controls);
  if (world && world.place !== 'seat') world.go('seat');
  renderAll();
  if (!stay) {
    game?.resume();
    // trying again is not a new mission: no second briefing
    if (briefed !== ex.id) game?.brief(missionNow());
  }
  briefed = ex.id;
  talk(ex.id === 'free' ? { kind: 'free' } : { kind: 'job', task: k(`l.${ex.id}.name`) });
}
function renderAll() { renderLevels(); renderTask(); renderShow(); renderDock(); renderPanel(); renderBars(); renderPlaces(); renderMission(); layoutWorld(); invalidate(); }

/** The mission as the head-up display shows it: number, name, stars and the one line of the goal. */
function missionNow() {
  const no = LEVELS.findIndex((l) => l.id === ex.id) + 1;
  return {
    no, name: no ? k(`l.${ex.id}.name`) : k('free'),
    goal: t(`shsim.l.${ex.id}.goal` as Key, { s: runTime() }),
    story: k(ex.id === 'follow' && rig ? 'show.story' : `l.${ex.id}.story`),
    stars: progress[ex.id as LevelId]?.stars ?? 0,
  };
}
const renderMission = () => game?.mission(missionNow());

function turn(c: ControlId, v: number) {
  controls = { ...controls, [c]: v };
  // on air the live loop draws; at rest a hand on the knob stops the running solution
  if (running()) return;
  if (anim) { cancelAnimationFrame(anim); anim = 0; syncKnobs(); }
  dock.classList.add('folded'); // narrow screens: the knobs need the room
  // an old result no longer fits the picture
  if (result) { result = null; renderDock(); dock.classList.add('folded'); }
  invalidate();
}

function check() {
  if (anim) return;
  render();
  if (!sceneOf(ex.scene)) return;
  result = grade(ex.criteria, measure(px2, W, H, controls.iris), measure(px1, W, H, NEUTRAL.iris));
  if (result.solved && ex.id !== 'free' && !solutionShown) {
    progress = record(progress, ex.id as LevelId, { stars: starsFor(hintsShown, false), score: result.score });
    saveProgress(progress); renderLevels();
  }
  renderDock();
  // in the game a try ends with a screen of its own, as a mission does
  game?.debrief(solutionShown ? k('sol.title') : k(result.solved ? 'g2.done' : 'g2.notYet'), result.solved && !solutionShown);
  if (!solutionShown || result.solved) talk(result.solved ? { kind: 'done' } : { kind: 'again', crit: offTarget() });
}

function showHint() {
  // folded away on a narrow screen: show the known hints again before spending the next one
  if (!(hintsShown && getComputedStyle(results).display === 'none')) hintsShown = Math.min(ex.hints, hintsShown + 1);
  renderDock();
  game?.debrief(k('hint'), false);
  talk({ kind: 'asked' });
}

/** Show the solution: the knobs run there within a second (at once with reduced motion). */
function solve() {
  if (anim) return;
  solutionFrom = { ...controls }; solutionShown = true; result = null;
  game?.resume(); // the player watches the knobs run
  talk({ kind: 'shown' });
  if (run()) { startLive(true); return; }
  renderDock();
  const from = controls, t0 = performance.now(), ms = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1100;
  const step = (now: number) => {
    const f = ms ? Math.min(1, (now - t0) / ms) : 1, e = f * f * (3 - 2 * f);
    controls = { ...from };
    for (const c of ex.controls) controls[c] = Math.round(from[c] + (ex.solution[c] - from[c]) * e);
    syncKnobs(); invalidate();
    if (f < 1) anim = requestAnimationFrame(step); else { anim = 0; check(); }
  };
  anim = requestAnimationFrame(step);
}

function startLive(demo: boolean) {
  game?.resume();
  controls = { ...ex.start }; syncKnobs();
  live = { t: 0, good: 0, last: performance.now(), demo, done: false, level: true, neutral: true };
  if (!demo) solutionShown = false;
  setView('cam2'); director('cam2'); air.hidden = false; liveBar.hidden = false;
  if (!demo) talk({ kind: 'air' });
  renderBars(); renderDock();
  // phone: picture and scope stick to the top, so scroll until the knobs lie right below them
  if (innerWidth <= 700 && getComputedStyle(stage).position === 'sticky') window.scrollTo({ top: scrollY + panel.getBoundingClientRect().top - stage.offsetHeight });
  anim = requestAnimationFrame(liveStep);
}

function liveStep(now: number) {
  const l = live, r = run();
  if (!l || l.done || !r) return;
  // the time starts with the first picture and stands still while the game is paused
  if (!sceneOf(ex.scene) || game?.open) { l.last = now; anim = requestAnimationFrame(liveStep); return; }
  // a hidden tab or a slow frame does not run away from the player
  const dt = Math.max(0, Math.min(0.1, (now - l.last) / 1000));
  l.last = now; l.t = Math.min(runTime(), l.t + dt);
  if (l.demo) { controls = r.ideal(l.t, ex.start); syncKnobs(); }
  render();
  const ok = r.ok(px2, W, H, controls, l.t);
  l.level = ok.level; l.neutral = ok.neutral;
  if (ok.level && ok.neutral) l.good += dt;
  if (l.t >= runTime()) {
    l.done = true; anim = 0; air.hidden = true; director('cam1');
    if (!l.demo) talk({ kind: 'off', good: runStars() > 0 });
    if (!l.demo) {
      const share = l.good / runTime();
      if (runStars()) { progress = record(progress, ex.id as LevelId, { stars: runStars(), score: Math.round(share * 100) }); saveProgress(progress); renderLevels(); }
    }
    renderDock();
    game?.debrief(l.demo ? k('live.done') : k(runStars() ? 'g2.done' : 'g2.notYet'), !l.demo && runStars() > 0);
  } else anim = requestAnimationFrame(liveStep);
  renderLiveBar();
}

const liveFill = h('i'), liveTime = h('span', { class: 'ltime' }), liveShare = h('span'), liveState = h('span', { class: 'lstate' });
liveBar.append(liveState, liveTime, liveShare, h('div', { class: 'ltrack' }, liveFill));
function renderLiveBar() {
  if (!live) { game?.air(null); return; }
  game?.air(live.done ? null : {
    time: t('shsim.live.time', { s: Math.ceil(runTime() - live.t) }),
    share: live.t ? Math.min(1, live.good / live.t) : 1,
    state: k(live.level ? (live.neutral ? 'live.good' : 'live.neutral') : 'live.level'),
    good: live.level && live.neutral,
  });
  liveFill.style.width = `${(live.t / runTime()) * 100}%`;
  liveTime.textContent = t('shsim.live.time', { s: Math.ceil(runTime() - live.t) });
  liveShare.textContent = t('shsim.live.share', { n: live.t ? Math.min(100, Math.round((live.good / live.t) * 100)) : 100 });
  liveState.textContent = k(live.level ? (live.neutral ? 'live.good' : 'live.neutral') : 'live.level');
  liveState.classList.toggle('bad', !(live.level && live.neutral));
}

// ------------------------------------------------------------------ show files

const showPicker = filePicker('', (files) => void loadShow(files), true);
showPicker.input.dataset.show = 'file';
document.body.append(showPicker.input);

let loading = 0;
function useRig(file: string, data: ShowRig, turned: boolean) {
  const placed = placeRig(data, turned);
  rig = { file, rig: data, turned, stage: placed, fair: followFair(placed.lamps), run: followRun(placed.lamps) };
  stageT = -1;
}
function resetShow() { loading++; rig = null; cameras = null; notes = []; stageT = -1; open('follow', true); }
function pickCamera(c: 0 | 1, at: number) { if (cameras) { cameras.pick[c] = at; renderBars(); invalidate(); } }

/** Reads the files one after the other in this page; nothing is sent anywhere. */
async function loadShow(files: File[]) {
  const mine = ++loading, found: Note[] = [];
  notes = [{ busy: true }]; open('follow', true);
  game?.pause(); // what was found in the file stands in the pause menu
  for (const f of files.slice(0, 8)) {
    let note: Note | null = null;
    try {
      const s = await readShowfile(f.name, f.size, async () => new Uint8Array(await f.arrayBuffer()));
      if (mine !== loading) return; // a newer file or the way back was chosen meanwhile
      if (s.kind === 'native') note = { native: s.program };
      else if (s.kind === 'cameras') cameras = { file: f.name, list: s.cameras, pick: [0, Math.min(1, s.cameras.length - 1)] };
      else if (s.rig.lamps.length) useRig(f.name, s.rig, audienceBehind(s.rig));
      else note = { problem: 'noLamps', file: f.name };
    } catch (e) {
      if (!(e instanceof ShowfileError)) console.warn('show file:', e);
      note = { problem: e instanceof ShowfileError ? e.code : 'read', file: f.name };
    }
    if (note) found.push(note);
  }
  if (mine !== loading) return;
  notes = found; open('follow', true);
}

// ------------------------------------------------------------------ talkback
// The director speaks over the intercom: one short line about what just happened. It is the voice
// around the exercises, so the page feels like a shift and not like a worksheet.

const talkWho = h('b', null), talkText = h('p', null);
const talkBox = h('div', { class: 'talk', role: 'status', hidden: true }, h('i', { class: 'tdot', 'aria-hidden': 'true' }), h('div', null, talkWho, talkText));
let talkTurn = 0, talkTimer = 0;
function talk(e: TalkEvent) {
  const line = say(e, talkTurn++);
  talkWho.textContent = k('talk.who');
  talkText.textContent = t(line.key, line.values);
  talkBox.hidden = false;
  talkBox.classList.remove('fresh'); void talkBox.offsetWidth; talkBox.classList.add('fresh');
  clearTimeout(talkTimer);
  talkTimer = window.setTimeout(() => { talkBox.hidden = true; }, 14_000);
  game?.say(k('talk.who'), t(line.key, line.values));
}
/** What the director grumbles about: the first thing that is not in range yet. */
function offTarget(): string {
  const bad = result?.results.find((r) => !r.ok);
  return bad ? k(`crit.${bad.c.id}`) : k('crit.level');
}

const dropHere = h('div', { class: 'drophere', hidden: true, 'aria-hidden': 'true' }, h('b', null));
document.body.append(dropHere);
const withFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
document.addEventListener('dragover', (e) => { if (withFiles(e)) { e.preventDefault(); dropHere.firstElementChild!.textContent = k('show.drop'); dropHere.hidden = false; } });
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) dropHere.hidden = true; });
document.addEventListener('drop', (e) => { if (!withFiles(e)) return; e.preventDefault(); dropHere.hidden = true; const f = [...e.dataTransfer!.files]; if (f.length) void loadShow(f); });

// ------------------------------------------------------------------ drawing

let pending = 0;
function invalidate() { if (!pending) pending = requestAnimationFrame(() => { pending = 0; render(); }); }

function render() {
  const s = sceneOf(ex.scene), key = `${ex.scene}:${ex.refKnee}`;
  if (!s) return; // the pictures are still loading
  const moving = run()?.focus;
  if (moving) {
    // camera 1 stands next to camera 2 and is ridden right; where only the multiview shows it, every third picture is enough
    if (!in3d) renderMarks();
    if (!running() || view !== 'cam2' || ghost || frameNo % 3 === 0) renderCamera(s, { ...referenceSetup(ex.refKnee), controls: run()!.ideal(live?.t ?? 0, { ...NEUTRAL, knee: ex.refKnee }) }, px1);
    refKey = '';
  } else if (key !== refKey) { renderCamera(s, referenceSetup(ex.refKnee), px1); refKey = key; }
  renderCamera(s, setupOf(ex, controls, light()), px2);
  let out = view === 'cam1' ? px1 : px2;
  if (view === 'split') {
    // left of the line camera 1, right of it camera 2; the scopes measure exactly this picture
    shown.set(px2);
    const n = Math.round(wipe * W) * 4;
    for (let y = 0; y < H; y++) shown.set(px1.subarray(y * W * 4, y * W * 4 + n), y * W * 4);
    out = shown;
  }
  if (in3d) { if (world) renderRoom(out); return; }
  picture.getContext('2d')!.putImageData(new ImageData(out as Uint8ClampedArray<ArrayBuffer>, W, H), 0, 0);
  drawScope(scopeCanvas, out, W, H, { kind: scope, loupe, ghost: ghost && view !== 'cam1' ? px1 : null, focus: focusRects() });
}

let frameNo = 0;
/** What the multiview shows large of both cameras: the chart, on the stage the face. */
function detail(): { rect: Rect; name: string } {
  const f = run()?.focus?.(live?.t ?? 0);
  if (!f) return { rect: [0.055, 0.44, 0.375, 1], name: k('w.chart') };
  const x = Math.max(0.12, Math.min(0.88, (f[0] + f[2]) / 2));
  return { rect: [x - 0.12, 0, x + 0.12, 0.42], name: k('w.face') };
}
function renderRoom(out: Uint8ClampedArray) {
  const w = world!, onAir = running();
  w.setValues(controls); w.setWipe(view === 'split');
  const lamp = lamps(mixer);
  w.setTally('rcp1', lamp.cam1); w.setTally('rcp2', lamp.cam2); w.setTally('multi', 'off');
  w.setTally('monitor', view === 'cam1' ? lamp.cam1 : lamp.cam2);
  const status = live && !live.done ? `${t('shsim.live.time', { s: Math.ceil(runTime() - live.t) })} · ${k(live.level ? (live.neutral ? 'live.good' : 'live.neutral') : 'live.level')}`
    : result?.solved ? k('result.solved') : k('w.practice');
  drawScreens(w.screens, {
    w: W, h: H, px1, px2, out, view, wipe, scope, loupe, ghost, focus: focusRects(), detail: detail(), controls, usable: ex.controls, make: ex.camera, onAir, status,
    task: ex.id === 'free' ? k('free') : k(`l.${ex.id}.name`), names: [titled(k('cam1'), 0), titled(k('cam2'), 1)],
    mixer, router, mixerFree: !onAir,
  }, onAir && frameNo++ % 3 !== 0, (id) => w.touch(id));
}

// ------------------------------------------------------------------ wipe, keyboard

const setWipe = (v: number) => { wipe = Math.max(0, Math.min(1, v)); picBox.style.setProperty('--wipe', `${wipe * 100}%`); wipeLine.setAttribute('aria-valuenow', String(Math.round(wipe * 100))); invalidate(); };
let wiping = false;
picBox.addEventListener('pointerdown', (e) => {
  if (view !== 'split' || e.button) return;
  wiping = true; picBox.setPointerCapture(e.pointerId); wipeLine.focus({ preventScroll: true }); e.preventDefault();
  dragWipe(e);
});
const dragWipe = (e: PointerEvent) => { if (!wiping) return; const r = picBox.getBoundingClientRect(); setWipe((e.clientX - r.left) / r.width); };
picBox.addEventListener('pointermove', dragWipe);
for (const n of ['pointerup', 'pointercancel']) picBox.addEventListener(n, () => { wiping = false; });
wipeLine.addEventListener('keydown', (e) => {
  const d = { ArrowLeft: -0.02, ArrowRight: 0.02 }[e.key];
  if (d) { setWipe(wipe + d); e.preventDefault(); }
});

document.addEventListener('keydown', (e) => {
  if (!appBox.hidden && e.key === 'Escape') { closeApp(); e.preventDefault(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey || !appBox.hidden || (e.target as HTMLElement).closest('select, input, textarea')) return;
  // the game: Esc opens the pause and closes what is open, Enter reports ready
  if (game && e.key === 'Escape' && !pilot.on) { if (game.escape()) e.preventDefault(); return; }
  if (game && e.key === 'Enter' && !game.open && !pilot.on) {
    if ((e.target as HTMLElement).closest('button')) return; // Enter on a button presses that button
    const b = readyButton();
    if (b) { b.click(); e.preventDefault(); }
    return;
  }
  if (game?.open) return;
  // the game: a step gets the player up from the chair, V shows them from behind
  if (game && !e.shiftKey && /^Key[WASD]$/.test(e.code)) { pilot.start(e.code); e.preventDefault(); return; }
  if (game && !e.shiftKey && e.code === 'KeyV') { setEye(eyeMode === 'first' ? 'third' : 'first'); return; }
  if (game && !e.shiftKey && e.code === 'KeyP') { setScope(SCOPES[(SCOPES.indexOf(scope) + 1) % 3]); return; }
  const key = e.key.toUpperCase();
  const knob = KEYS.find(([n]) => n === (e.shiftKey ? `^${key}` : key));
  if (knob) { const n = knobs.get(knob[1]); if (n) { game?.knobs(true); n.focus(); e.preventDefault(); } return; }
  if (e.shiftKey) return;
  const act: Record<string, () => void> = {
    1: () => setView('cam1'), 2: () => setView('cam2'), 3: () => setView('split'),
    W: () => setScope('wave'), P: () => setScope('parade'), V: () => setScope('vector'), Z: () => { loupe = !loupe; renderBars(); invalidate(); },
    F: () => pilot.start(),
    ...Object.fromEntries(PLACE_KEYS.filter(([n]) => n).map(([n, p]) => [n, () => in3d && world?.go(p)])),
  };
  act[key]?.();
});

const sized = new ResizeObserver(() => {
  // knobs that get the focus must not end up behind the picture (it sticks to the top on phones)
  document.documentElement.style.setProperty('--stage-h', `${stage.offsetHeight}px`);
  layoutWorld(); invalidate();
});
for (const el of [scopeCanvas, room, panel, stage]) sized.observe(el);
addEventListener('hashchange', () => { const id = location.hash.slice(1); if (id !== ex.id && (id === 'free' || levelById(id))) open(id); });

await Promise.all([loadScene('studio', plateStudio), loadScene('window', plateWindow), document.fonts?.ready]);
build();
open(location.hash.slice(1) || (LEVELS.find((l) => !progress[l.id as LevelId]?.stars)?.id ?? LEVELS[0].id));
if (in3d) void startWorld();
