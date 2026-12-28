import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { pickMime } from '../src/record/browser';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { bridgeSound, browserSound, measuredTrack, soundOptions } from '../src/record/audio';
import { AvSyncMeter } from '../src/audio/dsp/avsync';
import { shippedFfmpeg } from './shippedFfmpeg';
// @ts-expect-error plain JS module
import { recordingAudio, CaptureStereo } from '../server/record-audio.mjs';
// @ts-expect-error plain JS module
import { StreamRecorder } from '../server/recorder.mjs';
// @ts-expect-error plain JS module
import { segmentOutputArgs } from '../server/record.mjs';
// @ts-expect-error plain JS module
import { HelperWriters } from '../server/helper-writers.mjs';
// @ts-expect-error plain JS module
import { HELPER_INPUT_FLAGS, helperFormat, startHelperStream } from '../server/helper-input.mjs';

const tmp: string[] = [];
const folder = () => { const dir = mkdtempSync(join(tmpdir(), 'lz-stereo-')); tmp.push(dir); return dir; };
afterEach(() => {
  vi.unstubAllGlobals();
  for (const dir of tmp.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('recording audio choices (#357)', () => {
  it('keeps old requests compatible, never uses optional mapping for explicit audio, rejects unavailable or unsynchronised pairs', () => {
    const media = { audioMap: '0:a:0?', audioChannels: 64, sameClock: true };
    expect(recordingAudio(undefined, null, media)).toEqual({ mode: 'auto', map: media.audioMap });
    expect(recordingAudio('off', null, media).map).toBeNull();
    expect(recordingAudio('embedded', 31, media)).toMatchObject({ pair: 0, map: '0:a:0' });
    expect(recordingAudio('measured', 31, media)).toMatchObject({ pair: 31, map: '0:a:0' });
    for (const p of [32, -1, 0.1, null, NaN, '0', '1|x']) expect(recordingAudio('measured', p, media)).toBeNull();
    for (const m of [{ sameClock: false }, { audioMap: null }, { audioChannels: 1 }])
      expect(recordingAudio('embedded', 0, { ...media, ...m })).toBeNull();
    expect(bridgeSound('pair:31')).toEqual({ audio: 'measured', pair: 31 });
    expect(bridgeSound('device:x')).toBeNull();
    const args = segmentOutputArgs({ mode: 'copy', audioMap: '0:a:0', stereoPair: 31 });
    expect(args).toContain('pan=stereo|c0=c62|c1=c63');
    expect(args).toContain('pcm_s24le');
    expect(args[args.indexOf('-c:v') + 1]).toBe('copy');
  });

  it('reuses the live stereo measurement track, leaves the input tracks alone and refuses a missing or muted device', () => {
    class Stream {
      constructor(readonly tracks: { kind: string }[]) {}
      getAudioTracks() { return this.tracks.filter(t => t.kind === 'audio'); }
      getVideoTracks() { return this.tracks.filter(t => t.kind === 'video'); }
    }
    vi.stubGlobal('MediaStream', Stream);
    expect(pickMime(m => m === 'video/webm;codecs=vp9', true)).toBe('');
    expect(pickMime(m => m.includes('opus'), true)).toContain('opus');
    const track = { kind: 'audio', readyState: 'live', enabled: true, muted: false, getSettings: () => ({ channelCount: 2 }) };
    const camera = { kind: 'video' }, original = { kind: 'audio' };
    const device = {
      id: 'm', name: 'Audio', kind: 'audio' as const, url: '', status: 'live' as const, audio: { channels: 2 },
      audioIn: { mode: 'device' as const, deviceId: 'stereo' }, captureStream: () => new Stream([track]) as unknown as MediaStream,
    };
    const video = new Stream([camera, original]) as unknown as MediaStream;
    expect(soundOptions({ ...device, kind: 'webcam' }, [device]).map(o => o[0])).toContain('device:m');
    expect(soundOptions({ ...device, kind: 'stream', audio: { channels: 4 } }, []).map(o => o[0])).toEqual(['auto', 'off', 'embedded', 'pair:0', 'pair:1']);
    expect(measuredTrack(device)).toBe(track);
    expect(browserSound(video, 'device:m', [device])?.stream.getAudioTracks()).toEqual([track]);
    expect(video.getAudioTracks()).toEqual([original]);
    expect(browserSound(video, 'off', [])?.stream.getAudioTracks()).toEqual([]);
    expect(browserSound(video, 'device:m', [])).toBeNull();
    track.muted = true;
    expect(browserSound(video, 'device:m', [device])).toBeNull();
    track.muted = false;
    device.audio.channels = 1;
    expect(measuredTrack(device)).toBeNull();
  });
});

describe('capture clock', () => {
  it('cuts unaligned packets by sample time and ignores a partial first picture', () => {
    const emitted: Buffer[] = [];
    const sync = new CaptureStereo('25/1', 4, 1, (_frame: Buffer, audio: Buffer) => !!emitted.push(audio));
    const pcm = Buffer.alloc(2600 * 16);
    for (let i = 0; i < 2600; i++) {
      pcm.writeInt32LE(i, 16 * i + 8);
      pcm.writeInt32LE(-i, 16 * i + 12);
    }
    expect(sync.video(Buffer.of(0), 0)).toBe(true);
    expect(sync.audio(pcm.subarray(0, 1000 * 16), 1500, 4)).toBe(true);
    expect(sync.video(Buffer.of(1), 1920)).toBe(true);
    expect(emitted).toHaveLength(0);
    expect(sync.audio(pcm.subarray(1000 * 16), 2500, 4)).toBe(true);
    expect(emitted).toHaveLength(1);
    expect(emitted[0].length).toBe(1920 * 8);
    expect(emitted[0].readInt32LE(0)).toBe(420);
    expect(emitted[0].readInt32LE(1919 * 8 + 4)).toBe(-2339);
  });

  it('rounds cumulative sample boundaries without drift at 29.97 fps', () => {
    let count = 0;
    const sync = new CaptureStereo('30000/1001', 2, 0, (_frame: Buffer, audio: Buffer) => { count += audio.length / 8; return true; });
    const data = Buffer.alloc(1602 * 8);
    for (let i = 0; i < 300; i++) {
      const t = Math.round(i * 1601.6), next = Math.round((i + 1) * 1601.6);
      expect(sync.audio(data.subarray(0, (next - t) * 8), t, 2)).toBe(true);
      expect(sync.video(Buffer.of(0), Math.floor(i * 1601.6))).toBe(true);
    }
    expect(count).toBe(480480);
    expect(sync.maxError).toBeLessThanOrEqual(1);
  });

  it('rejects gaps, invalid timestamps, altered layouts, a disconnected clock and a missing picture', () => {
    const create = () => new CaptureStereo('25/1', 2, 0, () => true);
    const audio = Buffer.alloc(1920 * 8);
    expect(create().video(Buffer.of(0), NaN)).toBe(false);
    expect(create().audio(audio, 0, 4)).toBe(false);
    expect(create().audio(audio.subarray(1), 0, 2)).toBe(false);
    const s = create();
    s.audio(audio, 0, 2);
    expect(s.audio(audio, 1921, 2)).toBe(false);
    const v = create();
    v.video(Buffer.of(0), 0); v.audio(audio, 0, 2);
    v.audio(audio, 1920, 2);
    expect(v.video(Buffer.of(2), 3840)).toBe(false);
    const a = create();
    a.audio(Buffer.alloc(48000 * 8), 0, 2);
    expect(a.audio(audio, 48000, 2)).toBe(false);
  });
});

const ffmpeg = shippedFfmpeg ?? '';
const ffprobe = ffmpeg.replace(/ffmpeg(\.exe)?$/, 'ffprobe$1');
const decode = (file: string, args: string[]) => execFileSync(ffmpeg, ['-v', 'error', '-i', file, ...args, '-'], { maxBuffer: 8e6 });
const streams = (file: string) => JSON.parse(execFileSync(ffprobe, ['-v', 'error', '-show_streams', '-of', 'json', file]).toString()).streams;
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

describe.skipIf(!shippedFfmpeg)('muxed stereo recordings with the shipped FFmpeg', () => {
  it.each(['DeckLink', 'AJA'])('records the %s helper protocol with independent preview rate and 16-channel PCM', async label => {
    const dir = folder();
    const messages: { type: string; state: string; message?: string }[] = [];
    let preview = 0;
    const ws = Object.assign(new EventEmitter(), {
      OPEN: 1, readyState: 1, bufferedAmount: 0,
      send(d: Buffer | string) {
        if (typeof d === 'string') messages.push(JSON.parse(d));
        else if (d.toString('ascii', 0, 4) === 'LZV1') preview++;
      },
      close() { ws.readyState = 3; ws.emit('close'); },
    });
    const kind = label.toLowerCase();
    const fail = vi.fn();
    startHelperStream(ws, {
      bin: process.execPath, args: ['test/fixtures/fake-' + kind + '-live.mjs', '--capture', '0', '--audio', '16'],
      label, params: new URLSearchParams('depth=16&format=yuv&pack=v210&audio=1&fps=5'), audio: true,
      env: { ...process.env, LZS_FAKE_ANC: 'captions' },
      ctx: {
        ffmpeg, fail, deviceOptions: () => ({}), decodeParams: () => ({}),
        applyDecodeOverride: () => ({ decodeMatrix: 'bt709', decodeRange: 'tv' }),
        recorder: (opts: object) => new StreamRecorder({ ...opts, url: kind + ':0', allowed: true, roots: () => [{ name: 'test', dir }],
          ffmpeg, ffprobe, send: (msg: typeof messages[number]) => messages.push(msg) }),
      },
    });
    try {
      await vi.waitFor(() => expect(preview).toBeGreaterThan(0), { timeout: 5000 });
      ws.emit('message', JSON.stringify({ type: 'record', on: true, take: 'take2', name: 'SDI', audio: 'embedded', codec: 'ffv1', segment: 10 }), false);
      await vi.waitFor(() => expect(messages.some(m => m.state === 'recording')).toBe(true), { timeout: 5000 });
      const start = preview;
      await vi.waitFor(() => expect(preview - start).toBeGreaterThanOrEqual(4), { timeout: 6000 });
      ws.emit('message', JSON.stringify({ type: 'record', on: false }), false);
      await vi.waitFor(() => expect(messages.some(m => m.state === 'stopped')).toBe(true), { timeout: 10000 });
      expect(fail).not.toHaveBeenCalled();
      expect(messages.filter(m => m.state === 'error')).toEqual([]);
      const json = JSON.parse(readFileSync(join(dir, 'take2', 'SDI.json'), 'utf8'));
      expect(json.audio.alignment.inputFrames).toBeGreaterThan(10);
      expect(json.audio.alignment.samples).toBe(1920 * json.audio.alignment.inputFrames);
      expect(streams(join(dir, 'take2', 'SDI_000.mkv'))[1]).toMatchObject({ codec_name: 'pcm_s24le', channels: 2 });
    } finally { ws.close(); }
  }, 25000);

  it.each(['embedded', 'measured'])('aligns the actual %s track with picture flashes and persists sample counts', async mode => {
    const dir = folder();
    const messages: { state: string; message?: string }[] = [];
    const rec = new StreamRecorder({
      // Exercise the file-backed segment list as well as the extra fd on POSIX.
      platform: mode === 'measured' ? 'win32' : process.platform,
      url: 'decklink:0', allowed: true, roots: () => [{ name: 'test', dir }], ffmpeg, ffprobe,
      restart: () => writers.sync(), send: (msg: typeof messages[number]) => messages.push(msg),
      media: () => ({ width: 64, height: 64, fps: 25, helperClock: true, audioChannels: 8, audioMap: null }),
    });
    const writers = new HelperWriters(rec, ffmpeg, HELPER_INPUT_FLAGS);
    writers.configure(helperFormat({ width: 64, height: 64, pixel: 'uyvy422', fpsNum: 25, fpsDen: 1 }), '', { format: 's32le', channels: 8, sampleRate: 48000 });
    try {
      await rec.start({ take: 'take1', name: 'Cam', audio: mode, pair: 1, segment: 10, codec: 'ffv1' });
      const first = 125000;
      for (let i = 0; i < 125; i++) {
        const picture = Buffer.alloc(64 * 64 * 2, Buffer.of(128, i % 25 === 10 ? 235 : 16));
        const pcm = Buffer.alloc(1920 * 8 * 4);
        const offset = mode === 'embedded' ? 0 : 8;
        if (i % 25 === 10) for (let n = 0; n < 1920; n++) {
          const value = Math.round(1e9 * Math.sin(2 * Math.PI * n / 48));
          pcm.writeInt32LE(value, 32 * n + offset);
          pcm.writeInt32LE(Math.round(value / 2), 32 * n + offset + 4);
        }
        writers.audio(pcm, first + i * 1920, 8);
        writers.write(picture, first + i * 1920);
        // A simulated input can outrun FFmpeg startup. The kernel may buffer
        // all 25 small video frames while the larger PCM pipe is already full.
        // Pace both pipes, leaving headroom for the synchroniser's pending frame.
        const proc = writers.running.get('rec')?.proc;
        const deadline = Date.now() + 5000;
        while (proc && (proc.stdin.writableLength > picture.length * 12 ||
                        proc.stdio[3].writableLength > 1920 * 8 * 12)) {
          if (Date.now() >= deadline) throw new Error('FFmpeg did not drain the test input pipes');
          await wait(10);
        }
      }
      await rec.stop('user');
      await vi.waitFor(() => expect(messages.some(m => m.state === 'stopped')).toBe(true), { timeout: 10000 });
      expect(messages.filter(m => m.state === 'error')).toEqual([]);
      const path = join(dir, 'take1', 'Cam_000.mkv');
      const info = streams(path);
      expect(info[1]).toMatchObject({ codec_name: 'pcm_s24le', sample_rate: '48000', channels: 2 });
      const json = JSON.parse(readFileSync(join(dir, 'take1', 'Cam.json'), 'utf8'));
      expect(json.audio).toMatchObject({ mode, pair: mode === 'embedded' ? 1 : 2, alignment: {
        firstTick: first, inputFrames: 125, samples: 240000, maxErrorTicks: 0, trailingFramesOmitted: 0,
      } });
      expect(json.end.reason).toBe('user');
      expect(json.segments).toHaveLength(1);
      // Decode both tracks, use their actual PTS and the same offset meter as #236.
      const y = decode(path, ['-map', '0:v:0', '-pix_fmt', 'gray', '-f', 'rawvideo']);
      const samples = decode(path, ['-map', '0:a:0', '-f', 'f32le']);
      expect(y.length).toBe(125 * 4096);
      expect(samples.length).toBe(240000 * 8);
      const meter = new AvSyncMeter(48000);
      for (let i = 0; i < 125; i++) {
        meter.pushVideo(Number(info[0].start_time) + i / 25, y[i * 4096] / 255);
        const left = new Float32Array(1920), right = new Float32Array(1920);
        for (let k = 0; k < 1920; k++) {
          const at = (i * 1920 + k) * 8;
          left[k] = samples.readFloatLE(at);
          right[k] = samples.readFloatLE(at + 4);
        }
        if (i % 25 === 10) {
          expect(left[12]).toBeGreaterThan(0.4);
          expect(right[12]).toBeCloseTo(left[12] * 0.5);
        }
        meter.pushAudio([left, right], 1920, Number(info[1].start_time) + i / 25);
      }
      const result = meter.result();
      expect(result.pairs.length).toBeGreaterThanOrEqual(2);
      expect(Math.abs(result.medianMs!)).toBeLessThanOrEqual(2);
    } finally { writers.end('test'); }
  }, 20000);

  it('keeps a known 80 ms source delay and isolates the second stereo pair on the FFmpeg path', () => {
    const dir = folder();
    const output = segmentOutputArgs({ mode: 'encode', codec: 'ffv1', audioMap: '1:a:0', stereoPair: 1,
      pattern: join(dir, 'Pair_%03d.mkv'), list: join(dir, 'list.csv') });
    execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=black:s=64x64:r=25:d=1',
      '-itsoffset', '0.080', '-f', 'lavfi', '-i', 'aevalsrc=0|0|0.25|0.125:s=48000:d=0.8', ...output]);
    const file = join(dir, 'Pair_000.mkv');
    const info = streams(file);
    expect(info[1].channels).toBe(2);
    expect(Number(info[1].start_time) - Number(info[0].start_time)).toBeCloseTo(0.08, 3);
    const data = decode(file, ['-map', '0:a:0', '-f', 'f32le']);
    expect(data.readFloatLE(0)).toBeCloseTo(0.25);
    expect(data.readFloatLE(4)).toBeCloseTo(0.125);
  });
});
