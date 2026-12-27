/**
 * Fetches the DeckLink SDK include files (headers, IDL, DeckLinkAPIDispatch.cpp) that the
 * DeckLink helper is compiled against, from the copy in the OBS Studio repository at a fixed
 * commit, each file checked against its git blob hash in scripts/decklink-sdk.json.
 *
 *   node scripts/decklink-sdk-fetch.mjs            → vendor/decklink-sdk/{Mac,Win,Linux}/include
 *   node scripts/decklink-sdk-fetch.mjs --host     only the files for this runner
 *   node scripts/decklink-sdk-fetch.mjs --pin <commit>   rewrite the pin list (GitHub API)
 *
 * Licence: the include files carry Blackmagic Design's own permissive licence in their
 * header (licenses/decklink-sdk-headers.txt); the DeckLink SDK EULA §0.1 exempts
 * /Mac/Include, /Win/Include and /Linux/Include from its restrictive clauses. The runtime
 * (Desktop Video) is installed by the user and never shipped. docs/research/geraete-eingaenge.md
 * Then: DECKLINK_SDK_DIR=vendor/decklink-sdk node scripts/build-helpers.mjs decklink
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PINS = join(ROOT, 'scripts', 'decklink-sdk.json');
const OUT = join(ROOT, 'vendor', 'decklink-sdk');
const REPO = 'obsproject/obs-studio';
const DIRS = { Mac: 'plugins/decklink/mac/decklink-sdk', Win: 'plugins/decklink/win/decklink-sdk', Linux: 'plugins/decklink/linux/decklink-sdk' };

/** git blob hash (what GitHub lists as `sha` for a file). */
export const blobSha = (buf) => createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');

function pin(commit) {
  const files = [];
  for (const [os, dir] of Object.entries(DIRS)) {
    const list = JSON.parse(execFileSync('gh', ['api', `repos/${REPO}/contents/${dir}?ref=${commit}`], { encoding: 'utf8' }));
    for (const f of list) if (f.type === 'file' && !f.name.startsWith('.')) files.push({ os, name: f.name, sha: f.sha });
  }
  const pins = { _doc: 'DeckLink SDK include files (OBS Studio copy), git blob hashes. scripts/decklink-sdk-fetch.mjs', repo: REPO, commit, dirs: DIRS, files };
  writeFileSync(PINS, `${JSON.stringify(pins, null, 2)}\n`);
  console.log(`${files.length} Dateien gepinnt (${commit})`);
}

// raw.githubusercontent.com can temporarily return 503. Keep the URL pinned and
// check the complete bytes before writing anything, including after a retry.
export async function fetchHeader(url, sha, request = fetch, wait = sleep, blobUrl) {
  for (let attempt = 0; ; attempt++) {
    let buf;
    try {
      // If the raw CDN stays unavailable, ask GitHub for the exact pinned
      // blob as raw bytes. Do not retry a checksum mismatch or a missing file.
      const source = attempt >= 2 && blobUrl ? blobUrl : url;
      const r = await request(source, {
        signal: AbortSignal.timeout(30_000),
        headers: { Accept: 'application/vnd.github.raw+json' },
      });
      if (!r.ok) {
        await r.body?.cancel();
        throw Object.assign(new Error(`${source}: HTTP ${r.status}`), { status: r.status });
      }
      buf = Buffer.from(await r.arrayBuffer());
    } catch (error) {
      const transient = error.status === 408 || error.status === 429 || error.status >= 500
        || error.name === 'TimeoutError' || (error instanceof TypeError && error.cause);
      if (!transient || attempt >= 3) throw error;
      console.warn(`DeckLink SDK: ${error.message}, retry ${attempt + 1}/3`);
      await wait(1000 * 2 ** attempt);
      continue;
    }
    const actual = blobSha(buf);
    if (actual !== sha) throw new Error(`${url}: Prüfsumme ${actual}, erwartet ${sha}`);
    return buf;
  }
}

export function forHost(files, platform) {
  const os = { darwin: 'Mac', win32: 'Win', linux: 'Linux' }[platform];
  const selected = files.filter(f => f.os === os);
  if (!os || !selected.length) throw new Error(`No DeckLink headers for ${platform}`);
  return selected;
}

async function fetchAll() {
  const pins = JSON.parse(readFileSync(PINS, 'utf8'));
  const files = process.argv.includes('--host') ? forHost(pins.files, process.platform) : pins.files;
  let n = 0;
  for (const f of files) {
    const dest = join(OUT, f.os, 'include', f.name);
    if (existsSync(dest) && blobSha(readFileSync(dest)) === f.sha) continue;
    const url = `https://raw.githubusercontent.com/${pins.repo}/${pins.commit}/${pins.dirs[f.os]}/${f.name}`;
    const blob = `https://api.github.com/repos/${pins.repo}/git/blobs/${f.sha}`;
    const buf = await fetchHeader(url, f.sha, fetch, sleep, blob);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, buf);
    n++;
  }
  console.log(`DeckLink-SDK-Header → ${OUT} (${files.length} Dateien, ${n} geladen)`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--pin');
  try {
    if (i > 0) pin(process.argv[i + 1]);
    else await fetchAll();
  } catch (e) { console.error(`decklink-sdk-fetch: ${e.message}`); process.exit(1); }
}
