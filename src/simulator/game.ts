// Shading simulator, the game shell around the control room in 3D: the room fills the screen and
// everything the player needs lies over it as a head-up display — the mission, the clock of a live
// run, what the director says and what the crosshair is on. Text that wants to be read belongs in
// one of the three screens that stop the game instead: the briefing before a mission, the debrief
// after it and the pause menu (Esc).
//
// The flat page (2d) keeps its old document layout; this file is only for the game.

import { button } from '../ui/controls';
import { h, type Kid } from '../ui/dom';
import { t, type Key } from '../i18n';

const k = (s: string) => t(`shsim.${s}` as Key);

export interface Mission {
  /** Number in the campaign, 0 for free practice. */
  no: number;
  name: string;
  /** One line: what the director wants. */
  goal: string;
  /** What happens in this mission, two or three sentences (briefing only). */
  story: string;
  stars: number;
}

export interface AirState {
  /** Seconds left, already formatted. */
  time: string;
  /** How much of the run was in range, 0 … 1. */
  share: number;
  /** Short word on what is off right now. */
  state: string;
  good: boolean;
}

export interface GameParts {
  /** The room in 3D; it fills the screen. */
  room: HTMLElement;
  /** What the crosshair is on (moves with the camera, stays in the HUD layer). */
  tip: HTMLElement;
  /** Mission list, task text, knobs, show file and the keyboard help: the pause menu. */
  missions: HTMLElement;
  task: HTMLElement;
  /** The knobs: a strip at the bottom of the screen, shown while one of them is being used. */
  panel: HTMLElement;
  show: HTMLElement;
  /** Walking to a station and what the devices show: in the game you go there, here you may click. */
  places: HTMLElement;
  bars: readonly HTMLElement[];
  help: () => Kid;
  /** Language, flat view, link to the app: the top row of the pause menu. */
  settings: () => Kid;
  /** Actions and results of the exercise: in the debrief after a try, in the pause menu otherwise. */
  dock: HTMLElement;
}

export interface GameActions {
  /** Pause opened or closed: the room stops while a screen is up. */
  stopped: (on: boolean) => void;
  /** The player wants to start the mission from the briefing. */
  go: () => void;
  /** The player reports ready (the button on a touch screen; Enter does the same). */
  ready: () => void;
}

export interface Game {
  /** The whole game: put it into #sim. */
  readonly el: HTMLElement;
  mission(m: Mission): void;
  air(a: AirState | null): void;
  /** The director over the talkback, as a subtitle; while a screen is open the line waits for it to close. */
  say(who: string, line: string): void;
  /** Mission briefing; it closes with its button. */
  brief(m: Mission): void;
  /** What came of a try, or what the director answered: the dock moves in, the game waits. */
  debrief(title: string, won: boolean): void;
  pause(): void;
  /** Close whatever is open and play on. */
  resume(): void;
  /** Press the main button of the open screen (gamepad). */
  confirm(): void;
  /** Show the knob strip. It stays while a knob in it has the focus, otherwise it leaves by itself. */
  knobs(on: boolean): void;
  /** What reporting ready is called right now (start, report ready); null while there is nothing to report. */
  ready(label: string | null): void;
  readonly open: boolean;
  /** Esc: close what is open, else pause. True when it did something. */
  escape(): boolean;
}

const stars = (n: number) => h('span', { class: 'stars', 'aria-label': t('shsim.starsLabel', { n }) }, [1, 2, 3].map((i) => h('i', { class: i <= n ? 'on' : '' }, '★')));

/** Builds the game around the room. The parts stay the same elements, only their place changes. */
export function makeGame(parts: GameParts, on: GameActions): Game {
  const missionNo = h('b', null), missionName = h('span', { class: 'mname' }), missionStars = h('span', { class: 'mstars' });
  const missionGoal = h('p', { class: 'mgoal' });
  const hudMission = h('div', { class: 'hud-mission' }, h('div', { class: 'mline' }, missionNo, missionName, missionStars), missionGoal);

  const airTime = h('b', null), airShare = h('span', { class: 'ashare' }), airState = h('span', { class: 'astate' });
  const hudAir = h('div', { class: 'hud-air', hidden: true }, h('span', { class: 'onair' }, k('onAir')), airTime, airState, airShare);

  const talkWho = h('b', null), talkLine = h('p', null);
  const hudTalk = h('div', { class: 'hud-talk', role: 'status', hidden: true }, h('i', { class: 'tdot', 'aria-hidden': 'true' }), h('div', null, talkWho, talkLine));
  let talkTimer = 0;

  const hudKeys = h('p', { class: 'hud-keys' }, k('g2.keys'));
  const hudPanel = h('div', { class: 'hud-panel', hidden: true }, parts.panel);
  // without a keyboard there is no Esc, no Enter and no knob key: the same three things as buttons
  const readyBtn = button('', () => on.ready(), { variant: 'primary', attrs: { 'data-hud': 'ready' } });
  const hudTouch = h('div', { class: 'hud-touch' },
    button(k('g2.pause'), () => show('pause'), { attrs: { 'data-hud': 'pause' } }),
    button(k('g2.knobs'), () => { pinned = !!hudPanel.hidden; strip(pinned); }, { attrs: { 'data-hud': 'knobs' } }),
    readyBtn);
  const hud = h('div', { class: 'hud' }, hudMission, hudAir, parts.tip, h('div', { class: 'hud-low' }, hudTalk, hudPanel, hudKeys, hudTouch));

  /** Opened with the button the strip stays until the button closes it. */
  let pinned = false, panelTimer = 0;
  function strip(show: boolean) {
    clearTimeout(panelTimer);
    hudPanel.hidden = !show;
    if (!show) pinned = false;
    else if (!pinned && !hudPanel.contains(document.activeElement)) panelTimer = window.setTimeout(() => strip(false), 9_000);
  }
  hudPanel.addEventListener('focusin', () => clearTimeout(panelTimer));
  hudPanel.addEventListener('focusout', (e) => { if (!hudPanel.hidden && !hudPanel.contains(e.relatedTarget as Node | null)) { clearTimeout(panelTimer); if (!pinned) panelTimer = window.setTimeout(() => strip(false), 9_000); } });

  // ---------------------------------------------------------------- the three screens

  const briefNo = h('p', { class: 'skick' }), briefName = h('h2', null), briefStory = h('p', { class: 'sstory' }), briefGoal = h('p', { class: 'sgoal' });
  const goBtn = button(k('g2.go'), () => { close(); on.go(); }, { variant: 'primary', attrs: { 'data-act': 'go' } });
  const briefScreen = screen('brief', h('div', { class: 'card' }, briefNo, briefName, briefStory, h('div', { class: 'goalbox' }, h('b', null, k('goal')), briefGoal), h('div', { class: 'srow' }, goBtn)));

  const afterTitle = h('h2', null), afterDock = h('div', null);
  const afterScreen = screen('after', h('div', { class: 'card wide' },
    h('div', { class: 'srow phead' }, afterTitle, h('span', { class: 'spacer' }), button(k('g2.resume'), () => close(), { attrs: { 'data-act': 'back' } })),
    afterDock));

  const pauseDock = h('div', null);
  const pauseScreen = screen('pause', h('div', { class: 'card wide pausecard' },
    h('div', { class: 'srow phead' }, h('h2', null, k('g2.pause')), h('span', { class: 'spacer' }), button(k('g2.resume'), () => close(), { variant: 'primary', attrs: { 'data-act': 'resume' } })),
    h('div', { class: 'pcols' },
      h('div', null, h('h3', { class: 'kicker' }, k('g2.missions')), parts.missions, parts.task, pauseDock, parts.show),
      h('div', null, h('h3', { class: 'kicker' }, k('g2.go2')), parts.places, ...parts.bars, parts.help())),
    h('div', { class: 'srow pfoot' }, parts.settings())));

  function screen(name: string, inner: Kid) {
    return h('div', { class: `screen screen-${name}`, hidden: true, role: 'dialog', 'aria-modal': 'true' }, inner);
  }

  const el = h('div', { class: 'game' }, h('h1', { class: 'unseen' }, k('title')), parts.room, hud, briefScreen, afterScreen, pauseScreen);

  // ---------------------------------------------------------------- opening and closing

  const screens = { brief: briefScreen, after: afterScreen, pause: pauseScreen };
  let shown: keyof typeof screens | null = null;
  /** What the director said while a screen was open. */
  let waiting: [who: string, line: string] | null = null;
  /** The button that leads on: Enter, the gamepad and the focus go there. */
  const main = () => shown && (screens[shown].querySelector<HTMLElement>(shown === 'after' ? '[data-act="next"]' : '.primary') ?? screens[shown].querySelector<HTMLElement>('button'));

  function show(name: keyof typeof screens) {
    if (name !== 'brief') (name === 'after' ? afterDock : pauseDock).append(parts.dock);
    if (shown !== name) {
      if (shown) screens[shown].hidden = true;
      shown = name;
      screens[name].hidden = false;
      el.classList.add('stopped');
      on.stopped(true);
    }
    main()?.focus({ preventScroll: true });
  }
  function close() {
    if (!shown) return;
    screens[shown].hidden = true;
    shown = null;
    el.classList.remove('stopped');
    on.stopped(false);
    if (waiting) { say(...waiting); waiting = null; }
  }
  function say(who: string, line: string) {
    if (shown) { waiting = [who, line]; return; }
    talkWho.textContent = who;
    talkLine.textContent = line;
    hudTalk.hidden = false;
    hudTalk.classList.remove('fresh'); void hudTalk.offsetWidth; hudTalk.classList.add('fresh');
    clearTimeout(talkTimer);
    talkTimer = window.setTimeout(() => { hudTalk.hidden = true; }, 11_000);
  }

  return {
    el,
    mission(m) {
      missionNo.textContent = m.no ? t('shsim.g2.mission', { n: m.no }) : '';
      missionName.textContent = m.no ? m.name : k('free');
      missionStars.replaceChildren(m.no && m.stars ? stars(m.stars) : '');
      missionGoal.textContent = m.goal;
    },
    air(a) {
      hudAir.hidden = !a;
      if (!a) return;
      airTime.textContent = a.time;
      airState.textContent = a.state;
      airState.classList.toggle('bad', !a.good);
      airShare.textContent = t('shsim.live.share', { n: Math.round(a.share * 100) });
    },
    say,
    brief(m) {
      briefNo.textContent = m.no ? t('shsim.g2.mission', { n: m.no }) : k('free');
      briefName.textContent = m.no ? m.name : k('free');
      briefStory.textContent = m.story;
      briefGoal.textContent = m.goal;
      // nothing from the mission before hangs over into this one
      strip(false); waiting = null; hudTalk.hidden = true;
      show('brief');
    },
    debrief(title, won) {
      afterTitle.textContent = title;
      afterTitle.classList.toggle('won', won);
      show('after');
    },
    pause: () => show('pause'),
    resume: close,
    confirm() { main()?.click(); },
    knobs: strip,
    ready(label) { readyBtn.hidden = !label; if (label) readyBtn.textContent = label; },
    get open() { return shown !== null; },
    escape() {
      if (shown === 'brief') return false;
      if (shown) close(); else show('pause');
      return true;
    },
  };
}
