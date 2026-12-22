// Sets RELEASE_DATUM in server/lizenz.mjs to the release date (YYYY-MM-DD). Licences with
// "updates until" on or after this day unlock the version; older ones run it as Free.
// Source in this order: argument, date of the release tag (env TAG or GITHUB_REF_NAME), commit date of HEAD, today (UTC).
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const git = (...a) => { try { return execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };
const tag = process.env.TAG || process.env.GITHUB_REF_NAME || '';
const ausTag = /^v\d+\.\d+\.\d+/.test(tag) ? git('for-each-ref', `refs/tags/${tag}`, '--format=%(creatordate:short)') : '';
const datum = process.argv[2] || ausTag || git('log', '-1', '--format=%cs', 'HEAD') || new Date().toISOString().slice(0, 10);
if (!/^\d{4}-\d{2}-\d{2}$/.test(datum)) throw new Error(`Invalid date: ${datum}`);

const datei = new URL('../server/lizenz.mjs', import.meta.url);
const alt = readFileSync(datei, 'utf8');
const muster = /export const RELEASE_DATUM = '\d{4}-\d{2}-\d{2}';/;
if (!muster.test(alt)) throw new Error('RELEASE_DATUM not found in server/lizenz.mjs');
writeFileSync(datei, alt.replace(muster, `export const RELEASE_DATUM = '${datum}';`));
console.log(`RELEASE_DATUM = ${datum}${ausTag ? ` (tag ${tag})` : ''}`);
