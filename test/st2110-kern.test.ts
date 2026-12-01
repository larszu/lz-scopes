// ST 2110 core, second round (#228, #229, #230, #231, #237): RGB and 4:4:4, UHD with several SRD
// headers, 2022-7 for video, external (hardware) receive time stamps, timing for audio/ANC, OUI
// vendor names, GLITS/BLITS, drop-frame ATC, 2022-6 CRC, generator control commands.
// Generated packets only; no real 2110 device involved.
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module
import { VideoAssembler, packPlan, packSamples, pgroupOf, pixelOf } from '../server/st2110/video.mjs';
// @ts-expect-error plain JS module
import { videoFlow, audioFlow, ancFlow, sdiFlow, barsPicture444, timeAddress, dropFrameCount } from '../server/st2110/generator.mjs';
// @ts-expect-error plain JS module
import { Receiver, pktRecord, parsePktRecord, recordReader } from '../server/st2110/receiver.mjs';
// @ts-expect-error plain JS module
import { FlowStats, iatBin, IAT_BINS } from '../server/st2110/timing.mjs';
// @ts-expect-error plain JS module
import { SdiAssembler, crc18, crcWords, lineCrc, buildSdiFrame, sdiGeometry, unpackWords, packWords } from '../server/st2110/sdi.mjs';
// @ts-expect-error plain JS module
import { vendorOf, ouiOf } from '../server/st2110/netif.mjs';
// @ts-expect-error plain JS module
import { GeneratorPool, flowOf } from '../server/st2110/service.mjs';
// @ts-expect-error plain JS module
import { writeSdp } from '../server/st2110/sdp.mjs';
// @ts-expect-error plain JS module
import { FlowReceiver } from '../server/st2110.mjs';
import { validateCommand } from '../server/control.mjs';
import { blitsValue as blitsShared } from '../server/idents.mjs';
import { blitsValue } from '../src/audio/dsp/signals';
import { parseAtc } from '../src/vanc';
import { flowRows, iatBinLabel, timingText } from '../src/st2110Timing';
import { genSpec } from '../src/st2110Gen';
import type { FlowStats as UiFlow, St2110Stats } from '../src/st2110';

type Pkt = { at: number; marker: boolean; ts: number; payload: Buffer };
const feed = (asm: { push: (p: unknown) => void }, pkts: Pkt[], seq0 = 0) => pkts.forEach((p, i) => asm.push({ marker: p.marker, seq: (seq0 + i) & 0xffff, ts: p.ts, payload: p.payload }));
const u16 = (b: Buffer) => new Uint16Array(b.buffer, b.byteOffset, b.length / 2);

describe('ST 2110-20 RGB and 4:4:4 (#228)', () => {
  it('pgroups of ST 2110-20 Table 2/3', () => {
    expect(pgroupOf('RGB', 10)).toEqual({ bytes: 15, pixels: 4 });
    expect(pgroupOf('YCbCr-4:4:4', 12)).toEqual({ bytes: 9, pixels: 2 });
    expect(pgroupOf('YCbCr-4:4:4', 8)).toEqual({ bytes: 3, pixels: 1 });
    expect(pgroupOf('YCbCr-4:2:2', 12)).toEqual({ bytes: 6, pixels: 2 });
    expect(pixelOf('RGB')).toBe('rgb48le');
    expect(pixelOf('YCbCr-4:4:4')).toBe('yuv444p16le');
  });
  it('samples are one MSB-first bit stream: 10 bit 4 samples = 5 octets, 12 bit 2 = 3', () => {
    expect([...packSamples(Uint16Array.of(0x3ff, 0, 0x3ff, 0), 10)]).toEqual([0xff, 0xc0, 0x0f, 0xfc, 0x00]);
    expect([...packSamples(Uint16Array.of(0xabc, 0x123), 12)]).toEqual([0xab, 0xc1, 0x23]);
  });
  for (const depth of [8, 10, 12]) {
    it(`RGB ${depth} bit narrow range → rgb48le full range (white 100 % = 65535, black = 0)`, () => {
      const f = videoFlow({ format: 'small', sampling: 'RGB', depth });
      const out: Buffer[] = [];
      const asm = new VideoAssembler({ width: 192, height: 108, sampling: 'RGB', depth }, (b: Buffer) => out.push(b));
      feed(asm, f.period(5, 0));
      expect(out.length).toBe(1);
      const px = u16(out[0]);
      expect(out[0].length).toBe(192 * 108 * 6);
      expect([px[0], px[1], px[2]]).toEqual([65535, 65535, 65535]); // white bar
      const yellow = Math.floor(192 / 8) + 1; // 75 % yellow: R = G = 0.75, B = 0
      expect(px[yellow * 3 + 2]).toBe(0);
      expect(px[yellow * 3] / 65535).toBeCloseTo(0.75, 2);
      const last = (107 * 192 + 191) * 3; // ramp row ends at 100 %
      expect(px[last]).toBe(65535);
    });
    it(`Y′CbCr 4:4:4 ${depth} bit → yuv444p16le planes Y, Cb, Cr with the code values`, () => {
      const f = videoFlow({ format: 'small', sampling: 'YCbCr-4:4:4', depth, packing: 'block' });
      const out: Buffer[] = [];
      const asm = new VideoAssembler({ width: 192, height: 108, sampling: 'YCbCr-4:4:4', depth }, (b: Buffer) => out.push(b));
      feed(asm, f.period(5, 0));
      const px = u16(out[0]), plane = 192 * 108;
      const want = barsPicture444(192, 108, { sampling: 'YCbCr-4:4:4', depth })(0);
      for (const x of [0, 30, 100, 191]) {
        expect(px[x] >> (16 - depth)).toBe(want[x * 3 + 1]); // Y
        expect(px[plane + x] >> (16 - depth)).toBe(want[x * 3]); // Cb
        expect(px[2 * plane + x] >> (16 - depth)).toBe(want[x * 3 + 2]); // Cr
      }
      expect(asm.srdHeaders).toBeGreaterThan(asm.packets); // block packing: rows end inside packets
    });
  }
  it('a width that is no multiple of the pgroup (10 bit RGB: 4 pixels) keeps the last pixels', () => {
    const asm = new VideoAssembler({ width: 18, height: 16, sampling: 'RGB', depth: 10, fullRange: true }, () => {});
    expect(asm.expectBytes).toBe(5 * 15 * 16); // 18 px → 5 pgroups
  });
});

describe('UHD (#228): several SRD headers per packet, long rows', () => {
  it('block packing fills packets across rows, at most 3 SRDs, never across a field', () => {
    const plan = packPlan({ width: 3840, height: 2160, pgroup: { bytes: 5, pixels: 2 }, mode: 'block' });
    expect(plan.some((p: { srd: unknown[] }) => p.srd.length > 1)).toBe(true);
    expect(Math.max(...plan.map((p: { srd: unknown[] }) => p.srd.length))).toBeLessThanOrEqual(3);
    const bytes = plan.reduce((s: number, p: { srd: { bytes: number }[] }) => s + p.srd.reduce((a, x) => a + x.bytes, 0), 0);
    expect(bytes).toBe(9600 * 2160);
    expect(Math.max(...plan.map((p: { srd: { bytes: number }[] }) => 12 + 2 + 6 * p.srd.length + p.srd.reduce((a, x) => a + x.bytes, 0)))).toBeLessThanOrEqual(1460);
    const i = packPlan({ width: 3840, height: 2160, interlace: true, pgroup: { bytes: 5, pixels: 2 }, mode: 'block' });
    expect(i.filter((p: { marker: boolean }) => p.marker).length).toBe(2);
  });
  it('2160p 4:2:2 10 bit frame arrives complete (rows of 9600 octets, 32-bit extended sequence)', () => {
    const f = videoFlow({ format: '2160p25', packing: 'block' });
    let frames = 0;
    const asm = new VideoAssembler({ width: 3840, height: 2160, sampling: 'YCbCr-4:2:2', depth: 10 }, () => { frames++; });
    // start just below the 16-bit wrap: the extended sequence number carries on
    const pkts = f.period(1, 0) as Pkt[];
    pkts.forEach((p, i) => { const seq = 65000 + i; p.payload.writeUInt16BE((seq >>> 16) & 0xffff, 0); asm.push({ marker: p.marker, seq: seq & 0xffff, ts: p.ts, payload: p.payload }); });
    expect(frames).toBe(1);
    expect(asm.broken).toBe(0);
    expect(asm.malformed).toBe(0);
  });
});

/** A receiver without sockets: packets come in through ingest(). */
const offline = (sdp: string, onFrame: (b: Buffer) => void = () => {}) => new Receiver(sdp, { ingest: true, onFrame, clock: { epochSec: 0, now: () => 0, source: 'test' } });
const rtpOf = (p: Pkt, seq: number) => {
  const h = Buffer.alloc(12);
  h[0] = 0x80; h[1] = (p.marker ? 0x80 : 0) | 96; h.writeUInt16BE(seq & 0xffff, 2); h.writeUInt32BE(p.ts >>> 0, 4); h.writeUInt32BE(1, 8);
  return Buffer.concat([h, p.payload]);
};

describe('ST 2022-7 for video (#230)', () => {
  const f = videoFlow({ format: 'small' });
  const sdp = writeSdp({ legs: [{ group: '239.10.0.1', port: 5004 }, { group: '239.20.0.1', port: 5004 }], flow: f });
  it('the second leg fills what the first lost; path offset, PD and class like for sound', () => {
    let frames = 0;
    const rx = offline(sdp, () => { frames++; });
    const pkts = f.period(10, 0) as Pkt[];
    pkts.forEach((p, i) => {
      const t = p.at;
      if (i !== 30) rx.ingest(0, rtpOf(p, i), t, 'software');
      rx.ingest(1, rtpOf(p, i), t + 0.002, 'software'); // B 2 ms later
    });
    expect(frames).toBe(1);
    const st = rx.status();
    expect(st.secondaryUsed).toBe(1);
    expect(st.flow.dup.offsetMs).toBeCloseTo(2, 3);
    expect(st.flow.dup.class).toBe('A');
    expect(st.flow.essence).toBe('video20');
    expect(st.flow.paths.map((p: { dest: string }) => p.dest)).toEqual(['239.10.0.1', '239.20.0.1']);
  });
});

describe('external receive time stamps (#229/#231 interface for a native helper)', () => {
  it('PKT records round-trip and mark the timing as hardware', () => {
    const f = videoFlow({ format: 'small' });
    const sdp = writeSdp({ legs: [{ group: '239.10.0.1', port: 5004 }], flow: f });
    const rx = offline(sdp);
    const recs: Buffer[] = [];
    (f.period(10, 0) as Pkt[]).forEach((p, i) => {
      const sec = Math.floor(p.at), ns = Math.round((p.at - sec) * 1e9);
      const body = pktRecord({ leg: 0, hardware: true, sec, ns, datagram: rtpOf(p, i) });
      const head = Buffer.alloc(8); head.write('PKT ', 0, 'ascii'); head.writeUInt32LE(body.length, 4);
      recs.push(head, body);
    });
    const all = Buffer.concat(recs);
    const read = recordReader((tag: string, body: Buffer) => {
      const r = parsePktRecord(body);
      expect(tag).toBe('PKT ');
      rx.ingest(r.leg, r.datagram, r.sec + r.ns / 1e9, r.hardware ? 'hardware' : 'software');
    });
    read(all.subarray(0, 1000)); read(all.subarray(1000)); // split across chunks
    const st = rx.status();
    expect(st.frames).toBe(1);
    expect(st.timing.timestamps).toBe('hardware');
    expect(st.timing.packets).toBe(108);
  });
});

describe('packet timing of every flow (#229)', () => {
  it('IAT classes per second and RFC 3550 jitter', () => {
    expect(iatBin(0.5)).toBe(0);
    expect(iatBin(1)).toBe(1);
    expect(iatBin(1000)).toBe(10);
    expect(iatBin(1e6)).toBe(IAT_BINS - 1);
    expect(iatBinLabel(10)).toBe('1.024 ms');
    const s = new FlowStats({ clock: 48000 });
    // 1 ms packets of 48 samples, perfectly spaced: jitter 0; then one 3 ms late
    for (let i = 0; i < 1500; i++) s.packet(i * 0.001 + (i === 1200 ? 0.003 : 0), { seq: i, ts: i * 48, marker: false }, 300);
    const st = s.status();
    expect(st.history.length).toBe(1);
    const sec = st.history[0];
    expect(sec.iat.reduce((a: number, b: number) => a + b, 0)).toBe(999);
    expect(sec.iat[10]).toBeGreaterThan(990); // 1 ms → class 512 µs … 1.024 ms
    expect(st.jitterMs).toBeGreaterThan(0);
  });
  it('audio and ANC flows carry the same timing block', () => {
    const r = new FlowReceiver({ essence: 'audio30', encoding: 'L24', clock: 48000, channels: 2, fmtp: {}, pt: null, paths: [{ dest: '239.1.1.1', port: 5004, source: '' }] }, {});
    const a = audioFlow({ channels: 2 });
    for (let n = 0; n < 50; n++) {
      const p = a.period(n, 0)[0] as Pkt;
      r.onPacket(0, rtpOf(p, n), { address: '192.0.2.1' }, n);
    }
    const st = r.status();
    expect(st.timing.packets).toBe(50);
    expect(st.timing.iatUs.mean).toBeCloseTo(1000, 0);
    expect(st.timing.timestamps).toBe('software');
  });
  it('panel rows: verdict, values, 2022-7, software note', () => {
    const flow = {
      essence: 'video20', encoding: 'YCbCr-4:2:2 10 bit', clock: 90000, channels: 0, paths: [{ dest: '239.1.1.1', port: 5004, source: '' }],
      packets: 100, badRtp: 0, ptMismatch: 0, payloadErrors: 0, ssrcChanges: 0, lost: 0, reordered: 0, jitterMs: 0.1, dup: null,
      timing: {
        timestamps: 'software', packets: 100, bytes: 1, lost: 2, reordered: 0, duplicates: 0, iatUs: { mean: 370, min: 3, max: 900, n: 99 }, packetRate: { mean: 2700, min: 2700, max: 2700, n: 1 },
        bitRate: { mean: 2e7, min: 2e7, max: 2e7, n: 1 }, burstiness: { mean: 2, min: 1, max: 3, n: 1 }, history: [], npackets: 108, tp: '2110TPN',
        model: { cmax: 4, vrxFull: 8, troffsetUs: 763, trsNs: 355000, tdrainNs: 1 }, cinst: { max: 9, perSecond: null }, vrx: { mean: 1, min: 1, max: 1, n: 1 }, latePackets: 0,
        rtpOffsetUs: null, firstPacketMarginUs: null, pathDelayUs: null, verdict: { cinst: false, vrx: true },
      },
    } as unknown as UiFlow;
    const rows = flowRows(flow);
    expect(rows[0].text).toContain('2110-20');
    expect(rows.find((r) => r.text.startsWith('CINST'))?.kind).toBe('bad');
    expect(rows.find((r) => r.text.startsWith('VRX'))?.kind).toBe('ok');
    expect(rows.some((r) => r.kind === 'warn')).toBe(true); // 2 lost
    expect(timingText({ flows: [flow], audioGaps: 0, audioSent: 0, capture: null } as St2110Stats)).toContain('CINST max 9 / CMAX 4');
  });
});

describe('OUI vendor names (#231)', () => {
  it('bundled IEEE selection: MA-L, MA-M, PTP clock identities', () => {
    expect(vendorOf('EC-46-70')).toBe('Meinberg');
    expect(vendorOf('ec4670fffe012345')).toBe('Meinberg'); // EUI-64 clock identity from a MAC
    expect(vendorOf('7c:2e:0d:11:22:33')).toBe('Blackmagic Design');
    expect(vendorOf('40-A3-6B-A1-23-45')).toBe('Embrionix'); // MA-M 40-A3-6B-A
    expect(vendorOf('40-A3-6B-B1-23-45')).toBeNull();
    expect(vendorOf('02-00-00-00-00-01')).toBeNull();
    expect(ouiOf('ec4670fffe012345')).toBe('EC-46-70');
  });
});

describe('generator (#237): GLITS, BLITS, drop-frame ATC, 2022-6 CRC, control commands', () => {
  it('BLITS is the same function in the UI and the bridge', () => {
    for (const t of [0.1, 1.7, 5.0, 9.9, 11.0]) for (let ch = 0; ch < 6; ch++) expect(blitsValue(ch, t)).toBe(blitsShared(ch, t));
  });
  it('GLITS: L off for the first 250 ms of the 4 s cycle, R off twice', () => {
    const a = audioFlow({ channels: 2, signal: 'glits' });
    const peak = (n: number, ch: number) => { const b = a.period(n, 0)[0].payload as Buffer; let m = 0; for (let s = 0; s < 48; s++) m = Math.max(m, Math.abs(b.readIntBE((s * 2 + ch) * 3, 3))); return m; };
    expect(peak(100, 0)).toBe(0); // 0.1 s: L off
    expect(peak(100, 1)).toBeGreaterThan(0);
    expect(peak(600, 1)).toBe(0); // 0.6 s: R off
    expect(peak(1100, 1)).toBe(0); // 1.1 s: R off again
    expect(peak(2000, 0)).toBeGreaterThan(0);
  });
  it('BLITS on 6 channels: SDP says channel order 51, first burst on L only', () => {
    const a = audioFlow({ channels: 6, signal: 'blits' });
    expect(writeSdp({ legs: [{ group: '239.1.1.1', port: 5004 }], flow: a })).toContain('channel-order=SMPTE2110.(51)');
    const b = a.period(100, 0)[0].payload as Buffer; // 0.1 s into the cycle
    const peak = (ch: number) => { let m = 0; for (let s = 0; s < 48; s++) m = Math.max(m, Math.abs(b.readIntBE((s * 6 + ch) * 3, 3))); return m; };
    expect(peak(0)).toBeGreaterThan(0);
    expect([1, 2, 3, 4, 5].map(peak)).toEqual([0, 0, 0, 0, 0]);
  });
  it('drop-frame counting (ST 12-1): minute 1 starts at frame 02, minute 10 at 00', () => {
    expect(dropFrameCount(1800)).toBe(1802);
    expect(dropFrameCount(17982)).toBe(18000);
    expect(parseAtc(timeAddress(1800, 30, true).map((n: number) => n << 4))?.tc).toBe('00:01:00;02');
    expect(parseAtc(timeAddress(17982, 30, true).map((n: number) => n << 4))?.tc).toBe('00:10:00;00');
    // 59.94: frame pairs, the second of a pair flagged
    expect(parseAtc(timeAddress(3601, 60, true).map((n: number) => n << 4))?.tc).toBe('00:01:00;02');
    const f = ancFlow({ rate: { num: 30000, den: 1001 } });
    expect(f.dropFrame).toBe(true);
    expect(() => ancFlow({ rate: { num: 24000, den: 1001 } })).toThrow();
  });
  it('2022-6 line CRC (ST 292-1 CRC-18): generator and receiver agree, a flipped word is found', () => {
    const g = sdiGeometry(0x30, 0x12, 0x01);
    const words = buildSdiFrame(g, () => new Uint16Array(2560).fill(512));
    const c = lineCrc(words, g, 100);
    const [y0, y1] = crcWords(c.y);
    expect([words[100 * g.wordsPerLine + 13], words[100 * g.wordsPerLine + 15]]).toEqual([y0, y1]);
    expect(crcWords(0x3ffff)).toEqual([0x1ff, 0x1ff]); // b9 = NOT b8
    expect(crc18(Uint16Array.of(0), 0, 1)).toBe(0);
    const f = sdiFlow({ frame: 0x30, frate: 0x12 });
    const bad = (f.period(1, 0) as Pkt[]).map((p) => ({ ...p, payload: Buffer.from(p.payload) }));
    // flip one active word (line block 300, word 2000: active picture, covered by the CRC; HANC is not)
    const byte = ((300 * g.wordsPerLine + 2000) * 10) / 8;
    bad[Math.floor(byte / 1376)].payload[8 + (byte % 1376)] ^= 0x10;
    const metas: { crcErrors: number }[] = [];
    const asm = new SdiAssembler({ onFrame: (_b: Buffer, m: { crcErrors: number }) => metas.push(m) });
    feed(asm, bad);
    expect(metas[0].crcErrors).toBeGreaterThan(0);
    expect(unpackWords(packWords(Uint16Array.of(1, 2, 3, 4)), 4)).toEqual(Uint16Array.of(1, 2, 3, 4));
  });
  it('control commands st2110.gen.* are validated and run in the bridge pool', async () => {
    expect(validateCommand({ cmd: 'st2110.gen.list' }).ok).toBe(true);
    expect(validateCommand({ cmd: 'st2110.gen.stop', id: 'x' }).ok).toBe(false);
    expect(validateCommand({ cmd: 'st2110.gen.start', kind: 'audio', host: '239.1.1.1', port: 80 }).ok).toBe(false);
    expect(validateCommand({ cmd: 'st2110.gen.start', kind: 'anc', host: '239.1.1.1', port: 5004, fps: '23.976' }).ok).toBe(false);
    const states: number[] = [];
    const pool = new GeneratorPool({ onState: () => states.push(1) });
    const port = 30000 + Math.floor(Math.random() * 20000);
    const g = await pool.control({ cmd: 'st2110.gen.start', kind: 'audio', host: '127.0.0.1', port, signal: 'blits', channels: 6 });
    expect(g.label).toBe('ST 2110-30 6 ch BLITS');
    expect((await pool.control({ cmd: 'st2110.gen.list' }))[0]).toMatchObject({ id: g.id, running: true, kind: 'audio' });
    await pool.control({ cmd: 'st2110.gen.stop' });
    expect(pool.brief()[0].running).toBe(false);
    await expect(pool.control({ cmd: 'st2110.gen.start', id: 'gen99' })).rejects.toThrow(/gen99/);
    expect(states.length).toBeGreaterThan(1);
    pool.stopAll();
    expect(flowOf({ kind: 'anc', fps: '59.94' }).dropFrame).toBe(true);
    expect(flowOf({ kind: 'video', format: 'small', sampling: 'RGB', depth: 12 }).sampling).toBe('RGB');
    expect(() => flowOf({ kind: 'video', sampling: 'YCbCr-4:2:0' })).toThrow();
  });
  it('the generator dialog builds the POST body', () => {
    expect(genSpec({ kind: 'audio', dest: '239.100.0.2:5006', dest2: '239.200.0.2', signal: 'glits', channels: '2' })).toEqual({ kind: 'audio', host: '239.100.0.2', port: 5006, host2: '239.200.0.2', signal: 'glits', channels: 2 });
    expect(genSpec({ kind: 'video', dest: '239.100.0.1:5004', format: '2160p50', sampling: 'RGB', depth: '12', packing: 'block' })).toMatchObject({ format: '2160p50', sampling: 'RGB', depth: 12, packing: 'block' });
    expect(() => genSpec({ kind: 'video', dest: 'nope' })).toThrow();
  });
});
