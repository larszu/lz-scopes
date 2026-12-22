export type DeskId = 'ma3' | 'eos';
/** `true` and `false` are the OSC types T and F, `null` N and I */
export interface OscMessage { address: string; args: (string | number | boolean | null)[] }
export const DESKS: DeskId[];
export function parseFixtures(text: unknown): [number, number][] | null;
export function fixturesText(ranges: [number, number][]): string;
export function overlaps(a: [number, number][], b: [number, number][]): boolean;
export function setMessages(desk: DeskId, fixtures: string, values: Record<string, number>, prefix?: string): OscMessage[];
export function releaseMessages(desk: DeskId, fixtures: string, attributes: string[], prefix?: string): OscMessage[];
export function echoMessages(desk: DeskId, text: string, prefix?: string): OscMessage[];
export function fault(code: string, message: string, status?: number): Error & { code: string; status?: number };
export function messageText(m: OscMessage): string;
