import { describe, expect, it } from 'vitest';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { gzipSync, gunzipSync } from 'node:zlib';
import { buildDolbyEHeader, dolbyEPrograms, parseDolbyE } from '../src/audio/dsp/dolbye';
import { S337Detector, burstName, eac3Extension, emdfPayloadIds, parseDolbyBsi, wordBytes } from '../src/audio/dsp/s337';
import { AvSyncMeter, matchAv, pathDelays } from '../src/audio/dsp/avsync';
import { DEFAULT_GEN, ToneGenerator } from '../src/audio/dsp/signals';
import { dolbyEKey, dolbyEPairs, pairPcm } from '../src/audio/dolbyeLink';
import { ROOM_LAYOUTS, roomLayout, speaker } from '../src/audio/roomPanel';
import { FFMPEG_LAYOUTS } from '../src/audio/dsp/layouts';
import { avCodeBits, avCodeCells, avCodeValue, avTone, avUnwrap, readAvCode, readAvTone } from '../server/avcode.mjs';
import { SadmAssembler, decodeSadm, parseSadmXml, sadmLine, sniffSadm } from '../server/sadm.mjs';
// @ts-expect-error plain JS module without declarations
import { DolbyEDecoder, parseDolbyEBanner, parseDolbyEUrl, dolbyEArgs } from '../server/dolbye.mjs';
// @ts-expect-error plain JS module without declarations
import { AudioMerger } from '../server/st2110/merge.mjs';
// @ts-expect-error plain JS module without declarations
import { audioFlow, avPicture, utcSecond } from '../server/st2110/generator.mjs';
// @ts-expect-error plain JS module without declarations
import { parseSt2110Url } from '../server/sdp.mjs';

// #234 / #236 (Sendeton): fixtures built from the layouts cited in the modules, not captured from
// real Dolby E, E-AC-3 + JOC or S-ADM material.

const fs = 48000;
/** MSB-first bit writer → bytes */
function bits(fields: [number, number][]): number[] {
  const out: number[] = [];
  let acc = 0, n = 0;
  for (const [v, w] of fields) for (let i = w - 1; i >= 0; i--) { acc = (acc << 1) | (Math.floor(v / 2 ** i) % 2); if (++n === 8) { out.push(acc); acc = 0; n = 0; } }
  if (n) out.push(acc << (8 - n));
  return out;
}
const f24 = (w24: number) => ((w24 << 8) >> 8) / 8388608;

describe('Dolby E frame header (#234)', () => {
  for (const b of [16, 20, 24] as const) {
    it(`${b}-bit mode, scrambled with a key: program configuration and frame rate`, () => {
      const w = buildDolbyEHeader({ bits: b, config: 0, frCode: 3, key: 0x5a5a & ((1 << b) - 1) });
      expect(parseDolbyE(w, b)).toMatchObject({ bits: b, keyed: true, config: 0, programs: '5.1+2', nbPrograms: 2, channels: 8, fps: 25 });
    });
  }
  it('unkeyed 7.1, 29.97; wrong sync → null', () => {
    expect(parseDolbyE(buildDolbyEHeader({ bits: 20, config: 22, frCode: 4 }), 20)).toMatchObject({ programs: '7.1', channels: 8, fps: 29.97, keyed: false });
    expect(parseDolbyE([0x1234, 0, 0, 0], 16)).toBeNull();
  });
  it('programs of a configuration with their channel ranges', () => {
    expect(dolbyEPrograms(0)).toEqual([{ name: '5.1', from: 0, count: 6 }, { name: '2', from: 6, count: 2 }]);
    expect(dolbyEPrograms(3).map((p) => p.count)).toEqual([4, 2, 2]);
  });
  it('the detector reads the header from a 20-bit burst on channels 3/4', () => {
    const payload = buildDolbyEHeader({ bits: 20, config: 12, frCode: 3, key: 0x12345 });
    const N = 4000, A = new Float32Array(N), B = new Float32Array(N);
    const sh = 4, pc = (28 | (1 << 5)) << 4;
    for (let s = 0; s + 2 + payload.length < N; s += 1920) {
      A[s] = f24(0x6f872 << sh); B[s] = f24(0x54e1f << sh);
      A[s + 1] = f24(pc << sh); B[s + 1] = f24((payload.length * 20) << sh);
      for (let k = 0; k < payload.length; k += 2) { A[s + 2 + k / 2] = f24(payload[k] << sh); B[s + 2 + k / 2] = f24((payload[k + 1] ?? 0) << sh); }
    }
    const d = new S337Detector();
    d.push([new Float32Array(N), new Float32Array(N), A, B], N);
    expect(d.result()[0]).toMatchObject({ pair: 1, name: 'Dolby E', dolbyE: { programs: '4+2', nbPrograms: 2, channels: 6, fps: 25 } });
  });
  it('pair upload to the bridge is bit-exact (s24le / s16le)', () => {
    const pcm = new Float32Array([f24(0x6f872 << 4), f24(0x54e1f << 4), 0.1, f24(0x123456), f24(0xf872 << 8), 0]);
    const b24 = new Uint8Array(pairPcm(pcm, 3, 0, 24));
    expect([...b24.subarray(0, 6)]).toEqual([0x20, 0x87, 0x6f, 0xf0, 0xe1, 0x54]);
    const b16 = new Uint8Array(pairPcm(new Float32Array([f24(0xf872 << 8), f24(0x4e1f << 8)]), 2, 0, 16));
    expect([...b16]).toEqual([0x72, 0xf8, 0x1f, 0x4e]);
  });
});

describe('E-AC-3 + JOC (ETSI TS 103 420 §8.3, #234)', () => {
  // independent 5.1 frame, 6 blocks, no mixing/info metadata, addbsi with the extension flag and 12 objects
  const eac3 = (ext: boolean) => bits([[0x0b77, 16], [0, 2], [0, 3], [767, 11], [0, 2], [3, 2], [7, 3], [1, 1], [16, 5], [24, 5], [0, 1], [0, 1], [0, 1],
    ...(ext ? [[1, 1], [1, 6], [0, 7], [1, 1], [12, 8]] as [number, number][] : [[0, 1]] as [number, number][]), [0, 32]]);
  it('flag_ec3_extension_type_a and complexity_index_type_a from addbsi', () => {
    expect(eac3Extension(eac3(true))).toEqual({ joc: true, objects: 12 });
    expect(eac3Extension(eac3(false))).toEqual({ joc: false, objects: null });
    const bsi = parseDolbyBsi(eac3(true))!;
    expect(bsi).toMatchObject({ codec: 'E-AC-3', mode: '3/2.1', joc: true, objects: 12 });
    expect(burstName({ name: 'E-AC-3', bsi } as never)).toBe('E-AC-3 + JOC');
    expect(burstName({ name: 'E-AC-3', bsi: { ...bsi, joc: false } } as never)).toBe('E-AC-3');
  });
  it('EMDF container with OAMD (11) and JOC (14) payloads found at any bit position', () => {
    // emdf_version 0, key_id 0; two payloads: id, config bits all 0 (discard 0 → frame_aligned 0), size 1 byte
    const body: [number, number][] = [[0, 2], [0, 3], [11, 5], [0, 5], [0, 1], [1, 8], [0, 1], [0xaa, 8], [14, 5], [0, 5], [0, 1], [2, 8], [0, 1], [0xbbbb, 16], [0, 5], [0, 7]];
    const len = Math.ceil(body.reduce((n, [, w]) => n + w, 0) / 8);
    const frame = bits([[0, 13], [0x5838, 16], [len, 16], ...body, [0, 24]]);
    expect(emdfPayloadIds(frame)).toEqual([11, 14]);
    expect(emdfPayloadIds(bits([[0x5838, 16], [3, 16], [0, 48]]))).toEqual([]);
  });
});

const SADM = `<?xml version="1.0" encoding="UTF-8"?>
<frame version="ITU-R_BS.2125-1"><frameHeader><frameFormat frameFormatID="FF_00000001" start="00:00:00.00000S48000" duration="00:00:00.01920S48000" type="full"/>
<transportTrackFormat transportID="TP_0001"><audioTrack trackID="1"><audioTrackUIDRef>ATU_00000001</audioTrackUIDRef></audioTrack><audioTrack trackID="2"/></transportTrackFormat></frameHeader>
<audioFormatExtended><audioProgramme audioProgrammeID="APR_1001" audioProgrammeName="Hauptprogramm" audioProgrammeLanguage="de"/>
<audioContent audioContentID="ACO_1001" audioContentName="Bed"/><audioObject audioObjectID="AO_1001" audioObjectName="Kommentar"/><audioObject audioObjectID="AO_1002" audioObjectName="Atmo"/>
<audioChannelFormat audioChannelFormatID="AC_00010001" audioChannelFormatName="FrontLeft" typeDefinition="DirectSpeakers"/>
<audioChannelFormat audioChannelFormatID="AC_00010002" audioChannelFormatName="FrontRight" typeDefinition="DirectSpeakers"/>
<audioChannelFormat audioChannelFormatID="AC_00031001" audioChannelFormatName="Obj" typeDefinition="Objects"/></audioFormatExtended></frame>`;

describe('S-ADM (BS.2125) in metadata (#234)', () => {
  it('summary of the document', () => {
    const s = parseSadmXml(SADM)!;
    expect(s).toMatchObject({ version: 'ITU-R_BS.2125-1', frameType: 'full', programmes: [{ id: 'APR_1001', name: 'Hauptprogramm', language: 'de' }], objects: ['Kommentar', 'Atmo'], channels: { DirectSpeakers: 2, Objects: 1 }, tracks: 2 });
    expect(sadmLine(s)).toContain('Hauptprogramm (de)');
    expect(parseSadmXml('<foo/>')).toBeNull();
  });
  it('found after a header, plain or gzip; assembled from Fast Metadata items', async () => {
    const xml = new TextEncoder().encode(SADM), gz = gzipSync(xml);
    const framed = new Uint8Array([0, 1, 2, 3, ...gz]);
    expect(sniffSadm(framed)).toEqual({ kind: 'gzip', offset: 4 });
    expect((await decodeSadm(framed, (b) => gunzipSync(b)))?.objects).toEqual(['Kommentar', 'Atmo']);
    const asm = new SadmAssembler((b) => gunzipSync(b));
    expect(asm.push(xml.subarray(0, 300))).toBeNull();
    expect(asm.push(xml.subarray(300))?.programmes[0].name).toBe('Hauptprogramm');
    const asm2 = new SadmAssembler((b) => gunzipSync(b));
    expect(asm2.push(gz.subarray(0, 40))).toBeNull();
    expect(asm2.push(gz.subarray(40))?.channels).toEqual({ DirectSpeakers: 2, Objects: 1 });
  });
  it('in an ST 337 burst of a data type that is not sound (ST 2116 in a pair)', async () => {
    const gz = gzipSync(new TextEncoder().encode(SADM));
    const words: number[] = [];
    for (let i = 0; i < gz.length; i += 2) words.push((gz[i] << 8) | (gz[i + 1] ?? 0));
    const N = words.length / 2 + 200, A = new Float32Array(N), B = new Float32Array(N);
    A[10] = f24(0xf872 << 8); B[10] = f24(0x4e1f << 8); A[11] = f24(31 << 8); B[11] = f24((words.length * 16) << 8);
    for (let k = 0; k < words.length; k += 2) { A[12 + k / 2] = f24(words[k] << 8); B[12 + k / 2] = f24((words[k + 1] ?? 0) << 8); }
    const d = new S337Detector();
    d.push([A, B], N);
    await d.pendingSadm;
    expect(d.result()[0].sadm?.objects).toEqual(['Kommentar', 'Atmo']);
    expect(wordBytes([0xabcde], 20)).toEqual(new Uint8Array([0xab, 0xcd, 0xe0]));
  });
});

describe('second counter of the A/V signal (#236)', () => {
  it('20 bits with check; a flipped bit is refused', () => {
    const b = avCodeBits(54321);
    expect(b).toHaveLength(20);
    expect(avCodeValue(b)).toBe(54321);
    b[3] ^= 1;
    expect(avCodeValue(b)).toBeNull();
    expect(avUnwrap(5, 65540_000)).toBe(65541);
  });
  it('picture row survives scaling to 320 px and a level change', () => {
    const W = 1920, H = 1080, rgba = new Uint8Array(W * H * 4);
    for (const c of avCodeCells(W, H, 4711)) for (let y = c.y; y < c.y + c.h; y++) for (let x = c.x; x < c.x + c.w; x++) if (c.on) rgba.fill(200, (y * W + x) * 4, (y * W + x) * 4 + 4);
    // nearest-neighbour down to 320 × 180, black at 16, white at 200
    const w = 320, h = 180, small = new Uint8Array(w * h * 4).fill(16);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = rgba[(Math.floor((y * H) / h) * W + Math.floor((x * W) / w)) * 4 + 1]; if (v) small.fill(v, (y * w + x) * 4, (y * w + x) * 4 + 4); }
    expect(readAvCode(small, w, h, 255)).toBe(4711);
    expect(readAvCode(new Uint8Array(w * h * 4), w, h, 255)).toBeNull();
  });
  it('FSK after the beep reads back, also 12 dB down with noise', () => {
    const x = Float32Array.from({ length: fs }, (_, k) => 0.25 * avTone(1234, k, fs) + 0.003 * Math.sin(k * 1.7));
    expect(readAvTone(x, 0, fs)).toBe(1234);
    expect(readAvTone(new Float32Array(fs), 0, fs)).toBeNull();
  });

  /** generator beeps at whole seconds (with counter) delayed by audioDelay; video flash + code row delayed by videoDelay */
  function run(audioDelay: number, videoDelay: number, opts: { groups?: 'pair'; delay34?: number; seconds?: number } = {}) {
    const m = new AvSyncMeter(fs);
    let wall = 1_000_000;
    m.now = () => wall;
    if (opts.groups) m.setGroups(opts.groups, 4);
    const g = new ToneGenerator(fs, 2, { ...DEFAULT_GEN, signal: 'avsync', level: -12, running: true });
    g.avFrame0 = Math.round(audioDelay * fs); g.avPeriod = fs; g.avSecond0 = 100;
    const d34 = Math.round((opts.delay34 ?? 0) * fs);
    const hist: Float32Array[] = [];
    const block = 960, fps = 50, seconds = opts.seconds ?? 8;
    let frame = 0;
    for (let off = 0; off < seconds * fs; off += block) {
      const L = new Float32Array(block), R = new Float32Array(block);
      g.render([L, R], block, off);
      hist.push(L);
      // channels 3/4 delayed by d34 samples
      const C = new Float32Array(block);
      for (let i = 0; i < block; i++) { const k = off + i - d34, bi = Math.floor(k / block); C[i] = k >= 0 ? hist[bi][k - bi * block] : 0; }
      m.pushAudio(opts.groups ? [L, R, C, C] : [L, R], block, off / fs);
      wall += 20;
      while ((frame + 1) / fps <= (off + block) / fs) {
        const t = frame / fps, u = t - videoDelay, sec = Math.floor(u), ph = u - sec;
        const flash = ph < 0.08;
        m.pushVideo(t, flash ? 0.95 : 0.05, flash || u < 0 ? null : 100 + sec);
        frame++;
      }
    }
    return m;
  }
  it('sound 1.3 s late is paired by the counter (beyond ±0.5 s)', () => {
    const m = run(1.3, 0);
    const r = m.result();
    expect(r.medianMs!).toBeGreaterThan(-1305);
    expect(r.medianMs!).toBeLessThan(-1295);
    expect(r.videoCode).not.toBeNull();
    expect(r.audioCode).not.toBeNull();
  });
  it('per AES pair: channels 3/4 40 ms later than 1/2', () => {
    const m = run(0, 0, { groups: 'pair', delay34: 0.04 });
    const [p12, p34] = m.groupResults();
    expect(Math.abs(p12.medianMs!)).toBeLessThan(3);
    expect(p34.medianMs!).toBeGreaterThan(-43);
    expect(p34.medianMs!).toBeLessThan(-37);
  });
  it('matching: a contradicting counter is not paired, the code-less case waits', () => {
    const f = { t: 1, code: 7, wall: 0 }, b = { t: 1.01, code: 8, wall: 0 };
    expect(matchAv([f], [b], 10, new Set())).toEqual([]);
    expect(matchAv([{ ...f, code: null }], [{ ...b, code: null }], 1.2, new Set())).toEqual([]);
    expect(matchAv([{ ...f, code: null }], [{ ...b, code: null }], 3, new Set())).toHaveLength(1);
  });
  it('several paths on one time axis', () => {
    const ref = { name: 'SDI', log: new Map([[1, { audio: 1000, video: 1010 }], [2, { audio: 2000, video: 2010 }]]) };
    const srt = { name: 'SRT', log: new Map([[1, { audio: 1800, video: 1850 }], [2, { audio: 2800, video: 2850 }]]) };
    expect(pathDelays(ref, [ref, srt])).toEqual([
      { name: 'SDI', audioMs: 0, videoMs: 0, codes: 2 },
      { name: 'SRT', audioMs: 800, videoMs: 840, codes: 2 },
    ]);
  });
});

describe('ST 2110 generator A/V marker (#236)', () => {
  it('picture: the counter reads back from the Y′ row; flash is white', () => {
    const w = 192, h = 108, pic = avPicture(w, h, 33333);
    const px = new Uint16Array(w * h * 4);
    for (let y = 0; y < h; y++) { const r = pic(y); for (let x = 0; x < w; x++) px[(y * w + x) * 4 + 1] = r[x * 2 + 1]; }
    expect(readAvCode(px, w, h, 1023)).toBe(33333);
    expect(avPicture(w, h, 'flash')(5)[1]).toBe(940);
  });
  it('sound: beep at the whole UTC second, counter after it', () => {
    const flow = audioFlow({ channels: 2, signal: 'avsync', levelDb: -6 });
    const epoch = 1_800_000_037; // TAI seconds; the generator subtracts TAI − UTC
    const { sec } = utcSecond(epoch, 0);
    const x: number[] = [];
    // one second from n = 0 (1 ms packets)
    for (let n = epoch * 1000; n < epoch * 1000 + 1000; n++) { const p = flow.period(n, epoch)[0].payload as Buffer; for (let s = 0; s < 48; s++) x.push(p.readIntBE(s * 6, 3) / 8388608); }
    const first = x.findIndex((v) => Math.abs(v) > 0.1);
    const onset = first < 0 ? -1 : first - (first % 48000);
    expect(onset).toBeGreaterThanOrEqual(0);
    expect(readAvTone(Float32Array.from(x), onset, 48000)).toBe(sec % 65536);
  });
  it('st2110: URL with several audio flows and a 2110-41 flow', () => {
    const cfg = parseSt2110Url('st2110:audio=239.1.1.1:5004&ch=2&order=SMPTE2110.(ST)&audio=239.1.1.2:5006&ch=6&order=SMPTE2110.(51)&fmx=239.1.1.3:5008');
    expect(cfg.flows.map((f: { essence: string; channels: number }) => [f.essence, f.channels])).toEqual([['audio30', 2], ['audio30', 6], ['fmx41', 1]]);
    expect(cfg.flows[1].fmtp['channel-order']).toBe('SMPTE2110.(51)');
  });
});

describe('several audio flows of one service (#234)', () => {
  it('channels side by side, aligned by the RTP time stamp, gaps filled with silence', () => {
    const out: { pcm: Float32Array; at: number }[] = [];
    const m = new AudioMerger([{ channels: 1 }, { channels: 2 }], (pcm: Float32Array, at: number) => out.push({ pcm, at }), { waitFrames: 100 });
    // flow 1 starts 10 samples later than flow 0 (its first time stamp is 10 higher)
    m.push(0, Float32Array.from({ length: 48 }, (_, i) => i), 0, 1000);
    m.push(1, Float32Array.from({ length: 96 }, (_, i) => (i % 2 ? -1 : 1) * (10 + (i >> 1))), 0, 1010);
    const all = out.flatMap((o) => [...o.pcm]);
    // first common position = 10: flow 0 sample 10, flow 1 sample 0 (value 10)
    expect(out[0].at).toBe(10);
    expect(all.slice(0, 6)).toEqual([10, 10, -10, 11, 11, -11]);
  });
});

describe('Dolby E decoding in the bridge (#234)', () => {
  it('URL, arguments, banner', () => {
    expect(parseDolbyEUrl('dolbye:2:20')).toEqual({ pair: 2, bits: 20 });
    expect(parseDolbyEUrl('dolbye:0:20')).toBeNull();
    expect(parseDolbyEUrl('dolbye:1:18')).toBeNull();
    expect(dolbyEArgs()).toEqual(expect.arrayContaining(['-f', 's337m', '-i', 'pipe:0', 'pcm_f32le']));
    expect(parseDolbyEBanner('  Stream #0:0: Audio: dolby_e, 48000 Hz, 8 channels, fltp\n')).toEqual({ sampleRate: 48000, channels: 8, layout: '' });
    expect(parseDolbyEBanner('  Stream #0:0: Audio: dolby_e, 48000 Hz, 5.1, fltp\n')).toEqual({ sampleRate: 48000, channels: 6, layout: '5.1' });
    expect(parseDolbyEBanner('nothing')).toBeNull();
  });
  it('info after the banner, uploaded pair to stdin, decoded PCM out as LZA1', () => {
    const proc = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: () => {} });
    const sent: { type: string; audio?: { channels: number } }[] = [], bin: Buffer[] = [], fed: Buffer[] = [];
    proc.stdin.on('data', (b: Buffer) => fed.push(b));
    const dec = new DolbyEDecoder({ ffmpeg: 'ffmpeg', pair: 2, bits: 20, send: (m: never) => sent.push(m), sendBin: (b: Buffer) => bin.push(b), spawnFn: () => proc });
    dec.push(Buffer.from([1, 2, 3, 4, 5, 6]));
    proc.stderr.write('Input #0, s337m, from pipe:0\n  Stream #0:0: Audio: dolby_e, 48000 Hz, 6 channels, fltp\n');
    return new Promise<void>((done) => setImmediate(() => {
      expect(sent[0]).toMatchObject({ type: 'info', audio: { channels: 6, sampleRate: 48000, codec: 'dolby_e' } });
      proc.stdout.write(Buffer.alloc(960 * 6 * 4));
      setImmediate(() => {
        expect(bin).toHaveLength(1);
        expect(bin[0].subarray(0, 4).toString()).toBe('LZA1');
        expect(Buffer.concat(fed)).toEqual(Buffer.from([1, 2, 3, 4, 5, 6]));
        dec.stop();
        done();
      });
    }));
  });
});

describe('room meter layouts (BS.2051, #234)', () => {
  it('every layout matches ffmpeg’s channel count; labels parse', () => {
    for (const [k, v] of Object.entries(ROOM_LAYOUTS)) expect(v.length).toBe(FFMPEG_LAYOUTS[k].length);
    expect(speaker('U-135')).toEqual({ label: 'U-135', layer: 'U', az: -135 });
    expect(speaker('LFE2').layer).toBe('LFE');
    expect(roomLayout(12, '')).toBe('7.1.4');
    expect(roomLayout(24, '22.2')).toBe('22.2');
    expect(roomLayout(16, '', '22.2')).toBeNull();
    expect(roomLayout(8, '7.1')).toBeNull();
  });
});

describe('Dolby E: which sources offer the decoding', () => {
  const burst = (dataType: number) => ({ pair: 1, bits: 20, dataType, dolbyE: { programs: '5.1+2' } });
  const src = (kind: string, url: string, types: number[]) =>
    ({ id: 's1', kind, url, audio: { fs, s337: { result: () => types.map(burst) } } }) as unknown as Parameters<typeof dolbyEPairs>[0];
  it('streams and files through the bridge, not the browser path', () => {
    expect(dolbyEPairs(src('stream', 'decklink:0', [28]))).toHaveLength(1);
    expect(dolbyEPairs(src('file', 'file:mitschnitt.mov', [28]))).toHaveLength(1);
    expect(dolbyEPairs(src('file', '', [28]))).toHaveLength(0);
    expect(dolbyEPairs(src('stream', 'decklink:0', [1, 16]))).toHaveLength(0);
    expect(dolbyEPairs({ ...src('stream', 'x', [28]), audio: null })).toHaveLength(0);
  });
  it('the key changes when Dolby E appears', () => {
    expect(dolbyEKey([src('file', 'file:a.mov', [])])).toBe('');
    expect(dolbyEKey([src('file', 'file:a.mov', [28])])).toBe('s1/1/20/5.1+2');
  });
});
