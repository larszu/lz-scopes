import type { AutoCaptureSettings } from './autocapture.mjs';
export interface OpsSettings {
  ptpMonitor: boolean;
  rtpWatch: string;
  snmp: { enabled: boolean; target: string; community: string; oid: string; kinds: string[] };
  autoCapture: AutoCaptureSettings;
}
export const DEFAULTS: OpsSettings;
export function parseRtpWatch(text: string): { group: string; port: number; rateNum: number; rateDen: number } | null;
export function normalize(raw: unknown, base?: OpsSettings): { settings: OpsSettings; errors: string[] };
export class OpsConfig {
  constructor(o?: { file?: string; start?: Record<string, unknown> });
  value: OpsSettings;
  get(): OpsSettings;
  update(patch: unknown): { settings: OpsSettings; errors: string[] };
  on(fn: (s: OpsSettings) => void): () => boolean;
}
