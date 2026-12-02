import type { IncomingMessage, ServerResponse } from 'node:http';
import type { CompanionConnection, ConnectionSnapshot } from './companionHost.mjs';

export class CompanionRegistry {
  constructor(o?: { configDir?: string; modulesDir?: string });
  modulesDir: string;
  items: Map<string, { conn: CompanionConnection; path: string; mapping: unknown }>;
  where(spec: { path?: string; npm?: string }): string;
  restore(): Promise<void>;
  load(spec: { path?: string; npm?: string; id?: string; label?: string; config?: Record<string, unknown> | null; mapping?: unknown }, persist?: boolean): Promise<{ conn: CompanionConnection; path: string; mapping: unknown }>;
  unload(id: string): Promise<void>;
  snapshot(it: { conn: CompanionConnection; mapping: unknown }): ConnectionSnapshot & { mapping: unknown };
  stopAll(): Promise<void>;
}
export function companionHttp(registry: CompanionRegistry, access: (req: IncomingMessage) => null | { status: number; error: string }): (req: IncomingMessage, res: ServerResponse, path: string) => void;
