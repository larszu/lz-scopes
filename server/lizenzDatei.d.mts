import type { Pruefergebnis } from './vendor/lz-lizenz/index.js';

export declare const DATEI: string;
export declare function pflichtAusUmgebung(env?: Record<string, string | undefined>): void;
export declare function ladeDatei(configDir: string | undefined, schluessel?: Readonly<Record<string, string>>): Promise<Pruefergebnis | undefined>;
export declare function einspielen(inhalt: string, configDir: string | undefined, schluessel?: Readonly<Record<string, string>>): Promise<Pruefergebnis & { behalten?: true }>;
export declare function status(): { produkt: string; pflicht: boolean; pro: boolean; releaseDatum: string; lizenz: { id: string; updatesBis: string } | null; datei: string | null };
export declare function lizenzText(): string;
