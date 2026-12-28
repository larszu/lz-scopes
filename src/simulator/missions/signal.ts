// The programme can look right while the transmitter is patched straight to
// a camera. Check the actual crosspoints, mixer pictures and resulting tally.
import { t, type Key } from '../../i18n';
import { plugOf, type CamId, type GameState, type InputId, type MixerState, type OutputId, type StationId } from '../contract';
import { picture, tallies } from '../devices/mixer';
import type { Ctx, Mission, Step } from './index';

const text = (id: string, args?: Record<string, string | number>) => t(`shmis.signal.${id}` as Key, args);
const label = (id: InputId | MixerState['pgm']) => id === 'studioBg' ? 'STUDIO' : id.toUpperCase().replace(/(CAM|LINE)(\d)/, '$1 $2');
const routes = [
  ['monitor', 'pvw', 'SHADING'],
  ['rec', 'clean', 'REC'],
  ['tx', 'pgm', 'TX'],
] as const satisfies readonly [OutputId, InputId, string][];
const limit = 12;

/** Distinguish the chosen input from the one already connected. A later
 * objective still needs every earlier connection, including the TX lock. */
function patch(s: GameState, count: number = routes.length) {
  const { out, ask, locked } = s.router;
  for (let i = 0; i < count; i++) {
    const [dest, source, port] = routes[i];
    if (out[dest] !== source) {
      const actual = label(out[dest]), wanted = label(source);
      if (locked[dest]) return text('unlock', { port, actual });
      if (ask.out === dest && ask.in === source) return text('pending', { port, wanted });
      return text('route', { port, actual, wanted });
    }
  }
  if (count === routes.length && !locked.tx) return text('lock');
  return '';
}

function pathStep(id: string, count: number): Step {
  return {
    id, where: 'router',
    check: ({ s }) => {
      if (!patch(s, count)) return 1;
      const r = s.router, [dest, source] = routes[count - 1];
      if (count === routes.length && r.out.tx === 'pgm' && !r.locked.tx) return 0.8;
      return r.ask.out === dest ? (r.ask.in === source && !r.locked[dest] ? 0.6 : 0.25) : 0;
    },
    detail: ({ s }) => patch(s, count),
  };
}

// A clean master and a branded broadcast must follow the same shot. CUT
// must switch the background, with no pending key or hidden fade to black.
function mixerProblem(s: GameState) {
  const m = s.mixer;
  if (m.ftbOn || m.ftb > 0) return text('black');
  if (m.pos > 0 || m.auto) return text('transition');
  if (!m.next.bg || m.next.key) return text('background');
  if (m.key || m.keyPos > 0) return text('caption');
  if (!m.dsk || m.dskPos < 1) return text('logo');
  return '';
}

function onAir(s: GameState, cam: CamId) {
  if (patch(s) || mixerProblem(s) || s.ccu[cam].dead || s.ccu[cam].cap) return false;
  const pgm = picture(s.mixer, 'pgm'), rec = picture(s.mixer, 'clean');
  return pgm.a === cam && rec.a === cam && rec.logo === 0 && rec.key === 0 && tallies(s.mixer, s.router)[cam] === 'air';
}

function station(s: GameState, cam: CamId): StationId {
  return patch(s) ? 'router' : s.ccu[cam].cap ? 'rcp' : 'mixer';
}

/** The first cut is rehearsed without a timer. Later cues start counting
 * when the player reaches the switcher. A missed cue can always be replayed. */
function shot(id: string, from: CamId, to: CamId, timed = true): Step {
  const landed = (c: Ctx) => !!c.mem.hit && onAir(c.s, to);
  const mistake = (c: Ctx) => {
    if (!c.mem.missed) { c.mem.missed = 1; c.mem.faults++; }
  };
  return {
    id, where: ({ s }) => station(s, s.ccu[from].cap ? from : to), hold: 0.6,
    enter({ mem }) { mem.hit = mem.missed = mem.started = 0; mem.left = limit; },
    cut(c, m) {
      // The control surface and Space report the actual completed CUT. This
      // also catches preview + cut between frames, which polling alone misses.
      c.mem.hit = Number(m === c.s.mixer && m.pvw === from && onAir(c.s, to));
      if (!c.mem.hit) mistake(c);
    },
    tick(c, say) {
      const m = c.mem;
      if (landed(c)) return;
      m.hit = 0;
      if (c.s.mixer.pgm !== from || c.s.mixer.auto || c.s.mixer.pos > 0) mistake(c);
      if (!timed || m.left <= 0) return;
      if (c.v.player.station === 'mixer') m.started = 1;
      if (m.started && (m.left -= c.v.dt) <= 0) {
        mistake(c);
        say('director', 'signal.late', { cam: label(to) }, true);
      }
    },
    check(c) {
      if (landed(c)) return 1;
      if (!onAir(c.s, from) || c.s.ccu[to].dead || c.s.ccu[to].cap) return 0;
      return picture(c.s.mixer, 'pvw').a === to ? 0.65 : 0.2;
    },
    detail(c) {
      const { s, mem } = c;
      const route = patch(s);
      if (route) return route;
      for (const cam of [from, to]) if (s.ccu[cam].cap) return text('cap', { cam: label(cam) });
      const problem = mixerProblem(s);
      if (problem) return problem;
      if (landed(c)) return text('air', { cam: label(to) });
      if (s.mixer.pgm !== from) return text('restore', { cam: label(from) });
      const preview = picture(s.mixer, 'pvw').a;
      const action = preview === to ? 'CUT' : text('prepare', { cam: label(to) });
      const time = timed && mem.started ? ' · ' + (mem.left > 0 ? Math.ceil(mem.left) + ' s' : text('retry')) : '';
      return `PGM ${label(from)} · PVW ${label(preview)} · ${action}${time}`;
    },
  };
}

export function signalMission(fresh: (s: GameState) => void): Mission {
  return {
    id: 'signal', minutes: 5, unlockAfter: 'router',
    setup(s) {
      fresh(s);
      s.studio.air = true;
      s.mixer.pvw = 'cam4';
      // CAM 1 matches PGM at first glance. The direct TX bypass will never
      // follow a cut. Leave TX protected until the operator explicitly fixes it.
      s.router.out.monitor = 'bars';
      s.router.out.tx = 'cam1';
    },
    steps: [
      { ...pathStep('preview', 1), enter: ({ mem }) => { mem.faults = 0; } },
      pathStep('master', 2),
      pathStep('transmit', 3),
      shot('host', 'cam1', 'cam2', false),
      {
        id: 'cable', who: 'operator',
        enter: ({ s }) => { s.ccu.cam3.dead = true; },
        where: ({ s }) => !onAir(s, 'cam2') ? station(s, 'cam2') : plugOf('cam3'),
        check: ({ s }) => Number(!s.ccu.cam3.dead && onAir(s, 'cam2')),
        detail: ({ s }) => patch(s) || mixerProblem(s) || (s.ccu.cam2.cap ? text('cap', { cam: 'CAM 2' })
          : !onAir(s, 'cam2') ? text('restore', { cam: 'CAM 2' }) : text('plug')),
      },
      shot('guest', 'cam2', 'cam3'),
      shot('pair', 'cam3', 'cam1'),
      shot('wide', 'cam1', 'cam4'),
    ],
  };
}
