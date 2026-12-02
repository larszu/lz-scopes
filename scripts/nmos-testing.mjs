#!/usr/bin/env node
// AMWA nmos-testing against the NMOS node of LZ Scopes (#240): IS-04-01 (Node API) and IS-05-01
// (Connection API). Starts the node of server/st2110/ on its own (two picture inputs, one sound,
// one ancillary input, two generator senders), runs the suites in non-interactive mode and prints a
// summary per suite; the full results land as JSON in --out.
//
//   node scripts/nmos-testing.mjs [--dir <nmos-testing checkout>] [--docker] [--suites IS-04-01,IS-05-01]
//                                 [--port 8780] [--out <folder>] [--host <IPv4 of this computer>]
//
// Without --dir the tool is cloned to ~/.cache/lz-scopes/nmos-testing and its Python packages go
// into a venv there (python3 ≥ 3.10; Python 3.12 from Homebrew is preferred when present).
// --docker uses the image amwa/nmos-testing instead (needs a running Docker daemon; on macOS the
// container cannot see mDNS of the host, so IS-04-01 registration tests then fail).
// IS-04-01 needs DNS-SD: the tool announces a mock registry via mDNS and the node registers there.
//
// Exit code 0 = no test in state "Fail" (warnings and "Not Implemented" are listed, not fatal).

import { spawnSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { St2110Service } from '../server/st2110/service.mjs';
import { localInterfaces } from '../server/st2110/nmos.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : d; };
const docker = process.argv.includes('--docker');
const suites = arg('--suites', 'IS-04-01,IS-05-01').split(',');
const port = Number(arg('--port', '8780'));
const out = arg('--out', mkdtempSync(join(tmpdir(), 'lzs-nmos-testing-')));
const host = arg('--host', localInterfaces()[0]?.address ?? '127.0.0.1');
const VERSIONS = { 'IS-04-01': 'v1.3', 'IS-05-01': 'v1.1' };
mkdirSync(out, { recursive: true });

const run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { stdio: 'inherit', ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} → ${r.status ?? r.error?.message}`);
};

/** nmos-testing checkout with its Python packages; returns the python to run it with. */
function prepare() {
  const dir = arg('--dir', process.env.NMOS_TESTING_DIR ?? join(homedir(), '.cache', 'lz-scopes', 'nmos-testing'));
  if (!existsSync(join(dir, 'nmos-test.py'))) {
    mkdirSync(join(dir, '..'), { recursive: true });
    run('git', ['clone', '--depth', '1', 'https://github.com/AMWA-TV/nmos-testing.git', dir]);
  }
  const venv = existsSync(join(dir, '..', 'venv', 'bin', 'python')) ? join(dir, '..', 'venv') : join(dir, '.venv');
  const py = join(venv, 'bin', 'python');
  if (!existsSync(py)) {
    const base = ['/opt/homebrew/bin/python3.12', '/usr/local/bin/python3.12', 'python3.12', 'python3'].find((p) => spawnSync(p, ['--version']).status === 0);
    run(base, ['-m', 'venv', venv]);
    run(py, ['-m', 'pip', 'install', '-q', '-r', join(dir, 'requirements.txt')]);
  }
  return { dir, py };
}

/** The node under test: like `npm start -- --nmos-port`, without the rest of the bridge. */
async function startNode() {
  const svc = new St2110Service({ dir: mkdtempSync(join(tmpdir(), 'lzs-nmos-node-')) });
  await svc.generators.add({ kind: 'video', format: 'small', host: '127.0.0.1', port: 39004, running: false });
  await svc.generators.add({ kind: 'audio', channels: 2, host: '127.0.0.1', port: 39006, running: false });
  await svc.startNmos({ port, host: '0.0.0.0', mdns: true });
  return svc;
}

function summary(file) {
  const r = JSON.parse(readFileSync(file, 'utf8'));
  const by = {};
  for (const t of r.results) (by[t.state] ??= []).push(t);
  return { suite: r.suite, counts: Object.fromEntries(Object.entries(by).map(([k, v]) => [k, v.length])), fails: (by.Fail ?? []).map((t) => `${t.name}: ${t.detail}`), warnings: (by.Warning ?? []).map((t) => `${t.name}: ${t.detail}`) };
}

const svc = await startNode();
console.log(`NMOS node http://${host}:${port}/x-nmos/ (results → ${out})`);
let failed = false;
try {
  const tool = docker ? null : prepare();
  for (const suite of suites) {
    const file = join(out, `${suite}.json`);
    const args = ['suite', suite, '--host', host, '--port', String(port), '--version', VERSIONS[suite] ?? 'v1.3', '--output', docker ? `/results/${suite}.json` : file];
    const r = docker
      ? spawnSync('docker', ['run', '--rm', '-v', `${out}:/results`, 'amwa/nmos-testing', 'python3', 'nmos-test.py', ...args], { stdio: 'inherit' })
      : await new Promise((ok) => { const p = spawn(tool.py, ['nmos-test.py', ...args], { cwd: tool.dir, stdio: 'inherit' }); p.on('close', (status) => ok({ status })); });
    if (!existsSync(file)) { console.error(`${suite}: no result file (exit ${r.status})`); failed = true; continue; }
    const s = summary(file);
    console.log(`\n${s.suite}: ${Object.entries(s.counts).map(([k, n]) => `${k} ${n}`).join(' · ')}`);
    for (const f of s.fails) console.log(`  FAIL ${f}`);
    for (const w of s.warnings) console.log(`  WARN ${w}`);
    if (s.fails.length) failed = true;
  }
  writeFileSync(join(out, 'node.json'), JSON.stringify({ host, port, at: new Date().toISOString() }));
} finally {
  await svc.stop();
}
process.exit(failed ? 1 : 0);
