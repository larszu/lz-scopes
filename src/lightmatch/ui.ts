// Dialog "Match lamps": 1 reference light, 2 lighting desk, 3 lamps. The camera (or a light meter)
// measures a white surface, the desk sets the lamps, engine.ts closes the loop. The desk can start
// it too (control commands light.reference / light.match / light.stop, sent by server/lightdesk.mjs).

import type { Source } from '../sources';
import { isGamma } from '../color';
import { realClock } from '../colormatch/engine';
import { spaceOf } from '../match/panel';
import { lightStore } from '../opple/store';
import { button, checkbox, chip, disclosure, h, hint, numberInput, openModal, select, table, textInput } from '../ui';
import { t, type Key } from '../i18n';
import { fixturesText, messageText, parseFixtures, setMessages } from '../../server/lightcmd.mjs';
import { CHANNEL_SETS, channelsOf, connectionOf, DeskLamp, deskApi, DIMMER, loadSettings, saveSettings, type DeskId, type DeskStatus } from './desk';
import { deltaOf, LampError, matchLamp, type Attempt, type Delta, type Lamp, type LampValues, type Xyz } from './engine';
import { DEFAULT_PATCH, neutralXyz, nextPicture, readSource, samplePatch, sourceKey, stampOf, steadyMean, type Patch } from './measure';
import { ALMOST, errorText, num, outcome, TOL } from './report';
import { simKey, SimLamp } from './sim';

export interface LampMatchHost { sources: () => Source[]; active: () => Source | undefined; bridgeHttp: () => string }
export interface LampMatchState { open: boolean; running: boolean; reference: string | null; fixtures: string; tries: number; duv: number | null; reached: boolean | null }
interface Dialog {
  ready: Promise<void>;
  /** these two throw the reason why not, in the language of the page */
  reference(): Promise<void>;
  match(fixtures?: string): Promise<void>;
  stop(): void;
}

/** a match was asked for while the front light was still being measured: neither happens */
class Refused extends Error {}

const SIM = 'sim', METER = 'meter';
/** from this signal on many cameras compress the colours (knee) */
const HOT = 0.78;
/** ms for which Color Match stays locked where Stop has just been: a second press is not a new start */
const REST_MS = 800;
const tone = (duv: number): 'ok' | 'warn' | 'bad' => (duv <= TOL ? 'ok' : duv <= ALMOST ? 'warn' : 'bad');

/** `white`: the white of the camera, not measured. `colourOnly`: says nothing about brightness. `target`: for sentences. */
interface Ref { xyz: Xyz; name: string; target: string; patch?: string; white?: boolean; colourOnly?: boolean }
/** kept while the app runs: the camera's white balance and iris belong to it */
let via = '', viaName = '', ref: (Ref & { via: string; stamp: string }) | null = null;
const patches = new Map<string, Patch>();
/** last good values per channel set: the next lamp of the same type starts there */
const lastGood = new Map<string, LampValues>();
const simLamp = new SimLamp(['ColorRGB_R', 'ColorRGB_G', 'ColorRGB_B', 'Dimmer'], realClock, { start: 60 });
/** A reading of a light meter that Stop has cut off goes on in the meter: the next one waits for it. */
let reading: Promise<unknown> = Promise.resolve();
let current: Dialog | null = null;
/** Desktop app: the pictures go on while another window covers this one. A browser has nothing like it. */
const keepRunning = (on: boolean) => (window as unknown as { lzsDesktop?: { keepRunning?: (on: boolean) => void } }).lzsDesktop?.keepRunning?.(on);
const state: LampMatchState = { open: false, running: false, reference: null, fixtures: '', tries: 0, duv: null, reached: null };
export const lampMatchState = (): LampMatchState => ({ ...state });
/** id of the source the open dialog looks at: it needs every picture, shown elsewhere or not */
export const lampMatchSource = (): string | null => (state.open ? via : null);

/** Control command (from the desk, Companion or HTTP): opens the dialog, so that everyone sees what happens. */
export async function lampCommand(host: LampMatchHost, cmd: string, fixtures?: string): Promise<LampMatchState> {
  if (cmd === 'light.stop') { current?.stop(); return lampMatchState(); }
  if (!current) openLampMatch(host, true);
  // just opened, the dialog has yet to ask the bridge whether the desk is connected
  const d = current!;
  await d.ready;
  if (current !== d) throw new Error(t('lm.closed'));
  await (cmd === 'light.reference' ? d.reference() : d.match(fixtures));
  return lampMatchState();
}

/** `command`: opened from the desk, nobody may be looking */
export function openLampMatch(host: LampMatchHost, command = false) {
  if (current) return;
  const cfg = loadSettings();
  let desk: DeskStatus | null = null, attempts: Attempt[] = [], colourOnly = false, closed = false, stops = 0;
  /** the measurement of the front light or a match: both have the light for themselves */
  let busy: { what: 'reference' | 'match'; ctl: AbortController; done: Promise<void> } | null = null;
  let rest = false, resting: ReturnType<typeof setTimeout> | undefined;
  /** channels were changed in the dialog since the last match: that counts, not what the group had then */
  let rewired = false;
  const save = () => saveSettings(cfg);
  const srcById = (id: string) => host.sources().find((s) => s.id === id);
  const meter = () => { const s = lightStore(); return s.meters.get(s.active) ?? s.connected[0]?.[1]; };
  const ways = (): [string, string][] => [
    // a test pattern shows no lamp
    ...host.sources().filter((s) => s.kind !== 'audio' && s.kind !== 'pattern').map((s): [string, string] => [s.id, s.name]),
    ...(lightStore().connected.length ? [[METER, t('lm.meter')] as [string, string]] : []),
    [SIM, t('lm.sim')],
  ];
  const known = (id: string | undefined) => ways().find(([v]) => v === id);
  /** The picture being worked with, else any camera that runs; the simulation is for trying. */
  const camera = () => {
    const films = (s?: Source) => !!s && ['stream', 'webcam', 'camera'].includes(s.kind) && s.ready, now = host.active();
    return known((films(now) ? now : host.sources().find(films) ?? now)?.id)?.[0] ?? ways()[0][0];
  };
  const keyOf = (id: string) => { const s = srcById(id); return s ? sourceKey(s) : id; };
  /** Somebody at this computer has seen what is measured, now or before. */
  let chosen = false;
  function remember() {
    if (via === SIM) return;
    chosen = true;
    cfg.view = { key: keyOf(via), name: viaName, patch: patch() };
    save();
  }
  /** The camera and measuring area of last time. What else is there is only a proposal, for someone who sees it. */
  function pick(unseen: boolean) {
    const last = ways().find(([id]) => id !== SIM && keyOf(id) === cfg.view?.key)?.[0];
    setVia(unseen && last ? last : via !== SIM && known(via) ? via : last ?? camera());
    if (via === last && !patches.has(via)) patches.set(via, cfg.view!.patch);
    chosen = !unseen || via === last;
  }
  function setVia(v: string) {
    via = v; viaName = known(v)?.[1] ?? '';
    if (ref?.via !== v) setRef(null);
  }
  /** The reference is of this camera, and that is still read as it was then. */
  const fits = () => { const s = srcById(via); return !!ref && ref.via === via && (!s?.ready || !!ref.white || ref.stamp === stampOf(s)); };
  /** the measuring area is not where the front light was measured */
  const moved = () => !!ref?.patch && fits() && ref.patch !== String(patch());
  /** what the lamps are matched to, in numbers */
  const target = (): Xyz | null => { const s = srcById(via); return !fits() ? null : ref!.white && s ? neutralXyz(spaceOf(s)) : ref!.xyz; };
  /**
   * A camera that was white-balanced on the front light knows the target: its white. That is the
   * reference as long as nobody measured one. Who did is asked to do it again after a restart or
   * with another camera, and is not put off with less.
   */
  function setRef(r: Ref | null) {
    const s = srcById(via);
    const next = r ?? (s && !cfg.measured ? { xyz: neutralXyz(spaceOf(s)), name: t('lm.neutralName'), target: t('lm.neutralOf', { name: viaName }), white: true, colourOnly: true } : null);
    ref = next && { ...next, via, stamp: s ? stampOf(s) : '' };
    Object.assign(state, { tries: 0, duv: null, reached: null });
  }

  const patch = (): Patch => {
    const s = srcById(via);
    let p = patches.get(via);
    if (!p) { p = s?.roi && s.width ? [s.roi[0] / s.width, s.roi[1] / s.height, (s.roi[2] - s.roi[0]) / s.width, (s.roi[3] - s.roi[1]) / s.height] : [...DEFAULT_PATCH]; patches.set(via, p); }
    return p;
  };
  const picture = nextPicture(() => srcById(via)?.frameSeq ?? -1);
  const measure = async (anyLevel = false): Promise<Xyz> => {
    if (via === SIM) return simLamp.xyz();
    if (via === METER) {
      await reading.catch(() => {});
      const m = meter();
      if (!m) throw new LampError('no-picture');
      const p = m.measureAveraged(1);
      reading = p;
      const r = await p;
      if (!(r.Y > 0) && !anyLevel) throw new LampError('dark');
      return [r.X, r.Y, r.Z];
    }
    if (!srcById(via)?.ready) throw new LampError('no-picture');
    await picture();
    return readSource(srcById(via), patch(), anyLevel).xyz;
  };

  const one = h('section', { class: 'cm-card' }), two = h('section', { class: 'cm-card' }), three = h('section', { class: 'cm-card' });
  const status = h('p', { class: 'hint', role: 'status', 'aria-live': 'polite' });
  const live = h('div', { class: 'lm-live' }), result = h('div', { class: 'cm-kpis' }), list = h('div', { class: 'lm-list' }), logBox = h('div', { class: 'lm-log' });
  const say = (text: string) => { status.textContent = text; };
  const why = (e: unknown) => errorText(e, via === SIM ? null : cfg.desk, via === METER);
  /** started from the desk, the result shows there too; without a grandMA3 the bridge drops it */
  const tellDesk = (text: string) => { if (via !== SIM && connected()) void deskApi(host.bridgeHttp(), 'say', { text }).catch(() => {}); };

  /** Runs `job` as the one thing that has the light. Stop, and closing the dialog, end it. */
  function occupy(what: 'reference' | 'match', job: (signal: AbortSignal) => Promise<void>): Promise<void> {
    const ctl = new AbortController();
    const done = Promise.resolve().then(() => job(ctl.signal)).finally(() => {
      busy = null; state.running = false; rest = true;
      clearTimeout(resting);
      resting = setTimeout(() => { rest = false; const go = foot.querySelector<HTMLButtonElement>('[data-go]'); if (go && !busy) go.disabled = !!blocked(); }, REST_MS);
      render();
    });
    busy = { what, ctl, done: done.catch(() => {}) };
    state.running = what === 'match';
    render();
    return done;
  }
  /** Stop and start again in one go: what was stopped puts its lamps back first. */
  const settled = async () => { while (busy?.ctl.signal.aborted) await busy.done; };

  // ---------------------------------------------------------------- 1 reference

  const view = h('canvas', { class: 'lm-view', width: 320, height: 180, tabindex: 0, role: 'img', 'aria-label': t('lm.viewLabel'), title: t('lm.viewLabel') });

  const setPatch = (p: Patch) => { patches.set(via, [Math.max(0, Math.min(1 - p[2], p[0])), Math.max(0, Math.min(1 - p[3], p[1])), p[2], p[3]]); drawView(); };
  const at = (e: PointerEvent): [number, number] => { const r = view.getBoundingClientRect(); return [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))]; };
  let drag: [number, number] | null = null, warned = false;
  const placed = () => { remember(); if (warned !== moved()) render(); };
  view.addEventListener('pointerdown', (e) => { if (busy || e.button !== 0) return; drag = at(e); view.setPointerCapture(e.pointerId); });
  view.addEventListener('pointercancel', () => { drag = null; });
  view.addEventListener('pointermove', (e) => {
    // the button came up elsewhere, over a menu for example
    if (!e.buttons) drag = null;
    if (!drag || busy) return;
    const [x, y] = at(e), w = Math.abs(x - drag[0]), hh = Math.abs(y - drag[1]);
    if (w > 0.02 && hh > 0.02) setPatch([Math.min(x, drag[0]), Math.min(y, drag[1]), w, hh]);
  });
  view.addEventListener('pointerup', (e) => {
    if (!drag) return;
    const [x, y] = at(e), p = patch();
    if (!busy && Math.abs(x - drag[0]) <= 0.02 && Math.abs(y - drag[1]) <= 0.02) setPatch([x - p[2] / 2, y - p[3] / 2, p[2], p[3]]);
    drag = null;
    if (!busy) placed();
  });
  view.addEventListener('keydown', (e) => {
    const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
    if (!d || busy) return;
    e.preventDefault();
    const p = patch();
    setPatch([p[0] + d[0] * 0.01, p[1] + d[1] * 0.01, p[2], p[3]]);
    placed();
  });

  function drawView() {
    const s = srcById(via);
    view.hidden = !s;
    if (!s?.ready) return;
    const w = 320, hh = Math.max(1, Math.round((s.height * w) / s.width));
    if (view.height !== hh) view.height = hh;
    const c = view.getContext('2d')!;
    if (s.data) {
      const img = c.createImageData(w, hh), dec = s.decoder();
      for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
        const v = dec(s.data, (Math.floor((y * s.height) / hh) * s.width + Math.floor((x * s.width) / w)) * 4), o = (y * w + x) * 4;
        img.data[o] = v[0] * 255; img.data[o + 1] = v[1] * 255; img.data[o + 2] = v[2] * 255; img.data[o + 3] = 255;
      }
      c.putImageData(img, 0, 0);
    } else if (s.element) c.drawImage(s.element, 0, 0, w, hh);
    const p = patch(), r: [number, number, number, number] = [p[0] * w, p[1] * hh, p[2] * w, p[3] * hh];
    c.lineWidth = 3; c.strokeStyle = '#000'; c.strokeRect(...r);
    c.lineWidth = 1; c.strokeStyle = '#fff'; c.strokeRect(...r);
  }

  let still = { via: '', seq: -1, since: 0 };
  /** what the patch shows right now, against the reference */
  function drawLive() {
    const s = srcById(via);
    if (!s) { live.replaceChildren(); return; }
    const r = samplePatch(s, patch()), to = target();
    if (!r) { live.replaceChildren(chip(t('lm.err.no-picture'), { tone: 'warn' })); return; }
    const now = performance.now();
    if (still.via !== via || still.seq !== s.frameSeq) still = { via, seq: s.frameSeq, since: now };
    if (s.frozen || now - still.since > 2000) { live.replaceChildren(chip(t('lm.still'), { tone: 'warn', title: t('lm.err.frozen') })); return; }
    const mean = (r.rgb[0] + r.rgb[1] + r.rgb[2]) / 3, hot = isGamma(spaceOf(s).transfer) && Math.max(...r.rgb) > HOT, duv = to && deltaOf(r.xyz, to).duv;
    live.replaceChildren(
      h('span', { class: 'cm-swatch', style: `background:rgb(${r.rgb.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255)).join(' ')})` }),
      h('span', { class: 'lm-num' }, (['R', 'G', 'B'] as const).map((n, i) => `${n} ${num((r.rgb[i] - mean) * 100, 1, true)}`).join('  ')),
      r.clipped ? chip(t('lm.clipped'), { tone: 'bad' }) : r.dark ? chip(t('lm.dark'), { tone: 'warn' }) : hot ? chip(t('lm.hot'), { tone: 'warn', title: t(ref?.patch && fits() ? 'lm.hotRef' : 'lm.hotTitle') }) : '',
      duv !== null && !busy ? chip(`Δu′v′ ${num(duv, 4)}`, { tone: tone(duv), title: t('lm.liveTitle') }) : '');
  }

  /** Takes a reference by hand; `measured` is what the next start asks for. */
  function chooseRef(r: Ref | null, measured: boolean) {
    if (srcById(via) || (measured && via !== SIM)) cfg.measured = measured;
    remember();
    setRef(r);
    say(t('lm.refDone', { name: ref!.name }) + (ref!.patch ? ` ${t('lm.refKeep')}` : ''));
    render();
  }
  async function takeReference() {
    await settled();
    if (busy) throw new Error(t(busy.what === 'match' ? 'lm.busy' : 'lm.refBusy'));
    if (via === SIM) return chooseRef({ xyz: simKey(), name: t('lm.simKey'), target: t('lm.simKey') }, false);
    return occupy('reference', async (signal) => {
      // whatever comes of it, the light of before is not the reference any more
      cfg.measured = true;
      remember();
      setRef(null);
      say(t('lm.measuring'));
      render();
      try {
        const xyz = await steadyMean(measure, { slow: via === METER, signal });
        const name = `${known(via)?.[1] ?? viaName}, ${new Date().toLocaleTimeString(document.documentElement.lang || undefined, { hour: '2-digit', minute: '2-digit' })}`;
        chooseRef({ xyz, name, target: t('lm.front'), ...(srcById(via) ? { patch: String(patch()) } : {}) }, true);
      } catch (e) { throw signal.aborted && !(signal.reason instanceof Refused) ? new Error(t('lm.refStopped')) : e; }
    });
  }

  function renderOne() {
    const s = srcById(via), goal = via === METER ? lightStore().target : null, dis = !!busy, options = ways();
    warned = moved();
    // the source in use may be gone: say so instead of showing another one that is not in use
    if (!known(via)) options.push([via, t('lm.gone', { name: viaName })]);
    state.reference = fits() ? ref!.name : null;
    one.replaceChildren(
      h('h3', { class: 'kicker' }, t('lm.step1')),
      h('label', { class: 'field' }, t('lm.via'), select(via, options, (v) => { setVia(v); remember(); say(''); render(); drawView(); drawLive(); }, t('lm.via'), dis ? { disabled: true } : {})),
      view, live,
      hint(t(via === SIM ? 'lm.simHint' : via === METER ? 'lm.meterHint' : 'lm.refHint')),
      ref ? chip(t('lm.refIs', { name: ref.name }), !fits() ? { tone: 'warn', title: t('lm.refOld') } : { tone: warned ? 'warn' : 'ok' }) : '',
      warned ? hint(t('lm.refMoved')) : '',
      h('div', { class: 'cm-actions' },
        s && !ref?.white ? button(t('lm.neutral'), () => chooseRef(null, false), { variant: 'ghost', title: t('lm.neutralTitle'), disabled: dis }) : '',
        goal ? button(t('lm.useTarget', { name: goal.label }), () => chooseRef({ xyz: [goal.reading.X, goal.reading.Y, goal.reading.Z], name: goal.label, target: goal.label, colourOnly: !(goal.reading.lux > 0) }, false), { variant: 'ghost', disabled: dis }) : '',
        button(t('lm.takeRef'), () => { takeReference().catch((e) => say(why(e))); }, { variant: ref ? 'default' : 'primary', disabled: dis })),
    );
    drawView();
  }

  // ---------------------------------------------------------------- 2 desk

  const connected = () => !!desk?.connected;
  const facts = () => JSON.stringify({ ...desk, log: 0 });
  async function refreshDesk() {
    const was = facts();
    desk = await deskApi(host.bridgeHttp(), '').catch(() => null);
    if (closed) return;
    // The connection belongs to the bridge and to all windows: what counts is how it was made, not what this window remembers.
    if (desk?.connected && !busy) {
      const { desk: kind = cfg.desk, host: ip = '', port = cfg.port, prefix = '', listenPort = 0, protect = '' } = desk;
      Object.assign(cfg, { desk: kind, host: ip, port, prefix, listenPort, protect });
    }
    if (was === facts()) renderLog();
    // not the third card: Stop must not be exchanged under the pointer
    else if (busy) { renderTwo(); renderLog(); } else render();
  }
  async function connect() {
    try {
      desk = await deskApi(host.bridgeHttp(), 'connect', connectionOf(cfg));
      say(desk.listenError ? t('lm.listenFail', { port: cfg.listenPort }) : t('lm.connected', { host: cfg.host }));
    } catch (e) { say(why(e)); }
    render();
  }

  const macros = h('pre', { class: 'lm-code' });
  function drawMacros() {
    const f = parseFixtures(cfg.fixtures), nr = f ? fixturesText(f) : '101 Thru 104';
    macros.textContent = (cfg.desk === 'ma3'
      ? ['SendOSC 1 "/lz/reference,i,1"', `SendOSC 1 "/lz/match,s,${nr}"`, 'SendOSC 1 "/lz/stop,i,1"']
      : ['/lz/reference', `/lz/match="${nr}"`, '/lz/stop']).join('\n');
  }

  let free = '';
  function renderTwo() {
    drawMacros();
    // The fields are free without a connection, and then only the kind of desk changes them: what is
    // being typed there stays as it is.
    const as = via === SIM || connected() ? '' : cfg.desk;
    if (as && free === as) return;
    free = as;
    if (via === SIM) { two.replaceChildren(h('h3', { class: 'kicker' }, t('lm.step2')), hint(t('lm.simDesk'))); return; }
    const on = connected(), lock = on ? { disabled: true } : {}, ma = cfg.desk === 'ma3';
    two.replaceChildren(
      h('h3', { class: 'kicker' }, t('lm.step2')),
      h('label', { class: 'field' }, t('lm.desk'), select(cfg.desk, [['ma3', 'grandMA3'], ['eos', 'ETC Eos']], (v) => { cfg.desk = v as DeskId; cfg.set = 'rgb'; save(); render(); }, t('lm.desk'), lock)),
      h('label', { class: 'field' }, t('lm.host'), textInput(cfg.host, (v) => { cfg.host = v; save(); }, { placeholder: '192.168.0.10', mono: true, attrs: lock })),
      h('label', { class: 'field' }, t('lm.port'), numberInput(cfg.port, (v) => { cfg.port = v; save(); }, { min: 1, max: 65535, step: 1, size: 'xl', attrs: lock })),
      ma ? h('label', { class: 'field' }, t('lm.prefix'), textInput(cfg.prefix, (v) => { cfg.prefix = v; save(); }, { placeholder: 'gma3', mono: true, attrs: lock })) : '',
      h('label', { class: 'field' }, t('lm.protect'), textInput(cfg.protect, (v) => { cfg.protect = v; save(); }, { placeholder: t('lm.none'), mono: true, title: t('lm.protectTitle'), attrs: lock })),
      disclosure(t('lm.setup'), [hint(t(ma ? 'lm.setupMa' : 'lm.setupEos'))], { open: isOpen(two, 'lm.setup') }),
      disclosure(t('lm.trigger'), [
        hint(t(ma ? 'lm.triggerHintMa' : 'lm.triggerHintEos')),
        h('label', { class: 'field' }, t('lm.listenPort'), numberInput(cfg.listenPort, (v) => { cfg.listenPort = v; save(); }, { min: 0, max: 65535, step: 1, size: 'xl', attrs: lock })),
        ma ? hint(t('lm.samePort')) : '',
        hint(t(ma ? 'lm.macrosMa' : 'lm.macrosEos')),
        macros,
        hint(t('lm.macrosWait')),
      ], { open: isOpen(two, 'lm.trigger') }),
      on ? hint(t('lm.locked')) : '',
      h('div', { class: 'cm-actions' },
        on ? chip(t('lm.isConnected', { host: desk?.host ?? '' }), { tone: 'ok', title: t('lm.udpTitle') }) : '',
        on ? chip(desk?.protect ? t('lm.isProtected', { fixtures: desk.protect }) : t('lm.noProtected'), { ...(desk?.protect ? {} : { tone: 'warn' as const }), title: t('lm.protectTitle') }) : '',
        on && desk?.listening ? chip(t('lm.isListening', { port: desk.listenPort ?? 0 })) : '',
        on && desk?.listenError ? chip(t('lm.notListening', { port: desk.listenPort ?? 0 }), { tone: 'warn', title: t('lm.listenFail', { port: desk.listenPort ?? 0 }) }) : '',
        on ? button(t('lm.disconnect'), () => { void deskApi(host.bridgeHttp(), 'disconnect').then((d) => { desk = d; say(''); render(); }, (e) => say(why(e))); }, { variant: 'ghost', disabled: !!busy })
          : button(t('lm.connect'), () => { void connect(); }, { variant: 'primary' })),
    );
  }

  // ---------------------------------------------------------------- 3 lamps

  /** brightness needs a reference that has one */
  const level = () => cfg.level && !ref?.colourOnly;
  const channels = () => channelsOf(via === SIM ? { ...cfg, desk: 'ma3', set: 'rgb', level: level() } : { ...cfg, level: level() });
  const startValues = (): LampValues => { const ids = channels(), g = lastGood.get(`${via}|${ids.join()}`); return Object.fromEntries(ids.map((k) => [k, g?.[k] ?? 70])); };
  const lamps = () => parseFixtures(cfg.fixtures, cfg.desk);
  const blocked = (): string => (!target() ? t(ref ? 'lm.refOld' : srcById(via) ? 'lm.needRef' : 'lm.needFront') : via !== SIM && !connected() ? t('lm.needDesk') : via !== SIM && !lamps() ? t('lm.needFixtures') : channels().length < 2 ? t('lm.needChannels') : '');

  function release(g: { fixtures: string; attributes: string[] }) {
    deskApi(host.bridgeHttp(), 'release', g).then(() => { say(t('lm.released', { fixtures: g.fixtures })); return refreshDesk(); }).catch((e) => say(why(e)));
  }

  const foot = h('div', { class: 'lm-foot' });
  /** preview, reason and buttons – apart from the fields, so that typing never replaces a button under the pointer */
  function drawFoot() {
    const no = blocked(), held = via !== SIM && !busy && cfg.desk === 'ma3' ? desk?.held ?? [] : [];
    let preview = '';
    if (via !== SIM && lamps() && channels().length) {
      try {
        // the lamp goes dark, then the start values
        const v = startValues(), dim = DIMMER[cfg.desk], m = [dim in v ? { ...v, [dim]: 0 } : Object.fromEntries(Object.keys(v).map((k) => [k, 0])), v].map((x) => setMessages(cfg.desk, cfg.fixtures, x, cfg.desk === 'ma3' ? cfg.prefix : ''));
        preview = m.map((l) => l.slice(0, 6).map(messageText).join('\n') + (l.length > 6 ? '\n…' : '')).join('\n');
      } catch (e) { preview = why(e); }
    }
    foot.replaceChildren(
      preview ? disclosure(t('lm.preview'), [h('pre', { class: 'lm-code' }, preview)], { open: isOpen(foot, 'lm.preview') }) : '',
      no && !busy ? h('p', { class: 'hint lm-why' }, no) : '',
      h('div', { class: 'cm-actions' },
        ...held.slice(-6).map((g) => button(t('lm.release', { fixtures: g.fixtures }), () => release(g), { variant: 'ghost', title: t(g.attributes.includes(DIMMER.ma3) ? 'lm.releaseTitleDim' : 'lm.releaseTitle') })),
        busy ? button(t('lm.stop'), stop, { title: t(busy.what === 'match' ? 'lm.stopTitle' : 'lm.stopRefTitle'), attrs: { 'data-go': '' } })
          : button(t('lm.match'), () => { match().catch((e) => say(why(e))); }, { variant: 'primary', disabled: !!no || rest, title: no, attrs: { 'data-go': '' } })),
    );
  }

  function renderThree() {
    const sets = CHANNEL_SETS[cfg.desk], dis = busy ? { disabled: true } : {};
    three.replaceChildren(
      h('h3', { class: 'kicker' }, t('lm.step3')),
      ...(via === SIM ? [] : [
        h('label', { class: 'field' }, t('lm.fixtures'), textInput(cfg.fixtures, (v) => { cfg.fixtures = v; save(); drawFoot(); drawMacros(); }, { placeholder: '101 Thru 104', mono: true, live: true, ...(cfg.desk === 'ma3' ? { title: t('lm.fixturesTitle') } : {}), attrs: dis })),
        h('label', { class: 'field' }, t('lm.channels'), select(cfg.set, [...sets.map((c): [string, string] => [c.id, `${c.label} · ${c.names.join(', ')}`]), ['custom', t('lm.custom')]], (v) => { cfg.set = v; rewired = true; if (v === 'custom' && !cfg.custom) cfg.custom = sets[0].names.join(', '); save(); render(); }, t('lm.channels'), dis)),
        cfg.set === 'custom' ? textInput(cfg.custom, (v) => { cfg.custom = v; rewired = true; save(); drawFoot(); }, { mono: true, live: true, title: t('lm.customTitle'), attrs: { 'aria-label': t('lm.custom'), ...dis } }) : '',
      ]),
      checkbox(level(), t('lm.level'), (v) => { cfg.level = v; save(); drawFoot(); }, t(ref?.colourOnly ? 'lm.levelWhite' : 'lm.levelTitle'), ref?.colourOnly || busy ? { disabled: true } : {}),
      hint(t('lm.lampHint') + (via !== SIM && cfg.desk === 'ma3' ? ` ${t('lm.lampHintMa')}` : '')),
      foot,
    );
    drawFoot();
  }

  const groupOf = (fixtures: string) => `${cfg.desk} ${fixturesText(parseFixtures(fixtures) ?? [])}`;
  /** Starts a match and returns as soon as it runs; throws the reason when it cannot. `command`: started from outside. */
  async function match(fixtures?: string, command = false) {
    const n = stops;
    await settled();
    if (busy?.what === 'reference') { const cut = new Refused(t('lm.refCut')); busy.ctl.abort(cut); throw cut; }
    if (busy) throw new Error(t('lm.busy'));
    // the status may be two seconds old
    if (via !== SIM && !connected()) await refreshDesk();
    if (closed || stops !== n) throw new Error(t('lm.halted'));
    if (busy) throw new Error(t('lm.busy'));
    if (fixtures) {
      if (!rewired || groupOf(fixtures) !== groupOf(cfg.fixtures)) Object.assign(cfg, cfg.groups[groupOf(fixtures)]);
      cfg.fixtures = fixtures;
      save(); render();
    }
    const no = blocked(), goal = target();
    if (no || !goal) throw new Error(no);
    void occupy('match', (signal) => run(goal, command, signal));
  }

  async function run(goal: Xyz, command: boolean, signal: AbortSignal) {
    const ids = channels(), key = `${via}|${ids.join()}`, fixtures = via === SIM ? t('lm.sim') : cfg.fixtures, withLevel = level(), to = ref!.target;
    const lamp: Lamp = via === SIM ? { params: ids, master: 'Dimmer', set: (v) => simLamp.set(ids.includes('Dimmer') ? v : { ...v, Dimmer: 100 }) } : new DeskLamp(host.bridgeHttp, cfg.desk, cfg.fixtures, ids);
    if (via !== SIM) { cfg.groups = { ...cfg.groups, [groupOf(cfg.fixtures)]: { set: cfg.set, custom: cfg.custom } }; rewired = false; remember(); }
    /** no result, but values on the desk: that comes as a surprise when the look is back or Blind is left */
    const left = () => (lamp instanceof DeskLamp && lamp.sent ? ` ${t(cfg.desk === 'ma3' ? 'lm.leftMa' : ids.includes(DIMMER.eos) ? 'lm.leftEosDim' : 'lm.leftEos', { fixtures })}` : '');
    attempts = [];
    colourOnly = !!ref!.colourOnly;
    Object.assign(state, { fixtures, tries: 0, duv: null, reached: null });
    say(t('lm.running', { fixtures }));
    drawTries(null);
    let text: string;
    try {
      const r = await matchLamp({
        lamp, measure, target: goal, level: withLevel, start: startValues(), tol: TOL, signal,
        ...(via === METER ? { settleMs: 500 } : {}),
        onAttempt: (a) => { attempts.push(a); state.tries = a.n; if (a.best) state.duv = a.delta.duv; drawTries(a.kind === 'dark' ? null : a.delta); },
      });
      if (r.reached) lastGood.set(key, r.values);
      state.duv = Number.isFinite(r.delta.duv) ? r.delta.duv : null; state.reached = r.reached;
      drawTries(r.delta);
      text = outcome(r, { fixtures, target: to, level: withLevel, dimmer: ids.includes(DIMMER[cfg.desk]), desk: via === SIM ? null : cfg.desk }) + (r.stopped && !attempts.some((a) => a.best) ? left() : '');
    } catch (e) {
      state.reached = false;
      text = why(e) + left();
    }
    say(text);
    if (command) tellDesk(text);
    if (via !== SIM) await refreshDesk();
  }
  const stop = () => { stops++; busy?.ctl.abort(); };

  function drawTries(d: Delta | null) {
    const kpi = (label: string, v: string, x?: 'ok' | 'warn' | 'bad') => h('div', { class: 'cm-kpi' }, h('span', null, label), h('b', null, x ? chip(v, { tone: x }) : v));
    result.replaceChildren(...(d ? [kpi('Δu′v′', num(d.duv, 4), tone(d.duv)), ...(colourOnly ? [] : [kpi(t('lm.ev'), `${num(d.ev, 2, true)} EV`)])] : []));
    if (!attempts.length) { list.replaceChildren(); return; }
    const ids = Object.keys(attempts[0].values), best = attempts.reduce((i, a, k) => (a.best ? k : i), -1);
    list.replaceChildren(table(
      attempts.map((a, i) => [String(a.n), t(`lm.kind.${a.kind}` as Key), ...ids.map((k) => num(a.values[k], 1)), num(a.delta.duv, 4), colourOnly ? '–' : num(a.delta.ev, 2, true), i === best ? chip(t('lm.best'), { tone: 'ok' }) : '']),
      { head: ['#', t('lm.step'), ...ids.map((k) => `${k.replace(/^ColorRGB_/, '')} %`), 'Δu′v′', 'EV', ''] }));
  }
  const logText = h('pre', { class: 'lm-code' }), logCard = disclosure(t('lm.log'), [hint(t('lm.logHint')), logText]);
  /** The same elements each time, and only when there is news: someone may be reading or marking lines. */
  function renderLog() {
    const l = via === SIM ? [] : desk?.log ?? [], text = l.map((e) => `${new Date(e.t).toLocaleTimeString()}  ${{ out: '→', in: '←', error: '!', info: '·' }[e.kind]} ${e.text}`).join('\n');
    if (!l.length) logCard.remove(); else if (!logCard.isConnected) logBox.append(logCard);
    if (logText.textContent === text) return;
    const end = logText.scrollHeight - logText.scrollTop - logText.clientHeight < 8, top = logText.scrollTop;
    logText.textContent = text;
    logText.scrollTop = end ? logText.scrollHeight : top;
  }

  // ---------------------------------------------------------------- all together

  /** whether the disclosure with this title is open now, so that it stays so */
  const isOpen = (card: HTMLElement, key: Key) => [...card.querySelectorAll('details')].some((d) => d.open && d.querySelector('summary')?.textContent === t(key));
  const nameOf = (e: Element) => `${e.tagName} ${e.matches('button') ? e.textContent : ''} ${e.getAttribute('title') || e.getAttribute('aria-label') || (e.closest('label') ?? e).textContent}`;
  /**
   * The cards are built anew each time. The focus goes to what took the place, and from the button
   * that started something to Stop. Never to another button: the next Enter would press it. The
   * dialog keeps the focus in any case, else Space or Escape would be for the main window behind.
   */
  function render() {
    const had = document.activeElement as HTMLElement | null, card = [one, two, three].find((c) => c.contains(had)), name = card ? nameOf(had!) : '';
    const caret = had instanceof HTMLInputElement && had.type === 'text' ? [had.selectionStart, had.selectionEnd] : null;
    renderOne(); renderTwo(); renderThree(); renderLog();
    if (!card || document.activeElement === had) return;
    const next = had!.isConnected ? had : [...card.querySelectorAll<HTMLElement>('button, input, select, summary')].find((e) => nameOf(e) === name && !e.matches(':disabled'))
      ?? (busy && had!.matches('button') ? three.querySelector<HTMLElement>('[data-go]:not(:disabled)') : null) ?? card.closest<HTMLElement>('.modal-body');
    next?.focus({ preventScroll: true });
    if (caret && next instanceof HTMLInputElement && next.type === 'text') next.setSelectionRange(caret[0], caret[1]);
  }

  state.open = true;
  pick(command);
  render(); drawLive();
  const ready = refreshDesk();
  const facing = () => `${ways().join()} ${fits()}`;
  let tick = 0, offered = facing();
  const timer = setInterval(() => {
    drawView(); drawLive();
    if (++tick % 4 === 0 && via !== SIM) void refreshDesk();
    if (!busy && offered !== (offered = facing())) render();
  }, 500);
  /** from the desk there is nothing to try with the simulation */
  const real = () => {
    if (busy) return;
    if (via === SIM || !chosen) { pick(true); render(); }
    if (via === SIM) throw new Error(t('lm.simOnly'));
    if (!chosen) throw new Error(cfg.view ? t('lm.viewGone', { name: cfg.view.name }) : t('lm.needView'));
  };
  /** shows in the dialog what the desk gets as an answer, unless something is going on there */
  const answer = async (job: () => Promise<void>) => {
    try { await job(); } catch (e) { const text = why(e); if (!busy || busy.ctl.signal.aborted) say(text); throw new Error(text); }
  };
  current = {
    ready,
    reference: () => answer(async () => { real(); await takeReference(); tellDesk(status.textContent ?? ''); }),
    match: (fixtures) => answer(async () => { real(); await match(fixtures, true); }),
    stop,
  };
  keepRunning(true);
  openModal({
    title: t('lm.title'), size: 'xl', cls: 'colormatch lampmatch', sticky: true,
    onClose: () => { closed = true; state.open = false; stop(); clearInterval(timer); current = null; keepRunning(false); },
    body: [hint(t('lm.intro')), h('div', { class: 'cm-grid' }, one, two, three), status, result, list, logBox],
  });
}
