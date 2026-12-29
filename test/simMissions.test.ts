import { describe, expect, it } from 'vitest';
import { bt709Oetf } from '../src/color';
import { applyChannel, channelPaint } from '../src/shading/model';
import { MATRIX, NEUTRAL, RANGE, effectivePaint, exposure, knee, renderCamera, type ControlId } from '../src/simulator/camera';
import { CAMS, type AreaId, type CamId, type GameState, type MissionEvent, type MissionRun, type MissionView, type StationId } from '../src/simulator/contract';
import * as mx from '../src/simulator/devices/mixer';
import { connect, press, type RouterKey } from '../src/simulator/devices/router';
import { plugOf } from '../src/simulator/contract';
import { lang, setLang } from '../src/i18n';
import { CAPPED, MISSIONS, SKIN, WHITE, cards, freePractice, newGame, startMission } from '../src/simulator/missions';
import { CHART_LIN, GREY_CARD } from '../src/simulator/scene';

/** Light the areas send, as measured in the studio (dev/sim/studio.ts, levels()). */
function lightOf(s: GameState, cam: CamId, a: AreaId): readonly number[] | null {
  const chart = s.studio.chart === 'mark'; if (a === 'skin') { if (s.studio.act !== 'talk' && s.studio.act !== 'end') return null; const k = 0.88 * s.studio.lamps.key + 0.12; return [0.62 * k, 0.3 * k, 0.19 * k]; }
  if (a === 'window') return cam === 'cam3' || cam === 'cam4' ? [2, 2.1, 2.3].map((x) => x * s.studio.daylight) : null; if (!chart) return null;
  return a === 'white' ? CHART_LIN[18] : a === 'grey' ? CHART_LIN[21] : a === 'black' ? CHART_LIN[23] : [GREY_CARD, GREY_CARD, GREY_CARD];
}
/** The camera of camera.ts for one colour, without its noise. */
function level(s: GameState, cam: CamId, a: AreaId) {
  const lin = lightOf(s, cam, a), u = s.ccu[cam]; if (!lin) return null; if (u.dead) return { r: 0, g: 0, b: 0, y: 0 };
  const m = MATRIX[u.make], paint = effectivePaint(u.controls, u.bias), e = exposure(u.controls.iris), x = u.cap ? [0, 0, 0] : lin;
  const [r, g, b] = (['r', 'g', 'b'] as const).map((ch, i) => Math.max(0, Math.min(1, knee(applyChannel(bt709Oetf(Math.max(0, Math.min(2.5, m[i * 3] * x[0] + m[i * 3 + 1] * x[1] + m[i * 3 + 2] * x[2])) * e), channelPaint(paint, ch)), u.controls.knee))) * 100);
  return { r, g, b, y: 0.2126 * r + 0.7152 * g + 0.0722 * b };
}
class Player {
  s = newGame(); station: StationId | null = null; t = 0; events: MissionEvent[] = []; run: MissionRun;
  constructor(id: string | null) { const store = { s: this.s, changed: () => undefined }; this.run = id ? startMission(id, store) : freePractice(store, 5); }
  view(dt: number): MissionView { return { dt, s: this.s, player: { p: [0, 0, 0], room: 'regie', station: this.station, walking: false }, level: (c, a) => level(this.s, c, a), clipped: (c) => { const w = level(this.s, c, 'window'), f = level(this.s, c, 'skin'); return (w && Math.max(w.r, w.g, w.b) >= 99.6 ? 0.1 : 0) + (f && f.r >= 99.6 ? 0.03 : 0); } }; }
  tick(seconds: number, dt = 0.1) { for (let i = 0; i < Math.round(seconds / dt); i++) { this.t += dt; this.s.studio.t += dt; this.s.mixer = mx.step(this.s.mixer, dt); this.events.push(...this.run.tick(this.view(dt)).map((e) => ({ ...e }))); } }
  get end() { return this.events.find((e) => e.kind === 'end') as Extract<MissionEvent, { kind: 'end' }> | undefined; }
  get step() { return this.run.objectives().find((o) => !o.done)?.id; }
  /** Turns one knob to where the measured value is best, step by step as a hand would. */
  turn(cam: CamId, id: ControlId, off: () => number) { const c = this.s.ccu[cam].controls; let best = c[id], bad = Infinity; const look = (from: number, to: number, by: number) => { for (let v = Math.max(RANGE[id].min, from); v <= Math.min(RANGE[id].max, to); v += by) { c[id] = v; const e = off(); if (e < bad) { bad = e; best = v; } } }; look(RANGE[id].min, RANGE[id].max, 9); look(best - 8, best + 8, 1); c[id] = best; }
  neutral(cam: CamId, a: AreaId, rounds = 1, red: ControlId = 'whiteR', blue: ControlId = 'whiteB') { for (let i = 0; i < rounds; i++) { this.turn(cam, red, () => { const l = level(this.s, cam, a)!; return Math.abs(l.r - l.g); }); this.turn(cam, blue, () => { const l = level(this.s, cam, a)!; return Math.abs(l.b - l.g); }); } }
  white(cam: CamId) { this.turn(cam, 'iris', () => Math.abs(level(this.s, cam, 'white')!.g - WHITE)); }
  face(cam: CamId) { this.turn(cam, 'iris', () => Math.abs((level(this.s, cam, 'skin')?.y ?? 62) - (SKIN[0] + SKIN[1]) / 2)); }
}
function patch(p: Player, ...keys: RouterKey[]) {
  p.station = 'router';
  for (const key of keys) p.s.router = press(p.s.router, key);
}
function shot(p: Player, cam: CamId) {
  p.station = 'mixer';
  if (p.s.mixer.pgm === cam) return;
  p.s.mixer = mx.cut(mx.prepare(p.s.mixer, cam));
  p.run.cut?.(p.s.mixer);
}
type Play = Record<string, (p: Player) => void>;
const PLAY: Record<string, Play> = {
  signal: {
    preview: p => patch(p, 'out:monitor', 'in:pvw', 'take'),
    master: p => patch(p, 'out:rec', 'in:clean', 'take'),
    transmit: p => patch(p, 'out:tx', 'lock', 'in:pgm', 'take', 'lock'),
    host: p => shot(p, 'cam2'),
    cable: p => { p.station = null; p.s.ccu.cam3.dead = false; },
    guest: p => shot(p, 'cam3'), pair: p => shot(p, 'cam1'), wide: p => shot(p, 'cam4'),
  },
  first: { sit: (p) => { p.station = 'shading'; }, push: (p) => { p.s.router = connect(connect(p.s.router, 'monitor', 'cam2'), 'scope', 'cam2'); }, look: (p) => { p.station = 'laptop'; }, iris: (p) => p.white('cam2'), take: (p) => { p.s.studio.chart = 'carried'; }, away: (p) => { p.s.studio.chart = 'home'; } },
  lineup: { chart: (p) => { p.s.studio.chart = 'mark'; }, four: (p) => CAMS.forEach((c) => p.white(c)) },
  white: { one: (p) => p.neutral('cam1', 'card', 2), three: (p) => p.neutral('cam3', 'card', 2), level: (p) => { for (const c of ['cam1', 'cam3'] as const) { p.white(c); p.neutral(c, 'card', 2); } } },
  black: { cap: (p) => { p.s.ccu.cam2.cap = true; }, master: (p) => p.turn('cam2', 'masterBlack', () => Math.abs(level(p.s, 'cam2', 'black')!.g - CAPPED)), four: (p) => { p.s.ccu.cam4.cap = true; p.neutral('cam4', 'black', 2, 'blackR', 'blackB'); }, open: (p) => { p.s.ccu.cam2.cap = p.s.ccu.cam4.cap = false; } },
  match: Object.fromEntries(['split', 'dark', 'bright', 'middle'].map((id) => [id, (p: Player) => {
    if (id === 'split') { p.s.router = connect(p.s.router, 'monitor', 'split'); return; } const d = (a: AreaId, ch: 'r' | 'g' | 'b') => Math.abs(level(p.s, 'cam3', a)![ch] - level(p.s, 'cam1', a)![ch]), rounds = id === 'middle' ? 5 : 2;
    for (let i = 0; i < rounds; i++) { p.turn('cam3', 'masterBlack', () => d('black', 'g')); if (id === 'dark') continue; p.turn('cam3', 'iris', () => d('white', 'g')); p.turn('cam3', 'whiteR', () => d('white', 'r')); p.turn('cam3', 'whiteB', () => d('white', 'b')); if (id === 'middle') p.turn('cam3', 'masterGamma', () => d('card', 'g')); }
  }])),
  mixer: { sit: (p) => { p.station = 'mixer'; }, ready: (p) => { p.s.mixer = mx.prepare(p.s.mixer, 'cam2'); }, cut: (p) => { p.s.mixer = mx.cut(p.s.mixer); }, mix: (p) => { if (!p.s.mixer.auto) p.s.mixer = mx.auto(mx.prepare(p.s.mixer, 'cam3')); }, key: (p) => { p.s.mixer.key = true; }, keyOff: (p) => { p.s.mixer.key = false; }, calls: (p) => { const m = /(\d)/.exec(p.run.objectives().at(-1)!.detail ?? ''); if (/CAM/.test(p.run.objectives().at(-1)!.detail ?? '') && m) p.s.mixer = mx.cut(mx.prepare(p.s.mixer, `cam${m[1]}` as CamId)); } },
  router: { tx: (p) => { p.s.router = connect(p.s.router, 'tx', 'pgm'); }, rec: (p) => { p.s.router = connect(p.s.router, 'rec', 'clean'); }, led: (p) => { p.s.router = connect(p.s.router, 'led', 'line1'); }, floor: (p) => { p.s.router = connect(p.s.router, 'floor', 'pgm'); }, lock: (p) => { p.s.router = { ...p.s.router, locked: { ...p.s.router.locked, tx: true } }; } },
  window: { skin: (p) => p.face('cam3'), knee: (p) => { p.s.ccu.cam3.controls.knee = RANGE.knee.max; }, wide: (p) => { p.s.ccu.cam4.controls.knee = RANGE.knee.max; p.s.ccu.cam4.controls.iris = NEUTRAL.iris - 24; } },
};
/** Plays a mission by doing the work of each step. */
function play(id: string, limit = 240) { const p = new Player(id); p.tick(0.3); while (!p.end && p.t < limit) { const x = p.step; if (x) PLAY[id][x]?.(p); p.tick(0.5); } return p; }

describe('missions', () => {
  it('rechecks CAM 4 capped black from measured channels before advancing', () => {
    const p = new Player('black');
    p.tick(.3); PLAY.black.cap(p); p.tick(.4); PLAY.black.master(p); p.tick(1.6);
    expect(p.step).toBe('four');
    expect(p.run.review().ok).toBe(false);
    const u = p.s.ccu.cam4;
    u.cap = true; p.tick(.2);
    expect(p.run.review().message).toMatch(/Lower Black R|Schwarz R.*absenken/);
    expect(p.run.review().message).toMatch(/Raise Black B|Schwarz B.*anheben/);
    PLAY.black.four(p);
    const correct = u.controls.blackR;
    u.controls.blackR += 5; p.tick(.2);
    expect(p.run.review().ok).toBe(false);
    expect(p.step).toBe('four');
    u.controls.blackR = correct; p.tick(.2);
    expect(p.run.review().ok).toBe(true);
    p.tick(1.3); expect(p.step).toBe('open');
  });
  it('review uses the real measured balance, advises both directions, and never modifies a step', () => {
    const p = new Player('white');
    expect(p.run.review().ok).toBe(false); p.tick(.3);
    const before = JSON.stringify(p.s), result = p.run.review();
    expect(result.ok).toBe(false); expect(result.message).toMatch(/R [0-9.]+\s+G [0-9.]+\s+B [0-9.]+/);
    expect(result.message).toMatch(/Lower White R|Weiß R.*absenken/); expect(result.message).toMatch(/Raise White B|Weiß B.*anheben/);
    expect(JSON.stringify(p.s)).toBe(before); expect(p.step).toBe('one');
    p.neutral('cam1','card',2); p.tick(.1); expect(p.run.review().ok).toBe(true); expect(p.step).toBe('one');
    p.tick(1.3); expect(p.step).toBe('three'); const third = p.run.review(); expect(third.ok).toBe(false);
    expect(third.message).toMatch(/Raise White R|Weiß R.*anheben/); expect(third.message).toMatch(/Lower White B|Weiß B.*absenken/);
  });
  it('the camera of this test is the one of camera.ts', () => {
    const s = newGame(); s.studio.chart = 'mark'; s.ccu.cam2 = { ...s.ccu.cam2, make: 'B', controls: { ...NEUTRAL, iris: 176, masterBlack: 140, masterGamma: 150, whiteR: 144 } };
    for (const a of ['white', 'grey', 'black'] as const) { const lin = lightOf(s, 'cam2', a)!, n = 256, data = new Float32Array(n * 3).map((_, i) => lin[i % 3]), u = s.ccu.cam2, o = renderCamera({ id: 'studio', w: n, h: 1, data }, { controls: u.controls, bias: u.bias, matrix: MATRIX.B, light: [1, 1, 1] }); let g = 0; for (let i = 1; i < o.length; i += 4) g += o[i] / n / 2.55; expect(Math.abs(g - level(s, 'cam2', a)!.g)).toBeLessThan(0.3); }
  });
  for (const m of MISSIONS.filter((x) => !x.live)) {
    it(`${m.id} can be won, step by step`, () => { const p = play(m.id); expect(p.end?.won, `stuck at ${p.step}`).toBe(true); expect(p.end!.stars).toBe(3); expect(p.events.filter((e) => e.kind === 'step')).toHaveLength(m.steps.length); });
    it(`${m.id} is not won by waiting`, () => { const p = new Player(m.id); p.tick(60); expect(p.end).toBeUndefined(); expect(p.step).toBe(m.steps[0].id); });
    it(`${m.id} gives two hints for every step and asks for a star from the second one on`, () => { const p = new Player(m.id); p.tick(0.3); expect(p.run.hint()).toBeTruthy(); expect(p.run.hint()).toBeTruthy(); expect(p.run.hint()).toBeNull(); while (!p.end && p.t < 240) { if (p.step) PLAY[m.id][p.step]?.(p); p.tick(0.5); } expect(p.end!.stars).toBe(2); });
  }
  /** On air: a player who keeps the faces right, repairs cables and follows the calls, and one who does nothing. */
  const live = (id: string, work: boolean) => { const p = new Player(id); while (!p.end && p.t < 300) { p.tick(0.5); if (!work) continue; for (const c of CAMS) { if (p.s.ccu[c].dead && p.t % 12 < 0.6) p.s.ccu[c].dead = false; if (c !== 'cam4') p.face(c); } const call = [...p.events].reverse().find((e) => e.kind === 'say' && e.who === 'director' && /[1-4]/.test(e.text)) as { text: string } | undefined; if (id === 'finale' && call) p.s.mixer = mx.cut(mx.prepare(p.s.mixer, `cam${/([1-4])/.exec(call.text)![1]}` as CamId)); } return p; };
  it('live: good work earns three stars, doing nothing does not', () => { const good = live('live', true), idle = live('live', false); expect(good.end!.stars).toBe(3); expect(idle.end!.score).toBeLessThan(good.end!.score - 8); expect(idle.end!.stars).toBeLessThan(3); });
  it('finale: good work earns three stars, doing nothing loses', () => { const good = live('finale', true), idle = live('finale', false); expect(good.end!.stars).toBe(3); expect(idle.end!.won).toBe(false); });
  it('opens one after the other', () => { expect(cards({}).map((c) => c.locked)).toEqual(MISSIONS.map((_, i) => i > 0)); expect(cards({ first: { stars: 1, score: 70 } }).filter((c) => !c.locked).map((c) => c.id)).toEqual(['first', 'lineup']); });
  it('free practice goes on and every task can be solved', () => { const p = new Player(null); p.tick(0.2);
    for (let i = 0; i < 9; i++) { const c = `cam${/CAM (\d)/.exec(p.run.objectives()[0].text)![1]}` as CamId; for (let k = 0; k < 2; k++) { p.turn(c, 'masterBlack', () => Math.abs(level(p.s, c, 'black')!.g - 12.2)); p.white(c); p.neutral(c, 'card'); } p.tick(1.5); }
    expect(p.events.filter((e) => e.kind === 'step').length).toBe(9); });
});

describe('signal path and live cuts', () => {
  function atMixer() {
    const p = new Player('signal');
    p.tick(.1);
    for (const id of ['preview', 'master', 'transmit']) { PLAY.signal[id](p); p.tick(.2); }
    expect(p.step).toBe('host');
    p.station = 'mixer';
    return p;
  }
  it('keeps existing saves and allows the bonus after the router or the finale', () => {
    const old = ['first', 'lineup', 'white', 'black', 'match', 'mixer', 'router', 'window', 'live', 'finale'];
    const result = { stars: 2 as const, score: 88 };
    expect(cards({}).map(c => c.id)).toEqual([...old, 'signal']);
    for (const id of ['router', 'finale']) {
      const deck = cards({ [id]: result });
      expect(deck.at(-1)).toMatchObject({ no: 11, id: 'signal', locked: false, stars: 0 });
      expect(deck.find(c => c.id === id)?.stars).toBe(2);
    }
    expect(cards({ signal: result }).at(-1)).toMatchObject({ locked: false, stars: 2 });
  });
  it('requires TAKE, the actual signal path and the TX lock, and rechecks the recording', () => {
    const p = new Player('signal'); p.tick(.2);
    patch(p, 'out:monitor', 'in:pvw'); p.tick(.3);
    expect(p.step).toBe('preview');
    expect(p.run.review().message).toContain('TAKE');
    expect(p.s.router.out.monitor).toBe('bars');
    patch(p, 'take'); p.tick(.2);
    PLAY.signal.master(p); p.tick(.2);
    patch(p, 'out:tx', 'in:pgm', 'take'); p.tick(.2);
    expect(p.s.router.out.tx).toBe('cam1');
    expect(p.run.review().message).toContain('LOCK');
    patch(p, 'lock', 'take'); p.tick(.2);
    expect(p.step).toBe('transmit');
    patch(p, 'lock'); p.tick(.2);
    expect(p.step).toBe('host');
    patch(p, 'out:rec', 'in:pgm', 'take'); p.tick(.1);
    expect(p.run.objectives().find(o => !o.done)?.where).toBe('router');
    expect(p.run.review().message).toContain('REC');
    PLAY.signal.host(p); p.tick(1);
    expect(p.step).toBe('host');
    PLAY.signal.master(p); p.tick(1);
    expect(p.step).toBe('host');
  });
  it('rejects a hot punch and AUTO, and allows a corrective cut with a score deduction', () => {
    const p = atMixer();
    p.s.mixer = mx.punch(p.s.mixer, 'cam2'); p.tick(1);
    expect(p.step).toBe('host');
    expect(p.run.review().message).toContain('CAM 1');
    p.s.mixer = mx.auto(mx.prepare(mx.punch(p.s.mixer, 'cam1'), 'cam2')); p.tick(2);
    expect(p.step).toBe('host');
    expect(p.s.mixer.pvw).toBe('cam1');
    p.s.mixer = mx.punch(p.s.mixer, 'cam1');
    for (const id of ['host', 'cable', 'guest', 'pair', 'wide']) { PLAY.signal[id](p); p.tick(1); }
    expect(p.end).toMatchObject({ won: true, stars: 2, score: 88 });
    expect(p.end?.rows.at(-1)).toMatchObject({ value: '1', ok: false });
  });
  it('shows the real bus swap and cable fault, starts timing only at the mixer and never skips a missed shot', () => {
    const p = atMixer();
    p.s.mixer = mx.prepare(p.s.mixer, 'cam2'); p.tick(.1);
    expect(p.run.review().message).toContain('CUT');
    expect(p.s.mixer.pgm).toBe('cam1');
    PLAY.signal.host(p); p.tick(.3);
    expect(p.s.mixer).toMatchObject({ pgm: 'cam2', pvw: 'cam1' });
    expect(p.run.review().ok).toBe(true);
    p.tick(1);
    expect(p.step).toBe('cable');
    expect(p.s.ccu.cam3.dead).toBe(true);
    expect(p.run.objectives().find(o => !o.done)?.where).toEqual(plugOf('cam3'));
    p.tick(3); expect(p.step).toBe('cable');
    PLAY.signal.cable(p); p.tick(30);
    expect(p.step).toBe('guest');
    const late = () => p.events.filter(e => e.kind === 'say' && e.urgent);
    expect(late()).toHaveLength(0);
    p.station = 'mixer'; p.tick(30);
    expect(late()).toHaveLength(1);
    expect(p.step).toBe('guest');
    for (const id of ['guest', 'pair', 'wide']) { PLAY.signal[id](p); p.tick(1); }
    expect(p.end?.stars).toBe(2);
    expect(mx.tallies(p.s.mixer, p.s.router).cam4).toBe('air');
    expect(mx.picture(p.s.mixer, 'clean')).toMatchObject({ a: 'cam4', key: 0, logo: 0 });
    expect(mx.picture(p.s.mixer, 'pgm')).toMatchObject({ a: 'cam4', logo: 1 });
  });
  it('does not count a cut under black, with the wrong outgoing bus or an interrupted hold', () => {
    const p = atMixer();
    p.s.mixer = mx.fadeToBlack(p.s.mixer); p.tick(1.2);
    PLAY.signal.host(p); p.tick(1);
    expect(p.run.review().message).toContain('FTB');
    p.s.mixer = mx.fadeToBlack(p.s.mixer); p.tick(1.2);
    expect(p.step).toBe('host');
    p.s.mixer = mx.punch(p.s.mixer, 'cam4');
    PLAY.signal.host(p); p.tick(1);
    expect(p.step).toBe('host');
    p.s.mixer = mx.punch(p.s.mixer, 'cam1');
    PLAY.signal.host(p); p.tick(.2);
    p.s.ccu.cam2.cap = true; p.tick(.8);
    expect(p.run.objectives().find(o => !o.done)?.where).toBe('rcp');
    expect(p.step).toBe('host');
  });
  it.each(['de','en'] as const)('has translated goals, guidance and review in %s', language => {
    const before = lang();
    try {
      setLang(language);
      const p = new Player('signal'); p.tick(.1);
      const all = [cards({}).at(-1)!.title, cards({}).at(-1)!.brief];
      for (const x of p.run.objectives()) {
        expect(p.step).toBe(x.id);
        all.push(x.text, p.run.review().message, p.run.hint()!, p.run.hint()!);
        PLAY.signal[x.id](p); p.tick(1);
      }
      all.push(...p.events.flatMap(e => e.kind === 'say' ? [e.text] : []), p.end!.learn);
      for (const line of all) { expect(line).toBeTruthy(); expect(line).not.toMatch(/shmis\.|\{\w+\}/); }
    } finally { setLang(before); }
  });
});


describe('intercom at mission launch', () => {
  it.each([...MISSIONS.map(m => m.id), null])('emits the opening line once at time zero for %s', id => {
    const p = new Player(id);
    const initial = p.run.tick(p.view(0)).filter(e => e.kind === 'say');
    expect(initial).toHaveLength(1);
    expect(initial[0].text.trim().length).toBeGreaterThan(10);
    expect(p.run.tick(p.view(0)).filter(e => e.kind === 'say')).toEqual([]);
    if (id === 'live' || id === 'finale') {
      expect(p.run.tick(p.view(1)).filter(e => e.kind === 'say')).toEqual([]);
      expect(p.run.review().message).not.toMatch(/wait|warte/i);
    }
  });
});
