import { EventEmitter } from 'node:events';

export function ejsonStringify(v: unknown): string;
export function ejsonParse(text: string | undefined | null): unknown;
export const SUPPORTED_API: 'nodejs-ipc';
export const SUPPORTED_MAJOR: number;

export interface ModuleInfo {
  manifestPath: string; entry: string; id: string; name: string; version: string; apiVersion: string; manufacturer: string; products: string[];
}
export function readModule(dir: string): Promise<ModuleInfo>;

export interface ConnectionSnapshot {
  id: string; label: string; state: 'starting' | 'running' | 'stopped' | 'failed'; error: string;
  status: { status: string; message: string | null };
  module: { id: string; name: string; version: string; apiVersion: string; manufacturer: string; products: string[]; path: string };
  config: Record<string, unknown>;
  configFields: Record<string, unknown>[];
  actions: { id: string; name: string; description?: string; options: Record<string, unknown>[] }[];
  feedbacks: { id: string; name: string; type: string; options: Record<string, unknown>[] }[];
  variables: { id: string; name: string; value: unknown }[];
  feedbackValues: Record<string, unknown>;
  log: { t: number; level: string; message: string }[];
}

export class CompanionConnection extends EventEmitter {
  constructor(o: { module: ModuleInfo; id?: string; label?: string; config?: Record<string, unknown> | null; secrets?: Record<string, unknown> | null; nodePath?: string; timeout?: number });
  id: string;
  label: string;
  state: ConnectionSnapshot['state'];
  status: ConnectionSnapshot['status'];
  error: string;
  config: Record<string, unknown> | null;
  values: Map<string, unknown>;
  feedbackValues: Map<string, unknown>;
  actions: Map<string, { id: string; name: string; options: unknown[] }>;
  feedbacks: Map<string, { id: string; name: string; type: string }>;
  variables: Map<string, { id: string; name: string }>;
  configFields: Record<string, unknown>[];
  log: { t: number; level: string; message: string }[];
  start(): Promise<void>;
  setConfig(config: Record<string, unknown>, label?: string): Promise<void>;
  runAction(actionId: string, options?: Record<string, unknown>): Promise<boolean>;
  subscribeFeedback(feedbackId: string, options?: Record<string, unknown>): string;
  unsubscribeFeedback(id: string): void;
  stop(quiet?: boolean): Promise<void>;
  snapshot(): ConnectionSnapshot;
}
