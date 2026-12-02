// Linux receive helper for ST 2110 flows (helpers/st2110rx/lz-st2110rx.c, #228 stage 2, #229, #231).
//
// The helper receives the UDP packets with recvmmsg() and SO_TIMESTAMPING (hardware time stamps
// when the network card gives them, else the kernel's software stamp) or over AF_XDP, and hands
// every RTP packet with its time stamp, DSCP and TTL to this process. Picture assembly and timing
// stay in receiver.mjs / timing.mjs. Record format: docs/frame-protocol.md, "ST 2110 receive helper".
//
// Used automatically under Linux when the binary exists (helpers/bin/lz-st2110rx or
// $LZS_ST2110RX_HELPER); LZS_ST2110_RX=node forces the Node sockets, LZS_ST2110_RX=helper makes a
// missing or failing helper an error instead of a fallback.
//
// Time bases: software stamps are CLOCK_REALTIME (UTC) → + TAI − UTC. Hardware stamps come from the
// card's PTP hardware clock (PHC), which ptp4l keeps on PTP time (TAI). A PHC that nobody
// disciplines runs on its own time base: when the first hardware stamp is more than 1 s away from
// the system's TAI, the offset is measured once and removed (`phcSynced: false`); intervals keep
// hardware precision, absolute values (RTP offset, path delay) are then only as good as the system clock.

import { spawn } from 'node:child_process';
import { helperPath } from '../helper-input.mjs';
import { taiMinusUtc } from '../leap.mjs';

export const PACKET_HEADER = 16;
export const TS_KIND = ['user', 'software', 'hardware'];

/** Path of the helper when it can be used here, else null. */
export function rxHelperPath({ env = process.env, platform = process.platform, find = helperPath } = {}) {
  if (platform !== 'linux' || env.LZS_ST2110_RX === 'node') return null;
  return find('lz-st2110rx', env);
}

/**
 * Packets of one PKTS record: { ns (BigInt, ns since 1970 in the clock of `kind`), leg, kind
 * ('user' | 'software' | 'hardware'), tos, ttl (null when unknown), payload (Buffer view) }.
 */
export function parsePackets(body) {
  const out = [];
  let o = 0;
  while (o + PACKET_HEADER <= body.length) {
    const len = body.readUInt16LE(o + 8), flags = body[o + 11];
    if (o + PACKET_HEADER + len > body.length) break;
    out.push({
      ns: body.readBigInt64LE(o), leg: body[o + 10], kind: TS_KIND[flags & 3] ?? 'user',
      tos: flags & 0x80 ? body[o + 12] : null, ttl: flags & 0x40 ? body[o + 13] : null,
      payload: body.subarray(o + PACKET_HEADER, o + PACKET_HEADER + len),
    });
    o += PACKET_HEADER + len;
  }
  return out;
}

/** Builds a PKTS body (tests, and the documentation of the layout). */
export function packPackets(list) {
  const parts = [];
  for (const p of list) {
    const h = Buffer.alloc(PACKET_HEADER);
    h.writeBigInt64LE(BigInt(p.ns), 0); h.writeUInt16LE(p.payload.length, 8); h[10] = p.leg ?? 0;
    h[11] = Math.max(0, TS_KIND.indexOf(p.kind ?? 'software')) | (p.tos != null ? 0x80 : 0) | (p.ttl != null ? 0x40 : 0);
    h[12] = p.tos ?? 0; h[13] = p.ttl ?? 0;
    parts.push(h, p.payload);
  }
  return Buffer.concat(parts);
}

/**
 * Splits the helper's stdout into records (4-byte tag, uint32 LE length, body).
 * `push(chunk)` calls `onRecord(tag, body)` for every complete record.
 */
export class RecordReader {
  constructor(onRecord) { this.onRecord = onRecord; this.buf = Buffer.alloc(0); }
  push(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    let o = 0;
    while (this.buf.length - o >= 8) {
      const len = this.buf.readUInt32LE(o + 4);
      if (this.buf.length - o - 8 < len) break;
      this.onRecord(this.buf.toString('ascii', o, o + 4), this.buf.subarray(o + 8, o + 8 + len));
      o += 8 + len;
    }
    this.buf = o ? this.buf.subarray(o) : this.buf;
  }
}

/**
 * Converts helper time stamps into seconds relative to the receiver's `epochSec` (TAI), see the
 * time bases above. `systemTai()` gives the current TAI seconds of this machine (for the PHC check).
 */
export class StampClock {
  constructor(epochSec, { systemTai = () => Date.now() / 1000 + taiMinusUtc(Date.now()), leap = taiMinusUtc } = {}) {
    this.epochNs = BigInt(epochSec) * 1_000_000_000n;
    this.systemTai = systemTai; this.leap = leap;
    this.phcOffsetNs = null; // measured offset of an undisciplined PHC
    this.phcSynced = null;
    this.leapSec = 0; this.leapUntil = -1n; // TAI − UTC, looked up once per second of stamps
  }
  seconds(ns, kind) {
    let tai = ns;
    if (kind === 'hardware') {
      if (this.phcOffsetNs === null) {
        const diff = Number(ns) / 1e9 - this.systemTai();
        this.phcSynced = Math.abs(diff) <= 1;
        this.phcOffsetNs = this.phcSynced ? 0n : BigInt(Math.round(diff * 1e9));
      }
      tai = ns - this.phcOffsetNs;
    } else {
      if (ns > this.leapUntil) { this.leapSec = BigInt(Math.round(this.leap(Number(ns / 1_000_000n)) * 1e9)); this.leapUntil = ns + 1_000_000_000n; }
      tai = ns + this.leapSec;
    }
    return Number(tai - this.epochNs) / 1e9;
  }
}

/**
 * Runs the helper for the legs of a flow. Callbacks: onHello(info) once, onPacket(leg, payload,
 * tSec, pkt), onStats(counters) once a second, onError(message, code). `start()` resolves with
 * the hello record or rejects when the helper ends or reports an error before it.
 */
export class RxHelper {
  constructor(bin, { legs, iface = '', epochSec, onPacket, onHello = () => {}, onStats = () => {}, onError = () => {}, spawnFn = spawn, extraArgs = [] }) {
    Object.assign(this, { bin, legs, iface, onPacket, onHello, onStats, onError, spawnFn, extraArgs });
    this.clock = new StampClock(epochSec);
    this.hello = null; this.stats = null; this.proc = null; this.stopped = false;
    this.timestamps = null; this.tos = null; this.ttl = null;
  }
  args() {
    const a = [];
    for (const l of this.legs) a.push('--leg', `${l.group}:${l.port}${l.source ? `:${l.source}` : ''}`);
    if (this.iface) a.push('--iface', this.iface);
    return [...a, ...this.extraArgs];
  }
  start() {
    return new Promise((ok, no) => {
      let settled = false, err = '';
      const settle = (f, v) => { if (!settled) { settled = true; f(v); } };
      let p;
      try { p = this.spawnFn(this.bin, this.args(), { stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { return no(e); }
      this.proc = p;
      const reader = new RecordReader((tag, body) => {
        if (tag === 'PKTS') {
          for (const pkt of parsePackets(body)) {
            this.timestamps = pkt.kind; if (pkt.tos !== null) this.tos = pkt.tos; if (pkt.ttl !== null) this.ttl = pkt.ttl;
            this.onPacket(pkt.leg, pkt.payload, this.clock.seconds(pkt.ns, pkt.kind), pkt);
          }
        } else if (tag === 'RXHI') {
          try { this.hello = JSON.parse(body.toString('utf8')); } catch { this.hello = {}; }
          this.onHello(this.hello);
          settle(ok, this.hello);
        } else if (tag === 'RXST') {
          try { this.stats = JSON.parse(body.toString('utf8')); this.onStats(this.stats); } catch { /* ignore */ }
        } else if (tag === 'ERR ') {
          let m = { message: body.toString('utf8'), code: 'st2110rx.error' };
          try { m = JSON.parse(m.message); } catch { /* plain text */ }
          if (!settled) settle(no, Object.assign(new Error(m.message), { code: m.code }));
          else this.onError(m.message, m.code);
        }
      });
      p.stdout.on('data', (d) => reader.push(d));
      p.stderr?.on('data', (d) => { err = (err + d).slice(-1000); });
      p.on('error', (e) => { if (!settled) settle(no, e); else this.onError(e.message, 'st2110rx.error'); });
      p.on('close', (code) => {
        if (!settled) settle(no, new Error(`lz-st2110rx ended (${code})${err ? `: ${err.trim()}` : ''}`));
        else if (!this.stopped) this.onError(`lz-st2110rx ended (${code})`, 'st2110rx.ended');
      });
    });
  }
  status() {
    const h = this.hello ?? {};
    return {
      // timestamps as timing.mjs names them; `stamp` says where a software stamp was taken (kernel or user space)
      path: h.path ?? null, timestamps: (this.timestamps ?? h.timestamps) === 'hardware' ? 'hardware' : 'software',
      stamp: this.timestamps === 'user' ? 'user' : this.timestamps === 'software' ? 'kernel' : this.timestamps, ifname: h.ifname || null,
      hw: h.hw ?? null, xdp: h.xdp ?? null, phcSynced: this.clock.phcSynced,
      kernelDrops: this.stats?.kernelDrops ?? 0, truncated: this.stats?.truncated ?? 0,
      dscp: this.tos === null ? null : this.tos >> 2, ttl: this.ttl,
    };
  }
  stop() { this.stopped = true; try { this.proc?.kill('SIGTERM'); } catch { /* gone */ } }
}
