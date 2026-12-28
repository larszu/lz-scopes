import { t } from '../../i18n';
import { NEUTRAL } from '../camera';
import type { CamId, GameState, MissionRun } from '../contract';
import { newGame } from '../missions';

export type Production = 'studio' | 'hall';

function concertDesk() {
  const s = newGame();
  s.studio.air = true;
  s.router.out.monitor = s.router.out.scope = s.hand = 'cam2';
  s.router.out.led = 'lyrics';
  s.router.names = { cam1: 'HALL 1', cam2: 'HALL 2', cam3: 'HALL 3', cam4: 'HALL 4' };
  s.ccu.cam2.controls.iris = NEUTRAL.iris + 38;
  return s;
}

/** Devices hold the same store object for their lifetime. Swap all of its
 * production-owned references together, retaining the inactive desk intact. */
export function productions(s: GameState) {
  let active: Production = 'studio', parked = concertDesk();
  function select(next: Production) {
    if (next === active) return false;
    const previous = { ...s };
    Object.assign(s, parked);
    parked = previous;
    active = next;
    return true;
  }
  return {
    select, get active() { return active; },
    get studio() { return active === 'studio' ? s : parked; },
    get hall() { return active === 'hall' ? s : parked; },
    reset() { select('studio'); parked = concertDesk(); },
  };
}

const calls: CamId[] = ['cam2', 'cam3', 'cam4', 'cam1', 'cam3', 'cam2', 'cam1', 'cam4'];

/** Free practice: correct the lead camera via intercom and RCP, then follow
 * timed director calls. No writes to mission stars, locks or studio objectives. */
export function concertPractice(): MissionRun & { readonly fault: CamId | null; correct(id: CamId): boolean; cut(m: GameState['mixer']): void } {
  let fault: CamId | null = 'cam2', shade = true, elapsed = 0, index = 0, good = 0;
  let cutTo: GameState['mixer']['pgm'] | null = null;
  let iris = NEUTRAL.iris + 38;
  const goal = () => fault ? t('shplay.hall.focus') : shade ? t('shplay.hall.shade')
    : t('shplay.hall.cut', { n: calls[index % calls.length].slice(3) });
  const detail = () => fault ? t('shplay.hall.intercom') : shade
    ? t('shplay.hall.iris', { n: iris - NEUTRAL.iris })
    : t('shplay.hall.score', { good, total: index, seconds: Math.max(0, Math.ceil(8 - elapsed)) });
  return {
    id: 'hall',
    get fault() { return fault; },
    correct(id) { if (id !== fault) return false; fault = null; return true; },
    // Called after the real CUT swaps the buses, including on slow renderers
    // where selecting preview and taking it to air can happen in one frame.
    cut(m) {
      if (!shade && m.next.bg && m.pgm !== m.pvw) cutTo = m.pgm;
    },
    tick(v) {
      iris = v.s.ccu.cam2.controls.iris;
      if (fault) return [];
      if (shade) {
        if (Math.abs(iris - NEUTRAL.iris) > 3 || v.s.ccu.cam2.dead || v.s.ccu.cam2.cap) return [];
        shade = false;
        return [{ kind: 'say', who: 'director', text: goal() }];
      }
      const target = calls[index % calls.length], m = v.s.mixer;
      elapsed += v.dt;
      const hit = cutTo === target && m.pgm === target && m.pos === 0 && m.ftb === 0 && v.s.router.out.tx === 'pgm'
        && !v.s.ccu[target].dead && !v.s.ccu[target].cap;
      cutTo = null;
      if (!hit && elapsed < 8) return [];
      if (hit && elapsed <= 8) good++;
      index++; elapsed = 0;
      return [{ kind: 'say', who: 'director', text: goal() }];
    },
    objectives: () => [{ id: 'concert', text: goal(), detail: detail(), done: false,
      progress: shade ? 0 : elapsed / 8, where: shade ? 'rcp' : 'mixer' }],
    hint: () => fault ? t('shplay.hall.intercom') : shade ? t('shplay.hall.shade') : t('shplay.hall.hint'),
    review: () => ({ ok: !shade && good > 0, message: detail() }),
    clock: () => null, audience: () => null,
  };
}
