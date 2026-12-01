#!/usr/bin/env node
// How many RTP packets per second the JavaScript side of the receiver (RTP parse, 2110-20
// assembly to v210, packet timing) handles on one thread – no network, packets from the generator.
// This is the ceiling for both receive paths, since lz-st2110rx hands every packet to this code.
//
//   node scripts/st2110rx/consume-bench.mjs [format=1080p25] [frames=50]
import { videoFlow } from '../../server/st2110/generator.mjs';
import { rtpHeader } from '../../server/st2110/video.mjs';
import { writeSdp } from '../../server/st2110/sdp.mjs';
import { Receiver } from '../../server/st2110/receiver.mjs';

const format = process.argv[2] ?? '1080p25', n = Number(process.argv[3] ?? 50);
const flow = videoFlow({ format });
const sdp = writeSdp({ origin: '127.0.0.1', legs: [{ group: '127.0.0.1', port: 5004, source: null }], flow });
let frames = 0;
const rx = new Receiver(sdp, { onFrame: () => { frames++; }, rxHelper: null });
const pkts = [];
let seq = 0;
for (let f = 0; f < n; f++) {
  for (const p of flow.period(f + 1000, rx.clock.epochSec)) {
    pkts.push([Buffer.concat([rtpHeader({ marker: p.marker, pt: 96, seq: seq & 0xffff, ts: p.ts, ssrc: 1 }), p.payload]), p.at]);
    seq++;
  }
}
const t0 = performance.now();
for (const [b, at] of pkts) rx.merger.push(0, b, at);
const ms = performance.now() - t0;
const pps = Math.round(pkts.length / (ms / 1000));
const needed = Math.round((flow.npackets * flow.rate.num) / flow.rate.den);
console.log(JSON.stringify({ format, packets: pkts.length, frames, ms: Math.round(ms), pps, needed, keepsUp: pps >= needed }));
