// Per-frame ancillary decoders (#235): CEA-608, CEA-708, SCTE 104 reassembly, OP-42 VBI slicer,
// the per-source ancillary stream with its sync, and the bridge's ANCF/VBIL records. Packets come
// from test/fixtures/ancgen.mjs (built from the layouts, not captured – #116).
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Cea608Decoder, Cea608Field } from '../src/cea608';
import { Dtvcc708Decoder } from '../src/cea708';
import { parseCdp, parseScte104, Scte104Assembler } from '../src/anc';
import { sliceTeletext } from '../src/vbi';
import { TeletextDecoder } from '../src/teletext';
import { AncState, isCaptionPick } from '../src/ancStream';
import { AncSync } from '../src/ancSync';
// @ts-expect-error plain JS module
import * as g from './fixtures/ancgen.mjs';
// @ts-expect-error plain JS module
import { startHelperStream, vbiMessage } from '../server/helper-input.mjs';
// @ts-expect-error plain JS module
import { applyDecodeOverride, deviceOptions } from '../server/devices.mjs';
// @ts-expect-error plain JS module
import { decodeParams, outputSize } from '../server/index.mjs';

type Pair = [number, number];
const feed = (d: Cea608Decoder, field: 1 | 2, pairs: Pair[], at = 0) => pairs.forEach(([a, b], i) => d.push(field, a, b, at + i));

describe('CEA-608', () => {
  it('pop-on: text goes to the hidden memory and shows on EOC', () => {
    const d = new Cea608Decoder();
    feed(d, 1, g.popon608('HELLO WORLD', { row: 14 }));
    expect(d.channel(1).text()).toBe('');
    feed(d, 1, g.cmd608(g.EOC), 100);
    expect(d.channel(1).rows()).toEqual([{ row: 14, text: 'HELLO WORLD' }]);
    expect(d.channel(1).mode).toBe('popon');
    expect(d.channel(1).changedAt).toBe(100);
    // the repeated control code counts once: EOC twice would swap back
    expect(d.fields[0].log.filter((e) => e.text === 'CC1 EOC')).toHaveLength(1);
    feed(d, 1, g.cmd608(g.EDM), 200);
    expect(d.channel(1).text()).toBe('');
  });
  it('roll-up: RU2 keeps two rows, CR scrolls', () => {
    const d = new Cea608Decoder();
    feed(d, 1, [...g.cmd608(g.RU2), ...g.pac608(15), ...g.text608('ONE'), ...g.cmd608(g.CR), ...g.text608('TWO'), ...g.cmd608(g.CR), ...g.text608('THREE')]);
    expect(d.channel(1).rows()).toEqual([{ row: 14, text: 'TWO' }, { row: 15, text: 'THREE' }]);
    expect(d.channel(1).mode).toBe('rollup');
  });
  it('CC3 lives in field 2, CC2 is selected by the channel bit', () => {
    const d = new Cea608Decoder();
    feed(d, 2, [...g.popon608('THIRD', { channel: 3 }), ...g.cmd608(g.EOC, 3)]);
    feed(d, 1, [...g.popon608('SECOND', { channel: 2 }), ...g.cmd608(g.EOC, 2)]);
    expect(d.channel(3).text()).toBe('THIRD');
    expect(d.channel(2).text()).toBe('SECOND');
    expect(d.channel(1).text()).toBe('');
  });
  it('special and extended characters (extended replaces the character before)', () => {
    const d = new Cea608Decoder();
    feed(d, 1, [...g.cmd608(0x29), ...g.pac608(15), ...g.text608('A'), [g.odd(0x11), g.odd(0x37)], ...g.text608('u'), [g.odd(0x13), g.odd(0x31)]]);
    expect(d.channel(1).text()).toBe('A♪ä');
  });
  it('coding errors: parity, unknown codes, invalid PAC – logged and counted', () => {
    const f = new Cea608Field(1);
    f.push(0x14, 0x2f, 1); // 14h has even parity → bad first byte
    f.push(g.odd(0x10), g.odd(0x60), 2); // PAC row 11 does not exist with b5 set
    f.push(g.odd(0x41), 0x42, 3); // second character with bad parity → block
    expect(f.stats.parityErrors).toBe(2);
    expect(f.stats.unknown).toBe(1);
    expect(f.log.filter((e) => e.error).map((e) => e.text)).toEqual(['CC1 parity error 14 2F', 'CC1 invalid PAC 10 60', 'CC1 parity error in character 42']);
  });
  it('XDS in field 2 is skipped', () => {
    const f = new Cea608Field(2);
    f.push(g.odd(0x01), g.odd(0x03), 0); f.push(g.odd(0x41), g.odd(0x42), 1); f.push(g.odd(0x0f), g.odd(0x20), 2);
    expect(f.stats.xds).toBe(1);
    expect(f.ch[0].text()).toBe('');
  });
});

describe('CEA-708', () => {
  const run = (d: Dtvcc708Decoder, triplets: [2 | 3, number, number][], at = 0) => triplets.forEach(([t, a, b]) => d.push(t, a, b, at));
  it('define window, text, display: the service shows the text', () => {
    const d = new Dtvcc708Decoder();
    run(d, g.dtvcc708(1, [...g.df708(0, { cols: 20 }), ...g.text708('HELLO 708')], 0));
    expect(d.service(1).text()).toBe('');
    run(d, g.dtvcc708(1, g.DSW(1), 1), 5);
    expect(d.service(1).text()).toBe('HELLO 708');
    expect(d.service(1).changedAt).toBe(5);
    expect(d.stats).toMatchObject({ packets: 2, sequenceGaps: 0, errors: 0 });
    expect(d.log.map((e) => e.text)).toEqual(['S1 DF0 1×20 anchor 70/0', 'S1 DSW 01']);
  });
  it('CR moves to the next row, scrolls in a full window; a second service stays apart', () => {
    const d = new Dtvcc708Decoder();
    run(d, g.dtvcc708(1, [...g.df708(0, { rows: 2, cols: 10, visible: true }), ...g.text708('A'), 0x0d, ...g.text708('B'), 0x0d, ...g.text708('C')], 0));
    run(d, g.dtvcc708(2, [...g.df708(1, { visible: true }), ...g.text708('OTHER')], 1));
    expect(d.service(1).text()).toBe('B\nC');
    expect(d.service(2).text()).toBe('OTHER');
  });
  it('coding errors: sequence gap, text without a window, block beyond the packet', () => {
    const d = new Dtvcc708Decoder();
    run(d, g.dtvcc708(1, g.text708('X'), 0));
    run(d, g.dtvcc708(1, g.text708('Y'), 2));
    expect(d.stats.sequenceGaps).toBe(1);
    expect(d.log.filter((e) => e.error).map((e) => e.text)).toEqual(['S1 text without a defined window', 'DTVCC sequence 0 → 2', 'S1 text without a defined window']);
    // header says 10 bytes of block, the packet holds 4
    run(d, [[3, (3 << 6) | 3, (1 << 5) | 10], [2, 0x41, 0x42], [2, 0x43, 0x44]]);
    expect(d.stats.blockErrors).toBe(1);
  });
  it('the CDP hands the DTVCC triplets on in order', () => {
    const tr = g.dtvcc708(1, [...g.df708(0, { visible: true }), ...g.text708('CDP')]);
    const c = parseCdp(g.cdp({ dtvcc: tr, count: 12 }))!;
    expect(c.checksumOk).toBe(true);
    expect(c.dtvccData).toEqual(tr);
  });
});

describe('SCTE 104 over several packets', () => {
  it('joins the parts and parses the whole message', () => {
    const msg = g.scte104Splice({ eventId: 99, pad: 3 });
    const parts = g.st2010(msg, 30);
    expect(parts.length).toBeGreaterThan(2);
    expect(parseScte104(parts[0])!.truncated).toBe(true);
    const a = new Scte104Assembler();
    const got = parts.map((p: number[], i: number) => a.push(p, i));
    expect(got.slice(0, -1).every((x: unknown) => x === null)).toBe(true);
    const done = got[got.length - 1]!;
    expect(done.packets).toBe(parts.length);
    expect(done.message.truncated).toBe(false);
    expect(done.message.ops.map((o: { name: string }) => o.name)).toEqual(['splice_request', 'splice_null', 'proprietary_command', 'proprietary_command', 'proprietary_command']);
    expect(done.message.ops[0].splice?.eventId).toBe(99);
  });
  it('a continuation without its start and a duplicate are counted, not parsed', () => {
    const a = new Scte104Assembler();
    const parts = g.st2010(g.scte104Splice(), 20);
    expect(a.push(parts[1], 0)).toBeNull();
    expect(a.orphans).toBe(1);
    expect(a.push([0x09, ...g.scte104Splice()], 1)).toBeNull();
    expect(a.duplicates).toBe(1);
    expect(a.push([0x08, ...g.scte104Splice()], 2)?.message.ops[0].name).toBe('splice_request');
  });
});

describe('OP-42 teletext from SD VBI lines', () => {
  it('slices the waveform back into the 42 bytes, at any phase', () => {
    const pkt = g.ttPacket(8, 21, g.text40('SUBTITLE FROM VBI'));
    for (const start of [2, 10, 19.4]) {
      const s = sliceTeletext(g.ttWaveform(pkt, { start }))!;
      expect(s.bytes).toEqual(pkt);
      expect(Math.abs(s.start - start)).toBeLessThan(1);
    }
  });
  it('a late run-in loses the last bits past the active line: the rest of the row reads', () => {
    const s = sliceTeletext(g.ttWaveform(g.ttPacket(8, 21, g.text40('LATE START'.padEnd(39, ' ') + 'Z')), { start: 30 }))!;
    const d = new TeletextDecoder();
    d.push(g.ttHeader(8, 0x88), 0); d.push(s.bytes, 1);
    expect(d.current()!.rows[0].text.startsWith('LATE START')).toBe(true);
    expect(s.bytes.slice(0, 40)).toEqual(g.ttPacket(8, 21, g.text40('LATE START')).slice(0, 40));
  });
  it('a black line, a flat grey line and a line without framing code are no teletext', () => {
    expect(sliceTeletext(new Uint8Array(720).fill(16))).toBeNull();
    expect(sliceTeletext(new Uint8Array(720).fill(120))).toBeNull();
    const noise = Uint8Array.from({ length: 720 }, (_, i) => (i % 7 < 3 ? 16 : 180));
    expect(sliceTeletext(noise)).toBeNull();
  });
  it('the existing teletext decoder reads the sliced page', () => {
    const d = new TeletextDecoder();
    d.push(sliceTeletext(g.ttWaveform(g.ttHeader(8, 0x88)))!.bytes, 1);
    d.push(sliceTeletext(g.ttWaveform(g.ttPacket(8, 21, g.text40('  OP-42 LINE'))))!.bytes, 2);
    expect(d.current()).toMatchObject({ page: '888', rows: [{ row: 21, text: 'OP-42 LINE' }] });
    expect(d.current('801')).toBeNull();
  });
});

describe('ancillary sync', () => {
  it('pairs events with flash and beep: + = ancillary data early', () => {
    const s = new AncSync();
    const flashes = [1, 2, 3], beeps = [1.01, 2.01, 3.01];
    for (const f of flashes) { s.add('caption', f + 0.08); s.add('timecode', f); s.add('caption', f + 0.12); /* within 0.3 s: counts once */ }
    const r = s.result({ flashes, beeps });
    expect(r.map((x) => x.kind)).toEqual(['caption', 'timecode']);
    expect(r[0].events).toBe(3);
    expect(r[0].video!.medianMs).toBeCloseTo(-80, 6);
    expect(r[0].audio!.medianMs).toBeCloseTo(-70, 6);
    expect(r[1].video!.medianMs).toBeCloseTo(0, 6);
    expect(s.result(null)[0].video).toBeNull();
  });
});

describe('per-frame ancillary stream of a source', () => {
  it('decodes the frames of the simulated helper: captions, time code, SCTE 104, teletext, sync events', () => {
    const a = new AncState();
    const msg = g.scte104Splice({ eventId: 7 });
    let seq = 0;
    for (let k = 0; k < 50; k++) {
      const f = k % 25, pts = k * 0.04, f1: Pair[] = [];
      const next = g.popon608('ON AIR');
      if (f >= 4 && f - 4 < next.length) f1.push(next[f - 4]);
      if (f === 2) f1.push(...g.cmd608(g.EOC));
      const tc = { h: 10, m: 0, s: Math.floor(k / 25), f };
      const packets = [
        { did: 0x61, sdid: 0x01, line: 9, data: g.hex(g.cdp({ f1, seq: seq++, tc })) },
        { did: 0x60, sdid: 0x60, line: 9, data: g.hex(g.atc(tc)) },
      ];
      if (k === 25) for (const p of g.st2010(msg, 20)) packets.push({ did: 0x41, sdid: 0x07, line: 13, data: g.hex(p) });
      if (k === 27) packets.push({ did: 0x43, sdid: 0x02, line: 12, data: g.hex(g.op47([g.ttHeader(8, 0x01), g.ttPacket(8, 22, g.text40('TELETEXT'))])) });
      a.pushFrame(packets, pts, 1000 + k);
    }
    expect(a.frames).toBe(50);
    expect(a.atc).toBe('10:00:01:24');
    expect(a.cdpBad + a.cdpSeqGaps).toBe(0);
    expect(a.cc608.channel(1).text()).toBe('ON AIR');
    expect(a.scteMessages).toHaveLength(1);
    expect(a.scteMessages[0].message.ops[0].splice?.eventId).toBe(7);
    expect(a.captions('cc1')).toMatchObject({ kind: '608', lines: [{ row: 14, text: 'ON AIR' }] });
    expect(a.captions('tt:801')).toMatchObject({ kind: 'teletext', label: 'TTX 801', lines: [{ row: 22, text: 'TELETEXT' }] });
    expect(a.captions('off')).toBeNull();
    // events: caption on frame 27 (the first EOC with text), time code on frames 0 and 25, SCTE 104 on 25
    const r = a.sync.result({ flashes: [0, 1], beeps: [] });
    expect(Object.fromEntries(r.map((x) => [x.kind, x.video?.medianMs]))).toEqual({ caption: expect.closeTo(-80, 6), timecode: 0, signal: 0 });
    expect(a.live(1000 + 49 + 100)).toBe(true);
    expect(a.live(1000 + 49 + 5000)).toBe(false);
  });
  it('708 services on the picture: window anchor → row/column', () => {
    const a = new AncState();
    a.pushFrame([{ did: 0x61, sdid: 0x01, line: 9, data: g.hex(g.cdp({ dtvcc: g.dtvcc708(2, [...g.df708(3, { visible: true, anchorV: 74, anchorH: 0 }), ...g.text708('BOTTOM')]) })) }], 0.04, 0);
    expect(a.captions('s2')).toMatchObject({ kind: '708', lines: [{ row: 14, col: 0, text: 'BOTTOM' }] });
    expect(a.log().map((e) => e.text)).toContain('S2 DF3 1×32 anchor 74/0 visible');
  });
  it('raw VBI lines feed the teletext decoder', () => {
    const a = new AncState();
    const b64 = (y: Uint8Array) => Buffer.from(y).toString('base64');
    a.pushVbi([{ line: 7, data: b64(g.ttWaveform(g.ttHeader(8, 0x88))) }, { line: 8, data: g.ttWaveform(g.ttPacket(8, 20, g.text40('VBI TEXT'))) }, { line: 30, data: g.ttWaveform(g.ttHeader(1, 0)) }], 0, 0);
    expect(a.vbiLines).toBe(3);
    expect(a.vbiTeletext).toBe(2); // line 30 is no teletext line
    expect(a.captions('tt')).toMatchObject({ label: 'TTX 888', lines: [{ row: 20, text: 'VBI TEXT' }] });
  });
  it('caption picks', () => {
    for (const v of ['off', 'cc4', 's6', 'tt', 'tt:801', 'tt:8A1']) expect(isCaptionPick(v)).toBe(true);
    for (const v of ['cc5', 's7', 'tt:999', 'tt:80', 'x']) expect(isCaptionPick(v)).toBe(false);
  });
});

describe('bridge: ANCF and VBIL records', () => {
  it('VBIL keeps only lines with swing, base64 luma', () => {
    const m = vbiMessage(g.vbil(48000, [{ line: 7, y: g.ttWaveform(g.ttHeader(8, 0x88)) }, { line: 9, y: new Uint8Array(720).fill(16) }]));
    expect(m.type).toBe('vbi');
    expect(m.pts).toBe(1);
    expect(m.lines.map((l: { line: number }) => l.line)).toEqual([7]);
    expect(Buffer.from(m.lines[0].data, 'base64')).toHaveLength(720);
    expect(vbiMessage(Buffer.concat([g.vbil(0, []), Buffer.from([7, 0, 200, 0])]))).toBeNull();
  });
  it('the helper stream forwards ANCF as {type:anc} with the stream time in s and VBIL as {type:vbi}', async () => {
    const fake = fileURLToPath(new URL('./fixtures/fake-helper.mjs', import.meta.url));
    const msgs: Record<string, unknown>[] = [];
    await new Promise<void>((done) => {
      const ws = Object.assign(new EventEmitter(), {
        OPEN: 1, readyState: 1, bufferedAmount: 0,
        send(d: Buffer | string) { if (typeof d === 'string') msgs.push(JSON.parse(d)); },
        close() { ws.readyState = 3; ws.emit('close'); done(); },
      });
      startHelperStream(ws, { bin: process.execPath, args: [fake, '--anc'], label: 'DeckLink', params: new URLSearchParams(''), ctx: { ffmpeg: 'ffmpeg', fail: () => ws.close(), outputSize, decodeParams, applyDecodeOverride, deviceOptions } });
    });
    const anc = msgs.filter((m) => m.type === 'anc');
    expect(anc).toHaveLength(1);
    expect(anc[0].pts).toBe(0.04);
    expect((anc[0].packets as { did: number }[])[0].did).toBe(0x61);
    const vbi = msgs.filter((m) => m.type === 'vbi');
    expect(vbi).toHaveLength(1);
    expect(vbi[0]).toMatchObject({ pts: 0.08, lines: [{ line: 7 }] });
  });
});
