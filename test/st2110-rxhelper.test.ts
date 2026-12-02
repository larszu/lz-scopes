// Linux receive helper for ST 2110 (helpers/st2110rx, server/st2110/rxhelper.mjs, #228 stage 2).
// Format and time conversion with generated records everywhere; the loopback run through the real
// helper only where it is built (Linux: scripts/build-helpers.mjs st2110rx, CI job "check").
import { describe, it, expect } from 'vitest';
import { EventEmitter } from 'node:events';
import { execFileSync } from 'node:child_process';
// @ts-expect-error untyped ESM module of the bridge
import { parsePackets, packPackets, RecordReader, StampClock, RxHelper, rxHelperPath } from '../server/st2110/rxhelper.mjs';
// @ts-expect-error untyped ESM module of the bridge
import { Sender, videoFlow } from '../server/st2110/generator.mjs';
// @ts-expect-error untyped ESM module of the bridge
import { Receiver } from '../server/st2110/receiver.mjs';

type Pkt = { ns: bigint; leg: number; kind: string; tos: number | null; ttl: number | null; payload: Buffer };

const rec = (tag: string, body: Buffer) => { const h = Buffer.alloc(8); h.write(tag, 0, 'ascii'); h.writeUInt32LE(body.length, 4); return Buffer.concat([h, body]); };

describe('PKTS records', () => {
  it('pack and parse keep time stamp, leg, kind, DSCP/TTL and payload', () => {
    const list = [
      { ns: 1_790_000_000_123_456_789n, leg: 0, kind: 'hardware', tos: 46 << 2, ttl: 63, payload: Buffer.from([0x80, 96, 0, 1, 9, 9]) },
      { ns: 1_790_000_000_123_999_000n, leg: 1, kind: 'software', tos: null, ttl: null, payload: Buffer.alloc(1200, 7) },
      { ns: 5n, leg: 0, kind: 'user', tos: 0, ttl: 1, payload: Buffer.alloc(0) },
    ];
    const got: Pkt[] = parsePackets(packPackets(list));
    expect(got.map((p) => ({ ...p, payload: Buffer.from(p.payload) }))).toEqual(list);
  });
  it('a truncated last entry is dropped, not read past the end', () => {
    const b = packPackets([{ ns: 1n, kind: 'software', payload: Buffer.alloc(100) }, { ns: 2n, kind: 'software', payload: Buffer.alloc(100) }]);
    expect(parsePackets(b.subarray(0, b.length - 1))).toHaveLength(1);
  });
});

describe('RecordReader', () => {
  it('reassembles records split at any byte', () => {
    const stream = Buffer.concat([rec('RXHI', Buffer.from('{"path":"sockets"}')), rec('PKTS', packPackets([{ ns: 9n, payload: Buffer.alloc(40, 1) }])), rec('RXST', Buffer.from('{}'))]);
    for (const step of [1, 3, 7, 64, stream.length]) {
      const tags: string[] = [];
      const r = new RecordReader((t: string) => tags.push(t));
      for (let o = 0; o < stream.length; o += step) r.push(stream.subarray(o, o + step));
      expect(tags).toEqual(['RXHI', 'PKTS', 'RXST']);
    }
  });
});

describe('StampClock (time base of the helper stamps)', () => {
  const epochSec = 1_790_000_037; // TAI
  it('software stamps are UTC: TAI − UTC (37 s) is added', () => {
    const c = new StampClock(epochSec, { systemTai: () => epochSec });
    // 1 790 000 000 s UTC + 0.25 s = epochSec + 0.25 s TAI
    expect(c.seconds(1_790_000_000_250_000_000n, 'software')).toBeCloseTo(0.25, 9);
    expect(c.seconds(1_790_000_000_250_000_000n, 'user')).toBeCloseTo(0.25, 9);
  });
  it('hardware stamps of a disciplined PHC are TAI already', () => {
    const c = new StampClock(epochSec, { systemTai: () => epochSec + 0.3 });
    expect(c.seconds(1_790_000_037_500_000_000n, 'hardware')).toBeCloseTo(0.5, 9);
    expect(c.phcSynced).toBe(true);
  });
  it('a free-running PHC: offset measured once, intervals kept in ns', () => {
    const c = new StampClock(epochSec, { systemTai: () => epochSec + 1 });
    const t0 = c.seconds(12_000_000_000n, 'hardware');
    const t1 = c.seconds(12_000_000_000n + 18_519n, 'hardware'); // 18.519 µs later
    expect(c.phcSynced).toBe(false);
    expect(t0).toBeCloseTo(1, 6);
    expect((t1 - t0) * 1e9).toBeCloseTo(18_519, 0);
  });
});

/** A fake helper process: emits the given stdout chunks. */
function fakeSpawn(chunks: Buffer[], code = 0) {
  const calls: string[][] = [];
  const fn = (_bin: string, args: string[]) => {
    calls.push(args);
    const p = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), kill: () => true });
    setTimeout(() => { for (const c of chunks) p.stdout.emit('data', c); if (code !== null) p.emit('close', code); }, 1);
    return p;
  };
  return { fn, calls };
}

describe('RxHelper', () => {
  it('passes legs and interface, delivers packets with converted time and reports the path', async () => {
    const hello = { path: 'sockets', timestamps: 'hardware', ifname: 'eth1', hw: { ok: true, phc: 0 }, xdp: { built: false, active: false } };
    const pk = packPackets([{ ns: 1_790_000_000_000_000_000n, leg: 1, kind: 'software', tos: 34 << 2, ttl: 31, payload: Buffer.from([0x80, 96, 0, 5]) }]);
    const { fn, calls } = fakeSpawn([rec('RXHI', Buffer.from(JSON.stringify(hello))), rec('PKTS', pk), rec('RXST', Buffer.from('{"kernelDrops":3}'))]);
    const got: [number, number, number][] = [];
    const rx = new RxHelper('/x/lz-st2110rx', {
      legs: [{ group: '239.0.0.1', port: 5004 }, { group: '239.0.1.1', port: 5004, source: '192.0.2.7' }], iface: '192.0.2.10', epochSec: 1_790_000_037,
      onPacket: (leg: number, buf: Buffer, t: number) => got.push([leg, buf.length, t]), spawnFn: fn,
    });
    await rx.start();
    await new Promise((r) => setTimeout(r, 5));
    expect(calls[0]).toEqual(['--leg', '239.0.0.1:5004', '--leg', '239.0.1.1:5004:192.0.2.7', '--iface', '192.0.2.10']);
    expect(got).toHaveLength(1);
    expect(got[0][0]).toBe(1);
    expect(got[0][2]).toBeCloseTo(0, 6);
    expect(rx.status()).toMatchObject({ path: 'sockets', timestamps: 'software', stamp: 'kernel', ifname: 'eth1', kernelDrops: 3, dscp: 34, ttl: 31 });
  });
  it('rejects when the helper ends with an error before its hello', async () => {
    const { fn } = fakeSpawn([rec('ERR ', Buffer.from('{"message":"join 239.0.0.1: No such device","code":"st2110rx.join"}'))], 1);
    const rx = new RxHelper('/x/lz-st2110rx', { legs: [{ group: '239.0.0.1', port: 5004 }], epochSec: 0, onPacket: () => {}, spawnFn: fn });
    await expect(rx.start()).rejects.toMatchObject({ code: 'st2110rx.join' });
  });
  it('is only offered on Linux and can be switched off', () => {
    const find = () => '/x/lz-st2110rx';
    expect(rxHelperPath({ platform: 'darwin', env: {}, find })).toBeNull();
    expect(rxHelperPath({ platform: 'linux', env: { LZS_ST2110_RX: 'node' }, find })).toBeNull();
    expect(rxHelperPath({ platform: 'linux', env: {}, find })).toBe('/x/lz-st2110rx');
  });
  it('the receiver falls back to Node sockets when the helper cannot start', async () => {
    const port = 21000 + Math.floor(Math.random() * 20000);
    const tx = new Sender(videoFlow({ format: 'small' }), { legs: [{ host: '127.0.0.1', port }] });
    const prev = process.env.LZS_ST2110_RX;
    delete process.env.LZS_ST2110_RX;
    const rx = new Receiver(tx.sdp('127.0.0.1'), { rxHelper: '/nonexistent/lz-st2110rx' });
    try {
      await rx.start();
      expect(rx.status().rx).toMatchObject({ path: 'node', timestamps: 'software' });
      expect(rx.status().rx.fallback).toMatch(/ENOENT|ended/);
    } finally { rx.stop(); tx.stop(); if (prev !== undefined) process.env.LZS_ST2110_RX = prev; }
  });
});

// ---- the real helper (Linux, built)
const bin = rxHelperPath();
describe.skipIf(!bin)('lz-st2110rx on this machine (loopback, software time stamps)', () => {
  it('self test: every packet with a kernel time stamp, in order', () => {
    const r = JSON.parse(execFileSync(bin!, ['--selftest'], { encoding: 'utf8' }));
    expect(r).toMatchObject({ ok: true, sent: 2000, received: 2000, stamped: 2000, ordered: true, timestamps: 'software' });
  });
  it('generator → helper → receiver: 2110-20 frames, kernel stamps, TTL from the IP header', async () => {
    const port = 21000 + Math.floor(Math.random() * 20000);
    const tx = new Sender(videoFlow({ format: 'small' }), { legs: [{ host: '127.0.0.1', port }] });
    const frames: Buffer[] = [];
    const rx = new Receiver(tx.sdp('127.0.0.1'), { onFrame: (b: Buffer) => frames.push(b), rxHelper: bin });
    await rx.start();
    await tx.start();
    const until = Date.now() + 4000;
    while (frames.length < 5 && Date.now() < until) await new Promise((r) => setTimeout(r, 50));
    tx.stop();
    const st = rx.status();
    rx.stop();
    expect(st.rx).toMatchObject({ path: expect.stringMatching(/sockets|xdp/), timestamps: 'software', stamp: 'kernel' });
    expect(frames.length).toBeGreaterThanOrEqual(5);
    expect(st.timing.timestamps).toBe('software');
    expect(st.timing.npackets).toBe(108);
    expect(st.timing.ttl).toBeGreaterThan(0);
    expect(st.timing.dscp).toBe(0);
    // kernel stamps of a loopback flow: ordered (IAT ≥ 0); the generator paces with a Node timer, so gaps reach a frame and more
    expect(st.timing.iatUs.min).toBeGreaterThanOrEqual(0);
    expect(st.timing.iatUs.max).toBeLessThan(1_000_000);
  }, 10000);
});
