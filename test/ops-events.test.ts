// Event log extras of the operations side: lock and grandmaster events (#231), automatic pcap
// save on an event (#232), settings of the permanent monitor and the traps (#239), video flows
// in the pcap ring (#232).
import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventLog, observePtp, timeLockOf } from '../server/eventlog.mjs';
import { AutoCapture, matchTriggers } from '../server/autocapture.mjs';
import { OpsConfig, normalize, parseRtpWatch } from '../server/opsConfig.mjs';
// @ts-expect-error plain JS module
import { RingCapture, filterPcap, ipv4Udp, pcapHeader, pcapRecord, readPcap, readRingDir } from '../server/pcap.mjs';
// @ts-expect-error plain JS module
import { InputRings, followRingFile } from '../server/st2110/inputRing.mjs';
// @ts-expect-error plain JS module
import { Receiver } from '../server/st2110/receiver.mjs';
// @ts-expect-error plain JS module
import { Sender, videoFlow } from '../server/st2110/generator.mjs';

const clock = () => { let t = 1_700_000_000_000; return () => (t += 1000); };
const tmp = () => mkdtempSync(join(tmpdir(), 'lzs-ops-'));

/** a pcap with one tiny record per given wall-clock ms */
const pcapAt = (...ms: number[]) => Buffer.concat([pcapHeader(), ...ms.map((t) => pcapRecord(BigInt(t) * 1_000_000n, ipv4Udp({ src: '192.0.2.1', srcPort: 1, dst: '239.1.1.1', dstPort: 5004, payload: Buffer.from([1, 2, 3]) })))]);

describe('lock and grandmaster events (#231)', () => {
  it('time lock per offset: locked, drifting, lost', () => {
    expect(timeLockOf({ state: 'receiving', offsetNs: 20_000 })).toBe('locked');
    expect(timeLockOf({ state: 'receiving', offsetNs: -3_000_000 })).toBe('drifting');
    expect(timeLockOf({ state: 'stale', offsetNs: null })).toBe('lost');
    expect(timeLockOf({ state: 'receiving', offsetNs: null })).toBe(null);
    expect(timeLockOf(null)).toBe(null);
  });

  it('writes the loss of the time lock and the disappearing grandmaster as events', () => {
    const log = new EventLog({ now: clock() });
    const gm = { identity: 'aa:bb', clockClass: 6, utcOffsetValid: false };
    observePtp(log, { state: 'receiving', domain: 127, gm, offsetNs: 1000 });
    observePtp(log, { state: 'receiving', domain: 127, gm: { ...gm, identity: 'cc:dd' }, offsetNs: 5_000_000 });
    observePtp(log, { state: 'stale', domain: 127, gm: null, offsetNs: null });
    const rows = log.entries.map((e) => `${e.kind}:${e.item}:${e.from ?? '-'}>${e.to}`);
    expect(rows).toContain('ptp:grandmaster:aa:bb>cc:dd');
    expect(rows).toContain('lock:timeLock:->locked');
    expect(rows).toContain('lock:timeLock:locked>drifting');
    expect(rows).toContain('lock:timeLock:drifting>lost');
    expect(rows).toContain('ptp:grandmaster:cc:dd>none');
    expect(rows).toContain('ptp:state:receiving>stale');
  });

  it('a permanent monitor on a network without PTP writes nothing', () => {
    const log = new EventLog({ now: clock() });
    observePtp(log, { state: 'stale', domain: 127, gm: null });
    observePtp(log, { state: 'stale', domain: 127, gm: null });
    expect(log.entries).toHaveLength(0);
  });

  it('tells listeners about every new entry; a failing listener does not break the log', () => {
    const log = new EventLog({ now: clock() });
    const seen: string[] = [];
    log.on(() => { throw new Error('boom'); });
    const off = log.on((e) => seen.push(e.item));
    log.add('flow', 's', 'start', 'open');
    off();
    log.add('flow', 's', 'stop', 'closed');
    expect(seen).toEqual(['start']);
    expect(log.entries).toHaveLength(2);
  });
});

describe('pcap window and ring folder (#232)', () => {
  it('keeps only the records inside the window and drops a cut-off last record', () => {
    const f = pcapAt(1000, 2000, 3000, 4000);
    const cut = f.subarray(0, f.length - 5);
    const r = readPcap(filterPcap(cut, 1500, 3500));
    expect(r.records.map((x: { sec: number; nsec: number }) => x.sec * 1000 + x.nsec / 1e6)).toEqual([2000, 3000]);
    expect(readPcap(filterPcap(f, 0, 10_000)).records).toHaveLength(4);
  });

  it('a ring folder written by another process reads back as one pcap, cut to a window', () => {
    const dir = join(tmp(), 'ring');
    let t = 0;
    const ring = new RingCapture({ dir, seconds: 60, segmentSeconds: 1, now: () => t });
    for (const ms of [1000, 1500, 2600, 3700]) { t = ms; ring.add(pcapRecord(BigInt(ms) * 1_000_000n, ipv4Udp({ src: '192.0.2.1', srcPort: 1, dst: '239.1.1.1', dstPort: 5004, payload: Buffer.from([1]) }))); }
    ring.flush();
    expect(readPcap(readRingDir(dir)!).records).toHaveLength(4);
    expect(readPcap(readRingDir(dir, { fromMs: 1400, toMs: 3000 })!).records).toHaveLength(2);
    expect(readPcap(ring.save({ fromMs: 2000, toMs: 9000 })).records).toHaveLength(2);
    ring.stop();
    expect(readRingDir(dir)).toBe(null);
  });
});

describe('automatic save on an event (#232)', () => {
  const ev = (kind: string, item: string, from: string | null, to: string) => ({ id: 1, t: 0, kind, source: 's', item, from, to });

  it('the event types: loss, grandmaster change, lock, flow gone, format', () => {
    expect(matchTriggers(ev('rtp', 'receiving', 'yes', 'no'))).toEqual(['loss']);
    expect(matchTriggers(ev('ptp', 'grandmaster', 'a', 'b'))).toEqual(['gm']);
    expect(matchTriggers(ev('ptp', 'grandmaster', null, 'b'))).toEqual([]); // first sight is not a change
    expect(matchTriggers(ev('lock', 'timeLock', 'locked', 'lost'))).toEqual(['loss', 'lock']);
    expect(matchTriggers(ev('lock', 'gmLocking', 'locked', 'free run'))).toEqual(['lock']);
    expect(matchTriggers(ev('lock', 'gmLocking', 'cold locking', 'locked'))).toEqual([]);
    expect(matchTriggers(ev('flow', 'stop', null, 'closed'))).toEqual(['flow']);
    expect(matchTriggers(ev('format', 'format', '1080p25', '720p50'))).toEqual(['format']);
    expect(matchTriggers(ev('capture', 'saved', null, 'x.pcap'))).toEqual([]);
  });

  function rig(settings: Partial<{ enabled: boolean; triggers: string[]; preS: number; postS: number; minGapS: number }> = {}) {
    let now = 100_000;
    const log = new EventLog({ now: () => now });
    const written: { name: string; data: Buffer }[] = [];
    const timers: (() => void)[] = [];
    const windows: { fromMs: number; toMs: number }[] = [];
    const cfg = { enabled: true, triggers: ['loss', 'gm'], preS: 10, postS: 5, minGapS: 30, ...settings };
    const auto = new AutoCapture({
      log, settings: () => cfg, now: () => now, setTimer: (fn) => { timers.push(fn); },
      rings: () => [{ id: 'net1', save: (w) => { windows.push(w); return pcapAt(w.fromMs + 1); } }, { id: 'empty', save: () => pcapHeader() }],
      write: (name, data) => written.push({ name, data }),
    });
    return { log, auto, written, timers, windows, at: (t: number) => { now = t; } };
  }

  it('saves the ring with pre- and post-roll after the post-roll has passed, one file per ring with packets', () => {
    const r = rig();
    r.log.add('rtp', '239.1.1.1:5004', 'receiving', 'no', 'yes');
    expect(r.timers).toHaveLength(1);
    expect(r.written).toHaveLength(0);
    r.at(105_000);
    r.timers[0]();
    expect(r.windows).toEqual([{ fromMs: 90_000, toMs: 105_000 }]);
    expect(r.written.map((w) => w.name)).toEqual(['lz-scopes-net1-event-1970-01-01T00-01-40-loss.pcap']);
    expect(r.log.entries.at(-1)).toMatchObject({ kind: 'capture', source: 'net1', item: 'saved' });
    expect(r.auto.saved).toBe(1);
  });

  it('events in the post-roll belong to the same save; the next one waits for the minimum gap', () => {
    const r = rig();
    r.log.add('rtp', 'x', 'receiving', 'no', 'yes');
    r.log.add('ptp', 'ptp', 'grandmaster', 'b', 'a');
    expect(r.timers).toHaveLength(1);
    r.timers[0]();
    r.log.add('rtp', 'x', 'receiving', 'no', 'yes'); // 0 s later: within the gap
    expect(r.timers).toHaveLength(1);
    r.at(140_000);
    r.log.add('ptp', 'ptp', 'grandmaster', 'c', 'b');
    expect(r.timers).toHaveLength(2);
  });

  it('does nothing when off, for other event types, or without packets in any ring', () => {
    const off = rig({ enabled: false });
    off.log.add('rtp', 'x', 'receiving', 'no', 'yes');
    expect(off.timers).toHaveLength(0);
    const other = rig({ triggers: ['gm'] });
    other.log.add('rtp', 'x', 'receiving', 'no', 'yes');
    expect(other.timers).toHaveLength(0);
    const log = new EventLog();
    const none = new AutoCapture({ log, settings: () => ({ enabled: true, triggers: ['flow'], preS: 1, postS: 0, minGapS: 0 }), rings: () => [], write: () => { throw new Error('no file'); }, setTimer: (fn) => fn() });
    log.add('flow', 's', 'stop', 'closed');
    expect(none.saved).toBe(0);
  });
});

describe('settings of the operations side (#239)', () => {
  it('reads group:port[@rate] of the permanent RTP watch', () => {
    expect(parseRtpWatch('239.10.0.1:5004')).toEqual({ group: '239.10.0.1', port: 5004, rateNum: 25, rateDen: 1 });
    expect(parseRtpWatch('239.10.0.1:5004@30000/1001')).toEqual({ group: '239.10.0.1', port: 5004, rateNum: 30000, rateDen: 1001 });
    expect(parseRtpWatch('192.0.2.1:5004')).toBe(null); // not multicast
    expect(parseRtpWatch('239.10.0.1:80')).toBe(null);
    expect(parseRtpWatch('239.10.0.999:5004')).toBe(null);
  });

  it('defaults: monitor on, traps and automatic save off', () => {
    const s = normalize({}).settings;
    expect(s).toMatchObject({ ptpMonitor: true, rtpWatch: '', snmp: { enabled: false }, autoCapture: { enabled: false } });
  });

  it('refuses bad values by name and keeps the rest', () => {
    const r = normalize({ ptpMonitor: false, rtpWatch: 'nonsense', snmp: { enabled: true, target: 'bad host', oid: 'x.y', community: 'c', kinds: ['ptp', 'nope'] }, autoCapture: { preS: 9999, triggers: ['gm', 'nope'] } });
    expect(r.errors.map((e) => e.split(':')[0])).toEqual(['rtpWatch', 'snmp.target', 'snmp.oid']);
    expect(r.settings.ptpMonitor).toBe(false);
    expect(r.settings.snmp).toMatchObject({ enabled: true, target: '', community: 'c', kinds: ['ptp'] });
    expect(r.settings.autoCapture).toMatchObject({ preS: 600, triggers: ['gm'] });
  });

  it('keeps the file, command line values count until someone changes them', () => {
    const dir = tmp();
    const file = join(dir, 'events.json');
    const a = new OpsConfig({ file, start: { ptpMonitor: false, rtpWatch: '239.1.1.1:5004' } });
    expect(a.get()).toMatchObject({ ptpMonitor: false, rtpWatch: '239.1.1.1:5004' });
    expect(existsSync(file)).toBe(false);
    let seen = 0;
    a.on(() => seen++);
    a.update({ autoCapture: { enabled: true, postS: 3 }, snmp: { enabled: true, target: '192.0.2.9:1162' } });
    expect(seen).toBe(1);
    const b = new OpsConfig({ file, start: { ptpMonitor: true } });
    expect(b.get().autoCapture).toMatchObject({ enabled: true, postS: 3 });
    expect(b.get().snmp).toMatchObject({ enabled: true, target: '192.0.2.9:1162' });
    expect(JSON.parse(readFileSync(file, 'utf8')).rtpWatch).toBe('239.1.1.1:5004');
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('pcap ring of the network video inputs (#232)', () => {
  it('the bridge switches the helper through a control file; the helper follows it', () => {
    const dir = tmp();
    const sdp = join(dir, 'net1.sdp');
    const rings = new InputRings({ file: () => sdp });
    expect(rings.args('net1')).toEqual(['--ring-dir', rings.dir('net1'), '--ring-file', `${sdp}.ring`]);
    const made: string[] = [];
    const ctl = followRingFile(`${sdp}.ring`, (w: { seconds: number; mb: number }) => { made.push(`${w.seconds}/${w.mb}`); return { stop: () => made.push('stop') }; });
    ctl.sync();
    expect(ctl.ring).toBe(null);
    rings.set('net1', true, { seconds: 30, mb: 20 });
    expect(rings.active()).toEqual(['net1']);
    ctl.sync();
    expect(made).toEqual(['30/20']);
    ctl.sync();
    expect(made).toEqual(['30/20']);
    rings.set('net1', false);
    ctl.sync();
    expect(made).toEqual(['30/20', 'stop']);
    expect(rings.active()).toEqual([]);
    rmSync(dir, { recursive: true, force: true });
  });

  it('a generated video flow lands in the ring: every datagram, with the group and port of the SDP', async () => {
    const dir = tmp();
    const ringDir = join(dir, 'ring');
    const ring = new RingCapture({ dir: ringDir, seconds: 60 });
    const port = 21000 + Math.floor(Math.random() * 20000);
    const tx = new Sender(videoFlow({ format: 'small' }), { legs: [{ host: '127.0.0.1', port }] });
    const rx = new Receiver(tx.sdp('127.0.0.1'), {
      onRaw: (_i: number, buf: Buffer, rinfo: { address: string; port: number }, leg: { group: string; port: number }) => {
        ring.add(pcapRecord(BigInt(Date.now()) * 1_000_000n, ipv4Udp({ src: rinfo.address, srcPort: rinfo.port, dst: leg.group, dstPort: leg.port, payload: buf })));
      },
    });
    await rx.start();
    await tx.start();
    const until = Date.now() + 4000;
    while (ring.packets < 120 && Date.now() < until) await new Promise((r) => setTimeout(r, 50));
    tx.stop(); rx.stop(); ring.flush();
    const got = readPcap(readRingDir(ringDir)!);
    expect(got.records.length).toBeGreaterThanOrEqual(108);
    const first = got.records[0].data;
    expect(first.readUInt16BE(22)).toBe(port); // UDP destination port
    expect(first[28] >> 6).toBe(2); // RTP version 2 right behind the headers
    ring.stop();
    rmSync(dir, { recursive: true, force: true });
  }, 10000);
});
