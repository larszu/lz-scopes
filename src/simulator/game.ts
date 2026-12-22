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
  /** Actions and results of the exercise; they live in the debrief. */
  dock: HTMLElement;
}

export interface GameActions {
  /** Pause opened or closed: the room stops while a screen is up. */
  stopped: (on: boolean) => void;
  /** The player wants to start the mission from the briefing. */
  go: () => void;
}

export interface Game {
  /** The whole game: put it into #sim. */
  readonly el: HTMLElement;
  mission(m: Mission): void;
  air(a: AirState | null): void;
  /** The director over the talkback, as a subtitle. */
  say(who: string, line: string): void;
  /** Mission briefing; it closes with the button, with Enter or by itself. */
  brief(m: Mission): void;
  /** Debrief after a try: the dock moves in, the game waits. */
  debrief(on: boolean, won: boolean): void;
  pause(on?: boolean): void;
  /** Show the knob strip (a key picked a control); it fades out again by itself. */
  knobs(on: boolean): void;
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
  const hud = h('div', { class: 'hud' }, hudMission, hudAir, parts.tip, hudPanel, hudTalk, hudKeys);
  let panelTimer = 0;

  // ---------------------------------------------------------------- the three screens

  const briefNo = h('p', { class: 'skick' }), briefName = h('h2', null), briefStory = h('p', { class: 'sstory' }), briefGoal = h('p', { class: 'sgoal' });
  const goBtn = button(k('g2.go'), () => { close('brief'); on.go(); }, { variant: 'primary', attrs: { 'data-act': 'go' } });
  const briefScreen = screen('brief', h('div', { class: 'card' }, briefNo, briefName, briefStory, h('div', { class: 'goalbox' }, h('b', null, k('goal')), briefGoal), h('div', { class: 'srow' }, goBtn)));

  const afterTitle = h('h2', null), afterStars = h('div', { class: 'sstars' });
  const afterScreen = screen('after', h('div', { class: 'card wide' },
    h('div', { class: 'srow phead' }, afterTitle, afterStars, h('span', { class: 'spacer' }),
      button(k('g2.resume'), () => close('after'), { attrs: { 'data-act': 'back' } })),
    parts.dock));

  const pauseScreen = screen('pause', h('div', { class: 'card wide pausecard' },
    h('div', { class: 'srow phead' }, h('h2', null, k('g2.pause')), h('span', { class: 'spacer' }), button(k('g2.resume'), () => pause(false), { variant: 'primary', attrs: { 'data-act': 'resume' } })),
    h('div', { class: 'pcols' },
      h('div', null, h('h3', { class: 'kicker' }, k('g2.missions')), parts.missions, parts.task, parts.show),
      h('div', null, h('h3', { class: 'kicker' }, k('g2.go2')), parts.places, ...parts.bars, parts.help())),
    h('div', { class: 'srow pfoot' }, parts.settings())));

  function screen(name: string, inner: Kid) {
    return h('div', { class: `screen screen-${name}`, hidden: true, role: 'dialog', 'aria-modal': 'true' }, inner);
  }

  const el = h('div', { class: 'game' }, parts.room, hud, briefScreen, afterScreen, pauseScreen);

  // ---------------------------------------------------------------- opening and closing

  const screens: Record<string, HTMLElement> = { brief: briefScreen, after: afterScreen, pause: pauseScreen };
  let shown: string | null = null;
  let briefTimer = 0;

  function show(name: keyof typeof screens) {
    if (shown === name) return;
    if (shown) screens[shown].hidden = true;
    shown = name;
    screens[name].hidden = false;
    el.classList.add('stopped');
    on.stopped(true);
    screens[name].querySelector<HTMLElement>('button, [tabindex]')?.focus({ preventScroll: true });
  }
  function close(name?: string) {
    if (!shown || (name && shown !== name)) return;
    screens[shown].hidden = true;
    shown = null;
    el.classList.remove('stopped');
    clearTimeout(briefTimer);
    on.stopped(false);
  }
  const pause = (want?: boolean) => { const want2 = want ?? shown !== 'pause'; if (want2) show('pause'); else close(); };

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
    say(who, line) {
      talkWho.textContent = who;
      talkLine.textContent = line;
      hudTalk.hidden = false;
      hudTalk.classList.remove('fresh'); void hudTalk.offsetWidth; hudTalk.classList.add('fresh');
      clearTimeout(talkTimer);
      talkTimer = window.setTimeout(() => { hudTalk.hidden = true; }, 11_000);
    },
    brief(m) {
      briefNo.textContent = m.no ? t('shsim.g2.mission', { n: m.no }) : k('free');
      briefName.textContent = m.no ? m.name : k('free');
      briefStory.textContent = m.story;
      briefGoal.textContent = m.goal;
      show('brief');
    },
    debrief(open, won) {
      if (!open) { close('after'); return; }
      afterTitle.textContent = won ? k('g2.done') : k('g2.notYet');
      afterTitle.classList.toggle('won', won);
      afterStars.replaceChildren();
      show('after');
    },
    pause,
    knobs(on) {
      clearTimeout(panelTimer);
      hudPanel.hidden = !on;
      if (on) panelTimer = window.setTimeout(() => { hudPanel.hidden = true; }, 9_000);
    },
    get open() { return shown !== null; },
    escape() {
      if (!shown) { pause(true); return true; }
      if (shown === 'pause' || shown === 'after') { close(); return true; }
      return false;
    },
  };
}
