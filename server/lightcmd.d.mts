export type DeskId = 'ma3' | 'eos';
export interface OscMessage { address: string; args: (string | number)[] }
export const DESKS: DeskId[];
export function parseFixtures(text: unknown): [number, number][] | null;
export function fixturesText(ranges: [number, number][]): string;
export function overlaps(a: [number, number][], b: [number, number][]): boolean;
export function setMessages(desk: DeskId, fixtures: string, values: Record<string, number>, prefix?: string): OscMessage[];
export function releaseMessages(desk: DeskId, fixtures: string, attributes: string[], prefix?: string): OscMessage[];
export function messageText(m: OscMessage): string;
