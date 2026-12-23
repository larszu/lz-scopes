// Build-only tooling. Never changes the shared product catalogue or publishes anything.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { OFFICIAL_PAID_BUILD } from '../server/officialPaidBuild.mjs';

const marker = new URL('../server/officialPaidBuild.mjs', import.meta.url);
const source = new URL('../server/lizenz.mjs', import.meta.url);
const manifest = new URL('../dist/licence-build.json', import.meta.url);
export function paidExpected(env = process.env) {
  const mode = env.LZS_DESKTOP_LICENCE_MODE ?? 'legacy';
  if (mode !== 'legacy' && mode !== 'paid-candidate') throw Error('Unknown LZS_DESKTOP_LICENCE_MODE');
  return mode === 'paid-candidate';
}
export function assertLicenceMode(env = process.env, markerValue = OFFICIAL_PAID_BUILD) {
  const expected = paidExpected(env);
  if (markerValue !== expected) throw Error('Licence build mode mismatch; use the explicit staging command in an isolated checkout.');
  return expected;
}
export function assertPackagedLicenceMode(env = process.env) {
  const paid = assertLicenceMode(env);
  const built = JSON.parse(readFileSync(manifest, 'utf8'));
  if (built.officialPaidBuild !== paid) throw Error('Renderer and packaged bridge licence modes differ; rebuild the renderer.');
}
export function stampMode(paid, datum) {
  if (paid && (!/^\d{4}-\d{2}-\d{2}$/.test(datum ?? '') || !Number.isFinite(Date.parse(datum)) || new Date(datum).toISOString().slice(0, 10) !== datum))
    throw Error('Paid candidate requires an explicit valid release date (YYYY-MM-DD).');
  const old = readFileSync(marker, 'utf8'), flag = /export const OFFICIAL_PAID_BUILD = (?:true|false);/;
  const original = readFileSync(source, 'utf8'), date = /export const RELEASE_DATUM = '\d{4}-\d{2}-\d{2}';/;
  if (!flag.test(old) || !date.test(original)) throw Error('Licence build markers missing');
  if (paid) writeFileSync(source, original.replace(date, `export const RELEASE_DATUM = '${datum}';`));
  writeFileSync(marker, old.replace(flag, `export const OFFICIAL_PAID_BUILD = ${paid};`));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, date] = process.argv.slice(2);
  if (command !== '--paid-candidate' || process.env.LZS_DESKTOP_LICENCE_MODE !== 'paid-candidate' || process.argv.length !== 4)
    throw Error('Stage only: LZS_DESKTOP_LICENCE_MODE=paid-candidate node scripts/licence-build-mode.mjs --paid-candidate YYYY-MM-DD');
  if (process.env.GITHUB_ACTIONS === 'true') throw Error('Current public release workflows must not stage paid commercial builds.');
  stampMode(true, date);
  console.log('Commercial desktop candidate staged locally; no publication.');
}
