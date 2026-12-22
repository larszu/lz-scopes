// Dialog "Match lamps": 1 reference light, 2 lighting desk, 3 lamps. The camera (or a light meter)
// measures a white surface, the desk sets the lamps, engine.ts closes the loop. The desk can start
// it too (control commands light.reference / light.match / light.stop, sent by server/lightdesk.mjs).

import type { Source } from '../sources';
import { realClock } from '../colormatch/engine';
import { spaceOf } from '../match/panel';
import { lightStore } from '../opple/store';
import { button, checkbox, chip, disclosure, h, hint, numberInput, openModal, select, table, textInput } from '../ui';
import { t, type Key } from '../i18n';
import { fixturesText, messageText, parseFixtures, setMessages } from '../../server/lightcmd.mjs';
import { CHANNEL_SETS, channelsOf, connectionOf, DeskError, DeskLamp, deskApi, loadSettings, saveSettings, type DeskId, type DeskStatus } from './desk';
import { deltaOf, LampError, matchLamp, type Attempt, type Delta, type Lamp, type LampValues, type Xyz } from './engine';
import { DEFAULT_PATCH, neutralXyz, nextPicture, readSource, samplePatch, type Patch } from './measure';
import { simKey, SimLamp } from './sim';

export interface LampMatchHost { sources: () => Source[]; active: () => Source | undefined; bridgeHttp: () => string }
export interface LampMatchState { running: boolean; reference: string | null; fixtures: string; tries: number; duv: number | null; reached: boolean | null }
interface Dialog { ready: Promise<void>; reference(): Promise<void>; match(fixtures?: string): void; stop(): void }

const SIM = 'sim', METER = 'meter';
const TOL = 0.002;
const num = (v: number, d: number, sign = false) => (Number.isFinite(v) ? new Intl.NumberFormat(document.documentElement.lang || 'en', { minimumFractionDigits: d, maximumFractionDigits: d, signDisplay: sign ? 'exceptZero' : 'auto' }).format(v) : '–');
const tone = (duv: number): 'ok' | 'warn' | 'bad' => (duv <= TOL ? 'ok' : duv <= 0.006 ? 'warn' : 'bad');

/** kept while the app runs: the camera's white balance and iris belong to it */
let via = '', ref: { xyz: Xyz; via: string; name: string; neutral: boolean } | null = null;
const patches = new Map<string, Patch>();
/** last good values per channel set: the next lamp of the same type starts there */
const lastGood = new Map<string, LampValues>();
const simLamp = new SimLamp(['ColorRGB_R', 'ColorRGB_G', 'ColorRGB_B', 'Dimmer'], realClock, { start: 60 });
let current: Dialog | null = null;
/** Desktop app: the pictures go on while another window covers this one. A browser has nothing like it. */
const keepRunning = (on: boolean) => (window as unknown as { lzsDesktop?: { keepRunning?: (on: boolean) => void } }).lzsDesktop?.keepRunning?.(on);
const state: LampMatchState = { running: false, reference: null, fixtures: '', tries: 0, duv: null, reached: null };
export const lampMatchState = (): LampMatchState => ({ ...state });

/** Control command (from the desk, Companion or HTTP): opens the dialog, so that everyone sees what happens. */
export async function lampCommand(host: LampMatchHost, cmd: string, fixtures?: string): Promise<LampMatchState> {
  if (cmd === 'light.stop') { current?.stop(); return lampMatchState(); }
  if (!current) openLampMatch(host);
  // just opened, the dialog has yet to ask the bridge whether the desk is connected
  const d = current!;
  await d.ready;
  if (current !== d) return lampMatchState();
  if (cmd === 'light.reference') await d.reference();
  else d.match(fixtures);
  return lampMatchState();
}

function errorText(e: unknown): string {
  if (e instanceof LampError) return t(`lm.err.${e.code}` as Key, { p: num((e.value ?? 0) * 100, 0) });
  if (e instanceof DeskError && (e.code === 'no-bridge' || e.code === 'protected')) return t(`lm.err.${e.code}` as Key);
  return e instanceof Error ? e.message : String(e);
}

export function openLampMatch(host: LampMatchHost) {
  if (current) return;
  const cfg = loadSettings();
  let desk: DeskStatus | null = null, running: AbortController | null = null, attempts: Attempt[] = [], undo: DeskLamp | null = null;
  const save = () => saveSettings(cfg);
  const srcById = (id: string) => host.sources().find((s) => s.id === id);
  const meter = () => { const s = lightStore(); return s.meters.get(s.active) ?? s.connected[0]?.[1]; };
  const ways = (): [string, string][] => [
    ...host.sources().filter((s) => s.kind !== 'audio').map((s): [string, string] => [s.id, s.name]),
    ...(lightStore().connected.length ? [[METER, t('lm.meter')] as [string, string]] : []),
    [SIM, t('lm.sim')],
  ];
  if (!ways().some(([v]) => v === via)) via = host.active()?.id ?? ways()[0][0];
  if (!ways().some(([v]) => v === via)) via = ways()[0][0];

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
      const m = meter();
      if (!m) throw new LampError('no-picture');
      const r = await m.measureAveraged(1);
      if (!(r.Y > 0) && !anyLevel) throw new LampError('dark');
      return [r.X, r.Y, r.Z];
    }
    if (!srcById(via)?.ready) throw new LampError('no-picture');
    await picture();
    return readSource(srcById(via), patch(), anyLevel).xyz;
  };

  // ---------------------------------------------------------------- 1 reference

  const one = h('section', { class: 'cm-card' }), two = h('section', { class: 'cm-card' }), three = h('section', { class: 'cm-card' });
  const status = h('p', { class: 'hint', role: 'status', 'aria-live': 'polite' });
  const live = h('div', { class: 'lm-live' }), result = h('div', { class: 'cm-kpis' }), list = h('div', { class: 'lm-list' }), logBox = h('div', { class: 'lm-log' });
  const say = (text: string) => { status.textContent = text; };
  const view = h('canvas', { class: 'lm-view', width: 320, height: 180, tabindex: 0, role: 'img', 'aria-label': t('lm.viewLabel'), title: t('lm.viewLabel') });

  const setPatch = (p: Patch) => { patches.set(via, [Math.max(0, Math.min(1 - p[2], p[0])), Math.max(0, Math.min(1 - p[3], p[1])), p[2], p[3]]); drawView(); };
  const at = (e: PointerEvent): [number, number] => { const r = view.getBoundingClientRect(); return [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))]; };
  let drag: [number, number] | null = null;
  view.addEventListener('pointerdown', (e) => { if (running) return; drag = at(e); view.setPointerCapture(e.pointerId); });
  view.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const [x, y] = at(e), w = Math.abs(x - drag[0]), hh = Math.abs(y - drag[1]);
    if (w > 0.02 && hh > 0.02) setPatch([Math.min(x, drag[0]), Math.min(y, drag[1]), w, hh]);
  });
  view.addEventListener('pointerup', (e) => {
    if (!drag) return;
    const [x, y] = at(e), p = patch();
    if (Math.abs(x - drag[0]) <= 0.02 && Math.abs(y - drag[1]) <= 0.02) setPatch([x - p[2] / 2, y - p[3] / 2, p[2], p[3]]);
    drag = null;
  });
  view.addEventListener('keydown', (e) => {
    const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
    if (!d || running) return;
    e.preventDefault();
    const p = patch();
    setPatch([p[0] + d[0] * 0.01, p[1] + d[1] * 0.01, p[2], p[3]]);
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

  /** what the patch shows right now, against the reference */
  function drawLive() {
    const s = srcById(via);
    if (!s) { live.replaceChildren(); return; }
    const r = samplePatch(s, patch());
    if (!r) { live.replaceChildren(chip(t('lm.err.no-picture'), { tone: 'warn' })); return; }
    const mean = (r.rgb[0] + r.rgb[1] + r.rgb[2]) / 3;
    live.replaceChildren(
      h('span', { class: 'cm-swatch', style: `background:rgb(${r.rgb.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255)).join(' ')})` }),
      h('span', { class: 'lm-num' }, (['R', 'G', 'B'] as const).map((n, i) => `${n} ${num((r.rgb[i] - mean) * 100, 1, true)}`).join('  ')),
      r.clipped ? chip(t('lm.clipped'), { tone: 'bad' }) : r.dark ? chip(t('lm.dark'), { tone: 'warn' }) : '',
      ref && ref.via === via && !running ? chip(`Δu′v′ ${num(deltaOf(r.xyz, ref.xyz).duv, 4)}`, { tone: tone(deltaOf(r.xyz, ref.xyz).duv), title: t('lm.liveTitle') }) : '');
  }

  function setRef(xyz: Xyz, name: string, neutral: boolean) {
    ref = { xyz, via, name, neutral };
    Object.assign(state, { reference: name, tries: 0, duv: null, reached: null });
    say(t('lm.refDone', { name }));
    render();
  }
  async function takeReference() {
    if (running) throw new Error(t('lm.busy'));
    if (via === SIM) return setRef(simKey(), t('lm.simKey'), false);
    // mean of ten pictures
    const all: Xyz[] = [];
    for (let i = 0; i < (via === METER ? 1 : 10); i++) all.push(await measure());
    setRef([0, 1, 2].map((k) => all.reduce((s, c) => s + c[k], 0) / all.length) as Xyz, ways().find(([v]) => v === via)?.[1] ?? '', false);
  }
  const reference = () => takeReference().catch((e) => { say(errorText(e)); });

  function renderOne() {
    const s = srcById(via), target = via === METER ? lightStore().target : null;
    one.replaceChildren(
      h('h3', { class: 'kicker' }, t('lm.step1')),
      h('label', { class: 'field' }, t('lm.via'), select(via, ways(), (v) => { via = v; if (ref?.via !== v) { ref = null; state.reference = null; } render(); drawView(); drawLive(); }, t('lm.via'), running ? { disabled: true } : {})),
      view, live,
      hint(t(via === SIM ? 'lm.simHint' : via === METER ? 'lm.meterHint' : 'lm.refHint')),
      ref ? chip(t('lm.refIs', { name: ref.name }), { tone: 'ok' }) : '',
      h('div', { class: 'cm-actions' },
        s ? button(t('lm.neutral'), () => setRef(neutralXyz(spaceOf(s)), t('lm.neutralName'), true), { variant: 'ghost', title: t('lm.neutralTitle'), disabled: !!running }) : '',
        target ? button(t('lm.useTarget', { name: target.label }), () => setRef([target.reading.X, target.reading.Y, target.reading.Z], target.label, !(target.reading.lux > 0)), { variant: 'ghost', disabled: !!running }) : '',
        button(t('lm.takeRef'), () => { void reference(); }, { variant: ref ? 'default' : 'primary', disabled: !!running })),
    );
    drawView();
  }

  // ---------------------------------------------------------------- 2 desk

  const connected = () => !!desk?.connected;
  async function refreshDesk() {
    const was = JSON.stringify([desk?.connected, desk?.listening, desk?.listenError]);
    desk = await deskApi(host.bridgeHttp(), '').catch(() => null);
    renderLog();
    if (was !== JSON.stringify([desk?.connected, desk?.listening, desk?.listenError])) render();
  }
  async function connect() {
    try {
      desk = await deskApi(host.bridgeHttp(), 'connect', connectionOf(cfg));
      say(desk.listenError ? t('lm.listenFail', { port: cfg.listenPort }) : t('lm.connected', { host: cfg.host }));
    } catch (e) { say(errorText(e)); }
    render();
  }

  const macros = h('pre', { class: 'lm-code' });
  function drawMacros() {
    const f = parseFixtures(cfg.fixtures), nr = f ? fixturesText(f) : '101 Thru 104';
    macros.textContent = (cfg.desk === 'ma3'
      ? ['SendOSC 1 "/lz/reference,s,1"', `SendOSC 1 "/lz/match,s,${nr}"`, 'SendOSC 1 "/lz/stop,s,1"']
      : ['/lz/reference', `/lz/match=${nr}`, '/lz/stop']).join('\n');
  }

  function renderTwo() {
    drawMacros();
    if (via === SIM) { two.replaceChildren(h('h3', { class: 'kicker' }, t('lm.step2')), hint(t('lm.simDesk'))); return; }
    const off = connected(), lock = off ? { disabled: true } : {};
    two.replaceChildren(
      h('h3', { class: 'kicker' }, t('lm.step2')),
      h('label', { class: 'field' }, t('lm.desk'), select(cfg.desk, [['ma3', 'grandMA3'], ['eos', 'ETC Eos']], (v) => { cfg.desk = v as DeskId; if (cfg.set !== 'custom') cfg.set = 'rgb'; save(); render(); }, t('lm.desk'), lock)),
      h('label', { class: 'field' }, t('lm.host'), textInput(cfg.host, (v) => { cfg.host = v; save(); }, { placeholder: '192.168.0.10', mono: true, attrs: lock })),
      h('label', { class: 'field' }, t('lm.port'), numberInput(cfg.port, (v) => { cfg.port = v; save(); }, { min: 1, max: 65535, step: 1, size: 'xl', attrs: lock })),
      h('label', { class: 'field' }, t('lm.protect'), textInput(cfg.protect, (v) => { cfg.protect = v; save(); }, { placeholder: '1 Thru 8', mono: true, title: t('lm.protectTitle'), attrs: lock })),
      disclosure(t('lm.setup'), [hint(t(cfg.desk === 'ma3' ? 'lm.setupMa' : 'lm.setupEos'))]),
      disclosure(t('lm.trigger'), [
        hint(t(cfg.desk === 'ma3' ? 'lm.triggerHintMa' : 'lm.triggerHintEos')),
        h('label', { class: 'field' }, t('lm.listenPort'), numberInput(cfg.listenPort, (v) => { cfg.listenPort = v; save(); }, { min: 0, max: 65535, step: 1, size: 'xl', attrs: lock })),
        cfg.desk === 'ma3' ? hint(t('lm.samePort')) : '',
        cfg.desk === 'ma3' ? h('label', { class: 'field' }, t('lm.prefix'), textInput(cfg.prefix, (v) => { cfg.prefix = v; save(); }, { placeholder: 'gma3', mono: true, attrs: lock })) : '',
        hint(t(cfg.desk === 'ma3' ? 'lm.macrosMa' : 'lm.macrosEos')),
        macros,
      ]),
      h('div', { class: 'cm-actions' },
        off ? chip(t('lm.isConnected', { host: desk?.host ?? '' }), { tone: 'ok', title: t('lm.udpTitle') }) : '',
        off && desk?.listening ? chip(t('lm.isListening', { port: desk.listenPort ?? 0 })) : '',
        off ? button(t('lm.disconnect'), () => { void deskApi(host.bridgeHttp(), 'disconnect').then((d) => { desk = d; render(); }, (e) => say(errorText(e))); }, { variant: 'ghost', disabled: !!running })
          : button(t('lm.connect'), () => { void connect(); }, { variant: 'primary' })),
    );
  }

  // ---------------------------------------------------------------- 3 lamps

  const channels = () => (via === SIM ? channelsOf({ ...cfg, desk: 'ma3', set: 'rgb' }) : channelsOf(cfg));
  const startValues = (): LampValues => { const ids = channels(), g = lastGood.get(`${via}|${ids.join()}`); return Object.fromEntries(ids.map((k) => [k, g?.[k] ?? 70])); };
  const blocked = (): string => (!ref || ref.via !== via ? t('lm.needRef') : via !== SIM && !connected() ? t('lm.needDesk') : via !== SIM && !parseFixtures(cfg.fixtures) ? t('lm.needFixtures') : channels().length < 2 ? t('lm.needChannels') : '');

  const foot = h('div', { class: 'lm-foot' });
  /** preview, reason and buttons – apart from the fields, so that typing never replaces a button under the pointer */
  function drawFoot() {
    const why = blocked();
    let preview = '';
    if (via !== SIM && parseFixtures(cfg.fixtures) && channels().length) {
      try {
        // the lamp goes dark, then the start values
        const v = startValues(), m = [Object.fromEntries(Object.keys(v).map((k) => [k, 0])), v].map((x) => setMessages(cfg.desk, cfg.fixtures, x, cfg.desk === 'ma3' ? cfg.prefix : ''));
        preview = m.map((l) => l.slice(0, 6).map(messageText).join('\n') + (l.length > 6 ? '\n…' : '')).join('\n');
      } catch (e) { preview = errorText(e); }
    }
    const open = !!foot.querySelector('details[open]');
    foot.replaceChildren(
      preview ? disclosure(t('lm.preview'), [h('pre', { class: 'lm-code' }, preview)], { open }) : '',
      why && !running ? h('p', { class: 'hint lm-why' }, why) : '',
      h('div', { class: 'cm-actions' },
        undo && !running && cfg.desk === 'ma3' ? button(t('lm.release'), () => { const u = undo!; void u.release().then(() => { undo = null; say(t('lm.released')); render(); void refreshDesk(); }, (e) => say(errorText(e))); }, { variant: 'ghost', title: t('lm.releaseTitle') }) : '',
        running ? button(t('lm.stop'), () => running?.abort(), { title: t('lm.stopTitle') }) : button(t('lm.match'), () => { void match(); }, { variant: 'primary', disabled: !!why, title: why })),
    );
  }

  function renderThree() {
    const sets = CHANNEL_SETS[cfg.desk], dis = running ? { disabled: true } : {};
    three.replaceChildren(
      h('h3', { class: 'kicker' }, t('lm.step3')),
      ...(via === SIM ? [] : [
        h('label', { class: 'field' }, t('lm.fixtures'), textInput(cfg.fixtures, (v) => { cfg.fixtures = v; save(); drawFoot(); drawMacros(); }, { placeholder: '101 Thru 104', mono: true, live: true, attrs: dis })),
        h('label', { class: 'field' }, t('lm.channels'), select(cfg.set, [...sets.map((c): [string, string] => [c.id, `${c.label} · ${c.names.join(', ')}`]), ['custom', t('lm.custom')]], (v) => { cfg.set = v; if (v === 'custom' && !cfg.custom) cfg.custom = sets[0].names.join(', '); save(); render(); }, t('lm.channels'), dis)),
        cfg.set === 'custom' ? textInput(cfg.custom, (v) => { cfg.custom = v; save(); drawFoot(); }, { mono: true, live: true, title: t('lm.customTitle'), attrs: { 'aria-label': t('lm.custom'), ...dis } }) : '',
      ]),
      checkbox(cfg.level, t('lm.level'), (v) => { cfg.level = v; save(); drawFoot(); }, t('lm.levelTitle'), ref?.neutral || running ? { disabled: true } : {}),
      hint(t('lm.lampHint')),
      foot,
    );
    drawFoot();
  }

  async function match() {
    const why = blocked();
    if (running || why || !ref) { say(running ? t('lm.busy') : why); return; }
    const ctl = running = new AbortController(), ids = channels(), key = `${via}|${ids.join()}`, fixtures = via === SIM ? t('lm.sim') : cfg.fixtures;
    const lamp: Lamp = via === SIM ? { params: ids, set: (v) => simLamp.set(ids.includes('Dimmer') ? v : { ...v, Dimmer: 100 }) } : new DeskLamp(host.bridgeHttp, cfg.fixtures, ids);
    attempts = [];
    Object.assign(state, { running: true, fixtures, tries: 0, duv: null, reached: null });
    say(t('lm.running', { fixtures }));
    render(); drawTries(null);
    try {
      const r = await matchLamp({
        lamp, measure, target: ref.xyz, level: cfg.level && !ref.neutral, start: startValues(), tol: TOL, signal: ctl.signal,
        ...(via === METER ? { settleMs: 500 } : {}),
        onAttempt: (a) => { attempts.push(a); state.tries = a.n; if (a.best) state.duv = a.delta.duv; drawTries(a.kind === 'dark' ? null : a.delta); },
      });
      if (r.reached) lastGood.set(key, r.values);
      state.duv = Number.isFinite(r.delta.duv) ? r.delta.duv : null; state.reached = r.reached;
      drawTries(r.delta);
      const parts = [r.stopped ? t('lm.stopped') : t(r.reached ? 'lm.done' : tone(r.delta.duv) === 'warn' ? 'lm.almost' : 'lm.notReached', { from: num(r.before.duv, 4), to: num(r.delta.duv, 4) })];
      if (r.limits.length) parts.push(t('lm.limits', { list: r.limits.join(', ') }));
      if (r.dead.length) parts.push(t('lm.dead', { list: r.dead.join(', ') }));
      if (r.stray !== null && r.stray > 0.1) parts.push(t('lm.stray', { p: num(r.stray * 100, 0) }));
      if (r.settleMs > 700) parts.push(t('lm.slow', { s: num(r.settleMs / 1000, 1) }));
      if (r.reached && via !== SIM) parts.push(t('lm.storeHint'));
      say(parts.join(' '));
    } catch (e) {
      state.reached = false;
      say(errorText(e));
    } finally {
      running = null; state.running = false;
      if (lamp instanceof DeskLamp && lamp.sent) undo = lamp;
      render();
      if (via !== SIM) void refreshDesk();
    }
  }

  function drawTries(d: Delta | null) {
    const kpi = (label: string, v: string, x?: 'ok' | 'warn' | 'bad') => h('div', { class: 'cm-kpi' }, h('span', null, label), h('b', null, x ? chip(v, { tone: x }) : v));
    result.replaceChildren(...(d ? [kpi('Δu′v′', num(d.duv, 4), tone(d.duv)), ...(ref?.neutral ? [] : [kpi(t('lm.ev'), `${num(d.ev, 2, true)} EV`)])] : []));
    if (!attempts.length) { list.replaceChildren(); return; }
    const ids = Object.keys(attempts[0].values), best = attempts.reduce((i, a, k) => (a.best ? k : i), -1);
    list.replaceChildren(table(
      attempts.map((a, i) => [String(a.n), t(`lm.kind.${a.kind}` as Key), ...ids.map((k) => num(a.values[k], 1)), num(a.delta.duv, 4), ref?.neutral ? '–' : num(a.delta.ev, 2, true), i === best ? chip(t('lm.best'), { tone: 'ok' }) : '']),
      { head: ['#', t('lm.step'), ...ids.map((k) => `${k.replace(/^ColorRGB_/, '')} %`), 'Δu′v′', 'EV', ''] }));
  }
  function renderLog() {
    const l = desk?.log ?? [];
    logBox.replaceChildren(l.length && via !== SIM ? disclosure(t('lm.log', { n: l.length }), [hint(t('lm.logHint')), h('pre', { class: 'lm-code' }, l.slice(-60).map((e) => `${new Date(e.t).toLocaleTimeString()}  ${{ out: '→', in: '←', error: '!', info: '·' }[e.kind]} ${e.text}`).join('\n'))], { open: !!logBox.querySelector('details[open]') }) : '');
  }

  function render() { renderOne(); renderTwo(); renderThree(); renderLog(); }
  render(); drawLive();
  const ready = refreshDesk();
  let tick = 0;
  const timer = setInterval(() => { drawView(); drawLive(); if (++tick % 4 === 0 && via !== SIM) void refreshDesk(); }, 500);
  current = {
    ready,
    reference: () => takeReference(),
    match: (fixtures) => {
      if (fixtures) { cfg.fixtures = fixtures; save(); render(); }
      const why = running ? t('lm.busy') : blocked();
      if (why) { say(why); throw new Error(why); }
      void match();
    },
    stop: () => running?.abort(),
  };
  keepRunning(true);
  openModal({
    title: t('lm.title'), size: 'xl', cls: 'colormatch lampmatch', sticky: true,
    onClose: () => { running?.abort(); clearInterval(timer); current = null; keepRunning(false); },
    body: [hint(t('lm.intro')), h('div', { class: 'cm-grid' }, one, two, three), status, result, list, logBox],
  });
}
