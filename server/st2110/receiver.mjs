#!/usr/bin/env node
// Software receiver for ST 2110-20 and ST 2022-6 (picture) with packet timing (timing.mjs).
// Library (Receiver) and capture helper for the bridge: started as
//   node server/st2110/receiver.mjs --sdp-file <file> [--iface <IPv4>] [--ingest stdin]
// it speaks the helper protocol of docs/frame-protocol.md (INFO, FRAM, STAT) on stdout, watches
// the SDP file (NMOS IS-05 activations rewrite it) and re-joins with the new format.
//
// Stage 1 of #228: plain UDP sockets of Node, software receive time stamps (time of the
// JavaScript callback, not of the network card). Enough for test streams and small pictures;
// 1080p50 (≈ 216 000 packets/s) is beyond one Node thread. Kernel bypass (AF_XDP, DPDK or the
// Media Transport Library) is a separate, Linux-only helper (docs/research/st2110-netz.md).
//
// External receive time stamps (#229, #231): `Receiver.ingest(leg, datagram, tSec, 'hardware')`
// and, for a helper process, `--ingest stdin` with `PKT ` records (layout in docs/frame-protocol.md,
// "ST 2110 packets with receive time stamps"). Then no socket is opened and every timing value
// carries the source of the time stamps (`timestamps: 'hardware' | 'software'`).
// Stage 2 (Linux): the receive helper lz-st2110rx (rxhelper.mjs) replaces the sockets when it is
// built – recvmmsg with kernel or hardware time stamps, optionally AF_XDP; its packets go through
// ingest(). ST 2110-22 (JPEG XS, jpegxs.mjs): codestreams instead of pictures.

import dgram from 'node:dgram';
import { readFileSync, watchFile, unwatchFile } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseRtp } from '../rtp.mjs';
import { DupEvaluator } from '../st2110.mjs';
import { RxHelper, rxHelperPath } from './rxhelper.mjs';
import { JxsDepacketizer, pictureFlows } from './jpegxs.mjs';
import { VideoAssembler } from './video.mjs';
import { SdiAssembler } from './sdi.mjs';
import { VideoTiming, FlowStats } from './timing.mjs';
import { createClock } from './clock.mjs';
import { RingCapture, epochNs, ipv4Udp, pcapRecord } from '../pcap.mjs';
import { followRingFile } from './inputRing.mjs';

const isMulticast = (a) => /^(22[4-9]|23\d)\./.test(a ?? '');

/** Merges the two legs of ST 2022-7 by RTP sequence number: the first copy wins (kept for simple callers). */
export class DupMerger {
  constructor(onPacket) { this.onPacket = onPacket; this.seen = new Set(); this.order = []; this.fromSecondary = 0; this.duplicates = 0; }
  push(leg, buf, t) {
    if (buf.length < 4) return;
    const seq = buf.readUInt16BE(2);
    if (this.seen.has(seq)) { this.duplicates++; return; }
    this.seen.add(seq); this.order.push(seq);
    if (this.order.length > 8192) this.seen.delete(this.order.shift());
    if (leg === 1) this.fromSecondary++;
    this.onPacket(buf, t, leg);
  }
}

/** `PKT ` record body (docs/frame-protocol.md): leg u8 | flags u8 (bit 0 hardware) | 2 reserved | TAI s u32 | ns u32 | datagram. */
export function parsePktRecord(body) {
  if (body.length < 12) return null;
  return { leg: body[0] & 1, hardware: (body[1] & 1) === 1, sec: body.readUInt32LE(4), ns: body.readUInt32LE(8), datagram: body.subarray(12) };
}
/** Builds a `PKT ` record body (tests, and the reference for a native helper). */
export function pktRecord({ leg = 0, hardware = true, sec, ns, datagram }) {
  const h = Buffer.alloc(12);
  h[0] = leg & 1; h[1] = hardware ? 1 : 0; h.writeUInt32LE(sec >>> 0, 4); h.writeUInt32LE(ns >>> 0, 8);
  return Buffer.concat([h, datagram]);
}

/**
 * Opens a picture flow from an SDP text. Callbacks: onInfo(info), onFrame(buf, meta), onError(msg).
 * `socketFactory` and `clock` exist for tests; `ingest: true` opens no socket (packets come through
 * ingest(), with the receive times of whoever captured them). onRaw(leg index, datagram, rinfo, leg)
 * sees every received packet of every leg (pcap tap, #232; rinfo null for packets of the helper).
 */
export class Receiver {
  constructor(sdpText, { iface = '', ingest = false, onInfo = () => {}, onFrame = () => {}, onError = () => {}, onRaw = null, clock = createClock(), socketFactory = () => dgram.createSocket({ type: 'udp4', reuseAddr: true }), rxHelper = rxHelperPath() } = {}) {
    Object.assign(this, { iface, ingestOnly: ingest, onInfo, onFrame, onError, onRaw, clock, socketFactory, rxHelper });
    this.rx = null; this.rxFallback = null;
    // ST 2110-22 (JPEG XS) when the SDP has no uncompressed picture
    const { primary, secondary } = pictureFlows(sdpText);
    if (!primary) throw new Error('SDP has no ST 2110-20, ST 2110-22 or ST 2022-6 video section');
    this.section = primary; this.secondary = secondary; this.sockets = []; this.started = 0; this.lastPacketAt = 0;
    this.timestamps = 'software';
    // ST 2022-7 (#230): both legs evaluated like the audio/ANC flows (path offset, PD, class)
    this.dup = secondary ? new DupEvaluator({ clock: primary.kind === 'sdi' ? 27000000 : 90000, windowMs: 500 }) : null;
    this.fromSecondary = 0;
    if (primary.kind === 'jxsv') {
      // codestreams go to ffmpeg as they are (helper pixel "jpegxs": jpegxs_pipe + libsvtjpegxs)
      if (!primary.width || !primary.height) throw new Error('ST 2110-22 SDP without width/height');
      this.timing = new FlowStats({ epochSec: clock.epochSec, clock: 90000 });
      this.assembler = new JxsDepacketizer((cs) => this.onFrame(cs, {}));
      const rate = primary.rate ?? { num: 25, den: 1 };
      this.info = {
        width: primary.width, height: primary.height, fpsNum: rate.num, fpsDen: rate.den, pixel: 'jpegxs',
        matrix: primary.matrix ?? (primary.height <= 576 ? 'bt601' : 'bt709'), range: primary.fullRange ? 'pc' : 'tv', transfer: primary.transfer, primaries: primary.primaries ?? 'unknown',
        name: `ST 2110-22 JPEG XS ${primary.width}×${primary.height}${primary.interlace ? 'i' : 'p'}${primary.sampling ? ` ${primary.sampling}` : ''}${primary.depth ? ` ${primary.depth} bit` : ''}`,
        interlaced: primary.interlace, st2110: { kind: 'jxsv', sampling: primary.sampling, depth: primary.depth, colorimetry: primary.colorimetry, tcs: primary.tcs, tp: primary.tp, packetmode: primary.packetmode },
      };
    } else if (primary.kind === 'video') {
      if (!primary.pgroup) throw new Error(`ST 2110-20 ${primary.sampling} ${primary.depth} bit: not supported (YCbCr-4:2:2, YCbCr-4:4:4 or RGB with 8/10/12 bit)`);
      if (!primary.rate) throw new Error('SDP without exactframerate');
      this.assembler = new VideoAssembler({ width: primary.width, height: primary.height, interlace: primary.interlace, sampling: primary.sampling, depth: primary.depth, fullRange: primary.fullRange }, (b, m) => this.onFrame(b, m));
      this.timing = new VideoTiming({ rate: primary.rate, height: primary.height, interlace: primary.interlace, tp: primary.tp, troffUs: primary.troffUs, cmax: primary.cmax, maxUdp: primary.maxUdp }, { epochSec: clock.epochSec, clock: 90000 });
      const pixel = this.assembler.pixel;
      this.info = {
        width: primary.width, height: primary.height, fpsNum: primary.rate.num, fpsDen: primary.rate.den, pixel,
        // RGB arrives as full-range rgb48le (narrow codes mapped by the assembler)
        matrix: primary.matrix ?? (primary.height <= 576 ? 'bt601' : 'bt709'), range: pixel === 'rgb48le' || primary.fullRange ? 'pc' : 'tv', transfer: primary.transfer, primaries: primary.primaries ?? 'unknown',
        name: `ST 2110-20 ${primary.width}×${primary.height}${primary.interlace ? 'i' : 'p'} ${primary.sampling} ${primary.depth} bit${primary.tcs !== 'SDR' ? ` ${primary.tcs}` : ''}`,
        interlaced: primary.interlace, st2110: { kind: 'video', sampling: primary.sampling, depth: primary.depth, colorimetry: primary.colorimetry, tcs: primary.tcs, tp: primary.tp, range: primary.range },
      };
    } else {
      this.timing = new FlowStats({ epochSec: clock.epochSec, clock: 27000000 });
      this.assembler = new SdiAssembler({
        onFrame: (b, m) => this.onFrame(b, m),
        onFormat: (g) => {
          this.info = { width: g.width, height: g.height, fpsNum: g.rate[0], fpsDen: g.rate[1], pixel: 'v210', matrix: 'bt709', range: 'tv', transfer: 'unknown', primaries: 'unknown', name: `ST 2022-6 ${g.name}`, interlaced: !!g.interlace, st2110: { kind: 'sdi' } };
          this.onInfo(this.info);
        },
      });
      this.info = null; // known from the first payload header
    }
  }
  async start() {
    this.started = this.clock.now();
    if (!this.ingestOnly) {
      const legs = [this.section, this.secondary].filter(Boolean);
      if (!(await this.openHelper(legs))) await Promise.all(legs.map((leg, i) => this.open(leg, i)));
    }
    if (this.info) this.onInfo(this.info);
    return this;
  }
  open(leg, index) {
    return new Promise((ok) => {
      const s = this.socketFactory();
      s.on('error', (e) => this.onError(`UDP ${leg.port}: ${e.message}`));
      s.on('message', (buf, rinfo) => { this.onRaw?.(index, buf, rinfo, leg); this.receive(index, buf, this.clock.now()); });
      const mc = isMulticast(leg.group);
      // binding to the group filters other groups on the same port (Linux, macOS); Windows needs 0.0.0.0
      s.bind({ port: leg.port, address: mc && process.platform !== 'win32' ? leg.group : '0.0.0.0', exclusive: false }, () => {
        try { s.setRecvBufferSize(32 * 1024 * 1024); } catch { /* the system may cap it */ }
        if (mc) {
          try {
            if (leg.source) s.addSourceSpecificMembership(leg.source, leg.group, this.iface || undefined);
            else s.addMembership(leg.group, this.iface || undefined);
          } catch (e) { this.onError(`multicast ${leg.group}: ${e.message}`); }
        }
        this.sockets.push(s);
        ok();
      });
    });
  }
  /** Linux receive helper (rxhelper.mjs); false → Node sockets (missing, or failed and not required). */
  async openHelper(legs) {
    if (!this.rxHelper) return false;
    const rx = new RxHelper(this.rxHelper, {
      legs, iface: this.iface, epochSec: this.clock.epochSec,
      onPacket: (leg, buf, t, pkt) => { this.onRaw?.(leg, buf, null, legs[leg]); this.ingest(leg, buf, t, pkt.kind === 'hardware' ? 'hardware' : 'software'); },
      onError: (m) => this.onError(m),
    });
    try { await rx.start(); this.rx = rx; return true; } catch (e) {
      rx.stop();
      if (process.env.LZS_ST2110_RX === 'helper') throw e;
      this.rxFallback = e.message;
      return false;
    }
  }
  /**
   * A datagram captured elsewhere with its receive time: `tSec` in seconds relative to
   * `clock.epochSec` (TAI), `timestamps` 'hardware' (NIC) or 'software'. The timing values report
   * the kind of the latest time stamps.
   */
  ingest(leg, buf, tSec, timestamps = 'hardware') {
    if (timestamps !== this.timestamps) { this.timestamps = timestamps; this.timing.timestamps = timestamps; }
    this.receive(leg, buf, tSec);
  }
  /** One datagram of leg 0/1 at time t (s relative to epochSec). */
  receive(leg, buf, t) {
    const pkt = parseRtp(buf);
    if (!pkt) return;
    if (this.dup && !this.dup.push(leg, pkt, t * 1000, buf.length)) return;
    if (leg === 1) this.fromSecondary++;
    this.lastPacketAt = t;
    this.timing.packet(t, pkt, buf.length);
    this.assembler.push(pkt);
  }
  recvBuffer() { try { return this.sockets[0]?.getRecvBufferSize() ?? null; } catch { return null; } }
  stop() { this.rx?.stop(); this.rx = null; for (const s of this.sockets) { try { s.close(); } catch { /* */ } } this.sockets = []; }
  status() {
    const a = this.assembler, p = this.section;
    const timing = this.timing.status();
    // with the helper: DSCP and TTL from the IP header
    if (this.rx) { const r = this.rx.status(); timing.dscp = r.dscp; timing.ttl = r.ttl; }
    const dup = this.dup ? this.dup.status(this.clock.now() * 1000) : null;
    const legs = [p, this.secondary].filter(Boolean);
    return {
      kind: p.kind, group: p.group, port: p.port, source: p.source, dup: !!this.secondary,
      frames: a.frames, broken: a.broken, packets: a.packets, malformed: a.malformed ?? 0, trsErrors: a.trsErrors ?? 0, crcErrors: a.crcErrors ?? 0,
      secondaryUsed: this.fromSecondary, legDuplicates: dup ? dup.paths.reduce((s, x) => s + x.duplicates, 0) + dup.both : 0, recvBuffer: this.recvBuffer(),
      clock: this.clock.source, timing,
      rx: this.rx ? this.rx.status() : { path: this.ingestOnly ? 'ingest' : 'node', timestamps: this.timestamps, ...(this.rxFallback ? { fallback: this.rxFallback } : {}) },
      // the same shape as an audio/ANC flow (server/st2110.mjs FlowReceiver.status()), for the timing panel
      flow: {
        essence: p.kind === 'video' ? 'video20' : p.kind === 'jxsv' ? 'video22' : 'sdi226', encoding: p.kind === 'video' ? `${p.sampling} ${p.depth} bit` : p.kind === 'jxsv' ? 'JPEG XS' : 'SMPTE2022-6',
        clock: p.kind === 'sdi' ? 27000000 : 90000, channels: 0,
        paths: legs.map((l) => ({ dest: l.group, port: l.port, source: l.source })),
        packets: timing.packets, badRtp: 0, ptMismatch: 0, payloadErrors: a.malformed ?? 0, ssrcChanges: 0,
        lost: timing.lost, reordered: timing.reordered, jitterMs: timing.jitterMs, dup, timing,
        video: { frames: a.frames, broken: a.broken, srd: a.srdHeaders ?? 0, trsErrors: a.trsErrors ?? 0, crcErrors: a.crcErrors ?? 0, format: this.info?.name ?? null },
      },
    };
  }
}

// ---- helper process

function record(tag, body) {
  const b = Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
  const h = Buffer.alloc(8);
  h.write(tag.padEnd(4, ' '), 0, 'ascii'); h.writeUInt32LE(b.length, 4);
  process.stdout.write(Buffer.concat([h, b]));
}

/** Reads helper-protocol records (8-byte header: tag, length LE) from a stream. */
export function recordReader(onRecord) {
  let buf = Buffer.alloc(0);
  return (chunk) => {
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
    while (buf.length >= 8) {
      const len = buf.readUInt32LE(4);
      if (len > 256 * 1024 * 1024) throw new Error('record too long');
      if (buf.length < 8 + len) break;
      onRecord(buf.toString('ascii', 0, 4), buf.subarray(8, 8 + len));
      buf = buf.subarray(8 + len);
    }
  };
}

async function main(argv) {
  const arg = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  const file = arg('--sdp-file');
  const iface = arg('--iface') ?? '';
  const ingest = arg('--ingest') === 'stdin';
  // pcap ring (#232): switched on and off by a control file of the bridge (inputRing.mjs)
  const ringDir = arg('--ring-dir'), ringFile = arg('--ring-file');
  const ringCtl = ringDir && ringFile ? followRingFile(ringFile, (w) => new RingCapture({ dir: ringDir, seconds: w.seconds, maxBytes: w.mb * 1024 * 1024 })) : null;
  const tap = ringCtl ? (_i, buf, rinfo, leg) => {
    const ring = ringCtl.ring;
    if (ring) ring.add(pcapRecord(epochNs(), ipv4Udp({ src: rinfo?.address ?? '0.0.0.0', srcPort: rinfo?.port ?? 0, dst: leg.group, dstPort: leg.port, payload: buf })));
  } : null;
  if (!file) { record('ERR ', { message: 'ST 2110 receiver: --sdp-file missing' }); process.exit(2); }
  let rx = null, last = '';
  const open = async () => {
    let text = '';
    try { text = readFileSync(file, 'utf8'); } catch { /* not there yet */ }
    if (text === last) return;
    last = text;
    rx?.stop(); rx = null;
    if (!text.trim()) { record('STAT', { message: 'Network input not connected – no SDP active', code: 'st2110.noSdp' }); return; }
    try {
      rx = new Receiver(text, {
        iface, ingest, onRaw: tap,
        onInfo: (info) => record('INFO', info),
        onFrame: (b) => record('FRAM', b),
        onError: (m) => record('STAT', { message: m, code: 'st2110.socket', params: { reason: m } }),
      });
      await rx.start();
    } catch (e) {
      rx = null;
      record('STAT', { message: `SDP not usable: ${e.message}`, code: 'st2110.badSdp', params: { reason: e.message } });
    }
  };
  await open();
  if (ingest) {
    // packets with receive time stamps from a capture helper (docs/frame-protocol.md)
    process.stdin.on('data', recordReader((tag, body) => {
      if (tag !== 'PKT ' || !rx) return;
      const p = parsePktRecord(body);
      if (p) rx.ingest(p.leg, p.datagram, p.sec - rx.clock.epochSec + p.ns / 1e9, p.hardware ? 'hardware' : 'software');
    }));
  }
  watchFile(file, { interval: 250 }, () => { open(); });
  if (ringCtl) { ringCtl.sync(); watchFile(ringFile, { interval: 250 }, () => ringCtl.sync()); }
  const timer = setInterval(() => {
    if (!rx) return;
    const st = rx.status();
    record('STAT', { message: 'ST 2110 counters', code: 'st2110.stats', params: st });
    if (rx.clock.now() - Math.max(rx.lastPacketAt, rx.started) > 2) record('STAT', { message: `No packets on ${st.group}:${st.port}`, code: 'st2110.noPackets', params: { group: String(st.group), port: st.port } });
  }, 1000);
  const end = () => { clearInterval(timer); unwatchFile(file); if (ringFile) unwatchFile(ringFile); ringCtl?.stop(); rx?.stop(); process.exit(0); };
  process.on('SIGTERM', end); process.on('SIGINT', end);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
