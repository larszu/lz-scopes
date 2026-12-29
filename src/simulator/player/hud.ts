// Shading simulator: head-up display and the screens that stop the game (missions, briefing, result, pause).

import './hud.css';
import { LANGS, LANG_NAMES, lang, setLangPref, t, type Key, type Lang } from '../../i18n';
import { h } from '../../ui/dom';
import { LAPTOP_MIN_X, LAPTOP_MAX_X, canMoveLaptop } from '../laptop/layout';
import { CREW_AT, ROOMS, type Block, type MissionCard, type MissionEvent, type Objective, type StationId } from '../contract';

const k = (s: string, p?: Record<string, string | number>) => t(`shplay.${s}` as Key, p);
type End = Extract<MissionEvent, { kind: 'end' }>;
export interface HudActions { speech: HTMLElement; start(id: string): void; go(): void; resume(): void; menu(): void; hint(): void; review(): void; place(id: StationId): void; stand(): void; use(): void; laptopMove(dir: number): void; laptopTogether(): void; resetLook(): void; who(f: boolean): void; mute(on: boolean): void }
export interface Hud {
  readonly el: HTMLElement; readonly laptopGrip: HTMLButtonElement; readonly open: 'menu' | 'brief' | 'pause' | 'end' | null;
  menu(cards: readonly MissionCard[], female: boolean, muted: boolean, credit?: string): void; brief(c: MissionCard): void; pause(title: string): void; end(e: End, title: string, next: boolean): void; close(): void; confirm(): void;
  feedback(text: string, ok: boolean): void; objectives(title: string, list: readonly Objective[]): void; live(clock: number | null, audience: number | null): void; say(who: string, text: string, urgent?: boolean, speaking?: boolean): () => void; prompt(key: string, text: string | null): void; tip(text: string | null, x?: number, y?: number, panelLabel?: boolean): void;
  aim(on: boolean): void; mark(p: { x: number; y: number; m: number } | null): void; map(x: number, z: number, yaw: number, blocks: readonly Block[], goal: readonly [number, number] | null): void; toast(text: string): void; seated(at: StationId | null): void; laptopLayout(x: number, together: boolean): void; gripAt(x: number, y: number, show: boolean): void; looked(on: boolean): void; loading(share: number | null): void;
}
const stars = (n: number, big = false) => h('div', { class: big ? 'rate big' : 'rate', role: 'img', 'aria-label': t('shsim.starsLabel', { n }) }, [1, 2, 3].map((i) => h('i', { class: i <= n ? 'on' : '' }, '★')));

export function createHud(canvas: HTMLCanvasElement, layer: HTMLElement, on: HudActions, appUrl: string, quality?: 'full' | 'light'): Hud {
  const gTitle = h('small', null), gText = h('b', null), gVal = h('div', { class: 'val' }), gBar = h('i', null), gDots = h('div', { class: 'dots', 'aria-hidden': 'true' });
  const review = h('button', { type: 'button', class: 'quest-check', 'aria-keyshortcuts': 'P', title: 'P', onclick: () => on.review() }, k('review'));
  let hideFeedback = 0;
  const feedback = h('div', { class: 'quest-feedback', role: 'status', hidden: true });
  const goal = h('div', { class: 'quest shadow' }, h('div', { class: 'quest-current' }, gTitle, gText, gVal, h('div', { class: 'bar' }, gBar), gDots), review, feedback);
  const clock = h('span', null), aud = h('i', null), show = h('div', { class: 'show shadow', hidden: true }, h('div', { class: 'onair' }, k('air'), clock), h('div', { class: 'aud' }, k('audience'), h('div', { class: 'bar' }, aud)));
  const sayWho = h('b', null), sayText = h('span', null), say = h('div', { class: 'say shadow', role: 'status' }, sayWho, ' ', sayText), actKey = h('kbd', null), actText = h('span', null), act = h('div', { class: 'act' }, actKey, actText);
  const cross = h('div', { class: 'cross' }), tip = h('div', { class: 'ttip' }), markM = h('span', { class: 'shadow' }), mark = h('div', { class: 'mark' }, h('i', null), markM), map = h('canvas', { class: 'map', width: 352, height: 256, 'aria-hidden': 'true' }), toast = h('div', { class: 'toast shadow' });
  const placeIds: StationId[] = ['shading', 'rcp', 'router', 'laptop'], places = h('div', { class: 'places', hidden: true }), touch = h('div', { class: 'touch' }, h('button', { type: 'button', onclick: () => on.use() }, k('use')), h('button', { type: 'button', onclick: () => on.hint() }, k('hint')));
  const lapLeft = h('button', { type: 'button', 'aria-label': k('lapLeft'), title: k('lapLeft'), onclick: () => on.laptopMove(-1) }, '←');
  const lapReset = h('button', { type: 'button', 'aria-label': k('lapReset'), title: k('lapReset'), onclick: () => on.laptopMove(0) }, '↺');
  const lapRight = h('button', { type: 'button', 'aria-label': k('lapRight'), title: k('lapRight'), onclick: () => on.laptopMove(1) }, '→');
  const lapTogether = h('button', { type: 'button', 'data-laptop-together': '', 'aria-pressed': 'false', onclick: () => on.laptopTogether() }, k('lapTogether'));
  const lapLayout = h('div', { class: 'lap-layout', hidden: true, role: 'group', 'aria-label': k('lapMove') }, h('span', null, k('lapMove')), lapLeft, lapRight, lapReset, lapTogether);
  const laptopGrip = h('button', { type: 'button', class: 'lap-grip', hidden: true, 'aria-label': k('lapGrip'), title: k('lapGrip') }, '↔') as HTMLButtonElement;
  const resetLook = h('button', { type: 'button', class: 'look-reset', hidden: true, onclick: () => on.resetLook() }, k('lookReset'));
  const lookHint = h('small', { class: 'look-hint', hidden: true }, k('lookHint'));
  const sheet = h('div', { class: 'sheet', hidden: true, role: 'dialog', 'aria-modal': 'true' }), inner = h('div', { class: 'in' }), load = h('div', { class: 'load', role: 'status' }, k('loading')); sheet.append(inner);
  const el = h('div', { class: 'g3 menu' }, layer, canvas, h('div', { class: 'hud' }, show, mark, cross, map, say, act, tip, toast, h('div', { class: 'desk-tools', tabindex: '-1' }, places, lapLayout), laptopGrip, resetLook, lookHint, touch, goal), sheet, load);
  let open: Hud['open'] = null, sayTimer = 0, toastTimer = 0, objKey = '', main: HTMLElement | null = null; const mc = map.getContext('2d')!;
  const btn = (text: string, f: () => void, cls = '') => h('button', { type: 'button', class: `btn2 ${cls}`, onclick: f }, text);
  function screen(name: NonNullable<Hud['open']>, title: string, ...kids: (Node | null)[]) { open = name; sheet.hidden = false; sheet.setAttribute('aria-label', title); inner.replaceChildren(...kids.filter((x): x is Node => !!x)); el.classList.add('menu'); main = inner.querySelector('.main, .next'); main?.focus({ preventScroll: true }); }
  const KEYS: [string[], string][] = [[['W', 'A', 'S', 'D'], 'k.walk'], [['Shift'], 'k.run'], [['E'], 'k.use'], [['E'], 'cam.explain'], [['V'], 'k.view'], [['1', '…', '4'], 'k.cams'], [['H'], 'k.hint'], [['Esc'], 'k.esc'], [['D-Pad'], 'k.laptopPad']];
  const keys = () => h('div', null, h('p', { class: 'fingers' }, k('fingers')), h('div', { class: 'keylist' }, KEYS.flatMap(([ks, text]) => [h('span', null, ks.map((x) => (x === '…' ? '…' : h('kbd', null, x)))), h('div', null, k(text))])));
  return {
    el, laptopGrip, get open() { return open; },
    menu(cards, female, muted, credit) {
      const nxt = cards.find((c) => !c.locked && !c.stars)?.id;
      const finished = cards.filter(c => c.stars > 0).length;
      const quick = (id: 'free' | 'hall', title: string) => h('button', {
        type: 'button', 'data-mission': id, onclick: () => on.start(id),
      }, h('span', null, title), h('span', { 'aria-hidden': 'true' }, '↗'));
      screen('menu', k('title'),
        h('div', { class: 'studio-banner' }, h('span', null, 'LZ SCOPES'), h('span', null, k('lapTogether'))),
        h('h1', null, k('title')),
        h('div', { class: 'quick-play' }, quick('free', k('free')), quick('hall', k('hall.start'))),
        h('div', { class: 'mission-summary' }, k('missions'),
          h('progress', { max: cards.length, value: finished, 'aria-label': k('missions') }),
          h('span', null, `${finished} / ${cards.length}`)),
        h('div', { class: 'cards' }, cards.map(c => h('button', {
          type: 'button', class: c.id === nxt ? 'next' : '', disabled: c.locked,
          'data-mission': c.id, onclick: () => on.start(c.id),
        }, h('div', { class: 'mission-meta' }, h('b', null, String(c.no).padStart(2, '0')),
          h('small', null, `${c.minutes} min`), stars(c.stars)), h('span', null, c.title)))),
        h('div', { class: 'row' }, btn(k(female ? 'she' : 'he'), () => on.who(!female)), btn(k(muted ? 'soundOn' : 'soundOff'), () => on.mute(!muted)), ...LANGS.filter((l) => l !== lang()).map((l) => btn(LANG_NAMES[l], () => setLangPref(l as Lang))),
          quality ? btn(k(quality === 'full' ? 'graphicsFull' : 'graphicsLight'), () => {
            const url = new URL(location.href);
            url.searchParams.set('view','3d'); url.searchParams.set('quality',quality);
            url.searchParams.delete('film');
            location.href = url.href;
          }) : null, h('a', { class: 'btn2', href: appUrl }, 'LZ Scopes')), credit ? h('div', { class: 'credit' }, k('credit', { credit })) : null);
    },
    brief(c) { screen('brief', c.title, h('h2', null, c.title), h('p', null, c.brief), h('div', { class: 'row' }, btn(k('go'), () => on.go(), 'main'), btn(k('back'), () => on.menu())), on.speech, c.no === 1 ? keys() : null); },
    pause(title) { screen('pause', k('pause'), h('h2', null, title), h('div', { class: 'row' }, btn(k('resume'), () => on.resume(), 'main'), btn(k('toMenu'), () => on.menu())), on.speech, keys()); },
    end(e, title, next) {
      screen('end', title, h('h2', null, e.won ? k('won') : k('lost')), stars(e.stars, true), h('table', null, h('tbody', null, e.rows.map((r) => h('tr', null, h('td', null, r.text), h('td', { class: r.ok ? '' : 'bad' }, r.value))))), h('div', { class: 'learn' }, e.learn),
        h('div', { class: 'row' }, next && e.won ? btn(k('next'), () => on.start('next'), 'main') : null, btn(k('again'), () => on.start('again'), e.won ? '' : 'main'), btn(k('toMenu'), () => on.menu())));
    },
    close() { on.speech.remove(); open = null; sheet.hidden = true; el.classList.remove('menu'); main = null; canvas.focus({ preventScroll: true }); },
    confirm() { (inner.contains(document.activeElement) ? (document.activeElement as HTMLElement) : main)?.click(); },
    feedback(text, ok) {
      clearTimeout(hideFeedback);
      hideFeedback = window.setTimeout(() => { feedback.hidden = true; }, 12000);
      feedback.hidden = !text; feedback.classList.toggle('ok', ok); if (feedback.textContent !== text) feedback.textContent = text; },
    objectives(title, list) {
      goal.hidden = !list.length;
      const i = list.findIndex((o) => !o.done), o = list[i] ?? list[list.length - 1]; if (!o) return; const key = `${title}${o.id}${o.text}${i}`;
      if (key !== objKey) { objKey = key; feedback.hidden = true; feedback.textContent = ''; gTitle.textContent = title; gText.textContent = o.text; gDots.replaceChildren(...(list.length > 1 ? list.map((_, n) => h('i', { class: n < i || i < 0 ? 'on' : n === i ? 'now' : '' })) : [])); }
      if (gVal.textContent !== (o.detail ?? '')) gVal.textContent = o.detail ?? ''; gBar.style.width = `${Math.round(o.progress * 100)}%`; gBar.classList.toggle('ok', o.progress >= 1);
    },
    live(c, a) { show.hidden = c === null; if (c === null) return; clock.textContent = `${Math.floor(c / 60)}:${String(Math.floor(c % 60)).padStart(2, '0')}`; aud.style.width = `${Math.round((a ?? 0) * 100)}%`; aud.style.background = (a ?? 0) > 0.8 ? '#4fd06d' : (a ?? 0) > 0.55 ? '#ffc46b' : '#ff6a50'; },
    say(who, text, urgent = false, speaking = false) {
      // Reusing the visible line at onstart avoids duplicate live-region announcements.
      if (sayWho.textContent !== who) sayWho.textContent = who;
      if (sayText.textContent !== text) sayText.textContent = text;
      say.classList.toggle('urgent', urgent); say.classList.add('on');
      const hide = () => say.classList.remove('on');
      clearTimeout(sayTimer);
      const token = sayTimer = window.setTimeout(hide, speaking ? 7000 + text.length * 180 : 2600 + text.length * 62);
      return () => {
        if (token !== sayTimer) return;
        clearTimeout(sayTimer); sayTimer = window.setTimeout(hide, 1600);
      };
    },
    prompt(key, text) { act.classList.toggle('on', !!text); if (text && actText.textContent !== text) actText.textContent = text; if (actKey.textContent !== key) actKey.textContent = key; },
    tip(text, x = 0, y = 0, panelLabel = false) { tip.classList.toggle('on', !!text); tip.classList.toggle('panel-label', panelLabel); if (!text) return; if (tip.textContent !== text) tip.textContent = text; tip.style.transform = panelLabel ? '' : `translate(${Math.round(Math.min(x + 18, el.clientWidth - tip.offsetWidth - 12))}px,${Math.round(Math.max(8, y - 40))}px)`; },
    aim(o) { cross.classList.toggle('on', o); },
    mark(p) { mark.classList.toggle('on', !!p); if (!p) return; markM.textContent = `${Math.max(1, Math.round(p.m))} m`; mark.style.transform = `translate(${Math.round(p.x)}px,${Math.round(p.y)}px) translate(-50%,-100%)`; },
    map(x, z, yaw, blocks, to) {
      const w = map.width, hh = map.height, s = 0.3, X = (v: number) => (v - x) * s + w / 2, Z = (v: number) => (v - z) * s + hh / 2; mc.clearRect(0, 0, w, hh); mc.fillStyle = 'rgba(255,255,255,.13)'; for (const r of Object.values(ROOMS)) mc.fillRect(X(r.x[0]), Z(r.z[0]), (r.x[1] - r.x[0]) * s, (r.z[1] - r.z[0]) * s);
      mc.fillStyle = 'rgba(255,255,255,.3)'; for (const b of blocks) if (b.top < 230) mc.fillRect(X(b.x[0]), Z(b.z[0]), (b.x[1] - b.x[0]) * s, (b.z[1] - b.z[0]) * s);
      mc.fillStyle = '#8fc7ff'; for (const c of [CREW_AT.director, CREW_AT.sound, CREW_AT.floorManager]) { mc.beginPath(); mc.arc(X(c.p[0]), Z(c.p[2]), 5, 0, 7); mc.fill(); }
      if (to) { const gx = Math.max(14, Math.min(w - 14, X(to[0]))), gz = Math.max(14, Math.min(hh - 14, Z(to[1]))); mc.save(); mc.translate(gx, gz); mc.rotate(Math.PI / 4); mc.fillStyle = '#ffc46b'; mc.fillRect(-8, -8, 16, 16); mc.restore(); }
      mc.save(); mc.translate(w / 2, hh / 2); mc.rotate(-yaw); mc.fillStyle = '#fff'; mc.beginPath(); mc.moveTo(0, -14); mc.lineTo(9, 10); mc.lineTo(0, 5); mc.lineTo(-9, 10); mc.fill(); mc.restore();
    },
    toast(text) { toast.textContent = text; toast.classList.add('on'); clearTimeout(toastTimer); toastTimer = window.setTimeout(() => toast.classList.remove('on'), 1500); },
    seated(at) { el.classList.toggle('seated', !!at); el.classList.toggle('at-laptop', at === 'laptop'); el.classList.toggle('rcp-dock', at === 'shading' || at === 'rcp'); places.hidden = !at; el.classList.toggle('can-place-laptop', canMoveLaptop(at)); lapLayout.hidden = !canMoveLaptop(at); lookHint.hidden = !at; resetLook.hidden = true; if (!at) laptopGrip.hidden = true; if (at) places.replaceChildren(...(placeIds.includes(at) ? placeIds.map((p) => h('button', { type: 'button', 'data-place': p, 'aria-pressed': String(p === at), onclick: () => on.place(p) }, h('span', { class: 'station-name' }, k(`p.${p}`)))) : []), h('button', { type: 'button', onclick: () => on.stand() }, k('stand'))); },
    laptopLayout(x, together) { el.classList.toggle('lap-together', together); (lapLeft as HTMLButtonElement).disabled = x <= LAPTOP_MIN_X; (lapRight as HTMLButtonElement).disabled = x >= LAPTOP_MAX_X; lapTogether.setAttribute('aria-pressed', String(together));
      const laptopButton = places.querySelector('[data-place="laptop"]');
      laptopButton?.setAttribute('aria-pressed', String(!together && el.classList.contains('at-laptop'))); },
    gripAt(x, y, show) { laptopGrip.hidden = !show; if (show) laptopGrip.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%)`; },
    looked(on) { resetLook.hidden = !on; },
    loading(s) { load.classList.toggle('off', s === null); if (s !== null) load.textContent = `${k('loading')} ${Math.round(s * 100)} %`; },
  };
}
