#!/usr/bin/env node
// How well does the software sender keep the ST 2110-21 schedule? (#237)
// Sends a generator flow over 127.0.0.1 and measures it with the receiver in a separate process
// (server/st2110/receiver.mjs, so the sender's busy loop does not delay the receive time stamps),
// once with the timer pacing ('timer', the default) and once with the busy-loop pacing ('spin').
//
//   node scripts/st2110-pacing.mjs [--format small|720p50|1080p25] [--seconds 6] [--pacing spin,timer]
//
// Prints CINST (max against CMAX), VRX, IAT and burstiness per run. Software time stamps on both
// sides: the values describe what Node manages on this computer, not what a NIC would see.

import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Sender, videoFlow } from '../server/st2110/generator.mjs';
import { recordReader } from '../server/st2110/receiver.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : d; };
const format = arg('--format', 'small');
const seconds = Number(arg('--seconds', '6'));
const pacings = arg('--pacing', 'spin,timer').split(',');
const receiver = fileURLToPath(new URL('../server/st2110/receiver.mjs', import.meta.url));

async function run(pacing) {
  const port = 30000 + Math.floor(Math.random() * 20000);
  const tx = new Sender(videoFlow({ format }), { legs: [{ host: '127.0.0.1', port }], pacing });
  const dir = mkdtempSync(join(tmpdir(), 'lzs-pacing-'));
  const file = join(dir, 'in.sdp');
  writeFileSync(file, tx.sdp('127.0.0.1'));
  const rx = spawn(process.execPath, [receiver, '--sdp-file', file], { stdio: ['ignore', 'pipe', 'inherit'] });
  let last = null;
  rx.stdout.on('data', recordReader((tag, body) => {
    if (tag !== 'STAT') return;
    const m = JSON.parse(body.toString());
    if (m.code === 'st2110.stats') last = m.params;
  }));
  await new Promise((r) => setTimeout(r, 500));
  await tx.start();
  await new Promise((r) => setTimeout(r, seconds * 1000));
  const sent = tx.status();
  tx.stop(); rx.kill('SIGTERM');
  rmSync(dir, { recursive: true, force: true });
  const t = last?.timing;
  return {
    pacing, format, npackets: t?.npackets, cmax: t?.model?.cmax, cinstMax: t?.cinst?.max, cinstPerSecond: t?.cinst?.perSecond,
    vrxMax: t?.vrx?.max, vrxFull: t?.model?.vrxFull, late: t?.latePackets, iatUs: t?.iatUs, burstiness: t?.burstiness,
    lost: t?.lost, frames: last?.frames, broken: last?.broken, senderLagUs: sent.lagUs, senderLate: sent.late,
  };
}

for (const p of pacings) console.log(JSON.stringify(await run(p)));
