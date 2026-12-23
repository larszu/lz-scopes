// Licence file of the bridge and the desktop app (server/lizenz.mjs holds the gate shared with the page).
// <configDir>/lizenz.lzlizenz: userData of the desktop app, --config-dir / LZS_CONFIG_DIR of `npm start`.

import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { PRODUKT, RELEASE_DATUM, SCHLUESSEL, bleibt, pruefe, pflicht, pro, zustand, setzePflicht, setzeLizenz } from './lizenz.mjs';

/** Name of the licence file in the config directory. */
export const DATEI = 'lizenz.lzlizenz';

/** LZ_LIZENZPFLICHT=1 / 0 switches the duty for this process (bridge, desktop app). */
export function pflichtAusUmgebung(env = process.env) {
  const v = env.LZ_LIZENZPFLICHT;
  if (v === '1' || v === 'true') setzePflicht(true);
  else if (v === '0' || v === 'false') setzePflicht(false);
}

let geladenAus = '';

/**
 * Bridge start: read <configDir>/lizenz.lzlizenz and report it to the gate. A file that does not
 * check out stays where it is (a newer version with a newer key may read it) – nothing is deleted.
 * @param {string | undefined} configDir
 * @param {Readonly<Record<string, string>>} [schluessel]
 */
export async function ladeDatei(configDir, schluessel = SCHLUESSEL) {
  pflichtAusUmgebung();
  if (!configDir) { geladenAus = ''; setzeLizenz(PRODUKT, undefined); return undefined; }
  const datei = join(configDir, DATEI);
  geladenAus = datei;
  if (!existsSync(datei)) { setzeLizenz(PRODUKT, undefined); return undefined; }
  let inhalt = '';
  try { inhalt = readFileSync(datei, 'utf8'); } catch { setzeLizenz(PRODUKT, undefined); return undefined; }
  const e = await pruefe(inhalt, schluessel);
  setzeLizenz(PRODUKT, e);
  return e;
}

/**
 * Install a licence: kept only when it belongs to LZ Scopes and is genuinely signed (also when its
 * update period ended before this version – it then unlocks an older version or after renewal).
 * A file whose update period ends before that of the installed one does not replace it; the result is
 * then the installed one with `behalten: true`. An invalid file is never stored; an earlier licence file is kept as lizenz-alt-<n>.lzlizenz.
 * @param {string} inhalt
 * @param {string | undefined} configDir
 * @param {Readonly<Record<string, string>>} [schluessel]
 */
export async function einspielen(inhalt, configDir, schluessel = SCHLUESSEL) {
  const t = String(inhalt ?? '').trim();
  const e = await pruefe(t, schluessel);
  if (e.gueltig || e.grund === 'updates-abgelaufen') {
    const datei = configDir ? join(configDir, DATEI) : '';
    const bisher = !datei ? zustand() : existsSync(datei) ? await pruefe(readFileSync(datei, 'utf8'), schluessel) : undefined;
    if (bleibt(bisher, e)) {
      setzeLizenz(PRODUKT, bisher);
      return { ...bisher, behalten: true };
    }
    if (configDir) {
      mkdirSync(configDir, { recursive: true });
      // an earlier licence is kept next to it (lizenz-alt-1.lzlizenz …), never overwritten
      if (existsSync(datei) && readFileSync(datei, 'utf8').trim() !== t) {
        let n = 1;
        while (existsSync(join(configDir, `lizenz-alt-${n}.lzlizenz`))) n++;
        renameSync(datei, join(configDir, `lizenz-alt-${n}.lzlizenz`));
      }
      writeFileSync(datei, t + '\n');
    }
    setzeLizenz(PRODUKT, e);
  }
  return e;
}

/** State for GET /api/lizenz and the page. */
export function status() {
  const e = zustand();
  return {
    produkt: PRODUKT, pflicht: pflicht(), pro: pro(), releaseDatum: RELEASE_DATUM,
    lizenz: e?.lizenz ? { id: e.lizenz.id, updatesBis: e.lizenz.updatesBis } : null,
    datei: geladenAus ? DATEI : null,
  };
}


/** Text of the stored licence file, or '' (GET /api/lizenz hands it to the local app only). */
export function lizenzText() {
  if (!geladenAus || !existsSync(geladenAus)) return '';
  try { return readFileSync(geladenAus, 'utf8').trim(); } catch { return ''; }
}
