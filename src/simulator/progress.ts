// Shading simulator: progress in localStorage (one key, separate from the state of the app).

import { LEVELS, type LevelId } from './levels';

export interface LevelProgress { /** best result, 0 … 3 */ stars: number; /** best score, 0 … 100 */ score: number }
export type Progress = Partial<Record<LevelId, LevelProgress>>;

export const PROGRESS_KEY = 'lz-scopes.simulator';

/** Read saved text; anything unknown or damaged is dropped. */
export function parseProgress(text: string | null): Progress {
  const out: Progress = {};
  try {
    const levels = JSON.parse(text ?? 'null')?.levels;
    for (const { id } of LEVELS) {
      const v = levels?.[id];
      if (typeof v?.stars === 'number' && typeof v?.score === 'number') out[id as LevelId] = { stars: Math.max(0, Math.min(3, Math.round(v.stars))), score: Math.max(0, Math.min(100, Math.round(v.score))) };
    }
  } catch { /* damaged: start again */ }
  return out;
}

/** Keep the better of the old and the new result. */
export function record(p: Progress, id: LevelId, r: LevelProgress): Progress {
  const o = p[id];
  return { ...p, [id]: { stars: Math.max(o?.stars ?? 0, r.stars), score: Math.max(o?.score ?? 0, r.score) } };
}

export function loadProgress(): Progress {
  try { return parseProgress(localStorage.getItem(PROGRESS_KEY)); } catch { return {}; }
}
export function saveProgress(p: Progress) {
  try { localStorage.setItem(PROGRESS_KEY, JSON.stringify({ v: 1, levels: p })); } catch { /* storage unavailable: progress lasts for this visit */ }
}
