import type { DeskId, OscMessage } from './lightcmd.mjs';
export interface DeskConfig { desk: DeskId; host: string; port: number; prefix?: string; listenPort?: number; protect?: string }
export interface DeskLogEntry { t: number; kind: 'info' | 'in' | 'out' | 'error'; text: string }
/** `held`: groups with values in the programmer of a grandMA3 */
export interface DeskStatus extends Partial<DeskConfig> { connected: boolean; listening: boolean; listenError: string; held: { fixtures: string; attributes: string[] }[]; log: DeskLogEntry[] }
export function encodeOsc(m: { address: string; args?: (string | number)[] }): Buffer;
export function decodeOsc(buf: Buffer): OscMessage | null;
export function triggerCommand(m: OscMessage | null): { cmd: string; fixtures?: string; error?: string } | null;
export class LightDesk {
  constructor(o?: { onCommand?: (c: { cmd: string; fixtures?: string }) => unknown; file?: string });
  log: DeskLogEntry[];
  back: Map<string, OscMessage[]>;
  status(): DeskStatus;
  connect(c: DeskConfig): Promise<DeskStatus>;
  disconnect(): Promise<void>;
  resume(): Promise<void>;
  forget(): void;
  set(fixtures: string, values: Record<string, number>, keep?: Record<string, number>): Promise<string[]>;
  restore(group?: string): Promise<void>;
  say(text: string): Promise<string[]>;
  release(fixtures: string, attributes: string[]): Promise<string[]>;
}
export function lightdeskHttp(desk: LightDesk, access: (req: unknown) => { status: number; error: string } | null): (req: unknown, res: unknown, path: string) => void;
