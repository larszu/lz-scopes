// Release lock (Free/Pro, lz-lizenz): a shipped build needs at least one production public key
// (only the public half is in server/lizenz.mjs) and must not contain the publicly known test key,
// and RELEASE_DATUM must be a real date. Runs before every dist:* and in the release workflow.
import { pathToFileURL } from 'node:url';
import { RELEASE_DATUM, SCHLUESSEL } from '../server/lizenz.mjs';

// Publicly known test key of lz-lizenz/testvektoren. It must never be in a shipped build:
// scripts/lizenz-schluessel.mjs fails every release build that contains it (or no key at all).
export const TESTSCHLUESSEL = Object.freeze({ 'test-1': 'aBPtOveDiiI5u7i9dyZpcYDzCbBld9yeAWl-JVpIHR0' });

export function pruefeSchluessel(schluessel = SCHLUESSEL, releaseDatum = RELEASE_DATUM) {
  const fehler = [];
  const eintraege = Object.entries(schluessel);
  if (!eintraege.length) fehler.push('No production public key (SCHLUESSEL is empty).');
  const test = new Set(Object.values(TESTSCHLUESSEL));
  for (const [id, wert] of eintraege) {
    if (/^test/i.test(id) || test.has(wert)) fehler.push(`Test key "${id}" must not be in a release.`);
    let laenge = -1;
    try { laenge = Buffer.from(wert, 'base64url').length; } catch { /* reported below */ }
    if (!/^[A-Za-z0-9_-]{43}$/.test(wert) || laenge !== 32) fehler.push(`Key "${id}" is no Ed25519 public key (32 bytes, base64url).`);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(releaseDatum) || Number.isNaN(Date.parse(releaseDatum)) || new Date(releaseDatum).toISOString().slice(0, 10) !== releaseDatum) fehler.push(`RELEASE_DATUM "${releaseDatum}" is no date (YYYY-MM-DD).`);
  return fehler;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const fehler = pruefeSchluessel();
  if (fehler.length) {
    console.error('\nRELEASE BLOCKED – licence keys:\n' + fehler.map((f) => `  • ${f}`).join('\n') + '\n');
    process.exit(1);
  }
  console.log(`Licence keys ok: ${Object.keys(SCHLUESSEL).join(', ')} · release date ${RELEASE_DATUM}`);
}
