#!/usr/bin/env node
// Loopback throughput of the ST 2110 receive paths: own generator → receiver, complete frames in a
// few seconds, once over the Node sockets and once over lz-st2110rx (where it is built).
//
//   node scripts/st2110rx/bench.mjs [format=1080p25] [seconds=5]
//
// The generator runs in its own Node process (one event loop for both would measure the sender).
// Both share this computer, so the numbers say which receive path keeps up here, not what a
// dedicated receiver with a real network card reaches.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Sender, videoFlow } from '../../server/st2110/generator.mjs';
import { Receiver } from '../../server/st2110/receiver.mjs';
import { rxHelperPath } from '../../server/st2110/rxhelper.mjs';

const format = process.argv[2] ?? '1080p25';
const seconds = Number(process.argv[3] ?? 5);

if (process.argv[2] === '--send') {
  const tx = new Sender(videoFlow({ format: process.argv[3] }), { legs: [{ host: '127.0.0.1', port: Number(process.argv[4]) }] });
  await tx.start();
  process.on('SIGTERM', () => { process.stdout.write(JSON.stringify(tx.status())); tx.stop(); process.exit(0); });
} else {
  const run = async (path) => {
    const port = 21000 + Math.floor(Math.random() * 20000);
    let frames = 0;
    const sdp = new Sender(videoFlow({ format }), { legs: [{ host: '127.0.0.1', port }], socket: { close() {} } }).sdp('127.0.0.1');
    const rx = new Receiver(sdp, { onFrame: () => { frames++; }, rxHelper: path });
    await rx.start();
    const tx = spawn(process.execPath, [fileURLToPath(import.meta.url), '--send', format, String(port)], { stdio: ['ignore', 'pipe', 'inherit'] });
    let out = '';
    tx.stdout.on('data', (d) => { out += d; });
    await new Promise((r) => setTimeout(r, seconds * 1000));
    const st = rx.status();
    tx.kill('SIGTERM');
    await new Promise((r) => tx.on('close', r));
    rx.stop();
    let sent = null; try { sent = JSON.parse(out); } catch { /* */ }
    return { path: st.rx.path, timestamps: st.timing.timestamps, frames, fps: Math.round((frames / seconds) * 10) / 10, broken: st.broken, packets: st.packets, sent: sent?.sent ?? null, late: sent?.late ?? null, kernelDrops: st.rx.kernelDrops ?? null };
  };
  console.log(JSON.stringify({ format, seconds, node: await run(null) }));
  const bin = rxHelperPath();
  if (bin) console.log(JSON.stringify({ format, seconds, helper: await run(bin) }));
  else console.log('lz-st2110rx not built here (Linux: node scripts/build-helpers.mjs st2110rx)');
  process.exit(0);
}
