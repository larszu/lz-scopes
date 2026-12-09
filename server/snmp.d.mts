export const TRAP_BASE_OID: string;
export function berLength(n: number): Buffer;
export function tlv(tag: number, body: Buffer): Buffer;
export function berInteger(value: number | bigint, tag?: number): Buffer;
export function berUnsigned(value: number, tag: number): Buffer;
export function berOctets(text: string | Buffer): Buffer;
export function berOid(oid: string): Buffer;
export function berSequence(...parts: Buffer[]): Buffer;
export function validOid(oid: string): boolean;
export function buildTrap(o: { community?: string; requestId?: number; uptimeCs?: number; trapOid: string; vars?: [string, 'i' | 's' | 'o', string | number][] }): Buffer;
export function eventTrap(entry: { id: number; kind: string; source: string; item: string; from: string | null; to: string }, o: { community?: string; base?: string; uptimeCs?: number; requestId?: number }): Buffer;
export function parseTarget(text: string): { host: string; port: number } | null;
export class TrapSender {
  constructor(o?: { target?: string; community?: string; base?: string; kinds?: string[]; started?: number; send?: (buf: Buffer, host: string, port: number) => void });
  target: { host: string; port: number } | null;
  sent: number;
  error: string;
  onEvent(entry: { id: number; kind: string; source: string; item: string; from: string | null; to: string }): boolean;
  stop(): void;
}
