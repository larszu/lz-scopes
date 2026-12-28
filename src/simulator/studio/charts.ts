import { CREW_AT, type StudioState } from '../contract';
import { CHART_LIN, GREY_CARD } from '../scene';

export const patterns = ['colour', 'grey', 'steps'] as const;
type Pattern = typeof patterns[number];
export const rackX = (kind: Pattern) => CREW_AT.chartHome.p[0] + ({ colour: 0, grey: -74, steps: 74 })[kind];
export const mounted = (s: StudioState) => s.chart === 'mark' ? s.pattern ?? 'colour' : s.chart === 'carried' ? s.mounted : undefined;
export const held = (s: StudioState) => s.chart === 'carried' ? s.pattern ?? 'colour' : undefined;

export function take(s: StudioState, kind: Pattern) {
  if (held(s)) return;
  const old = mounted(s);
  s.mounted = old === kind ? undefined : old;
  s.pattern = kind;
  s.chart = 'carried';
}

export function put(s: StudioState, place: 'mark' | 'home') {
  const next = held(s), old = mounted(s);
  if (!next) return;
  s.mounted = undefined;
  if (place === 'home') {
    s.chart = old ? 'mark' : 'home';
    s.pattern = old;
  } else if (old) {
    s.mounted = next;
    s.pattern = old;
  } else s.chart = 'mark';
}

export function reflectance(kind: Pattern, i: number) {
  if (kind === 'colour') return CHART_LIN[i];
  const value = kind === 'grey' ? GREY_CARD : CHART_LIN[18 + i % 6][1];
  return [value, value, value];
}
