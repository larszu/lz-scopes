export type DeskId = 'ma3' | 'eos';
/** `true` and `false` are the OSC types T and F, `null` N and I */
export interface OscMessage { address: string; args: (string | number | boolean | null)[] }
export const DESKS: DeskId[];
/** from, to and, with a dot at the end, true: the subfixtures too */
export type FixtureRange = [number, number, true?];
export function parseFixtures(text: unknown, desk?: DeskId): FixtureRange[] | null;
export function fixturesText(ranges: FixtureRange[]): string;
export function overlaps(a: FixtureRange[], b: FixtureRange[]): boolean;
export function setMessages(desk: DeskId, fixtures: string, values: Record<string, number>, prefix?: string): OscMessage[];
export function releaseMessages(desk: DeskId, fixtures: string, attributes: string[], prefix?: string): OscMessage[];
export function echoMessages(desk: DeskId, text: string, prefix?: string): OscMessage[];
export function fault(code: string, message: string, status?: number): Error & { code: string; status?: number };
export function messageText(m: OscMessage): string;
