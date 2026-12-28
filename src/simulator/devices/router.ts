// Shading simulator: the rules of the router panel. As on the panel of a big router: choose an output (its
// input lights up), choose an input (it blinks), TAKE. Locked outputs do not switch. Pure: no three.js, no
// DOM (test/simRouter.test.ts).

import { INPUTS, OUTPUTS, type InputId, type OutputId, type RouterState } from '../contract';

export type RouterKey = `out:${OutputId}` | `in:${InputId}` | 'take' | 'lock' | 'clear';

/** The line to the transmitter starts locked: a slip there would take the show off the air. */
export const newRouter = (): RouterState => ({
  out: { scope: 'cam1', monitor: 'cam1', floor: 'pgm', led: 'studioBg', rec: 'pgm', tx: 'pgm' },
  locked: { tx: true }, ask: { out: 'scope', in: null }, names: {},
});

const has = <T extends string>(list: readonly T[], v: string): v is T => (list as readonly string[]).includes(v);

/** Presses a key. The same object when the key does nothing. */
export function press(r: RouterState, key: string): RouterState {
  const [kind, id = ''] = key.split(':');
  if (kind === 'out' && has(OUTPUTS, id)) return r.ask.out === id && r.ask.in === null ? r : { ...r, ask: { out: id, in: null } };
  if (kind === 'in' && has(INPUTS, id)) {
    // the input that is on already needs no take; choosing it takes back what was asked for
    const ask = r.out[r.ask.out] === id ? null : id;
    return ask === r.ask.in ? r : { ...r, ask: { ...r.ask, in: ask } };
  }
  if (kind === 'take') return ready(r) ? connect(r, r.ask.out, r.ask.in!) : r;
  if (kind === 'lock') return { ...r, locked: { ...r.locked, [r.ask.out]: !r.locked[r.ask.out] } };
  if (kind === 'clear') return r.ask.in === null ? r : { ...r, ask: { ...r.ask, in: null } };
  return r;
}
/** Something is chosen and TAKE would switch it. */
export const ready = (r: RouterState): boolean => r.ask.in !== null && !r.locked[r.ask.out];
/** Something is chosen, but the output is locked. */
export const refused = (r: RouterState): boolean => r.ask.in !== null && !!r.locked[r.ask.out];

/** Switches directly, as the preview key of a camera panel does. A locked output stays as it is. */
export function connect(r: RouterState, out: OutputId, input: InputId): RouterState {
  if (r.locked[out]) return r;
  const ask = r.ask.out === out ? { out, in: null } : r.ask;
  return r.out[out] === input && ask === r.ask ? r : { ...r, out: { ...r.out, [out]: input }, ask };
}

export type KeyLight = 'off' | 'on' | 'chosen' | 'blink' | 'locked';
/** How the keys are lit. */
export function light(r: RouterState, key: string): KeyLight {
  const [kind, id] = key.split(':');
  if (kind === 'out') return r.ask.out === id ? 'chosen' : r.locked[id as OutputId] ? 'locked' : 'off';
  if (kind === 'in') return r.ask.in === id ? 'blink' : r.out[r.ask.out] === id ? 'on' : 'off';
  if (kind === 'take') return ready(r) ? 'blink' : 'off';
  if (kind === 'lock') return r.locked[r.ask.out] ? 'locked' : 'off';
  return 'off';
}
