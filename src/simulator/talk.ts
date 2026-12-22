// Shading simulator: what the director says over the talkback. The exercises stay what they are —
// this is the voice around them, so the page feels like a shift in a control room and not like a
// worksheet. Short lines, never more than one at a time, and always about what just happened.
//
// PURE: picks the key of the line and its values, no DOM.

import type { Key } from '../i18n';

export type TalkEvent =
  | { kind: 'job'; task: string }
  | { kind: 'again'; crit: string }
  | { kind: 'done' }
  | { kind: 'shown' }
  | { kind: 'asked' }
  | { kind: 'air' }
  | { kind: 'off'; good: boolean }
  | { kind: 'free' };

export interface Line { key: Key; values?: Record<string, string | number> }

/** How many wordings there are per event; they take turns so nobody hears the same line twice. */
const MANY: Record<TalkEvent['kind'], number> = { job: 3, again: 2, done: 3, shown: 1, asked: 2, air: 2, off: 2, free: 1 };

/**
 * The line for what happened. `turn` counts up over a session, so the wording changes;
 * with the same `turn` the same line comes out again.
 */
export function say(e: TalkEvent, turn = 0): Line {
  const n = (turn % MANY[e.kind]) + 1;
  switch (e.kind) {
    case 'job': return { key: `shsim.talk.job${n}` as Key, values: { task: e.task } };
    case 'again': return { key: `shsim.talk.again${n}` as Key, values: { crit: e.crit } };
    case 'done': return { key: `shsim.talk.done${n}` as Key };
    case 'shown': return { key: 'shsim.talk.shown1' as Key };
    case 'asked': return { key: `shsim.talk.asked${n}` as Key };
    case 'air': return { key: `shsim.talk.air${n}` as Key };
    case 'off': return { key: `shsim.talk.off${e.good ? 'good' : 'bad'}` as Key };
    case 'free': return { key: 'shsim.talk.free1' as Key };
  }
}

/** Every key this module can ask for, so a test can check that both languages have them. */
export function allKeys(): string[] {
  const out: string[] = ['shsim.talk.offgood', 'shsim.talk.offbad'];
  for (const [kind, many] of Object.entries(MANY)) {
    if (kind === 'off') continue;
    for (let i = 1; i <= many; i++) out.push(`shsim.talk.${kind}${i}`);
  }
  return out;
}
