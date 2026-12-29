// Shading simulator: the campaign. Pure logic without DOM and three.js (test/simMissions.test.ts plays all
// of it). A mission is a row of steps; a step looks at the picture levels and at the state of the devices,
// never at which key was pressed, so every way that leads there counts.

import { t, type Key } from '../../i18n';
import { DAY, MATRIX, NEUTRAL, REF_BLACK, renderCamera, type Bias } from '../camera';
import { CAMS, CREW_AT, plugOf, type AreaId, type CamId, type GameState, type MissionCard, type MissionEvent, type MissionRun, type MissionReview, type MissionView, type Objective, type SourceId, type Speaker, type StationId, type Store, type V3 } from '../contract';
import { cut, newMixer, picture } from '../devices/mixer';
import { newRouter } from '../devices/router';
import { signalMission } from './signal';
import { CHART_LIN, GREY_CARD } from '../scene';

const k = (s: string, p?: Record<string, string | number>) => t(`shmis.${s}` as Key, { ...NUMBERS, ...p });
/** Level in percent a camera that is set right gives for a light. */
function should(lin: readonly number[]): [number, number, number] {
  const n = 64, data = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) data[i] = lin[i % 3];
  const o = renderCamera({ id: 'studio', w: n, h: 1, data }, { controls: { ...NEUTRAL }, bias: {}, matrix: MATRIX.A, light: DAY }), c = [0, 0, 0]; for (let i = 0; i < o.length; i++) if (i % 4 < 3) c[i % 4] += o[i] / n / 2.55; return c as [number, number, number];
}
export const WHITE = should(CHART_LIN[18])[1], GREY = should([GREY_CARD, GREY_CARD, GREY_CARD])[1], CAPPED = should([0, 0, 0])[1];
/** Range of the luma of a face that looks right (skin of the guests at the nominal setting: 58 … 65 %). */
export const SKIN = [54, 70] as const;

/** The same numbers in every text. */
const NUMBERS = { w: Math.round(WHITE), b: CAPPED.toFixed(1), s0: SKIN[0], s1: SKIN[1] };

type Scopes = readonly ('waveform' | 'parade' | 'vectorscope' | 'falsecolor' | 'histogram')[];
export interface Ctx { v: MissionView; s: GameState; /** seconds in this step */ t: number; mem: Record<string, number> }
export interface Step {
  id: string; where: StationId | V3 | ((c: Ctx) => StationId | V3 | null);
  /** 0 … 1, 1 = as it should be */ check(c: Ctx): number; /** seconds it has to stay so */ hold?: number;
  cut?(c: Ctx, m: GameState['mixer']): void;
  detail?(c: Ctx): string; enter?(c: Ctx): void; tick?(c: Ctx, say: Say): void;
  who?: Speaker; hints?: number; look?: { scopes: Scopes; area: AreaId | null; cam: CamId };
}
type Say = (who: Speaker, key: string, p?: Record<string, string | number>, urgent?: boolean) => void;
export interface Mission { id: string; unlockAfter?: string; minutes: number; setup(s: GameState): void; steps: readonly Step[]; /** a live show instead of steps that wait */ live?: Live }
interface Live { seconds: number; /** what happens when */ script: readonly { at: number; run(s: GameState, say: Say): void }[]; /** 0 … 1: how good the programme looks right now */ look(c: Ctx): number; goal: string }

// ------------------------------------------------------------------ measuring

const near = (a: number, b: number, tol: number) => Math.max(0, Math.min(1, 1 - (Math.abs(a - b) - tol) / 25));
const pct = (n: number) => `${n.toFixed(0)} %`;
/** Is the area as bright as it should be? */
const bright = (c: Ctx, cam: CamId, area: AreaId, want: number, tol: number) => { const l = c.v.level(cam, area); return l ? near(l.g, want, tol) : 0; };
/** Are the three channels of the area alike? */
const plain = (c: Ctx, cam: CamId, area: AreaId, tol: number) => { const l = c.v.level(cam, area); return l ? Math.min(near(l.r, l.g, tol), near(l.b, l.g, tol)) : 0; };
const rgb = (c: Ctx, cam: CamId, area: AreaId) => { const l = c.v.level(cam, area); return l ? `R ${l.r.toFixed(1)}  G ${l.g.toFixed(1)}  B ${l.b.toFixed(1)}` : k('noPicture'); };
const name = (cam: CamId) => `CAM ${cam.slice(3)}`;
const min = (...n: number[]) => Math.min(...n);
/** Several cameras in one step: done when all are; the text shows which are still missing. */
const list = (c: Ctx, cams: readonly CamId[], f: (cam: CamId) => number, value: (cam: CamId) => string) => cams.map((x) => `${name(x)} ${f(x) >= 1 ? '✓' : value(x)}`).join('   ');
/** Correct the two measured channel deltas, not an assumed knob position. */
function balanceFeedback(c: Ctx, cam: CamId, area: AreaId, tol: number, black = false): string {
  const l = c.v.level(cam, area); if (!l) return k('review.wait');
  const kind = k(black ? 'review.black' : 'review.white');
  const adjust = (channel: 'R' | 'B', delta: number) => Math.abs(delta) <= tol ? '' : k(delta > 0 ? 'review.down' : 'review.up', { control: `${kind} ${channel}`, delta: Math.abs(delta).toFixed(1) });
  return [name(cam), rgb(c, cam, area), adjust('R', l.r - l.g), adjust('B', l.b - l.g)].filter(Boolean).join(' · ');
}
function irisFeedback(c: Ctx, cam: CamId, target: number, tol: number): string {
  const l = c.v.level(cam, 'white'); if (!l) return k('review.wait');
  return `${name(cam)} · ${k('white', { is: pct(l.g), to: pct(target) })}${Math.abs(l.g - target) <= tol ? '' : ' · ' + k(l.g < target ? 'review.irisOpen' : 'review.irisClose')}`;
}
const seats = (c: Ctx, ...st: StationId[]) => (c.v.player.station && st.includes(c.v.player.station) ? 1 : 0);
const is = (b: boolean) => (b ? 1 : 0);

// ------------------------------------------------------------------ setting the scene

const at = CREW_AT.chart.p, home = CREW_AT.chartHome.p;
function fresh(s: GameState) {
  for (const c of CAMS) { s.ccu[c] = { controls: { ...NEUTRAL }, bias: {}, make: 'A', cap: false, dead: false }; s.view[c] = 'studio'; }
  s.hand = 'cam1'; s.mixer = newMixer(); s.router = newRouter(); s.split = { a: 'cam1', b: 'cam3', at: 0.5 };
  s.studio = { light: [1, 1, 1], daylight: 1, lamps: { key: 1, fill: 1, back: 1 }, chart: 'home', act: 'talk', t: 0, air: false };
}
const off = (s: GameState, cam: CamId, bias: Bias) => { s.ccu[cam].bias = bias; };
const lineup = (s: GameState) => { s.studio.chart = 'mark'; s.studio.act = 'lineup'; };
/** Skin of whoever this camera frames. */
const face = (c: Ctx, cam: CamId) => { const l = c.v.level(cam, 'skin'); return l ? near(l.y, (SKIN[0] + SKIN[1]) / 2, (SKIN[1] - SKIN[0]) / 2) : 0; };
/** Quality of the programme: the face of the camera on air in its range, no black hole, no blown out picture. */
function programme(c: Ctx): number {
  const p = picture(c.s.mixer, 'pgm'); if (p.black > 0.5) return 0; const src = p.pos > 0.5 ? p.b : p.a; if (!(CAMS as readonly string[]).includes(src)) return src === 'black' ? 0 : 0.8;
  const cam = src as CamId, u = c.s.ccu[cam]; if (u.dead || u.cap) return 0; if (cam === 'cam4') return c.v.clipped(cam) !== null && c.v.clipped(cam)! > 0.12 ? 0.4 : 1;
  const l = c.v.level(cam, 'skin'); if (!l) return 0.7; const d = l.y < SKIN[0] ? SKIN[0] - l.y : l.y > SKIN[1] ? l.y - SKIN[1] : 0; return Math.max(0, 1 - d / 18);
}

// ------------------------------------------------------------------ the missions

const CALLS = 6;
export const MISSIONS: readonly Mission[] = [
  {
    id: 'first', minutes: 4, setup(s) { fresh(s); lineup(s); s.ccu.cam2.controls.iris = 112; },
    steps: [
      { id: 'sit', where: 'shading', who: 'director', check: (c) => c.v.player.together ? 1 : seats(c, 'shading', 'rcp') },
      { id: 'push', where: 'rcp', who: 'director', check: (c) => is(c.s.router.out.scope === 'cam2' && c.s.router.out.monitor === 'cam2') },
      { id: 'look', where: 'laptop', who: 'director', check: (c) => c.v.player.together ? 0 : seats(c, 'laptop'), look: { scopes: ['waveform'], area: null, cam: 'cam2' } },
      { id: 'iris', where: 'rcp', who: 'director', hold: 1, check: (c) => bright(c, 'cam2', 'white', WHITE, 2), detail: (c) => k('white', { is: pct(c.v.level('cam2', 'white')?.g ?? 0), to: pct(WHITE) }) },
      { id: 'take', where: at, who: 'floorManager', check: (c) => is(c.s.studio.chart !== 'mark') },
      { id: 'away', where: home, who: 'floorManager', check: (c) => is(c.s.studio.chart === 'home') },
    ],
  },
  {
    id: 'lineup', minutes: 5, setup(s) { fresh(s); s.studio.act = 'empty'; [128, 188, 104, 200].forEach((v, i) => { s.ccu[CAMS[i]].controls.iris = v; }); },
    steps: [
      { id: 'chart', where: (c) => (c.s.studio.chart === 'carried' ? at : home), who: 'floorManager', check: (c) => is(c.s.studio.chart === 'mark') },
      { id: 'four', where: 'rcp', who: 'director', hold: 1.2, enter: (c) => { c.s.studio.act = 'lineup'; }, look: { scopes: ['waveform'], area: null, cam: 'cam1' }, check: (c) => min(...CAMS.map((x) => bright(c, x, 'white', WHITE, 2))), detail: (c) => list(c, CAMS, (x) => bright(c, x, 'white', WHITE, 2), (x) => pct(c.v.level(x, 'white')?.g ?? 0)) },
    ],
  },
  {
    id: 'white', minutes: 5, setup(s) { fresh(s); lineup(s); off(s, 'cam1', { whiteR: 24, whiteB: -20 }); off(s, 'cam3', { whiteR: -22, whiteB: 26 }); },
    steps: [
      { id: 'one', where: 'rcp', who: 'director', hold: 1.2, look: { scopes: ['parade'], area: 'grey', cam: 'cam1' }, check: (c) => plain(c, 'cam1', 'card', 1.1), detail: (c) => rgb(c, 'cam1', 'card') },
      { id: 'three', where: 'rcp', who: 'director', hold: 1.2, look: { scopes: ['parade'], area: 'grey', cam: 'cam3' }, check: (c) => plain(c, 'cam3', 'card', 1.1), detail: (c) => rgb(c, 'cam3', 'card') },
      { id: 'level', where: 'rcp', who: 'director', hold: 1, check: (c) => min(bright(c, 'cam1', 'white', WHITE, 3), bright(c, 'cam3', 'white', WHITE, 3), plain(c, 'cam1', 'card', 1.4), plain(c, 'cam3', 'card', 1.4)), detail: (c) => list(c, ['cam1', 'cam3'], (x) => bright(c, x, 'white', WHITE, 3), (x) => pct(c.v.level(x, 'white')?.g ?? 0)) },
    ],
  },
  {
    id: 'black', minutes: 5, setup(s) { fresh(s); lineup(s); off(s, 'cam2', { masterBlack: 34 }); off(s, 'cam4', { masterBlack: REF_BLACK, blackR: 20, blackB: -16 }); },
    steps: [
      { id: 'cap', where: 'rcp', who: 'director', check: (c) => is(c.s.ccu.cam2.cap), look: { scopes: ['waveform'], area: null, cam: 'cam2' } },
      { id: 'master', where: 'rcp', who: 'director', hold: 1.2, check: (c) => min(is(c.s.ccu.cam2.cap), bright(c, 'cam2', 'black', CAPPED, 0.7)), detail: (c) => k('black', { is: (c.v.level('cam2', 'black')?.g ?? 0).toFixed(1), to: CAPPED.toFixed(1) }) },
      { id: 'four', where: 'rcp', who: 'director', hold: 1.2, look: { scopes: ['parade'], area: null, cam: 'cam4' }, check: (c) => min(is(c.s.ccu.cam4.cap), plain(c, 'cam4', 'black', 0.7)), detail: (c) => rgb(c, 'cam4', 'black') },
      { id: 'open', where: 'rcp', who: 'director', check: (c) => is(CAMS.every((x) => !c.s.ccu[x].cap)) },
    ],
  },
  {
    id: 'match', minutes: 7, setup(s) { fresh(s); lineup(s); s.ccu.cam3.make = 'A'; off(s, 'cam3', { whiteR: 14, whiteB: -16, masterBlack: 22, masterGamma: -20 }); s.ccu.cam3.controls.iris = 138; },
    steps: [
      { id: 'split', where: 'router', who: 'director', check: (c) => is(c.s.router.out.monitor === 'split') },
      { id: 'dark', where: 'rcp', who: 'director', hold: 1, check: (c) => same(c, 'black', 1.4), detail: (c) => pair(c, 'black') },
      { id: 'bright', where: 'rcp', who: 'director', hold: 1, check: (c) => min(same(c, 'white', 2), same(c, 'black', 2)), detail: (c) => pair(c, 'white') },
      { id: 'middle', where: 'rcp', who: 'director', hold: 1.5, check: (c) => min(same(c, 'card', 1.6), same(c, 'white', 2.4), same(c, 'black', 2.4)), detail: (c) => pair(c, 'card') },
    ],
  },
  {
    id: 'mixer', minutes: 5, setup(s) { fresh(s); s.studio.air = true; },
    steps: [
      { id: 'sit', where: 'mixer', who: 'director', check: (c) => seats(c, 'mixer') },
      { id: 'ready', where: 'mixer', who: 'director', check: (c) => is(c.s.mixer.pvw === 'cam2' || c.s.mixer.pgm === 'cam2') },
      { id: 'cut', where: 'mixer', who: 'director', check: (c) => is(c.s.mixer.pgm === 'cam2') },
      { id: 'mix', where: 'mixer', who: 'director', enter: (c) => { c.mem.soft = 0; }, tick: (c) => { if (c.s.mixer.pos > 0.05 && c.s.mixer.pos < 0.95 && c.s.mixer.pvw === 'cam3') c.mem.soft = 1; }, check: (c) => is(c.s.mixer.pgm === 'cam3' && c.mem.soft === 1), detail: (c) => (c.s.mixer.pgm === 'cam3' && !c.mem.soft ? k('mixer.hard') : '') },
      { id: 'key', where: 'mixer', who: 'director', hold: 2, check: (c) => is(c.s.mixer.key && c.s.mixer.keyPos > 0.95) },
      { id: 'keyOff', where: 'mixer', who: 'director', check: (c) => is(!c.s.mixer.key && c.s.mixer.keyPos < 0.05) },
      {
        id: 'calls', where: 'mixer', who: 'director', enter: (c) => { c.mem.n = 0; c.mem.good = 0; c.mem.left = 0; c.mem.want = 0; },
        // the director calls a camera; it has to be on air in time
        tick(c, say) {
          const m = c.mem, cam = (i: number) => CAMS[i - 1]; m.left -= c.v.dt;
          if (m.want && c.s.mixer.pgm === cam(m.want) && c.s.mixer.pos === 0) { m.good++; m.want = 0; m.left = 1.6; } else if (m.want && m.left <= 0) { m.late = (m.late ?? 0) + 1; say('director', 'mixer.late', { n: m.want }, true); m.want = 0; m.left = 1.8; }
          if (!m.want && m.left <= 0 && m.good < CALLS) { const others = [1, 2, 3, 4].filter((i) => cam(i) !== c.s.mixer.pgm); m.want = others[(m.n * 7 + 1) % 3]; m.n++; m.left = 7; say('director', `mixer.call${1 + (m.n % 3)}`, { n: m.want }, true); }
        },
        check: (c) => c.mem.good / CALLS, detail: (c) => (c.mem.want ? k('mixer.now', { n: c.mem.want, s: Math.ceil(c.mem.left) }) : `${c.mem.good} / ${CALLS}`),
      },
    ],
  },
  {
    id: 'router', minutes: 4, setup(s) { fresh(s); s.router = { ...newRouter(), out: { scope: 'cam1', monitor: 'cam1', floor: 'bars', led: 'cam2', rec: 'cam4', tx: 'bars' }, locked: {} }; },
    steps: [
      { id: 'tx', where: 'router', who: 'director', check: (c) => is(c.s.router.out.tx === 'pgm') },
      { id: 'rec', where: 'router', who: 'director', check: (c) => is(c.s.router.out.rec === 'clean') },
      { id: 'led', where: 'router', who: 'floorManager', check: (c) => is(c.s.router.out.led === 'line1') },
      { id: 'floor', where: 'router', who: 'floorManager', check: (c) => is(c.s.router.out.floor === 'pgm') },
      { id: 'lock', where: 'router', who: 'director', check: (c) => is(!!c.s.router.locked.tx && c.s.router.out.tx === 'pgm') },
    ],
  },
  {
    id: 'window', minutes: 5, setup(s) { fresh(s); s.studio.daylight = 1.6; s.ccu.cam3.controls.iris = 206; s.ccu.cam4.controls.iris = 176; },
    steps: [
      { id: 'skin', where: 'rcp', who: 'director', hold: 2, look: { scopes: ['waveform', 'falsecolor'], area: null, cam: 'cam3' }, check: (c) => face(c, 'cam3'), detail: (c) => k('skin', { is: pct(c.v.level('cam3', 'skin')?.y ?? 0), from: SKIN[0], to: SKIN[1] }) },
      { id: 'knee', where: 'rcp', who: 'director', hold: 2, check: (c) => min(face(c, 'cam3'), clip(c, 'cam3', 0.012)), detail: (c) => k('clip', { is: ((c.v.clipped('cam3') ?? 0) * 100).toFixed(1) }) },
      { id: 'wide', where: 'rcp', who: 'director', hold: 2, look: { scopes: ['waveform'], area: null, cam: 'cam4' }, check: (c) => min(clip(c, 'cam4', 0.012), bright4(c)), detail: (c) => k('clip', { is: ((c.v.clipped('cam4') ?? 0) * 100).toFixed(1) }) },
    ],
  },
  {
    id: 'live', minutes: 3, setup(s) { fresh(s); s.studio.air = true; s.ccu.cam1.controls.iris = 150; s.ccu.cam3.controls.iris = 170; }, steps: [],
    live: {
      seconds: 150, goal: 'live.goal', look: programme,
      script: [
        { at: 0, run: (_s, say) => say('director', 'live.go') },
        { at: 14, run: (s) => take(s, 'cam2') }, { at: 26, run: (s) => take(s, 'cam3') },
        { at: 34, run: (s, say) => { s.studio.lamps.key = 0.62; say('operator', 'live.lamp', undefined, true); } },
        { at: 46, run: (s) => take(s, 'cam1') }, { at: 58, run: (s) => take(s, 'cam2') },
        { at: 70, run: (s, say) => { s.ccu.cam3.dead = true; say('operator', 'live.cable', undefined, true); } }, { at: 78, run: (s) => take(s, 'cam4') },
        { at: 92, run: (s) => take(s, 'cam1') }, { at: 104, run: (s, say) => { s.studio.lamps.key = 1; say('operator', 'live.lampBack', undefined, true); } },
        { at: 112, run: (s, say) => { if (s.ccu.cam3.dead) say('director', 'live.noCam3', undefined, true); else { take(s, 'cam3'); say('director', 'live.thanks'); } } },
        { at: 128, run: (s) => take(s, 'cam2') }, { at: 140, run: (s) => take(s, 'cam1') },
      ],
    },
  },
  {
    id: 'finale', minutes: 4, setup(s) { fresh(s); s.studio.air = true; s.studio.daylight = 1.2; s.ccu.cam2.controls.iris = 176; s.ccu.cam3.controls.iris = 142; }, steps: [],
    live: {
      seconds: 180, goal: 'finale.goal',
      // a camera nobody asked for is no show, however good its picture
      look: (c) => { const w = c.mem.want ? CAMS[c.mem.want - 1] : null, late = c.v.s.studio.t - (c.mem.since ?? 0) > 5; return programme(c) * (w && c.s.mixer.pgm !== w && late ? 0.1 : 1); },
      script: [
        { at: 0, run: (_s, say) => say('director', 'finale.go') },
        ...([[10, 2], [24, 3], [38, 1], [62, 2], [88, 4], [100, 3], [124, 1], [142, 2], [158, 4]] as const).map(([when, n]) => ({ at: when, run: (_s: GameState, say: Say) => say('director', `call:${n}`, { n }, true) })),
        { at: 50, run: (s, say) => { s.studio.daylight = 2; say('floorManager', 'finale.sun', undefined, true); } },
        { at: 76, run: (_s, say) => say('director', 'finale.key', undefined, true) },
        { at: 112, run: (s, say) => { s.studio.lamps.key = 0.7; say('operator', 'live.lamp', undefined, true); } },
        { at: 134, run: (s, say) => { s.ccu.cam4.dead = true; say('operator', 'finale.cable', undefined, true); } },
        { at: 170, run: (s, say) => { s.studio.act = 'end'; say('director', 'finale.end'); } },
      ],
    },
  },
  signalMission(fresh),
];
const take = (s: GameState, cam: SourceId) => { s.mixer = cut({ ...s.mixer, pvw: cam, pos: 0, auto: false }); };
/** Difference of the two cameras that are being matched. */
const same = (c: Ctx, area: AreaId, tol: number) => { const a = c.v.level(c.s.split.a, area), b = c.v.level(c.s.split.b, area); return a && b ? min(near(a.r, b.r, tol), near(a.g, b.g, tol), near(a.b, b.b, tol)) : 0; };
const pair = (c: Ctx, area: AreaId) => { const a = c.v.level(c.s.split.a, area), b = c.v.level(c.s.split.b, area), d = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(1)}`; return a && b ? `Δ  R ${d(b.r - a.r)}  G ${d(b.g - a.g)}  B ${d(b.b - a.b)}` : k('noPicture'); };
const clip = (c: Ctx, cam: CamId, most: number) => { const x = c.v.clipped(cam); return x === null ? 0 : x <= most ? 1 : Math.max(0, 0.95 - x * 6); };
/** The wide shot must not simply be closed: the iris stays within a stop and a half of its nominal place. */
const bright4 = (c: Ctx) => (c.s.ccu.cam4.controls.iris >= NEUTRAL.iris - 48 ? 1 : 0.5);

// ------------------------------------------------------------------ running

export type Stars = 0 | 1 | 2 | 3;
export type Results = Partial<Record<string, { stars: Stars; score: number }>>;
export function cards(done: Results): MissionCard[] {
  return MISSIONS.map((m, i) => ({ id: m.id, no: i + 1, title: k(`${m.id}.name`), brief: k(`${m.id}.brief`), minutes: m.minutes, stars: done[m.id]?.stars ?? 0, locked: i > 0 && !done[MISSIONS[i - 1].id]?.stars && !done[m.id]?.stars && !(m.unlockAfter && done[m.unlockAfter]?.stars) }));
}
export function newGame(): GameState { const s = { ccu: {}, view: {} } as unknown as GameState; fresh(s); return s; }

export function startMission(id: string, store: Store): MissionRun {
  const m = MISSIONS.find((x) => x.id === id)!, s = store.s, mem: Record<string, number> = {}; m.setup(s);
  let n = 0, inStep = 0, held = 0, time = 0, hints = 0, given = 0, over = false, fresh1 = true, sum = 0, weight = 0, look = 1, shot = 0, now = 0; const out: MissionEvent[] = [], ctx = { s, mem, t: 0 } as Ctx;
  const say: Say = (who, key, p, urgent) => {
    if (key.startsWith('call:')) { mem.want = Number(key.slice(5)); mem.since = time; key = `mixer.call${1 + (mem.want % 3)}`; }
    out.push({ kind: 'say', who, text: k(key, p), urgent });
  };
  const begin = () => { const x = m.steps[n]; if (!x) return; inStep = held = given = now = 0; x.enter?.(ctx); out.push({ kind: 'step', id: x.id }); if (x.look) out.push({ kind: 'preset', ...x.look }); say(x.who ?? 'director', `${m.id}.${x.id}.say`); };
  function end(won: boolean) {
    over = true; const mins = time / 60, share = weight ? sum / weight : 0;
    const stars: Stars = !won ? 0 : m.live ? (share >= 0.88 ? 3 : share >= 0.74 ? 2 : 1) : (Math.max(1, 3 - Math.max(0, hints - 1) - (mins > m.minutes ? 1 : 0) - ((mem.late ?? 0) > 2 ? 1 : 0) - (mem.faults ?? 0)) as Stars);
    const clock = `${Math.floor(mins)}:${String(Math.floor(time % 60)).padStart(2, '0')}`, rows = m.live ? [{ text: k('row.audience'), value: `${Math.round(share * 100)} %`, ok: won }] : [{ text: k('row.time'), value: clock, ok: mins <= m.minutes }, { text: k('row.hints'), value: String(hints), ok: hints <= 1 }, ...(mem.late ? [{ text: k('row.late'), value: String(mem.late), ok: mem.late <= 2 }] : [])];
    if (id === 'signal') rows.push({ text: k('signal.score'), value: String(mem.faults), ok: mem.faults === 0 });
    out.push({ kind: 'end', won, stars, score: m.live ? Math.round(share * 100) : Math.round(100 - 12 * (3 - stars) - Math.min(10, Math.max(0, mins - m.minutes) * 4)), rows, learn: k(`${m.id}.learn`) });
  }
  const run: MissionRun = {
    id,
    cut(mixer) { if (!over && !fresh1) m.steps[n]?.cut?.(ctx, mixer); },
    review(): MissionReview {
      if (over) return { ok: false, message: k('review.done') };
      if (!ctx.v || fresh1) return { ok: false, message: k('review.wait') };
      if (m.live) return { ok: false, message: k('review.live', { share: Math.round(look * 100) }) };
      const x = m.steps[n], good = x.check(ctx) >= 1;
      if (good) return { ok: true, message: k('review.hold') };
      let detail = x.detail?.(ctx) ?? '';
      if (id === 'white' && (x.id === 'one' || x.id === 'three')) detail = balanceFeedback(ctx, x.id === 'one' ? 'cam1' : 'cam3', 'card', 1.1);
      if (id === 'black' && x.id === 'four' && s.ccu.cam4.cap) detail = balanceFeedback(ctx, 'cam4', 'black', 0.7, true);
      if (id === 'first' && x.id === 'iris') detail = irisFeedback(ctx, 'cam2', WHITE, 2);
      return { ok: false, message: [k('review.notYet'), detail, k(`${id}.${x.id}.h1`)].filter(Boolean).join(' · ') };
    },
    objectives() {
      if (m.live) return [{ id: 'live', text: k(m.live.goal), done: over, progress: Math.min(1, time / m.live.seconds), where: s.ccu.cam3.dead ? plugOf('cam3') : s.ccu.cam4.dead ? plugOf('cam4') : null }];
      return m.steps.map((x, i): Objective => ({ id: x.id, text: k(`${m.id}.${x.id}`), done: i < n, progress: i < n ? 1 : i > n ? 0 : now, where: typeof x.where === 'function' ? (ctx.v ? x.where(ctx) : null) : x.where, detail: i === n && ctx.v ? x.detail?.(ctx) : undefined }));
    },
    tick(v) {
      out.length = 0; if (over) return out; ctx.v = v; const before = time; time += v.dt; inStep += v.dt; ctx.t = inStep;
      if (m.live) {
        for (const e of m.live.script) if ((fresh1 && e.at === 0) || (e.at > before && e.at <= time)) e.run(s, say);
        fresh1 = false;
        const q = m.live.look(ctx); look += (q - look) * Math.min(1, v.dt * 2.5); if (time > 6) { sum += q * v.dt; weight += v.dt; }
        if (time >= m.live.seconds) end(sum / weight >= 0.55); return out;
      }
      if (fresh1) { fresh1 = false; begin(); return out; }
      const x = m.steps[n]; x.tick?.(ctx, say); now = Math.max(0, Math.min(1, x.check(ctx))); held = now >= 1 ? held + v.dt : 0;
      if (now >= 1 && held >= (x.hold ?? 0)) { n++; if (n < m.steps.length) begin(); else end(true); }
      return out;
    },
    hint() {
      if (m.live) { shot++; hints++; return k(`${m.id}.h${1 + (shot % 2)}`); }
      if (given >= 2 || over) return null; given++; hints++; return k(`${m.id}.${m.steps[n].id}.h${given}`);
    },
    clock: () => (m.live ? Math.max(0, m.live.seconds - time) : null), audience: () => (m.live ? look : null),
  };
  return run;
}

/** Without end: a camera drifts off, the player brings it back; every task is a little harder. */
export function freePractice(store: Store, seed = 1): MissionRun {
  const s = store.s; fresh(s); lineup(s); let r = seed * 48271 + 11, cam: CamId = 'cam1', held = 0, solved = 0, started = false, time = 0; const rnd = (a: number) => { r = (r * 16807) % 2147483647; return (r / 2147483647) * 2 * a - a; }; let ctx: Ctx | null = null;
  const next = () => { cam = CAMS[Math.floor(((rnd(1) + 1) / 2) * 3.999)]; const f = Math.min(1, 0.4 + solved * 0.12), away = (a: number) => { const x = rnd(a); return Math.round(Math.sign(x || 1) * (Math.abs(x) * 0.6 + a * 0.4) * f); }; s.ccu[cam] = { controls: { ...NEUTRAL, iris: NEUTRAL.iris + away(44) }, bias: { whiteR: away(26), whiteB: away(26), ...(solved > 1 ? { masterBlack: away(20) } : {}) }, make: 'A', cap: false, dead: false }; };
  const ok = (c: Ctx) => min(plain(c, cam, 'card', 1.3), bright(c, cam, 'white', WHITE, 2.2), bright(c, cam, 'black', should(CHART_LIN[23])[1], 1.6));
  return {
    id: 'free',
    review(): MissionReview {
      if (!ctx) return { ok: false, message: k('review.wait') };
      if (ok(ctx) >= 1) return { ok: true, message: k('review.hold') };
      return { ok: false, message: [k('review.notYet'), balanceFeedback(ctx, cam, 'card', 1.3), irisFeedback(ctx, cam, WHITE, 2.2), k('free.h1')].join(' · ') };
    },
    objectives: () => [{ id: 'free', text: k('free.goal', { cam: name(cam), n: solved }), done: false, progress: ctx ? ok(ctx) : 0, where: 'rcp', detail: ctx ? rgb(ctx, cam, 'card') : undefined }],
    tick(v) {
      ctx = { v, s, t: 0, mem: {} }; time += v.dt; const out: MissionEvent[] = [];
      if (!started) { started = true; next(); out.push({ kind: 'say', who: 'director', text: k('free.say', { cam: name(cam) }) }, { kind: 'preset', scopes: ['parade'], area: null, cam }); return out; }
      held = ok(ctx) >= 1 ? held + v.dt : 0; if (held > 1.2) { held = 0; solved++; next(); out.push({ kind: 'step', id: String(solved) }, { kind: 'say', who: 'director', text: k('free.next', { cam: name(cam) }) }); }
      return out;
    },
    hint: () => k('free.h1'), clock: () => null, audience: () => null,
  };
}
