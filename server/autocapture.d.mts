import type { EventEntry, EventLog } from './eventlog.mjs';
export const TRIGGERS: Record<string, (e: EventEntry) => boolean>;
export const TRIGGER_NAMES: string[];
export function matchTriggers(entry: EventEntry): string[];
export interface AutoCaptureSettings { enabled: boolean; triggers: string[]; preS: number; postS: number; minGapS: number }
export class AutoCapture {
  constructor(o: {
    log: EventLog;
    rings: () => { id: string; save: (window: { fromMs: number; toMs: number }) => Buffer | null }[];
    write: (name: string, data: Buffer) => unknown;
    settings: () => AutoCaptureSettings;
    now?: () => number;
    setTimer?: (fn: () => void, ms: number) => unknown;
  });
  pending: { at: number; trigger: string } | null;
  lastSaveAt: number;
  saved: number;
  stop(): void;
  onEvent(entry: EventEntry): void;
  finish(): string[];
}
