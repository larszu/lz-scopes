// lz-scopes bridge: decodes network streams (RTSP, RTMP, UDP, RTP, HTTP/HLS …) with
// ffmpeg and pushes raw RGBA frames to the browser over a WebSocket.
//
//   node server/index.mjs [--port 4192] [--host 127.0.0.1] [--dev] [--watch-dir <folder> …]
//
// WebSocket: ws://host:port/stream?url=<input>&width=960&fps=25&depth=8|16&transport=tcp|udp[&audio=1][&video=0][&format=yuv[&pack=v210]]
//   text  {type:"info", width, height, depth, fps, codec, transfer, primaries, matrix, range[, proto:2, audio]}
//   text  {type:"error"|"end", message, code?, params?}  (code: server/messages.mjs)
//   binary one frame per message, width*height*4 samples (Uint8 or Uint16 LE)
//   with audio=1 (proto 2) every binary message starts with a 16-byte header, LZV1 = frame,
//   LZA1 = PCM (f32 interleaved); see docs/frame-protocol.md
//   &crop=x,y,w,h cuts the analysis picture out before the scaler, &tiles=… adds tile pictures
//   (LZT<k> frames) from the same decoder – server/tiles.mjs (#217)

import { spawn } from 'node:child_process';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createInterface } from 'node:readline';
import { readTiff, toRgba } from './tiff.mjs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { basename, dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { FrameAssembler } from './frames.mjs';
import { cropFilter, cropPixels as tileCropPixels, parseCrop, parseTiles, tileGraph, tileMagic, tileOutputArgs } from './tiles.mjs';
import { BRIDGE_COMMANDS, COMMANDS, controlAccess, isLoopback as isLoopbackAddr, isLoopbackHost, validateCommand } from './control.mjs';
import { applyDecodeOverride, deviceInputArgs, deviceOptions, formatListArgs, parseDeviceUrl, parseFormatList, pickPixfmt } from './devices.mjs';
import { ristInput, ristCounters } from './rist.mjs';
import { sendNdi } from './ndi-output.mjs';
import { helperList, helperPath, startHelperStream } from './helper-input.mjs';
import { interlaceInfo, interlaceOptions, interlacePlan, probeFieldOrder, scanRates } from './interlace.mjs';
import { resolveFolder, startFolderStream, watchRoots } from './folder.mjs';
import { resolveStatus } from './resolve.mjs';
import { createPlaybackWatch } from './resolveWatch.mjs';
import { handleMeterSocket, meterInfo } from './meter.mjs';
import { ClipTransport } from './clip.mjs';
import { SIGNALSTATS_VF, SignalstatsTracker } from './signalstats.mjs';
import { MEDIA_URL, STILL_FPS, addMediaFile, inputPath, mediaFile, mediaInputArgs } from './media.mjs';
import { PtpMonitor, RtpMonitor, ipv4Interfaces, isMulticastV4, nowUtcNs } from './ptp.mjs';
import { taiMinusUtc } from './leap.mjs';
import { CONSENT_HEADERS, OriginStore, clockAccess, consentLang, consentPage, defaultOriginsFile, newNonce, normalizeOrigin, takeNonce } from './origins.mjs';
import { ffmpegCandidates, ffmpegFor, ffmpegInfo, noFfmpegMessage } from './ffmpeg.mjs';
import { BridgeError, bmsg, field, toMsg } from './messages.mjs';
import { phoneInfo, phonePage } from './phone.mjs';
import { OUTPUT_IDLE_MS, TABLET_OUTPUTS, TabletShare, tabletInfo } from './tablet.mjs';
import { tabletPage } from './tabletPage.mjs';

export { ffmpegCandidates, ffmpegInfo };
import { FlvH264Demuxer } from './flv.mjs';
import { handleOut10 } from './out10.mjs';
import { readStamp, stampAge } from './stamp.mjs';
import { startOwnRtp } from './rtsp.mjs';
import { announce } from './bonjour.mjs';
import { acceptSocket, guardRequest, guardUpgrade } from './guard.mjs';
import { cameraBridges } from './cameraBridges.mjs';
import { CompanionRegistry, companionHttp } from './companionApi.mjs';
import { fixturesText, parseFixtures } from './lightcmd.mjs';
import { LightDesk, lightdeskHttp } from './lightdesk.mjs';
import { recordRoots, freeBytes } from './record.mjs';
import { StreamRecorder, handleUploadSocket } from './recorder.mjs';
import { REC_URL, listRecordings, startPlayback } from './playback.mjs';
import { EventLog, eventsCsv, observePtp, observeRtp, tapStream } from './eventlog.mjs';
import { METRICS_CONTENT_TYPE, metricsAccess, metricsText } from './metrics.mjs';
import { parseSt2110Url } from './sdp.mjs';
import { services as st2110Services, startSt2110 } from './st2110stream.mjs';
import { AutoCapture } from './autocapture.mjs';
import { OpsConfig, parseRtpWatch } from './opsConfig.mjs';
import { TrapSender } from './snmp.mjs';
import { groupArgs, pickGroup, soundTracks, trackGroups } from './tracks.mjs';
import { parseDolbyEUrl, startDolbyE } from './dolbye.mjs';
import { savedPath, writeSaved } from './pcap.mjs';
import { St2110Service } from './st2110/service.mjs';
import { InterfaceLoad } from './st2110/netif.mjs';

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
let DEV = args.includes('--dev');
/** Address the bridge listens on (phone page: reachable from the LAN only when not loopback). */
let LISTEN_HOST = '127.0.0.1';
/** Web origins allowed to use /clock (server/origins.mjs); set up in startBridge. */
let ORIGINS = new OriginStore(null);
/** Control API token (optional); with a token, clients outside 127.0.0.1 are allowed. */
let CONTROL_TOKEN = arg('control-token', process.env.LZS_CONTROL_TOKEN ?? '');
let DIST = resolve(fileURLToPath(new URL('../dist', import.meta.url)));

/** $FFPROBE, then ffprobe next to each ffmpeg (the shipped build has one; without it: parseFfmpegBanner). */
export function ffprobeCandidates(ffmpegs, env = process.env) {
  const list = [];
  if (env.FFPROBE) list.push(env.FFPROBE);
  for (const f of ffmpegs) {
    const name = basename(f);
    if (/^ffmpeg(\.exe)?$/.test(name)) list.push(join(dirname(f), name.replace('ffmpeg', 'ffprobe')));
  }
  return [...new Set(list)].filter((f) => existsSync(f));
}

// Only network inputs plus the built-in test pattern. No local files, no ffmpeg
// option injection: the URL is passed as a single argv element, never via a shell.
const ALLOWED = /^(rtsps?|rtmps?|rtp|udp|srt|rist|http|https|tcp):\/\//i;
const TEST_PATTERNS = {
  'test:bars': 'smptehdbars=size=1920x1080:rate=25',
  // FFmpeg rotates gradients by default. Keep the calibration ramp stationary.
  'test:ramp': 'gradients=size=1920x1080:rate=25:c0=black:c1=white:x0=0:y0=0:x1=1919:y1=0:type=linear:speed=0',
  'test:testsrc': 'testsrc2=size=1920x1080:rate=25',
  'test:colors': 'rgbtestsrc=size=1920x1080:rate=25',
};

/** Test tone for the lavfi patterns: 1 kHz stereo; lavfi's default amplitude 1/8 = −18.06 dBFS (EBU R 68). */
const TEST_TONE = 'sine=frequency=1000:sample_rate=48000,pan=stereo|c0=c0|c1=c0';

/**
 * Does this bridge know the input by that name? Share links name sources (#238); the receiving
 * app asks before it adds one. Network inputs, watched folders and released files are looked up;
 * DeckLink, AJA and NDI names only have to be well-formed (whether the device is there shows when
 * the app connects); `pattern:` belongs to the app itself.
 */
export function knownSource(url) {
  if (typeof url !== 'string' || url.length > 300) return false;
  if (/^pattern:[\w-]{1,40}$/.test(url)) return true;
  if (/^st2110:[a-z0-9][a-z0-9-]{0,31}$/.test(url)) return !!st2110().inputs.get(url.slice('st2110:'.length));
  if (/^folder:[\w .-]{1,80}$/.test(url)) return WATCH_ROOTS.some((r) => `folder:${r.name}` === url);
  if (MEDIA_URL.test(url)) return !!mediaFile(url);
  if (/^(decklink|aja|ndi):/.test(url)) return validateInput(url) === null;
  return false;
}

export function validateInput(url) {
  if (typeof url !== 'string' || url.length === 0 || url.length > 2048) return bmsg('input.missing', 'No source given');
  if (url in TEST_PATTERNS || url === 'resolve:') return null;
  if (/^(device|audio):/.test(url)) return parseDevice(url) ? null : bmsg('input.badDevice', 'Invalid device (device:<api>:<name>[#audio=<name>] or audio:<api>:<name>[#ch=<n>])');
  if (/^decklink:\d{1,2}$/.test(url)) return null;
  if (/^aja:\d{1,2}$/.test(url)) return null;
  if (/^ndi:[^\n\r\0]{1,200}$/.test(url) && !url.slice(4).startsWith('-')) return null;
  if (/^wincap:\d{1,2}$/.test(url)) return null;
  if (/^folder:[\w .-]{1,80}$/.test(url)) return null;
  if (/^st2110:[a-z0-9][a-z0-9-]{0,31}$/.test(url)) return null;
  if (url.startsWith('dolbye:')) return parseDolbyEUrl(url) ? null : bmsg('dolbye.badUrl', 'Invalid dolbye: source (dolbye:<pair>:<16|20|24>)');
  if (REC_URL.test(url)) return null;
  if (url.startsWith('st2110:')) return parseSt2110Url(url) ? null : bmsg('st2110.badUrl', 'Invalid st2110: source (SDP or audio=/anc= with address:port)');
  if (MEDIA_URL.test(url)) return mediaFile(url) ? null : bmsg('media.notReleased', 'File no longer released – open it again');
  if (url.startsWith('-')) return bmsg('input.invalid', 'Invalid source');
  if (!ALLOWED.test(url)) return bmsg('input.scheme', 'Only rtsp://, rtsps://, rtmp://, rtp://, udp://, srt://, rist://, tcp://, http(s)://, resolve: or test:*');
  return null;
}

/**
 * Local capture devices through ffmpeg (cards that show up as system devices):
 *   device:<avfoundation|dshow|v4l2>:<video name>[#audio=<audio name>][#ch=<n>]
 *   audio:<avfoundation|dshow|alsa>:<audio name>[#ch=<n>]
 * The audio API follows the video API (v4l2 → alsa). Names are passed as one argv element,
 * never through a shell; #ch only takes a number (dshow `-channels`, alsa `-ac`).
 * Dante: Dante Virtual Soundcard / Dante Via appear as normal system audio devices and
 * are picked up here like any other interface (no Dante protocol of our own).
 */
export function parseDevice(url) {
  const m = /^(device|audio):(avfoundation|dshow|v4l2|alsa):([^\n\r]{1,400})$/.exec(url ?? '');
  if (!m) return null;
  const [, kind, api, rest] = m;
  if (kind === 'device' && api === 'alsa') return null;
  if (kind === 'audio' && api === 'v4l2') return null;
  const parts = rest.split('#');
  const name = parts[0];
  let audio = null, ch = 0;
  for (const p of parts.slice(1)) {
    const a = /^audio=(.{1,200})$/.exec(p), c = /^ch=(\d{1,2})$/.exec(p);
    if (a) audio = a[1]; else if (c) ch = Number(c[1]); else return null;
  }
  if (kind === 'audio') { if (audio !== null || !name) return null; audio = name; }
  else if (!name) return null;
  if (ch && (ch < 1 || ch > 64)) return null;
  // avfoundation separates video and audio with ':' in one argument
  if (api === 'avfoundation' && audio !== null && (audio.includes(':') || (kind === 'device' && name.includes(':')))) return null;
  const audioApi = api === 'v4l2' ? 'alsa' : api;
  return { kind, api, video: kind === 'device' ? name : null, audio, audioApi, ch };
}

/** Capture rate that worked for each device (probed once, see probe()). */
const deviceRates = new Map();
export const DEVICE_RATES = ['60', '50', '30', '25', '59.94', '29.97', '24'];

/**
 * ffmpeg input arguments of a device URL. `opts` = mode/pixel format (server/devices.mjs)
 * plus `audio: false` to leave the sound of a `device:…#audio=` URL out.
 */
export function deviceArgs(url, rateOverride, opts = {}) {
  const d = parseDevice(url);
  if (!d) return null;
  const withAudio = opts.audio !== false && d.audio !== null;
  // dshow has its own `channels` option; ALSA only `ch_layout` (FFmpeg 7+), which ffmpeg's input
  // option -ac fills with "<n>C" (an ffmpeg 6 ignores it and records 2 channels)
  const chArgs = d.ch && d.audioApi === 'dshow' ? ['-channels', String(d.ch)] : [];
  const alsaCh = d.ch ? ['-ac', String(d.ch)] : [];
  if (d.kind === 'audio') {
    if (d.api === 'avfoundation') return ['-f', 'avfoundation', '-i', `:${d.audio}`];
    if (d.api === 'dshow') return ['-f', 'dshow', ...chArgs, '-i', `audio=${d.audio}`];
    return ['-f', 'alsa', ...alsaCh, '-i', d.audio];
  }
  // the device's own capture rate; the analysis rate is limited later by the fps filter
  // explicit mode/pixel format: see server/devices.mjs
  const v = deviceInputArgs(`device:${d.api}:${d.video}`, rateOverride ?? deviceRates.get(deviceKey(url)) ?? '30', opts);
  if (!withAudio || !v) return v;
  // sound of the same device in the same ffmpeg input (avfoundation, dshow) or as a second input (v4l2 + ALSA)
  if (d.api === 'avfoundation') return [...v.slice(0, -1), `${d.video}:${d.audio}`];
  if (d.api === 'dshow') return [...v.slice(0, -2), ...chArgs, '-i', `video=${d.video}:audio=${d.audio}`];
  return [...v, '-f', 'alsa', ...alsaCh, '-i', d.audio];
}

/** Device URL without the #audio/#ch suffix (key of the rate and format caches). */
const deviceKey = (url) => url.split('#')[0];

/** Stream specifier of the sound for an input URL (second input for test patterns and v4l2+alsa). */
export function audioMap(url) {
  if (url in TEST_PATTERNS) return '1:a:0';
  const d = parseDevice(url);
  if (d?.kind === 'device' && d.api === 'v4l2' && d.audio !== null) return '1:a:0';
  return '0:a:0';
}

/**
 * Sound for the recording output: the stream specifier of the sound inside this ffmpeg, or null.
 * Network inputs always carry their sound streams ('?' = optional); test tone and ALSA are a
 * second input only when the sound is requested; 'split' and own RTP have it in another process.
 */
export function recordAudioMap(url, { soundInProcess }) {
  if (url in TEST_PATTERNS) return soundInProcess ? '1:a:0' : null;
  const d = parseDevice(url);
  if (d) return soundInProcess && d.audio !== null ? audioMap(url) : null;
  return /^(rtsps?|rtmps?|rtp|udp|srt|rist|http|https|tcp):\/\//i.test(url) ? '0:a:0?' : null;
}

function inputArgs(url, transport, { audio = false, video = true, device = {}, clip = null } = {}) {
  if (url in TEST_PATTERNS) {
    const a = [];
    if (video) a.push('-re', '-f', 'lavfi', '-i', TEST_PATTERNS[url]);
    if (audio) a.push('-re', '-f', 'lavfi', '-i', TEST_TONE);
    return a;
  }
  const dev = deviceArgs(url, undefined, { ...device, audio });
  if (dev) return dev;
  // released file (#188): ffmpeg decodes it, paced and looped like the browser's <video loop>,
  // or from the playhead when the page steers the transport (#191, server/clip.mjs)
  const media = mediaFile(url);
  if (media) return mediaInputArgs(media, clip);
  const a = ['-fflags', 'nobuffer', '-flags', 'low_delay', '-analyzeduration', '1000000', '-probesize', '2000000'];
  // low latency: no reorder queue, no demuxer delay (the probe already ran separately)
  if (/^rtsps?:/i.test(url)) a.push('-rtsp_transport', transport === 'udp' ? 'udp' : 'tcp', '-timeout', '5000000', '-reorder_queue_size', '0', '-max_delay', '0');
  else a.push('-rw_timeout', '5000000');
  return [...a,...ristInput(url)];
}

/** First audio stream from ffmpeg's input banner: `Audio: aac (LC), 48000 Hz, stereo, fltp`. */
export function parseAudioBanner(stderr) {
  const line = stderr.split('\n').find((l) => /Stream #\d+:\d+.*: Audio: /.test(l));
  if (!line) return null;
  const m = /Audio: ([\w-]+)[^,]*,\s*(\d+) Hz,\s*([^,]+)/.exec(line);
  if (!m) return null;
  const layout = m[3].trim();
  const named = { mono: 1, stereo: 2, '2.1': 3, '3.0': 3, quad: 4, '4.0': 4, '5.0': 5, '5.0(side)': 5, '5.1': 6, '5.1(side)': 6, '6.1': 7, '7.1': 8 };
  const ch = named[layout] ?? Number(/(\d+) channels/.exec(layout)?.[1] ?? 0);
  return ch ? { codec: m[1], sampleRate: Number(m[2]), channels: ch, layout } : null;
}

/** Size and colour tags from ffmpeg's input banner (used when there is no ffprobe). */
export function parseFfmpegBanner(stderr) {
  const line = stderr.split('\n').find((l) => /Stream #\d+:\d+.*: Video: /.test(l));
  if (!line) {
    const audio = parseAudioBanner(stderr);
    return audio ? { width: 0, height: 0, fps: 0, audio } : null;
  }
  const size = /,\s*(\d{2,5})x(\d{2,5})\b/.exec(line);
  if (!size) return null;
  const codec = /Video: ([\w-]+)/.exec(line)?.[1];
  const fmt = /Video: [^,]+,\s*(\w+)(?:\(([^)]*)\))?/.exec(line);
  let range = 'unknown', matrix = 'unknown', primaries = 'unknown', transfer = 'unknown';
  for (const part of (fmt?.[2] ?? '').split(',').map((x) => x.trim())) {
    if (part === 'tv' || part === 'pc') range = part;
    else if (/^[\w-]+\/[\w-]+\/[\w-]+$/.test(part)) [matrix, primaries, transfer] = part.split('/');
    else if (/^(bt|smpte|arib|iec|gbr|ycgco|fcc)/.test(part)) matrix = primaries = transfer = part;
  }
  const fps = Number(/([\d.]+) fps/.exec(line)?.[1] ?? /([\d.]+) tbr/.exec(line)?.[1] ?? 0);
  return { width: Number(size[1]), height: Number(size[2]), codec, pixFmt: fmt?.[1], fps, transfer, primaries, matrix, range, audio: parseAudioBanner(stderr) };
}

function run(binary, a, timeoutMs) {
  return new Promise((ok) => {
    let p;
    try { p = spawn(binary, a, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); } catch { return ok(null); }
    let out = '', err = '';
    const timer = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => { err = (err + d).slice(-8000); });
    p.on('error', () => { clearTimeout(timer); ok(null); });
    p.on('close', (code) => { clearTimeout(timer); ok({ code, out, err }); });
  });
}

async function probe(url, transport, device = {}) {
  const dev = parseDevice(url);
  if (dev?.kind === 'audio') {
    // audio device: open it for a moment and read rate/channels from the banner
    const ffmpeg = ffmpegCandidates()[0];
    if (!ffmpeg) throw new BridgeError('ffmpeg.missing', 'ffmpeg not found');
    const r = await run(ffmpeg, ['-hide_banner', ...deviceArgs(url), '-t', '0.3', '-f', 'null', '-'], 15000);
    const audio = r && r.code === 0 ? parseAudioBanner(r.err) : null;
    if (audio) return { width: 0, height: 0, fps: 0, audio };
    throw (r && lastProblem(r.err)) ? new Error(lastProblem(r.err)) : new BridgeError('device.audioUnavailable', 'Audio device not available');
  }
  if (dev) {
    // devices: find a capture rate the device accepts, read size/format (and sound) from the banner
    const ffmpeg = ffmpegCandidates()[0];
    if (!ffmpeg) throw new BridgeError('ffmpeg.missing', 'ffmpeg not found');
    const key = url.split('#')[0];
    let last = '';
    const rates = device.rate ? [device.rate] : [deviceRates.get(key), ...DEVICE_RATES].filter(Boolean);
    for (const rate of rates) {
      const r = await run(ffmpeg, ['-hide_banner', ...deviceArgs(url, rate, device), '-frames:v', '1', '-f', 'null', '-'], 15000);
      if (!r) continue;
      const info = r.code === 0 ? parseFfmpegBanner(r.err) : null;
      if (info) { deviceRates.set(key, rate); return { ...info, fps: /\//.test(rate) ? Number(rate.split('/')[0]) / Number(rate.split('/')[1]) : Number(rate), audio: dev.audio !== null ? info.audio : null }; }
      last = lastProblem(r.err.split('\n').filter((l) => !/output file/i.test(l)).join('\n'));
    }
    throw last ? new Error(last) : new BridgeError('device.unavailable', 'Device not available');
  }
  if (url in TEST_PATTERNS) {
    return {
      width: 1920, height: 1080, codec: 'lavfi', fps: 25, transfer: 'bt709', primaries: 'bt709', matrix: 'bt709', range: 'tv',
      audio: { codec: 'lavfi', sampleRate: 48000, channels: 2, layout: 'stereo' },
    };
  }
  const rist = /^rist:/i.test(url);
  const ffmpegs = rist ? [await ffmpegFor(url)].filter(Boolean) : ffmpegCandidates();
  if (rist && !ffmpegs.length) {
    const problem = noFfmpegMessage(url);
    throw new BridgeError(problem.code,problem.message);
  }
  const probes = ffprobeCandidates(ffmpegs);
  if (!probes.length) {
    for (const ffmpeg of ffmpegs) {
      // Without an output ffmpeg prints the input banner and exits.
      const r = await run(ffmpeg, ['-hide_banner', ...inputArgs(url, transport)], 15000);
      if (!r) continue;
      const info = parseFfmpegBanner(r.err);
      if (info) return info;
      const line = r.err.trim().split('\n').filter((l) => !/output file/i.test(l)).pop();
      throw line ? new Error(line) : new BridgeError('source.unreachable', 'Source not reachable');
    }
    throw new BridgeError('ffmpeg.missing', 'ffmpeg not found');
  }
  const FFPROBE = probes[0];
  const a = ['-v', 'error', '-analyzeduration', '1000000', '-probesize', '2000000', '-show_entries',
    'stream=codec_type,width,height,codec_name,avg_frame_rate,r_frame_rate,color_transfer,color_primaries,color_space,color_range,pix_fmt,field_order,sample_rate,channels,channel_layout,start_time,duration:stream_tags=timecode:format=duration:format_tags=timecode',
    '-of', 'json'];
  if (/^rtsps?:/i.test(url)) a.push('-rtsp_transport', transport === 'udp' ? 'udp' : 'tcp');
  a.push(...ristInput(inputPath(url)));
  return new Promise((ok, fail) => {
    const p = spawn(FFPROBE, a, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { p.kill('SIGKILL'); fail(new BridgeError('source.timeout', 'Timed out opening the source')); }, 15000);
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', (e) => { clearTimeout(timer); fail(e); });
    p.on('close', (code) => {
      clearTimeout(timer);
      try {
        const json = JSON.parse(out);
        const streams = json.streams ?? [];
        const s = streams.find((x) => x.codec_type === 'video');
        const au = streams.find((x) => x.codec_type === 'audio' && Number(x.channels) > 0);
        if (!s && !au) throw err.trim() ? new Error(err.trim()) : new BridgeError('ffprobe.exit', `ffprobe exited with ${code}`, { code });
        const audio = au ? { codec: au.codec_name, sampleRate: Number(au.sample_rate), channels: Number(au.channels), layout: au.channel_layout ?? '' } : null;
        // several sound tracks of a file (server/tracks.mjs, #362)
        const tracks = mediaFile(url) ? soundTracks(streams) : [];
        if (audio && tracks.length > 1) audio.groups = trackGroups(tracks);
        if (!s) return ok({ width: 0, height: 0, fps: 0, audio });
        const rate = (r) => { const [n, d] = String(r ?? '0/1').split('/').map(Number); return d ? n / d : 0; };
        // start time code of the container (MOV tmcd, MXF …): stream tag of the video, any stream, or the format
        const timecode = s.tags?.timecode ?? streams.find((x) => x.tags?.timecode)?.tags?.timecode ?? json.format?.tags?.timecode;
        // length of the clip (transport on the file path, server/clip.mjs); 0 for a live source
        const duration = Number(s.duration) || Number(json.format?.duration) || 0;
        ok({
          ...(timecode ? { timecode, startTime: Number(s.start_time) } : {}), frameRate: s.r_frame_rate,
          ...(duration > 0 ? { duration } : {}),
          width: s.width, height: s.height, codec: s.codec_name, pixFmt: s.pix_fmt,
          fps: Math.round((rate(s.avg_frame_rate) || rate(s.r_frame_rate)) * 100) / 100,
          transfer: s.color_transfer ?? 'unknown', primaries: s.color_primaries ?? 'unknown',
          matrix: s.color_space ?? 'unknown', range: s.color_range ?? 'unknown', audio,
          ...(s.field_order && s.field_order !== 'unknown' ? { fieldOrder: s.field_order } : {}),
        });
      } catch (e) { fail(err.trim() ? new Error(err.trim().split('\n').pop()) : e); }
    });
  });
}

/**
 * Matrix and range for the Y'CbCr → R'G'B' conversion. swscale falls back to BT.601 for
 * untagged input, which skews every untagged HD camera stream – so decide explicitly:
 * tagged value first, otherwise BT.709 above SD and BT.601 for SD.
 */
export function decodeParams(info) {
  const m = String(info.matrix ?? '');
  const decodeMatrix = m.startsWith('bt2020') ? 'bt2020'
    : m === 'bt709' ? 'bt709'
      : m === 'smpte170m' || m === 'bt470bg' ? 'bt601'
        : m === 'smpte240m' ? 'smpte240m'
          : info.height > 576 ? 'bt709' : 'bt601';
  const decodeRange = info.range === 'pc' ? 'full' : 'limited';
  return { decodeMatrix, decodeRange };
}

/**
 * Unclipped Y′CbCr mode (format=yuv, issue #7): 4:4:4 16 bit as ffmpeg `ayuv64le` (A, Y′, Cb, Cr),
 * scaled without range or matrix conversion (in_range = out_range), so codes below black and
 * above white survive. n-bit codes arrive left-justified (× 2^(16−n)). RGB sources gain nothing
 * from it and stay on rgba64le.
 */
export function yuvParams(info, decodeMatrix, decodeRange) {
  const pf = String(info.pixFmt ?? '');
  if (/^(rgb|bgr|gbr|argb|abgr|0rgb|0bgr|x2rgb|x2bgr|pal8|yuva|ayuv)/.test(pf)) {
    return { yuv: false, ...field('note', bmsg('yuv.rgbSource', `Source is R′G′B′ (${pf}) – Y′CbCr path not possible, 16 bit R′G′B′`, { pixFmt: pf })) };
  }
  const bits = Number(/p(\d+)(le|be)?$/.exec(pf)?.[1] ?? /^(?:gray|y)(\d+)/.exec(pf)?.[1] ?? 8) || 8;
  const range = pf.startsWith('yuvj') ? 'full' : decodeRange;
  const m = decodeMatrix;
  return {
    yuv: true, bits, range,
    scale: `in_color_matrix=${m}:out_color_matrix=${m}:in_range=${range}:out_range=${range}`,
  };
}

/** ffprobe field_order: tt/bb/tb/bt = interlaced (two fields woven into one frame), progressive otherwise. */
export const isInterlaced = (fieldOrder) => ['tt', 'bb', 'tb', 'bt'].includes(String(fieldOrder ?? ''));

/** Output size: fit into maxWidth keeping aspect, even dimensions. */
export function outputSize(w, h, maxWidth) {
  if (!w || !h) return { width: 960, height: 540 };
  const width = maxWidth > 0 && w > maxWidth ? maxWidth : w;
  const height = Math.round((h * width) / w);
  return { width: width & ~1, height: Math.max(2, height & ~1) };
}

/**
 * ffmpeg argument lists. `audio` = 'fd3' (one process, PCM on pipe:3), 'split' (video
 * process + separate audio process on pipe:1, fallback for Windows) or 'none'.
 * `video: false` = audio only (PCM on pipe:1).
 * `pts: true` (protocol 2): showinfo/ashowinfo print the presentation timestamps on stderr
 * (parsed by PtsTracker); needs `-loglevel info`. Not in 'split' mode: two ffmpeg
 * processes open two sessions whose timestamps cannot be compared.
 * `tracks`: the group of sound tracks to measure (server/tracks.mjs), otherwise the first track.
 * `clip` (transport on the file path, server/clip.mjs): `{ pos, rate, frames }` – where the
 * decoder starts, how fast it reads, and `frames: 1` for the single picture of a pause.
 */
export function ffmpegArgs({ url, transport = 'tcp', vf = '', depth = 8, video = true, audio = 'none', pts = false, device = {}, pixFmt = '', log = 'error', codec = 'raw', gop = 50, ownInput = null, extra = [], clip = null, tracks = null }) {
  const test = url in TEST_PATTERNS;
  const withPts = pts && audio !== 'split';
  // time code (#28) and PTS (#24) both read showinfo output; level+info keeps the error lines recognisable
  const level = log !== 'error' ? log : withPts ? 'info' : 'error';
  const head = ['-hide_banner', '-loglevel', level, '-nostdin', ...(level === 'error' ? [] : ['-nostats'])];
  const pcm = (map, target) => [...(tracks ? groupArgs(tracks, withPts) : ['-map', map]), '-vn', '-sn', '-dn', ...(withPts && !(tracks?.tracks.length > 1) ? ['-af', 'ashowinfo'] : []), '-c:a', 'pcm_f32le', '-f', 'f32le', target];
  // PTS need a showinfo at the end of the chain (after fps=); the time-code showinfo at the start serves when nothing drops frames
  const needShowinfo = withPts && !(/^showinfo=/.test(vf) && !/(^|,)fps=/.test(vf));
  const vfPts = needShowinfo ? `${vf},showinfo=checksum=0` : vf;
  // codec 'h264' (#16): 8-bit 4:2:0 H.264 in FLV framing for remote bridges; no B-frames, no
  // lookahead, every packet flushed at once. `vf` must then produce yuv420p.
  // `extra`: further outputs of the same process (recording, server/recorder.mjs), after the analysis output
  const vid = [...videoOut({ codec, vfPts, depth, pixFmt, gop, frames: clip?.frames ?? 0 }), ...extra];
  // own RTP reception (server/rtsp.mjs): the picture comes as Matroska on stdin; sound, if
  // wanted, from a second ffmpeg with its own RTSP session (like 'split', no common PTS)
  if (ownInput && video) {
    return {
      main: [...head.filter((x) => x !== '-nostdin'), ...ownInput, ...vid],
      audio: audio === 'none' ? null : [...head, ...inputArgs(url, transport, { audio: true, video: false, device, clip }), ...pcm(audioMap(url), 'pipe:1')],
    };
  }
  if (!video) return { main: [...head, ...inputArgs(url, transport, { audio: true, video: false, device, clip }), ...pcm(test ? '0:a:0' : audioMap(url), 'pipe:1')], audio: null };
  if (audio === 'fd3') return { main: [...head, ...inputArgs(url, transport, { audio: true, device, clip }), ...vid, ...pcm(audioMap(url), 'pipe:3')], audio: null };
  if (audio === 'split') {
    return {
      main: [...head, ...inputArgs(url, transport, { device, clip }), ...vid],
      audio: [...head, ...inputArgs(url, transport, { audio: true, video: false, device, clip }), ...pcm(test ? '0:a:0' : audioMap(url), 'pipe:1')],
    };
  }
  return { main: [...head, ...inputArgs(url, transport, { device, clip }), ...vid], audio: null };
}

function videoOut({ codec, vfPts, depth, pixFmt, gop, frames = 0 }) {
  // `-frames:v 1`: the one picture of a paused clip (server/clip.mjs); ffmpeg then ends by itself
  const n = frames > 0 ? ['-frames:v', String(frames)] : [];
  return codec === 'h264'
    ? ['-map', '0:v:0', '-an', '-sn', '-dn', '-vf', vfPts, '-fps_mode', 'passthrough', '-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency',
      '-bf', '0', '-g', String(gop), '-pix_fmt', 'yuv420p', '-flush_packets', '1', ...n, '-f', 'flv', 'pipe:1']
    // '-threads 1' (encoder): ffmpeg's rawvideo encoder is frame-threaded and then hands each
    // frame out only when the next one comes in – one frame interval of latency for a memcpy
    // (measured, docs/research/low-latency.md)
    : ['-map', '0:v:0', '-an', '-sn', '-dn', '-vf', vfPts, '-fps_mode', 'passthrough', '-pix_fmt', pixFmt || (depth === 16 ? 'rgba64le' : 'rgba'), '-threads', '1', ...n, '-f', 'rawvideo', 'pipe:1'];
}

/**
 * Per-frame time code from ffmpeg's showinfo filter (`showinfo=checksum=0`, log level
 * `level+info`). Frame lines carry `n:` and `pts_time:`, side-data lines the time code of the
 * frame: "GOP timecode" (MPEG-2 GOP header) or "SMPTE 12-1 timecode" (H.264/HEVC SEI,
 * AV_FRAME_DATA_S12M_TIMECODE). Returns the items of the line in their order, usually one.
 * A sound record (ashowinfo) printed into the line is left out: its time is not the picture's.
 */
export function parseShowinfo(line) {
  if (!/Parsed_a?showinfo_\d+/.test(line)) return [];
  const items = parsePtsRecords(line).filter((r) => !r.audio).map((r) => ({ at: r.at, item: { frame: r.n, pts: r.pts } }));
  const sd = /side data - ([^:]*timecode[^:]*):\s*(.*)$/i.exec(line);
  const tc = sd && /(\d{2}:\d{2}:\d{2}[:;.,]\d{2})/.exec(sd[2])?.[1];
  if (tc) items.push({ at: sd.index, item: { timecode: tc, kind: /gop/i.test(sd[1]) ? 'gop' : 's12m' } });
  return items.sort((a, b) => a.at - b.at).map((i) => i.item);
}

/**
 * Routes stderr of an ffmpeg with showinfo: showinfo lines → time code messages
 * ({type:"tc", tc, tcPts, pts, kind}, at most every `minMs`), errors → `onError` (warnings dropped).
 */
export class ShowinfoTracker {
  constructor(send, onError, minMs = 40) {
    this.send = send; this.onError = onError; this.minMs = minMs;
    this.rest = ''; this.pts = NaN; this.tc = null; this.tcPts = NaN; this.kind = ''; this.first = NaN; this.lastSent = 0;
  }
  push(chunk) {
    const lines = (this.rest + chunk).split(/\r?\n/);
    this.rest = lines.pop() ?? '';
    for (const l of lines) this.line(l);
  }
  line(l) {
    const items = parseShowinfo(l);
    if (!items.length) {
      const m = /\[(error|fatal|panic)\]\s*(.*)$/.exec(l);
      if (m) this.onError(m[2]);
    }
    for (const r of items) this.item(r);
  }
  item(r) {
    if ('frame' in r) {
      this.pts = r.pts;
      if (!Number.isFinite(this.first)) this.first = r.pts;
      const now = Date.now();
      if (now - this.lastSent >= this.minMs) { this.lastSent = now; this.send({ type: 'tc', tc: this.tc, tcPts: this.tcPts, pts: this.pts, first: this.first, kind: this.kind || null }); }
    } else {
      // side data follows its frame line
      this.tc = r.timecode; this.tcPts = this.pts; this.kind = r.kind;
    }
  }
}

const PTS_RECORD = /(?:\[Parsed_(a?)showinfo_(\d+) @ [^\]]+\]\s+(?:\[info\]\s*)?)?n:\s*(\d+)\s+pts:\s*(?:-?\d+|NOPTS)\s+pts_time:\s*(NOPTS|-?[\d.e+-]+)(.*?)(?=(?:\[Parsed_a?showinfo_\d+ @ [^\]]+\]\s+(?:\[info\]\s*)?)?n:\s*\d+\s+pts:|$)/g;
/**
 * All showinfo/ashowinfo frame records of one stderr line → [{ at, audio, inst, n, pts, samples }],
 * `at` = position in the line. Usually one. ffmpeg prints a record in several pieces, picture and
 * sound come from two threads: when they meet, two records share a line and the second has no
 * `[Parsed_…]` prefix (inst −1). It can follow without a space (`color_range:tvn:6 pts:…`).
 * `inst` is the filter instance (Parsed_showinfo_<inst>); with two showinfo filters in the
 * chain the last one (highest number) counts the frames that leave ffmpeg.
 */
export function parsePtsRecords(line) {
  if (!line.includes('pts_time:')) return [];
  return [...line.matchAll(PTS_RECORD)].map((m) => {
    const samples = Number(/nb_samples:(\d+)/.exec(m[5])?.[1] ?? 0), named = m[2] !== undefined;
    return { at: m.index, audio: named ? m[1] === 'a' : samples > 0, inst: named ? Number(m[2]) : -1, n: Number(m[3]), pts: m[4] === 'NOPTS' ? NaN : Number(m[4]), samples };
  });
}
/** First frame record of a line (null for other lines). */
export const parsePtsLine = (line) => parsePtsRecords(line)[0] ?? null;

/**
 * Presentation timestamps from ffmpeg's stderr. Video: frame number → PTS. Audio: the
 * sample index of every audio frame is counted; an anchor {index, pts} is reported for the
 * first frame, after a jump of more than 5 ms (capture devices jitter by a few ms) and at
 * least every 5 s. A lost sound line is made up for by the frame number: otherwise every sample
 * after it would carry a time that is too late, and the A/V offset would be off by whole frames.
 * `filters`: how many showinfo filters the picture chain has (showinfoCount). With two, both count
 * frames from 0; only the last one counts those that leave ffmpeg, so nothing is answered until
 * both have shown up, and a record without its prefix is left out: it could belong to either.
 */
export class PtsTracker {
  constructor(sampleRate, onAnchor, filters = 1) {
    this.fs = sampleRate; this.onAnchor = onAnchor; this.filters = filters;
    this.video = new Map(); /* filter instance → (frame number → PTS) */ this.samples = 0; this.last = null; this.lastAt = -Infinity; this.rest = '';
    this.audioN = -1; this.frameSize = 0;
  }
  /** Feed raw stderr text; returns the lines that are not showinfo output. */
  feed(text) {
    const lines = (this.rest + text).split('\n');
    this.rest = lines.pop() ?? '';
    const other = [];
    for (const l of lines) {
      const records = parsePtsRecords(l);
      if (!records.length && !/Parsed_a?showinfo/.test(l)) other.push(l);
      for (const r of records) if (r.audio) this.sound(r); else this.picture(r);
    }
    return other;
  }
  picture(r) {
    const inst = this.filters > 1 ? r.inst : 0;
    if (inst < 0) return;
    if (!this.video.has(inst)) this.video.set(inst, new Map());
    if (!Number.isFinite(r.pts)) return;
    const times = this.video.get(inst);
    times.set(r.n, r.pts); if (times.size > 600) times.delete(times.keys().next().value);
  }
  sound(r) {
    if (r.n > this.audioN + 1) this.samples += (r.n - this.audioN - 1) * (this.frameSize || r.samples);
    this.audioN = r.n; this.frameSize = r.samples;
    const predicted = this.last ? this.last.pts + (this.samples - this.last.index) / this.fs : NaN;
    if (Number.isFinite(r.pts) && (!this.last || Math.abs(r.pts - predicted) > 0.005 || r.pts - this.lastAt >= 5)) {
      this.last = { index: this.samples, pts: r.pts }; this.lastAt = r.pts;
      this.onAnchor?.(this.samples, r.pts);
    }
    this.samples += r.samples;
  }
  videoPts(n) {
    if (!this.video.size || this.video.size < this.filters) return undefined;
    const times = this.video.get(Math.max(...this.video.keys())), v = times.get(n);
    times.delete(n);
    return v;
  }
}
/** Number of showinfo filters in the picture chain (`-vf`) of an ffmpeg argument list. */
export const showinfoCount = (args) => (args[args.indexOf('-vf') + 1]?.match(/(^|,)showinfo=/g) ?? []).length;

export { packetHeader, AudioPacketizer } from './proto2.mjs';
import { packetHeader, AudioPacketizer } from './proto2.mjs';
import { benchFfmpeg } from './bench.mjs';
// Free/Pro (lz-lizenz): the bridge checks the same functions as the page, so the API cannot go round it
import { sperre, funktionFuerUrl } from './lizenz.mjs';
import { ladeDatei as ladeLizenz, einspielen as lizenzEinspielen, status as lizenzStatus, lizenzText } from './lizenzDatei.mjs';

async function startStream(ws, params) {
  const url = params.get('url') ?? '';
  const problem = validateInput(url);
  if (problem) return fail(ws, problem);
  const lock = sperre(funktionFuerUrl(url));
  if (lock) return fail(ws, lock);
  if (url === 'resolve:') return startResolve(ws, params);
  if (url.startsWith('decklink:')) return startDeckLink(ws, params, url);
  if (url.startsWith('aja:')) return startAja(ws, params, url);
  if (url.startsWith('ndi:')) return startNdi(ws, params, url);
  if (url.startsWith('wincap:')) return startWincap(ws, params, url);
  if (url.startsWith('folder:')) return startFolder(ws, params, url);
  // ST 2110-20 / 2022-6 network input by name (#228, server/st2110/): `st2110:<input>`
  if (/^st2110:[a-z0-9][a-z0-9-]{0,31}$/.test(url)) return startSt2110Input(ws, params, url);
  // ST 2110 audio/ANC from the network (#226, #227), own receive with ST 2022-7 and pcap (server/st2110stream.mjs)
  if (url.startsWith('st2110:')) return startSt2110(ws, url, { ptpNow: clockNow, allowCapture: ws.recordAllowed === true, fail });
  // Dolby E programs of a pair the browser uploads (#234, server/dolbye.mjs)
  if (url.startsWith('dolbye:')) return startDolbyE(ws, url, { ffmpeg: ffmpegCandidates()[0], fail });
  if (url.startsWith('rec:')) {
    const ffmpeg = ffmpegCandidates()[0];
    if (!ffmpeg) return fail(ws, bmsg('ffmpeg.missing', 'ffmpeg not found'));
    return startPlayback(ws, params, url, { ffmpeg, ffprobe: ffprobeCandidates([ffmpeg])[0] ?? '', roots: () => RECORD_ROOTS, fail, outputSize, decodeParams, applyDecodeOverride, deviceOptions });
  }
  const transport = params.get('transport') ?? 'tcp';
  // compressed transport for remote bridges (#16): 8 bit only, decoded by the browser; excludes the Y'CbCr path (#7)
  const h264 = params.get('codec') === 'h264';
  const wantYuv = params.get('format') === 'yuv' && !h264;
  const depth = wantYuv || params.get('depth') === '16' ? 16 : 8;
  const maxWidth = Math.min(3840, Math.max(0, Number(params.get('width') ?? 960) || 0));
  const fpsLimit = Math.min(60, Math.max(0, Number(params.get('fps') ?? 0) || 0));
  const wantAudio = params.get('audio') === '1';

  const device = deviceOptions(params);
  if (url.startsWith('device:') && (!device.pixfmt || !device.size)) {
    // without an explicit choice: the deepest raw format the device lists, and on macOS
    // a defined mode (avfoundation otherwise takes an arbitrary one)
    const formats = await deviceFormats(url);
    device.pixfmt ??= pickPixfmt(formats.pixfmts) ?? undefined;
    if (!device.size && parseDeviceUrl(url)?.fmt === 'avfoundation') device.size = defaultMode(formats.modes) ?? undefined;
  }
  let info;
  try { info = await probe(url, transport, device); } catch (e) { return fail(ws, e); }
  if (ws.readyState !== ws.OPEN) return;
  // a still carries no frame rate of its own: ffmpeg repeats it at STILL_FPS (server/media.mjs)
  if (mediaFile(url)?.still) info = { ...info, fps: STILL_FPS };
  const trackGroup = info.audio?.groups ? pickGroup(info.audio.groups, params.get('track')) : null;
  const heard = trackGroup ? { ...info.audio, ...trackGroup } : info.audio;
  const audioInfo = wantAudio && heard?.sampleRate && heard?.channels ? heard : null;
  const video = !!info.width && !(wantAudio && params.get('video') === '0');
  if (!video && !audioInfo) return fail(ws, wantAudio ? bmsg('source.noPictureNoSound', 'Neither picture nor sound in this source') : bmsg('source.noVideo', 'No video stream in this source'));
  // crop before the scaler (#217, server/tiles.mjs): the analysis picture is one part of the input
  const crop = video ? parseCrop(params.get('crop')) : null;
  const cropPx = crop ? tileCropPixels(crop, info.width, info.height) : null;
  const { width, height } = video ? outputSize(cropPx?.w ?? info.width, cropPx?.h ?? info.height, maxWidth) : { width: 0, height: 0 };
  const bytesPerFrame = width * height * 4 * (depth / 8);
  const outDepth = h264 ? 8 : depth;
  // Transport on the file path (#191, server/clip.mjs): a clip is played, paused, stepped and
  // scrubbed like in the browser path. A still has nothing to play, a live source nothing to seek.
  const file = mediaFile(url);
  const fieldPlan = video ? interlacePlan(probeFieldOrder(info.fieldOrder), interlaceOptions(params)) : interlacePlan(null);
  const rates = scanRates(fieldPlan, info.fps, fpsLimit);
  const clip = file && !file.still && video
    ? new ClipTransport({
      duration: info.duration, fps: rates.preview,
      send: (m) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); },
      relaunch: () => relaunch(),
    })
    : null;

  // The scale filter converts Y'CbCr → R'G'B' with the stream's own matrix/range but
  // leaves the transfer function untouched, so PQ/HLG code values arrive unchanged.
  const { decodeMatrix, decodeRange } = applyDecodeOverride(decodeParams(info), device);
  const yp = wantYuv ? yuvParams(info, decodeMatrix, decodeRange) : null;
  const vf = h264
    // H.264: stay in Y'CbCr with the source matrix, narrow range; the browser converts with decodeMatrix (src/yuv.ts)
    ? [`scale=${width}:${height}:flags=area:in_color_matrix=${decodeMatrix}:in_range=${decodeRange}:out_color_matrix=${decodeMatrix}:out_range=limited`, 'format=yuv420p']
    : [yp?.yuv ? `scale=${width}:${height}:flags=area:${yp.scale}` : `scale=${width}:${height}:flags=area:in_color_matrix=${decodeMatrix}:in_range=${decodeRange}`];
  // interlaced sources (server/interlace.mjs, #219): by default scale each field on its own
  // (swscale interl) so the two fields of a frame are not blended vertically; the frame itself
  // stays one picture (both fields woven). Per source: field order forced, or de-interlaced with
  // bwdif on the full picture before the scaler.
  if (fieldPlan.interl) vf[0] = vf[0].replace(/^scale=([^,]*)/, 'scale=$1:interl=1');
  // tile pictures (#217): same scaler options, own size; asked for with `tiles` (also empty: the
  // page may add tiles later, and their frames need the proto-2 header)
  const scaleVf = vf[0];
  const tileCapable = video && !h264 && params.has('tiles');
  let tileSpec = tileCapable ? String(params.get('tiles') ?? '') : '';
  let tiles = parseTiles(tileSpec);
  if (cropPx) vf.unshift(cropFilter(cropPx));
  if (fieldPlan.filter) vf.unshift(fieldPlan.filter);
  if (fpsLimit && (!rates.full || fpsLimit < rates.full)) vf.push(`fps=${fpsLimit}`);
  // time code of every source frame (before scale/fps): showinfo side data, see ShowinfoTracker
  const wantTc = video && params.get('tc') !== '0';
  if (wantTc) vf.unshift('showinfo=checksum=0');
  // QC metrics (#202, server/signalstats.mjs): on the full Y′CbCr picture, before the scaler –
  // afterwards it would be R′G′B′ and the broadcast range meaningless. Costs about 6 ms per
  // 1080p frame, therefore only on request.
  const wantSignal = video && params.get('signal') === '1';
  if (wantSignal) vf.unshift(SIGNALSTATS_VF);
  // srt:// needs an ffmpeg with libsrt (the shipped one has it), rist:// one with librist (#304)
  const ffmpeg = await ffmpegFor(url);
  if (!ffmpeg) return fail(ws, noFfmpegMessage(url));

  // own RTP reception (low-latency mode, server/rtsp.mjs): access units end at the RTP
  // marker bit instead of one frame later in ffmpeg's parser; ffmpeg's RTSP is the fallback
  let own = null, ownNote = null;
  if (params.get('rtp') === 'own' && video) {
    if (!/^rtsp:\/\//i.test(url)) ownNote = bmsg('rtp.ownRtspOnly', 'Own RTP reception only for rtsp:// – ffmpeg receives');
    else {
      try { own = await startOwnRtp(url, { transport: transport === 'udp' ? 'udp' : 'tcp', width: info.width, height: info.height }); } catch (e) { ownNote = bmsg('rtp.ownFailed', `Own RTP reception not possible (${e.message}) – ffmpeg receives`, { reason: toMsg(e) }); }
      if (ws.readyState !== ws.OPEN) { own?.stop(); return; }
    }
  }

  // pts=1: picture headers even without sound – fixed playout delay in the client (#244)
  const proto = wantAudio || h264 || tileCapable || params.get('pts') === '1' ? 2 : 1;
  const { audio: _probed, ...videoInfo } = info;
  const msg = { type: 'info', ...videoInfo, decodeMatrix, sourceWidth: info.width, sourceHeight: info.height, sourceFps: info.fps, width, height, depth: outDepth, fps: video ? rates.preview : 0 };
  Object.assign(msg, interlaceInfo(fieldPlan));
  if (cropPx) msg.crop = [cropPx.x, cropPx.y, cropPx.w, cropPx.h];
  if (tileCapable) msg.tiles = true;
  if (clip) msg.clip = { duration: clip.duration, fps: clip.fps, loop: clip.loop };
  if (own) msg.rtp = { own: true, transport: own.info.transport, codec: own.info.codec };
  else if (ownNote) msg.rtp = { own: false, ...field('note', ownNote) };
  if (h264 && video) Object.assign(msg, { transport: 'h264', range: 'tv' });
  else if (yp?.yuv) Object.assign(msg, { format: 'yuv', yuvRange: yp.range, bits: yp.bits });
  else if (yp) Object.assign(msg, { format: 'rgb', note: yp.note, noteCode: yp.noteCode, noteParams: yp.noteParams });
  if (proto === 2) {
    Object.assign(msg, {
      proto: 2,
      audio: audioInfo ? {
        sampleRate: audioInfo.sampleRate, channels: audioInfo.channels, format: 'f32le', layout: audioInfo.layout || '',
        codec: audioInfo.codec, sourceSampleRate: audioInfo.sampleRate, sourceChannels: audioInfo.channels,
        ...(trackGroup ? { track: trackGroup.id, groups: audioInfo.groups.map((g) => ({ id: g.id, channels: g.channels })) } : {}),
      } : null,
    });
  }
  ws.send(JSON.stringify(msg));

  // tile pictures (#217, server/tiles.mjs): planned at every launch, so an old process never
  // hands frames of the old size to the new assemblers; their sizes go to the page first
  const tilePixFmt = yp?.yuv ? 'ayuv64le' : depth === 16 ? 'rgba64le' : 'rgba';
  // generation: frames of an earlier tile list (still in the pipe) never pass for the new one
  let tilePlan = null, tileBudget = 0, tileGen = 0;
  const tileNo = [];
  const planTiles = () => {
    tilePlan = tiles.length ? tileGraph({ tiles, srcW: info.width, srcH: info.height, scale: scaleVf, pre: fieldPlan.filter ? [fieldPlan.filter] : [] }) : null;
    const outs = tilePlan?.outputs ?? [];
    tileNo.length = 0; outs.forEach(() => tileNo.push(0));
    const gen = ++tileGen;
    tileBudget = outs.reduce((a, o) => a + o.width * o.height * 4 * (depth / 8), 0);
    if (tileCapable && ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify({ type: 'tiles', spec: tileSpec, gen, tiles: outs.map((o) => ({ width: o.width, height: o.height, crop: [o.crop.x, o.crop.y, o.crop.w, o.crop.h], fps: o.fps || msg.fps, depth, format: yp?.yuv ? 'yuv' : 'rgb' })) }));
    }
    return { outs, gen };
  };
  const sendTile = (k, frame, gen) => {
    if (ws.readyState !== ws.OPEN) return;
    // same rule as the analysis picture: drop instead of queueing when the page falls behind
    if (ws.bufferedAmount < (bytesPerFrame + tileBudget) * 2) { ws.send(Buffer.concat([packetHeader(tileMagic(k), tileNo[k], gen), frame]), { binary: true }); sent++; } else dropped++;
    tileNo[k]++;
  };

  // own reception: the sound needs a second ffmpeg with its own session ('split')
  let ristStats;
  const onRist = /^rist:/i.test(url) ? ristCounters(s => { ristStats = s; }) : null;
  let sent = 0, dropped = 0, frameNo = 0, stderr = '', closed = false, split = process.env.LZS_AUDIO_SPLIT === '1' || !!own;
  const procs = new Set();
  // local recording (server/recorder.mjs): a second output of this ffmpeg; toggling restarts it
  let current = null, restarting = false, recAudio = null;
  const recorder = video ? new StreamRecorder({
    url, ffmpeg, ffprobe: ffprobeCandidates([ffmpeg])[0] ?? '', allowed: ws.recordAllowed === true, roots: () => RECORD_ROOTS, clock: clockNow,
    pro: () => sperre('aufnahme'),
    send: (m) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); },
    restart: () => restart(),
    media: () => ({ width: info.width, height: info.height, fps: rates.full, filter: fieldPlan.filter, codec: info.codec, audioMap: recAudio,
      audioChannels: audioInfo?.channels, sampleRate: audioInfo?.sampleRate, sameClock: !split && !!recAudio && (recAudio.startsWith('0:') || url in TEST_PATTERNS) }),
  }) : null;
  ws.on('message', (data, isBinary) => {
    if (isBinary) return;
    let m;
    try { m = JSON.parse(String(data)); } catch { return; }
    // transport of a clip (server/clip.mjs); everything else belongs to the recorder
    if (m?.type === 'clip') { clip?.handle(m); return; }
    // another set of tile pictures (#217): ffmpeg again with the new graph
    if (m?.type === 'tiles') {
      if (!tileCapable) return;
      tileSpec = String(m.tiles ?? ''); tiles = parseTiles(tileSpec);
      if (current) restart(); else relaunch();
      return;
    }
    if (!recorder) return;
    recorder.handle(m).catch((e) => recorder.error(e));
  });
  /** end ffmpeg; gracefully (SIGINT: segment trailer written) while it records */
  const stopProc = (p, graceful) => {
    if (!graceful || p.exitCode !== null) return p.kill('SIGKILL');
    if (own) p.stdin?.end(); else if (p.quitByStdin) p.stdin?.end('q'); else p.kill('SIGINT');
    setTimeout(() => { if (p.exitCode === null && p.signalCode === null) p.kill('SIGKILL'); }, 5000).unref();
  };
  const restart = () => {
    if (closed || !current) return;
    restarting = true;
    stopProc(current, true);
  };
  /** Buffers of the frame stream: nothing of the old process may end up in the new picture. */
  const resetStream = () => {
    assembler.pending = []; assembler.bytes = 0; waiting.length = 0;
    demux = makeDemux(); waitKey = true;
    stderr = '';
  };
  /**
   * ffmpeg again, with the playhead as it stands now (transport): a running process is stopped
   * and its close handler starts the next one; when none runs – the single picture of a pause has
   * been handed out – right away. Commands arriving in between coalesce, because launch() reads
   * the playhead only when it starts.
   */
  const relaunch = () => {
    if (closed || ws.readyState !== ws.OPEN) return;
    if (current) { if (!restarting) { restarting = true; stopProc(current, false); } return; }
    resetStream();
    launch(split ? 'split' : 'fd3');
  };
  const packetizer = audioInfo ? new AudioPacketizer(audioInfo.sampleRate, audioInfo.channels, (buf) => { if (ws.readyState === ws.OPEN) ws.send(buf, { binary: true }); }) : null;

  // H.264: whole access units from the FLV demuxer; when the browser falls behind, skip to
  // the next key frame (a dropped delta frame would corrupt everything up to it)
  let waitKey = false;
  const makeDemux = () => h264 ? new FlvH264Demuxer(({ codec }) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: 'video', codec, format: 'annexb' }));
  }, ({ key, data }) => {
    if (ws.readyState !== ws.OPEN) return;
    if (key) waitKey = false;
    if (!waitKey && ws.bufferedAmount < 4 * 1024 * 1024) {
      ws.send(Buffer.concat([packetHeader(key ? 'LZHK' : 'LZHD', frameNo, Date.now()), data]), { binary: true });
      sent++;
    } else { waitKey = true; dropped++; }
    clip?.onFrame();
    frameNo++;
  }) : null;
  let demux = makeDemux();
  // PTS (protocol 2 with picture and sound in one process): from showinfo/ashowinfo on stderr
  let pts = null;
  /** frames waiting for their PTS line (at most 150 ms, then sent with NaN) */
  const waiting = [];
  // latency stamps (server/stamp.mjs) read here on the raw 8-bit R′G′B′ path: stamp → out of
  // ffmpeg, reported with the 1-s stats (the H.264 path carries the bridge clock per frame)
  const stampAges = [];
  const canStamp = video && !h264 && depth === 8 && !yp?.yuv;
  const sendFrame = (no, frame, t) => {
    // Drop instead of queueing when the browser falls behind: scopes want the newest frame.
    // This applies to video only – audio is never dropped.
    if (ws.readyState !== ws.OPEN) return;
    if (canStamp && stampAges.length < 240) {
      const st = readStamp(frame, width, height, 255);
      if (st) stampAges.push(stampAge(st.ms, Date.now()));
    }
    if (ws.bufferedAmount < bytesPerFrame * 2) {
      ws.send(proto === 2 ? Buffer.concat([packetHeader('LZV1', no, t), frame]) : frame, { binary: true });
      sent++;
    } else dropped++;
  };
  const flushWaiting = (force = false) => {
    while (waiting.length) {
      const w = waiting[0];
      const t = pts?.videoPts(w.no);
      if (t === undefined && !force && Date.now() - w.at < 150) break;
      waiting.shift();
      sendFrame(w.no, w.frame, t ?? NaN);
    }
  };
  const onVideo = h264 ? (chunk) => {
    try { demux.push(chunk); } catch (e) { stderr += `\n${e.message}`; }
  } : (chunk) => assembler.push(chunk);
  // whole frames only (server/frames.mjs): never parts of two pictures in one message
  const assembler = new FrameAssembler(bytesPerFrame, (frame) => {
    if (pts) { waiting.push({ no: frameNo, frame, at: Date.now() }); if (waiting.length > 8) flushWaiting(true); flushWaiting(); }
    else sendFrame(frameNo, frame, NaN);
    // playhead of a clip: counted from the decoded frames, not from ffmpeg's own progress
    // (a frame the busy socket drops has still gone by in the clip)
    clip?.onFrame();
    frameNo++;
  });
  const ptsTimer = setInterval(() => flushWaiting(), 50);

  const finish = (code, text) => {
    if (closed) return;
    closed = true;
    packetizer?.flush();
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify({ type: code === 0 ? 'end' : 'error', ...toMsg(text || bmsg('ffmpeg.exit', `ffmpeg exited (${code})`, { code })) }));
      ws.close();
    }
  };

  const launch = (mode) => {
    // position and pace of a clip; paused it is one single picture (`-frames:v 1`) and no sound –
    // the sound output would otherwise race to the end of the file on its own
    const clipIn = clip?.input() ?? null;
    const paused = !!clipIn && clipIn.frames > 0;
    const sound = audioInfo && !paused;
    // PTS (#24) only on the raw path: H.264 packets carry the bridge clock (#16) instead
    const withPts = proto === 2 && video && !!sound && mode === 'fd3' && !h264;
    const fd3 = mode === 'fd3' && video && !!sound;
    recAudio = own ? null : recordAudioMap(url, { soundInProcess: fd3 });
    const rec = recorder?.outputs(4) ?? { args: [], pipes: 0, sessions: [] };
    // tile pictures after the recording pipes (fd 4 + rec.pipes …); a paused clip: one picture each
    const { outs, gen: tgen } = planTiles();
    const tileFd = 4 + rec.pipes;
    const tileArgs = tilePlan ? ['-filter_complex', tilePlan.graph, ...tileOutputArgs(outs, tilePixFmt, tileFd, paused ? 1 : 0)] : [];
    const args = ffmpegArgs({ url, transport, vf: vf.join(','), depth, video, audio: sound ? mode : 'none', pts: withPts, device, pixFmt: yp?.yuv ? 'ayuv64le' : '', log: wantTc || wantSignal ? 'level+info' : 'error',
      codec: h264 ? 'h264' : 'raw', gop: Math.max(10, Math.round((rates.preview || 25) * 2)), ownInput: own?.inputArgs ?? null, extra: [...rec.args, ...tileArgs], clip: clipIn, tracks: trackGroup });
    pts = withPts ? new PtsTracker(audioInfo.sampleRate, (index, t) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: 'apts', index, pts: t })); }, showinfoCount(args.main)) : null;
    const t0 = Date.now();
    let audioBytes = 0;
    const onAudio = (c) => { audioBytes += c.length; packetizer.push(c); };
    const spawnOne = (a, withFd3, tracker, stdin = 'ignore', pipes = 0) => {
      const stdio = [stdin, 'pipe', 'pipe'];
      if (withFd3 || pipes) stdio.push(withFd3 ? 'pipe' : 'ignore');
      for (let i = 0; i < pipes; i++) stdio.push('pipe');
      const p = spawn(ffmpeg, a, { stdio, windowsHide: true });
      procs.add(p);
      STREAM_PROCS.set(p, () => !!recorder && (recorder.active || recorder.closing.size > 0)); p.on('exit', () => STREAM_PROCS.delete(p));
      // time code (#28): showinfo side data; PTS (#24): PtsTracker; errors go to the stderr tail
      const tc = wantTc ? new ShowinfoTracker((m) => { recorder?.onTc(m.tc); if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); }, (e) => { stderr = (stderr + '\n' + e).slice(-2000); }) : null;
      const sig = wantSignal ? new SignalstatsTracker((m) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: 'signal', ...m })); }) : null;
      p.stderr.on('data', (d) => {
        const text = String(d);
        onRist?.(text);
        tc?.push(text);
        // the metadata lines are ours; what is left over is an error and belongs in the tail
        const rest = sig ? sig.push(text).join('\n') : text;
        if (tracker) {
          const other = tracker.feed(rest);
          if (!tc && other.length) stderr = (stderr + '\n' + other.join('\n')).slice(-2000);
          flushWaiting();
        } else if (!tc && rest.trim()) stderr = (stderr + rest).slice(-2000);
      });
      return p;
    };
    // Windows has no SIGINT for child processes (kill = TerminateProcess): while recording, ffmpeg
    // reads `q` from stdin instead, so the segment trailer and the segment list are written
    const quitByStdin = !own && rec.sessions.length > 0 && process.platform === 'win32';
    const main = spawnOne(quitByStdin ? args.main.filter((x) => x !== '-nostdin') : args.main, fd3, pts, own || quitByStdin ? 'pipe' : 'ignore', rec.pipes + outs.length);
    main.quitByStdin = quitByStdin;
    current = main;
    if (rec.sessions.length) recorder.attach(main, rec);
    if (own) own.attach(main.stdin);
    main.stdout.on('data', video ? onVideo : onAudio);
    if (fd3) main.stdio[3].on('data', onAudio);
    outs.forEach((o, k) => {
      const asm = new FrameAssembler(o.width * o.height * 4 * (depth / 8), (frame) => sendTile(k, frame, tgen));
      main.stdio[tileFd + k]?.on('data', (c) => asm.push(c));
    });
    let side = null;
    if (args.audio) {
      side = spawnOne(args.audio, false);
      side.stdout.on('data', onAudio);
      side.on('close', (code) => { procs.delete(side); if (code && !closed) stderr += `\nSound: ffmpeg exited (${code})`; });
    }
    main.on('error', (e) => fail(ws, bmsg('ffmpeg.spawn', `ffmpeg cannot be started: ${e.message}`, { reason: e.message })));
    main.on('close', (code) => {
      procs.delete(main);
      if (current === main) current = null;
      // recording switched on or off: same source, new ffmpeg (frames continue on this socket)
      if (restarting && !closed && ws.readyState === ws.OPEN) {
        restarting = false;
        side?.kill('SIGKILL');
        resetStream();
        return launch(split ? 'split' : 'fd3');
      }
      // clip: the single picture of a pause is on the scopes, or the clip ran to its end –
      // the socket stays open with the picture it has (loop: on from the start)
      if (clip && !closed && ws.readyState === ws.OPEN) {
        const next = clip.onExit(code);
        if (next === 'relaunch') { side?.kill('SIGKILL'); resetStream(); return launch(split ? 'split' : 'fd3'); }
        if (next === 'hold') { side?.kill('SIGKILL'); flushWaiting(true); recorder?.ended('end'); return; }
      }
      recorder?.ended('end');
      // pipe:3 not usable (e.g. handle inheritance on Windows): retry with a second process
      if (fd3 && code !== 0 && !closed && ws.readyState === ws.OPEN && audioBytes === 0 && Date.now() - t0 < 8000
        && /pipe:3|bad file descriptor|invalid argument|error opening output/i.test(stderr.split('\n').filter((l) => /error|invalid|bad file/i.test(l)).join('\n'))) {
        stderr = ''; split = true;
        return launch('split');
      }
      side?.kill('SIGKILL');
      flushWaiting(true);
      finish(code, lastProblem(stderr));
    });
  };
  launch(split ? 'split' : 'fd3');

  const stats = setInterval(() => {
    if (ws.readyState !== ws.OPEN) return;
    const st = { type: 'stats', sent, dropped };
    if (stampAges.length) { st.stampAge = ageStats(stampAges); stampAges.length = 0; }
    if (packetizer) Object.assign(st, { audioSent: packetizer.packets, audioDropped: 0, audioGaps: 0, audioSplit: split, pts: !!pts });
    if (own) st.rtp = own.report();
    if (ristStats) st.rist = ristStats;
    if (recorder?.active) st.rec = recorder.status();
    if (recorder?.ringActive) st.ring = recorder.ringStatus();
    ws.send(JSON.stringify(st));
    // where the playhead stands (the page interpolates in between)
    clip?.report();
  }, 1000);
  own?.on('error', (e) => { stderr = (stderr + `\nOwn RTP reception: ${e.message}`).slice(-2000); });
  ws.on('close', () => {
    clearInterval(stats); clearInterval(ptsTimer); closed = true;
    const recording = !!recorder && (recorder.active || recorder.closing.size > 0);
    recorder?.ended('closed');
    for (const p of procs) stopProc(p, recording && p === current);
    own?.stop();
  });
}

/** mean/min/max of stamp ages (ms) for the stats message */
export function ageStats(v) {
  let sum = 0, min = Infinity, max = -Infinity;
  for (const x of v) { sum += x; min = Math.min(min, x); max = Math.max(max, x); }
  return { mean: sum / v.length, min, max };
}

/** The line of ffmpeg's stderr that explains an exit (errors first, info lines skipped). */
export function lastProblem(stderr) {
  const lines = stderr.split('\n').map((l) => l.trim()).filter(Boolean);
  const err = lines.filter((l) => /error|fail|invalid|no such|not found|denied|unable|could not|cannot/i.test(l));
  return (err.length ? err : lines).pop() ?? '';
}

/**
 * DaVinci Resolve as input: server/resolve_helper.py exports the current (graded)
 * frame as 16-bit TIFF through Resolve's scripting API; we read it and send frames.
 */
function pythonCandidates() {
  const list = [process.env.LZ_PYTHON, process.platform === 'win32' ? 'python' : '/usr/bin/python3', 'python3'].filter(Boolean);
  return [...new Set(list)];
}

async function startResolve(ws, params) {
  const depth = params.get('depth') === '8' ? 8 : 16;
  const maxWidth = Math.min(3840, Math.max(0, Number(params.get('width') ?? 960) || 0));
  const fps = Math.min(30, Math.max(1, Number(params.get('fps')) || 10));
  const dir = await mkdtemp(join(tmpdir(), 'lz-scopes-resolve-'));
  const helper = fileURLToPath(new URL('./resolve_helper.py', import.meta.url)).replace(`app.asar${sep}`, `app.asar.unpacked${sep}`);
  let py = null;
  for (const bin of pythonCandidates()) {
    py = spawn(bin, ['-u', helper, dir, String(fps)], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const ok = await new Promise((r) => { py.once('error', () => r(false)); py.once('spawn', () => r(true)); });
    if (ok) break;
    py = null;
  }
  if (!py) return fail(ws, bmsg('resolve.noPython', 'Python 3 not found (needed for the Resolve link)'));
  let sentInfo = false, busy = false, sent = 0, lastWait = '', stderr = '';
  py.stderr.on('data', (d) => { stderr = (stderr + d).slice(-1500); });
  // #88: the scripting API blocks while the timeline plays – tell the page, which can switch
  // to a live window capture meanwhile (src/resolvePlayback.ts)
  const watch = createPlaybackWatch({ fps });
  let project = null;
  const sendState = (ev) => { if (ev && ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: 'resolve', ...ev, project })); };
  const watchTimer = setInterval(() => sendState(watch.check(Date.now())), 200);
  const lines = createInterface({ input: py.stdout });
  lines.on('line', async (line) => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (msg.project) project = msg.project;
    sendState(watch.line(Date.now(), msg.tc ?? null));
    if (msg.error) return fail(ws, { message: msg.error, code: msg.code, params: msg.params });
    if (msg.wait) { if (msg.wait !== lastWait && ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: 'stats', sent, dropped: 0, ...toMsg({ message: msg.wait, code: msg.code }) })); lastWait = msg.wait; return; }
    if (busy || ws.readyState !== ws.OPEN || ws.bufferedAmount > 32 * 1024 * 1024) return;
    busy = true;
    try {
      const img = readTiff(await readFile(msg.path));
      const out = toRgba(img, maxWidth, depth);
      if (!sentInfo) {
        ws.send(JSON.stringify({
          type: 'info', width: out.width, height: out.height, depth, fps, codec: `Resolve · ${msg.project} / ${msg.timeline}`,
          pixFmt: `tiff ${img.bits} bit`, sourceWidth: img.width, sourceHeight: img.height,
          transfer: 'unknown', primaries: 'unknown', matrix: 'unknown', range: 'pc', decodeMatrix: img.height > 576 ? 'bt709' : 'bt601',
        }));
        sentInfo = true;
      }
      // timeline time code of this still (Timeline.GetCurrentTimecode), before the frame
      if (msg.tc) ws.send(JSON.stringify({ type: 'tc', tc: msg.tc, kind: 'resolve', fps: msg.fps ?? null, df: !!msg.df }));
      ws.send(Buffer.from(out.data.buffer, out.data.byteOffset, out.data.byteLength), { binary: true });
      sent++;
    } catch (e) {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: 'stats', sent, dropped: 0, ...toMsg(e) }));
    } finally { busy = false; }
  });
  py.on('close', (code) => { clearInterval(watchTimer); if (ws.readyState === ws.OPEN) fail(ws, stderr.trim().split('\n').pop() || bmsg('resolve.exit', `Resolve link ended (${code})`, { code })); rm(dir, { recursive: true, force: true }).catch(() => {}); });
  ws.on('close', () => { clearInterval(watchTimer); py.kill(); });
}

/**
 * Capture devices known to ffmpeg on this machine: video devices as device: URLs and
 * audio devices as audio: URLs ({ name, url, kind: 'video' | 'audio' }).
 */
export function parseDeviceList(stderr, fmt) {
  const out = [];
  if (fmt === 'avfoundation') {
    let kind = '';
    for (const l of stderr.split('\n')) {
      if (/video devices:/i.test(l)) { kind = 'video'; continue; }
      if (/audio devices:/i.test(l)) { kind = 'audio'; continue; }
      const m = /\]\s\[(\d+)\]\s(.+)$/.exec(l);
      if (!m || !kind) continue;
      const name = m[2].trim();
      if (kind === 'video' && !/^Capture screen/i.test(name)) out.push({ name, url: `device:avfoundation:${name}`, kind });
      if (kind === 'audio') out.push({ name, url: `audio:avfoundation:${name}`, kind });
    }
  } else if (fmt === 'dshow') {
    for (const l of stderr.split('\n')) {
      const m = /"([^"]+)"\s*\((video|audio)\)/.exec(l);
      if (m) out.push({ name: m[1], url: `${m[2] === 'video' ? 'device' : 'audio'}:dshow:${m[1]}`, kind: m[2] });
    }
  }
  return out;
}

/** ALSA capture devices from /proc/asound/pcm (`00-00: … : capture 1`) as audio:alsa:hw:C,D. */
export function parseAlsaPcm(text) {
  const out = [];
  for (const l of text.split('\n')) {
    const m = /^(\d+)-(\d+):\s*([^:]*):[^:]*:.*capture/.exec(l);
    if (m) out.push({ name: `${m[3].trim()} (hw:${Number(m[1])},${Number(m[2])})`, url: `audio:alsa:hw:${Number(m[1])},${Number(m[2])}`, kind: 'audio' });
  }
  return out;
}

/** Input devices (demuxers) of an ffmpeg from `ffmpeg -devices` (` D  alsa  ALSA audio input`). */
export function parseInputDevices(text) {
  const out = new Set();
  for (const l of String(text).split('\n')) {
    const m = /^\s*D[\s.E]*\s+([\w,]+)\s/.exec(l);
    if (m) for (const n of m[1].split(',')) out.add(n);
  }
  return out;
}
const indevCache = new Map();
/** What this ffmpeg can open (the shipped Linux build has v4l2 but no ALSA, docs/research/linux.md). */
async function inputDevices(ffmpeg) {
  if (!indevCache.has(ffmpeg)) indevCache.set(ffmpeg, run(ffmpeg, ['-hide_banner', '-devices'], 10000).then((r) => parseInputDevices(r?.out ?? '')));
  return indevCache.get(ffmpeg);
}

async function listDevices() {
  const ffmpeg = ffmpegCandidates()[0];
  if (!ffmpeg) return [];
  if (process.platform === 'linux') {
    const { readdir, readFile: rf } = await import('node:fs/promises');
    const can = await inputDevices(ffmpeg);
    // only what this ffmpeg can open: no ALSA entries for a build without ALSA (the UI must not offer them)
    const video = can.has('v4l2') ? (await readdir('/dev').catch(() => [])).filter((f) => /^video\d+$/.test(f)).map((f) => ({ name: f, url: `device:v4l2:/dev/${f}`, kind: 'video' })) : [];
    const audio = can.has('alsa') ? parseAlsaPcm(await rf('/proc/asound/pcm', 'utf8').catch(() => '')) : [];
    return [...video, ...audio];
  }
  const fmt = process.platform === 'win32' ? 'dshow' : 'avfoundation';
  const r = await run(ffmpeg, ['-hide_banner', '-f', fmt, '-list_devices', 'true', '-i', fmt === 'dshow' ? 'dummy' : ''], 10000);
  return r ? parseDeviceList(r.err, fmt) : [];
}

/** Modes and pixel formats of a capture device (cached 30 s; listing opens the device). */
const formatCache = new Map();
export async function deviceFormats(url) {
  const hit = formatCache.get(url);
  if (hit && Date.now() - hit.t < 30000) return hit.v;
  const ffmpeg = ffmpegCandidates()[0];
  const runs = formatListArgs(url);
  if (!ffmpeg || !runs) return { modes: [], pixfmts: [] };
  const fmt = parseDeviceUrl(url).fmt;
  const v = { modes: [], pixfmts: [] };
  for (const a of runs) {
    const r = await run(ffmpeg, a, 10000);
    if (!r) continue;
    const p = parseFormatList(r.err, fmt);
    v.modes.push(...p.modes);
    for (const x of p.pixfmts) if (!v.pixfmts.includes(x)) v.pixfmts.push(x);
  }
  formatCache.set(url, { t: Date.now(), v });
  return v;
}

/** Default mode: largest 16:9 mode (else largest) that reaches 25 fps. */
export function defaultMode(modes) {
  const ok = modes.filter((m) => !m.fpsMax || m.fpsMax >= 24.9);
  const wide = ok.filter((m) => Math.abs(m.width / m.height - 16 / 9) < 0.02);
  const best = (wide.length ? wide : ok).sort((a, b) => b.width * b.height - a.width * a.height)[0];
  return best ? `${best.width}x${best.height}` : null;
}

/**
 * Blackmagic DeckLink/UltraStudio through the native helper (helpers/decklink, DeckLink
 * SDK). ffmpeg's own decklink device is "nonfree" and must not be redistributed.
 */
export async function deckLinkStatus() {
  const bin = helperPath('lz-decklink');
  if (!bin) return { available: false, helper: false, devices: [], ...field('error', bmsg('decklink.noHelper', 'DeckLink helper not built (helpers/decklink, DeckLink SDK needed)')) };
  const r = await helperList(bin);
  // macOS: Desktop Video installs, but the device driver only runs once the user approves it (setup dialog)
  const driverExtension = process.platform === 'darwin' && !(r.devices ?? []).length ? await macDriverExtension() : undefined;
  return { available: !!r.ok, helper: true, platform: process.platform, devices: r.devices ?? [], ...(driverExtension ? { driverExtension } : {}), ...(r.ok ? {} : field('error', r.error ? { message: r.error, code: r.code } : bmsg('decklink.noDriver', 'Desktop Video not installed'))) };
}

/**
 * State of Blackmagic's device driver (DriverKit extension com.blackmagic-design.BlackmagicIO.DExt)
 * from `systemextensionsctl list`: 'enabled', 'waiting' (installed, approval in System Settings
 * missing), 'missing' (not registered yet – Desktop Video Setup registers it) or 'unknown'.
 */
export function parseDriverExtension(text) {
  const line = String(text).split('\n').find((l) => l.includes('com.blackmagic-design.BlackmagicIO.DExt'));
  if (!line) return 'missing';
  if (/\[activated enabled\]/.test(line)) return 'enabled';
  if (/waiting for user/.test(line)) return 'waiting';
  return 'unknown';
}
function macDriverExtension() {
  return new Promise((ok) => {
    let out = '';
    let p;
    try { p = spawn('/usr/bin/systemextensionsctl', ['list'], { stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return ok('unknown'); }
    const timer = setTimeout(() => p.kill('SIGKILL'), 3000);
    p.stdout.on('data', (d) => { out += d; });
    p.on('error', () => { clearTimeout(timer); ok('unknown'); });
    p.on('close', () => { clearTimeout(timer); ok(out ? parseDriverExtension(out) : 'unknown'); });
  });
}

/** Reference (genlock) status of one DeckLink device: `lz-decklink --reference <n>` (#72), cached 1 s. */
const refCache = new Map();
export async function deckLinkReference(index) {
  const hit = refCache.get(index);
  if (hit && Date.now() - hit.t < 1000) return hit.v;
  const bin = helperPath('lz-decklink');
  let v;
  if (!bin) v = { ok: false, helper: false, ...field('error', bmsg('decklink.noHelper', 'DeckLink helper not built (helpers/decklink, DeckLink SDK needed)')) };
  else {
    const r = await run(bin, ['--reference', String(index)], 4000);
    try {
      const j = JSON.parse((r?.out ?? '').trim().split('\n').pop() ?? '');
      v = { helper: true, ...j, ...(j.error ? field('error', { message: j.error, code: j.code, params: j.params }) : {}) };
    } catch { v = { ok: false, helper: true, ...field('error', r?.err?.trim().split('\n').pop() || bmsg('decklink.noReference', 'Helper returned no reference status')) }; }
  }
  refCache.set(index, { t: Date.now(), v });
  return v;
}

function startDeckLink(ws, params, url) {
  const bin = helperPath('lz-decklink');
  if (!bin) return fail(ws, bmsg('decklink.unavailable', 'DeckLink not available – helper not built; Desktop Video and the DeckLink SDK are needed (helpers/decklink/README.md)'));
  const ffmpeg = ffmpegCandidates()[0];
  if (!ffmpeg) return fail(ws, bmsg('ffmpeg.missing', 'ffmpeg not found'));
  const index = url.slice('decklink:'.length);
  const pixel = params.get('pixel') === '8' ? '8' : '10';
  // input connector (sdi, hdmi …); without it the one set in Desktop Video Setup
  const input = /^[a-z]{3,10}$/.test(params.get('input') ?? '') ? ['--input', params.get('input')] : [];
  startHelperStream(ws, {
    // embedded sound (up to 16 channels) when the page asks for it (frame protocol 2)
    // up to 64 channels where the card reports them (#234, helpers/decklink); the helper picks the largest it can open
    bin, args: ['--capture', index, '--bits', pixel, ...input, '--audio', params.get('audio') === '1' ? '64' : '0'], label: 'DeckLink', params, audio: true,
    ctx: { ffmpeg, fail, outputSize, decodeParams, applyDecodeOverride, deviceOptions, now: clockNow, recorder: helperRecorder(ws, url, ffmpeg) },
  });
}

/**
 * AJA Video Systems cards (KONA, Io, U-TAP …) through the native helper (helpers/aja), linked
 * against libajantv2 (MIT). The AJA driver is installed by the user and never shipped.
 */
export async function ajaStatus() {
  const bin = helperPath('lz-aja');
  if (!bin) return { available: false, helper: false, devices: [], ...field('error', bmsg('aja.noHelper', 'AJA helper not built (helpers/aja, npm run aja:fetch)')) };
  const r = await helperList(bin);
  return { available: !!r.ok, helper: true, platform: process.platform, sdk: r.sdk, devices: r.devices ?? [], ...(r.ok ? {} : field('error', r.error ? { message: r.error, code: r.code } : bmsg('aja.noDriver', 'AJA driver not installed'))) };
}

function startAja(ws, params, url) {
  const bin = helperPath('lz-aja');
  if (!bin) return fail(ws, bmsg('aja.unavailable', 'AJA not available – helper not built (helpers/aja/README.md)'));
  const ffmpeg = ffmpegCandidates()[0];
  if (!ffmpeg) return fail(ws, bmsg('ffmpeg.missing', 'ffmpeg not found'));
  const index = url.slice('aja:'.length);
  const pixel = params.get('pixel') === '8' ? '8' : '10';
  // input connector sdi1…, hdmi1…, quad link quad1 (2SI) / quad1sq (square division); without it the first SDI input
  const input = /^((sdi|hdmi)\d{1,2}|quad1(sq)?)$/.test(params.get('input') ?? '') ? ['--input', params.get('input')] : [];
  startHelperStream(ws, {
    bin, args: ['--capture', index, '--bits', pixel, ...input, '--audio', params.get('audio') === '1' ? '16' : '0'], label: 'AJA', params, audio: true,
    ctx: { ffmpeg, fail, outputSize, decodeParams, applyDecodeOverride, deviceOptions, now: clockNow, recorder: helperRecorder(ws, url, ffmpeg) },
  });
}

/**
 * NDI(R) through the native helper (helpers/ndi). The NDI runtime is installed by the
 * user and loaded by the helper at run time; lz-scopes ships nothing of NDI.
 * NDI(R) is a registered trademark of Vizrt NDI AB.
 */
export async function ndiStatus(extended = false) {
  const bin = helperPath('lz-ndi');
  if (!bin) return { available: false, helper: false, runtime: false, sources: [], ...field('error', bmsg('ndi.noHelper', 'NDI helper not built (npm run build:helpers)')) };
  const wait = extended ? 10000 : 1500;
  const r = await helperList(bin, ['--wait', String(wait)], wait + 6500);
  return { available: !!r.ok, helper: true, runtime: !!r.runtime, version: r.version, sources: r.ok ? rememberNdi(r.sources ?? []) : [], ...(r.ok ? {} : field('error', { message: r.error ?? '', code: r.code })) };
}

/**
 * Some NDI senders (unicast, discovery server, other subnets) answer later than the short search;
 * a source seen in the last minute stays in the list, so a short search does not drop it again.
 */
const ndiSeen = new Map();
export function rememberNdi(sources, now = Date.now(), keepMs = 60_000) {
  for (const s of sources) if (s?.name) ndiSeen.set(s.name, { s, at: now });
  for (const [k, v] of ndiSeen) if (now - v.at > keepMs) ndiSeen.delete(k);
  return [...ndiSeen.values()].map((v) => v.s).sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Windows screen capture in HDR (#204): DXGI Desktop Duplication through the native helper (helpers/wincap).
 * The helper delivers what Windows composes for the display – scRGB FP16 converted to PQ 16 bit – or 8 bit SDR.
 */
export async function wincapStatus() {
  const bin = helperPath('lz-wincap');
  if (!bin) return { available: false, helper: false, outputs: [], ...field('error', bmsg('wincap.noHelper', 'Screen capture helper not built (Windows only: npm run build:helpers)')) };
  const r = await helperList(bin);
  return { available: !!r.ok, helper: true, platform: process.platform, outputs: r.outputs ?? [], ...(r.ok ? {} : field('error', { message: r.error ?? '', code: r.code })) };
}

function startWincap(ws, params, url) {
  const bin = helperPath('lz-wincap');
  if (!bin) return fail(ws, bmsg('wincap.unavailable', 'HDR screen capture not available – helper not built (Windows only, npm run build:helpers)'));
  const ffmpeg = ffmpegCandidates()[0];
  if (!ffmpeg) return fail(ws, bmsg('ffmpeg.missing', 'ffmpeg not found'));
  // --width: the helper averages whole factors in linear light; the frame rate follows the page's cap (default 30)
  const fps = Math.min(120, Math.max(1, Math.round(Number(params.get('fps')) || 30)));
  startHelperStream(ws, {
    bin, args: ['--capture', url.slice('wincap:'.length), '--width', String(Math.max(0, Number(params.get('width') ?? 960) || 0)), '--fps', String(fps)], label: 'Windows HDR', params,
    ctx: { ffmpeg, fail, outputSize, decodeParams, applyDecodeOverride, deviceOptions, now: clockNow, recorder: helperRecorder(ws, url, ffmpeg) },
  });
}

/** Recording folders released with --record-dir / LZS_RECORD_DIRS or by the desktop app (server/record.mjs). */
let RECORD_ROOTS = recordRoots();
/** Release a media file to the bridge (desktop app: chosen in a native dialog); → { name, url, file }. */
export { addMediaFile };

/** Release one more recording folder (desktop app: default folder, native dialog). */
export function addRecordDir(dir) {
  RECORD_ROOTS = recordRoots([...RECORD_ROOTS.flatMap((r) => ['--record-dir', r.dir]), '--record-dir', dir], {});
  const root = RECORD_ROOTS.find((r) => r.dir === resolve(dir));
  return { name: root.name };
}

/** Watch folders released with --watch-dir / LZS_WATCH_DIRS (server/folder.mjs). */
let WATCH_ROOTS = watchRoots();
/** Release one more folder (desktop app: chosen by the user in a native dialog). */
export function addWatchDir(dir) {
  WATCH_ROOTS = watchRoots([...WATCH_ROOTS.flatMap((r) => ['--watch-dir', r.dir]), '--watch-dir', dir], {});
  const root = WATCH_ROOTS.find((r) => r.dir === resolve(dir));
  return { name: root.name, url: `folder:${root.name}` };
}
function startFolder(ws, params, url) {
  const root = resolveFolder(url, WATCH_ROOTS);
  if (!root) return fail(ws, bmsg('folder.notReleased', 'Folder not released – start the bridge with --watch-dir <folder>'));
  const ffmpeg = ffmpegCandidates()[0];
  if (!ffmpeg) return fail(ws, bmsg('ffmpeg.missing', 'ffmpeg not found'));
  startFolderStream(ws, { root, params, ctx: { ffmpeg, outputSize, decodeParams, applyDecodeOverride, deviceOptions } });
}

function startNdi(ws, params, url) {
  const bin = helperPath('lz-ndi');
  if (!bin) return fail(ws, bmsg('ndi.unavailable', 'NDI not available – helper not built (npm run build:helpers)'));
  const ffmpeg = ffmpegCandidates()[0];
  if (!ffmpeg) return fail(ws, bmsg('ffmpeg.missing', 'ffmpeg not found'));
  startHelperStream(ws, {
    // 8 bit: NDI's fastest format (UYVY); 16 bit: best (P216). The helper reduces to the analysis width.
    bin, args: ['--capture', url.slice('ndi:'.length), '--depth', params.get('depth') === '8' ? '8' : '16', '--width', String(Math.max(0, Number(params.get('width') ?? 960) || 0))], label: 'NDI', params,
    ctx: { ffmpeg, fail, outputSize, decodeParams, applyDecodeOverride, deviceOptions, now: clockNow, recorder: helperRecorder(ws, url, ffmpeg) },
  });
}

// ---- ST 2110-20 / ST 2022-6 network inputs (server/st2110/, #228, #240)
/** Created on first use; startBridge puts the SDP files into the config folder. */
let ST2110 = null;
// Companion modules for live shading (#274): <configDir>/companion-modules.json once startBridge knows the profile
let COMPANION = null;
/** lighting desk of the lamp colour match; a trigger from it goes to the main window like a control command */
let LIGHTDESK = null;
/** <configDir>/lightdesk.json: the connection is taken up again at the next start */
let LIGHTDESK_FILE = '';
const lightDesk = () => (LIGHTDESK ??= new LightDesk({
  file: LIGHTDESK_FILE,
  onCommand: async (raw) => {
    const lock = sperre('abgleich'), v = validateCommand(raw);
    if (lock) throw new Error(lock.message);
    if (!v.ok) throw new Error(v.error);
    const r = await commandApp(v.command);
    if (!r.ok) throw new Error(r.error);
  },
}));
/** The app quits in the middle of a lamp match: a promise until the lamps are back, null when there is nothing to do. */
export const releaseLamps = () => (LIGHTDESK?.back.size ? LIGHTDESK.restore() : null);
const companion = () => (COMPANION ??= new CompanionRegistry({}));
// module processes never outlive LZ Scopes
process.once('exit', () => { for (const it of COMPANION?.items.values() ?? []) it.conn.child?.kill(); });
/** generator start/stop goes to the control clients as state (Companion feedbacks, #237) */
const hookSt2110 = (svc) => { svc.onGenerators = () => broadcast({ type: 'state', state: controlState() }); return svc; };
const st2110 = () => (ST2110 ??= hookSt2110(new St2110Service({})));

/**
 * `st2110:<input>` (startSt2110Input): the software receiver (server/st2110/receiver.mjs) as a helper process in
 * Node (in the desktop app: Electron's own binary as Node). It watches the input's SDP file, so
 * an NMOS activation switches the source without reopening it.
 */
function startSt2110Input(ws, params, url) {
  const id = url.slice('st2110:'.length);
  const inp = st2110().inputs.get(id);
  if (!inp) return fail(ws, bmsg('st2110.noInput', `No network input ${id}`, { id }));
  if (inp.kind === 'audio' || inp.kind === 'anc') return startSt2110Named(ws, id);
  const ffmpeg = ffmpegCandidates()[0];
  if (!ffmpeg) return fail(ws, bmsg('ffmpeg.missing', 'ffmpeg not found'));
  const receiver = fileURLToPath(new URL('./st2110/receiver.mjs', import.meta.url));
  // ST 2110-22: JPEG XS needs libsvtjpegxs, which the standard ffmpeg build leaves out (docs/research/ip-formate.md)
  let jpegxs = null;
  ffmpegInfo(ffmpeg).then((i) => { jpegxs = i?.formats?.jpegxs ?? null; }, () => {});
  // pcap of the video flow (#232): the card's buttons switch the rolling capture of this input and save it
  ws.on('message', (data, isBinary) => {
    if (isBinary) return;
    let m;
    try { m = JSON.parse(String(data)); } catch { return; }
    if (m?.type !== 'pcap') return;
    const reply = (x) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: 'pcap', ...x })); };
    if (ws.recordAllowed !== true) return reply({ state: 'error', ...bmsg('st2110.captureDenied', 'Capture only from this computer or with the control token') });
    const rings = st2110().rings;
    if (m.cmd === 'ring') reply({ state: 'ring', ring: rings.set(id, m.mode === 'on', { seconds: Number(m.seconds) || 60, mb: Number(m.mb) || 200 }) });
    else if (m.cmd === 'save') {
      const data2 = rings.status(id) ? rings.save(id) : null;
      if (!rings.status(id)) return reply({ state: 'error', ...bmsg('st2110.ringOff', 'Rolling capture is off') });
      if (!data2 || data2.length <= 24) return reply({ state: 'error', ...bmsg('st2110.nothingYet', 'Nothing captured yet: no packets arrived since the rolling capture was switched on') });
      const name = `lz-scopes-${id}-ring-${new Date().toISOString().replace(/[:]/g, '-').replace(/\..*$/, '')}.pcap`;
      writeSaved(name, data2);
      reply({ state: 'saved', file: name, bytes: data2.length });
    } else if (m.cmd === 'snapshot') {
      reply({ state: 'capturing', seconds: Number(m.seconds) || 5 });
      rings.snapshot(id, { seconds: Number(m.seconds) || 5, mb: Number(m.mb) || 50 }).then((d) => {
        if (!d || d.length <= 24) return reply({ state: 'error', ...bmsg('st2110.nothingYet', 'Nothing captured yet: no packets arrived since the rolling capture was switched on') });
        const name = `lz-scopes-${id}-snapshot-${new Date().toISOString().replace(/[:]/g, '-').replace(/\..*$/, '')}.pcap`;
        writeSaved(name, d);
        reply({ state: 'saved', file: name, bytes: d.length });
      }, () => reply({ state: 'error', message: 'snapshot failed' }));
    }
  });
  startHelperStream(ws, {
    bin: process.execPath, args: [receiver, '--sdp-file', st2110().inputs.file(id), ...(inp.iface ? ['--iface', inp.iface] : []), ...st2110().rings.args(id)],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, label: 'ST 2110', params,
    ctx: { ffmpeg, fail, outputSize, decodeParams, applyDecodeOverride, deviceOptions, now: clockNow, recorder: helperRecorder(ws, url, ffmpeg), onStats: (st) => st2110().inputs.setStats(id, st), canDecode: (pixel) => pixel !== 'jpegxs' || jpegxs !== false },
  });
}

/**
 * `st2110:aud1`, `st2110:anc1` (#240): the audio/ANC receive path (server/st2110stream.mjs) with the
 * input's SDP; an NMOS or API activation replaces the running service on the same socket.
 */
function startSt2110Named(ws, id) {
  const inputs = st2110().inputs;
  let svc = null;
  const open = () => {
    svc?.detach(); svc = null;
    const sdp = inputs.get(id)?.sdp;
    if (!sdp) { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: 'stats', sent: 0, dropped: 0, ...bmsg('st2110.noSdp', 'Network input not connected – no SDP active') })); return; }
    svc = startSt2110(ws, `st2110:?sdp=${encodeURIComponent(sdp)}`, { ptpNow: clockNow, allowCapture: ws.recordAllowed === true, fail });
  };
  const off = inputs.subscribe(id, () => { if (ws.readyState === ws.OPEN) open(); });
  ws.on('close', () => { off(); svc?.detach(); });
  open();
}

/** Recorder factory for the helper inputs (DeckLink, AJA, NDI): encoded recording, optional clocked stereo. */
function helperRecorder(ws, url, ffmpeg) {
  return ({ restart, media }) => new StreamRecorder({
    url, ffmpeg, ffprobe: ffprobeCandidates([ffmpeg])[0] ?? '', allowed: ws.recordAllowed === true, roots: () => RECORD_ROOTS, clock: clockNow, restart, media, pro: () => sperre('aufnahme'),
    send: (m) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); },
  });
}

/** Send an error (text, Error or message object, server/messages.mjs) and close. */
function fail(ws, m) {
  if (ws.readyState === ws.OPEN) { ws.send(JSON.stringify({ type: 'error', ...toMsg(m) })); ws.close(); }
}

const MIME = { '.wasm': 'application/wasm', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2' };

// ---- event log and Prometheus (#239, server/eventlog.mjs, server/metrics.mjs)
const EVENTS = new EventLog({ max: 2000 });
/** @type {Map<number, import('./eventlog.mjs').StreamRecord>} */
const STREAMS = new Map();
let streamSeq = 0;
const STARTED = Date.now();
let VERSION = '';
try { VERSION = createRequire(import.meta.url)('../package.json').version ?? ''; } catch { /* not packaged with it */ }
// PTP and RTP are polled once a second while a monitor runs: the permanent one (settings below) or
// the one the clock panel keeps open
setInterval(() => { observePtp(EVENTS, ptpMon ? ptpMon.status() : null); observeRtp(EVENTS, rtpMon ? rtpMon.status() : null); }, 1000).unref();

// ---- operations settings (server/opsConfig.mjs, #239, #232): permanent PTP/RTP monitor,
// SNMP traps, automatic pcap save on an event. GET/PUT /api/events/settings.
// Command line / environment: --no-ptp-monitor (LZS_PTP_MONITOR=0), --rtp-watch <group:port[@num/den]> (LZS_RTP_WATCH)
const cliOps = () => ({ ptpMonitor: !args.includes('--no-ptp-monitor') && process.env.LZS_PTP_MONITOR !== '0', rtpWatch: arg('rtp-watch', process.env.LZS_RTP_WATCH ?? '') });
let OPS = new OpsConfig({ start: cliOps() });
let trapSender = null, rtpFromPanel = false, rtpKey = '';
EVENTS.on((e) => trapSender?.onEvent(e));

/** Rings that an automatic save reads: the audio/ANC services and the network video inputs. */
const captureRings = () => [
  ...[...st2110Services.values()].filter((s) => s.ring).map((s) => ({ id: s.id, save: (w) => s.ring.save(w) })),
  ...(ST2110 ? ST2110.rings.active().map((id) => ({ id, save: (w) => ST2110.rings.save(id, w) })) : []),
];
const AUTO = new AutoCapture({ log: EVENTS, rings: captureRings, write: (name, data) => writeSaved(name, data), settings: () => OPS.get().autoCapture });

/** Brings monitors and traps in line with the settings (start and every change). */
function applyOps() {
  const s = OPS.get();
  trapSender?.stop(); trapSender = null;
  if (s.snmp.enabled && s.snmp.target) trapSender = new TrapSender({ target: s.snmp.target, community: s.snmp.community, base: s.snmp.oid, kinds: s.snmp.kinds, started: STARTED });
  if (s.ptpMonitor) { if (!ptpMon) ensurePtp('', false).catch(() => {}); }
  else if (!clockClients.size) { ptpMon?.stop(); ptpMon = null; ptpKey = ''; }
  // an RTP stream the clock panel chose stays; the permanent one comes back when the panel lets go
  if (!rtpFromPanel) {
    const want = parseRtpWatch(s.rtpWatch);
    const key = want ? `${want.group}:${want.port}@${want.rateNum}/${want.rateDen}` : '';
    if (key !== rtpKey || (!key && rtpMon)) {
      rtpMon?.stop(); rtpMon = null; rtpKey = key;
      if (want) rtpMon = new RtpMonitor({ group: want.group, port: want.port, iface: '', rateNum: want.rateNum, rateDen: want.rateDen, ptpNow: () => clockNow().seconds }).start();
    }
  }
}
OPS.on(applyOps);

function handleOpsSettings(req, res) {
  const send = (code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
  const problem = accessProblem(req);
  if (problem) return send(problem.status, { ok: false, error: problem.error });
  const status = () => ({ trapsSent: trapSender?.sent ?? 0, trapError: trapSender?.error ?? '', autoSaved: AUTO.saved, ptpRunning: !!ptpMon?.running, rtpRunning: !!rtpMon });
  if (req.method === 'GET') return send(200, { ok: true, settings: OPS.get(), status: status() });
  if (req.method !== 'PUT' && req.method !== 'POST') return send(405, { ok: false, error: 'GET or PUT' });
  if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return send(415, { ok: false, error: 'Content-Type: application/json' });
  let body = '';
  req.on('data', (d) => { body += d; if (body.length > 16 * 1024) req.destroy(); });
  req.on('end', () => {
    let m;
    try { m = JSON.parse(body); } catch { return send(400, { ok: false, error: 'Invalid JSON' }); }
    const r = OPS.update(m);
    send(r.errors.length ? 400 : 200, { ok: !r.errors.length, ...(r.errors.length ? { error: r.errors.join('; ') } : {}), settings: r.settings, status: status() });
  });
}

function handleOps(req, res, path) {
  const problem = metricsAccess({ remote: req.socket.remoteAddress, token: CONTROL_TOKEN, presented: presentedToken(req), origin: req.headers.origin, host: req.headers.host });
  if (problem) { res.writeHead(problem.status, { 'content-type': 'text/plain; charset=utf-8' }); return res.end(problem.error + '\n'); }
  if (path === '/metrics') {
    res.writeHead(200, { 'content-type': METRICS_CONTENT_TYPE, 'cache-control': 'no-store' });
    return res.end(metricsText({
      version: VERSION, uptimeS: (Date.now() - STARTED) / 1000, appConnected: appClients.size > 0, events: EVENTS.total,
      streams: [...STREAMS.values()], ptp: ptpMon ? ptpMon.status() : null, rtp: rtpMon ? rtpMon.status() : null,
    }));
  }
  const q = new URL(req.url ?? '/', 'http://x').searchParams;
  if (req.method === 'DELETE') { EVENTS.clear(); res.writeHead(204); return res.end(); }
  const list = EVENTS.list({ since: Number(q.get('since')) || 0 });
  if (q.get('format') === 'csv') {
    res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="lz-scopes-events.csv"', 'cache-control': 'no-store' });
    return res.end(eventsCsv(list));
  }
  res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  return res.end(JSON.stringify({ max: EVENTS.max, total: EVENTS.total, events: list }));
}

/** Config directory of the licence file (startBridge), undefined without one. */
let LIZENZ_DIR;

/**
 * GET /api/lizenz: edition, licence duty, licence number and update period (no buyer data).
 * POST /api/lizenz (text of a .lzlizenz file): check and keep it; only from this computer or with
 * the control token, like recording.
 */
function handleLizenz(req, res) {
  const send = (status, body) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
  if (req.method === 'GET') {
    res.setHeader('access-control-allow-origin', '*');
    // the licence file itself only to the local app (same origin) or with the control token
    const text = accessProblem(req) ? '' : lizenzText();
    return send(200, { ...lizenzStatus(), ...(text ? { text } : {}) });
  }
  if (req.method !== 'POST') return send(405, { ok: false, error: 'GET or POST' });
  const bad = accessProblem(req);
  if (bad) return send(bad.status, { ok: false, error: bad.error });
  let body = '';
  req.on('data', (d) => { body += d; if (body.length > 64 * 1024) req.destroy(); });
  req.on('end', async () => {
    try {
      const e = await lizenzEinspielen(body, LIZENZ_DIR);
      send(200, { ok: e.gueltig, grund: e.grund, status: lizenzStatus() });
    } catch (e) { send(500, { ok: false, error: String(e?.message ?? e) }); }
  });
}

/** The whole bridge as one handler: the local server and the share listener (iPad) both use it. */
const handleRequest = (req, res) => {
  const path = new URL(req.url ?? '/', 'http://x').pathname;
  if (path === '/allow') return handleAllow(req, res);
  if (path === '/api/events/settings') return handleOpsSettings(req, res);
  if (path === '/metrics' || path === '/api/events') return handleOps(req, res, path);
  if (path === '/api/clock-access') {
    if (req.method === 'OPTIONS') {
      // CORS / Private Network Access preflight of a page from another origin (no data in it)
      res.writeHead(204, { ...(req.headers.origin ? { 'access-control-allow-origin': req.headers.origin, vary: 'Origin' } : {}), 'access-control-allow-private-network': 'true', 'access-control-allow-methods': 'GET' });
      return res.end();
    }
    // may this page use /clock? Answered to any page (the answer reveals nothing else)
    const origin = req.headers.origin ?? '';
    const problem = clockAccess({ remote: req.socket.remoteAddress, origin, host: req.headers.host, store: ORIGINS });
    res.writeHead(200, { 'content-type': 'application/json', ...(origin ? { 'access-control-allow-origin': origin, vary: 'Origin' } : {}) });
    return res.end(JSON.stringify({ allowed: !problem, origin: normalizeOrigin(origin) }));
  }
  if (path === '/api/bench') {
    // performance test (#245): a few seconds of CPU – only for this computer, never for the network
    const local = /^(::1|127\.|::ffff:127\.)/.test(req.socket.remoteAddress ?? '');
    const json = (code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); res.end(JSON.stringify(body)); };
    if (!local) return json(403, { error: 'local only' });
    return benchFfmpeg(ffmpegCandidates()[0]).then((r) => json(200, r), (e) => json(500, { error: String(e.message ?? e) }));
  }
  if (path === '/api/health') {
    // which ffmpeg runs, read from the binary: origin, version, licence, SRT (UI: Bridge, output menu)
    const cands = ffmpegCandidates();
    return Promise.all([ffmpegInfo(cands[0]), ffmpegFor('srt://x', cands), ffmpegFor('rist://x', cands)]).then(async ([ffmpeg, srtBin, ristBin]) => {
      res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
      const srt = srtBin && srtBin !== ffmpeg?.path ? await ffmpegInfo(srtBin) : null;
      res.end(JSON.stringify({ ok: true, name: 'lz-scopes-bridge', patterns: Object.keys(TEST_PATTERNS), ffmpeg, ...(srt ? { ffmpegSrt: srt } : {}), ...(ristBin ? { ffmpegRist: await ffmpegInfo(ristBin) } : {}) }));
    });
  }
  const mj = /^\/out\/([\w-]+)\.mjpeg$/.exec(path);
  if (mj) return serveMjpeg(mj[1], res);
  if (path === '/api/lizenz') return handleLizenz(req, res);
  // Free/Pro: whole areas of the API that belong to one Pro function
  const proArea = path === '/api/companion' || path.startsWith('/api/companion/') ? 'companion'
    : path === '/api/lightdesk' || path.startsWith('/api/lightdesk/') ? 'abgleich'
    : path === '/api/camera-bridges' ? 'camera-bridge'
      : path === '/api/qc/sqlite' ? 'qc-log'
        : path.startsWith('/api/st2110') ? 'st2110'
          : path === '/api/decklink/reference' ? 'decklink' : null;
  const proLock = sperre(proArea);
  if (proLock) { res.writeHead(403, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); return res.end(JSON.stringify({ ok: false, error: proLock.message, code: proLock.code, params: proLock.params })); }
  if (path === '/api/companion' || path.startsWith('/api/companion/')) return companionHttp(companion(), accessProblem)(req, res, path);
  if (path === '/api/lightdesk' || path.startsWith('/api/lightdesk/')) return lightdeskHttp(lightDesk(), (r) => (localApp(r) ? null : accessProblem(r)))(req, res, path);
  if (path === '/api/camera-bridges') {
    // LZ Camera Bridges found via DNS-SD (server/cameraBridges.mjs) – names and addresses only
    return cameraBridges().then((list) => { res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); res.end(JSON.stringify(list)); });
  }
  if (path === '/api/devices/formats') {
    const url = new URL(req.url ?? '/', 'http://x').searchParams.get('url') ?? '';
    const json = (code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); res.end(JSON.stringify(body)); };
    if (!parseDeviceUrl(url) || validateInput(url)) return json(400, field('error', bmsg('input.deviceUrl', 'device: URL expected')));
    deviceFormats(url).then((f) => json(200, { ...f, preferred: pickPixfmt(f.pixfmts), defaultSize: defaultMode(f.modes) }));
    return;
  }
  if (path === '/api/resolve') {
    const helper = fileURLToPath(new URL('./resolve_helper.py', import.meta.url)).replace(`app.asar${sep}`, `app.asar.unpacked${sep}`);
    resolveStatus({ helper, python: pythonCandidates() }).then((st) => { res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); res.end(JSON.stringify(st)); });
    return;
  }
  if (path === '/api/known-sources') {
    // ?url=…&url=… (at most 32): which of the named inputs this bridge has – names only, never an address
    const urls = new URL(req.url ?? '/', 'http://x').searchParams.getAll('url').slice(0, 32);
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    return res.end(JSON.stringify({ known: Object.fromEntries(urls.map((u) => [u, knownSource(u)])) }));
  }
  if (path === '/api/folders') {
    // names only – the paths stay on the bridge machine
    res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
    return res.end(JSON.stringify(WATCH_ROOTS.map((r) => ({ name: r.name, url: `folder:${r.name}` }))));
  }
  if (path === '/api/recordings') {
    // takes in the released folders, names only (server/playback.mjs)
    res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
    return res.end(JSON.stringify(listRecordings(RECORD_ROOTS)));
  }
  if (path === '/api/record/roots') {
    // names and free space only – the paths stay on the bridge machine
    res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
    return res.end(JSON.stringify(RECORD_ROOTS.map((r) => ({ name: r.name, free: freeBytes(r.dir) }))));
  }
  if (path === '/api/wincap') {
    wincapStatus().then((st) => { res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); res.end(JSON.stringify(st)); });
    return;
  }
  if (path === '/api/ndi') {
    const extended = new URL(req.url, 'http://x').searchParams.get('scan') === 'extended';
    ndiStatus(extended).then((st) => { res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); res.end(JSON.stringify(st)); });
    return;
  }
  if (path === '/api/decklink/reference') {
    const index = Math.max(0, Math.min(63, Number(new URL(req.url ?? '/', 'http://x').searchParams.get('index')) || 0));
    deckLinkReference(index).then((st) => { res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); res.end(JSON.stringify(st)); });
    return;
  }
  if (path === '/api/aja') {
    ajaStatus().then((st) => { res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); res.end(JSON.stringify(st)); });
    return;
  }
  if (path === '/api/qc/sqlite' && req.method === 'POST') {
    // QC events as a SQLite file (#303); JSON only, like the control API (no CORS preflight for foreign pages)
    const bad = accessProblem(req);
    const fail = (status, error) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: false, error })); };
    if (bad) return fail(bad.status, bad.error);
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return fail(415, 'Content-Type: application/json');
    let body = '';
    req.on('data', (d) => { body += d; if (body.length > 32 * 1024 * 1024) req.destroy(); });
    req.on('end', async () => {
      try {
        const m = JSON.parse(body);
        const { buildQcDb } = await import('./qcdb.mjs');
        const db = buildQcDb(m.run ?? {}, Array.isArray(m.events) ? m.events : []);
        res.writeHead(200, { 'content-type': 'application/vnd.sqlite3', 'content-length': db.length }); res.end(db);
      } catch (e) { fail(500, String(e?.message ?? e)); }
    });
    return;
  }
  if (path === '/api/decklink') {
    deckLinkStatus().then((st) => { res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); res.end(JSON.stringify(st)); });
    return;
  }
  if (path === '/api/devices') {
    listDevices().then((list) => { res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); res.end(JSON.stringify(list)); });
    return;
  }
  if (path === '/api/control' || path === '/api/control/commands') return handleControlHttp(req, res, path);
  // ST 2110: one GET lists both the named network inputs (#228) and the audio/ANC services with
  // their pcap (#226); capture paths go to the #226 handler, inputs/generators to server/st2110/
  if (path === '/api/st2110' || ['/api/st2110/file', '/api/st2110/pcap', '/api/st2110/ring', '/api/st2110/ring/save'].includes(path)) return handleSt2110Http(req, res, path);
  if (path.startsWith('/api/st2110/')) return st2110().handle(req, res, path, accessProblem);
  if (path === '/api/meter') {
    // colour meter (ArgyllCMS spotread, server/meter.mjs): local app only
    const problem = controlAccess({ remote: req.socket.remoteAddress, origin: req.headers.origin, host: req.headers.host });
    if (problem) { res.writeHead(problem.status, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: problem.error })); }
    meterInfo().then((info) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(info)); });
    return;
  }
  if (path === '/api/outputs') {
    res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
    return res.end(JSON.stringify([...outputs.entries()].map(([name, o]) => ({ name, url: `/out/${name}.mjpeg`, viewers: o.clients.size + o.sockets.size, target: o.target || null }))));
  }
  if (path === '/phone') {
    // slim page for a phone in the LAN: output picture + social safe zones (server/phone.mjs, #284)
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    return res.end(phonePage(consentLang(req.headers['accept-language'])));
  }
  if (path === '/tablet' || path === '/ipad') {
    // the iPad page of the share (server/tablet.mjs, #355): second screen, picture mirror or control panel
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    return res.end(tabletPage(consentLang(req.headers['accept-language'])));
  }
  const pairCode = /^\/t\/([^/]{1,32})$/.exec(path);
  if (pairCode) {
    // short address for typing by hand instead of scanning: the pairing code leads to the page
    const paired = SHARE.tokenForCode(pairCode[1]);
    if (!paired) {
      // the page itself answers, with the field to type the code again
      res.writeHead(404, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(tabletPage(consentLang(req.headers['accept-language']), SHARE.codeBurnt ? 'burnt' : 'wrong'));
    }
    res.writeHead(302, { location: `/tablet?k=${paired}`, 'cache-control': 'no-store' });
    return res.end();
  }
  if (['/api/tablet', '/api/tablet/ping', '/api/tablet/workspace'].includes(path)) return handleTablet(req, res, path);
  if (path === '/safe-zones.json') {
    // the masks shared with lz-resolve-tools (public/safe-zones.json, docs/safe-zones.md)
    const file = [join(DIST, 'safe-zones.json'), fileURLToPath(new URL('../public/safe-zones.json', import.meta.url))].find((f) => existsSync(f));
    if (!file) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
    return createReadStream(file).pipe(res);
  }
  if (path === '/api/phone') {
    // URLs of the phone page for the QR code of the panel; the UI of this machine only
    const problem = accessProblem(req);
    if (problem) { res.writeHead(problem.status, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: problem.error })); }
    const q = new URL(req.url ?? '/', 'http://x').searchParams;
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    return res.end(JSON.stringify(phoneInfo({ port: server.address()?.port ?? 0, host: LISTEN_HOST, outputs: [...outputs.keys()], fmt: q.get('fmt') ?? '9:16', out: (q.get('out') ?? '').replace(/[^\w-]/g, '') })));
  }
  if (DEV) { res.writeHead(404); return res.end('bridge only (dev mode) – UI via vite'); }
  let decoded;
  try { decoded = decodeURIComponent(path); } catch { res.writeHead(400); return res.end(); }
  let file = normalize(join(DIST, decoded));
  // with the separator: "…/dist-other/file" starts with "…/dist" too
  if (file !== DIST && !file.startsWith(DIST + sep)) { res.writeHead(403); return res.end(); }
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(DIST, 'index.html');
  if (!existsSync(file)) { res.writeHead(500); return res.end('dist missing – run `npm run build` first'); }
  res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
};

const server = createServer(guardRequest(handleRequest));

const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false });
wss.on('connection', (ws, req) => {
  // recording writes files: only the local app of the same origin, or a client with the control token
  ws.recordAllowed = !accessProblem(req) || !controlAccess({ remote: req.socket.remoteAddress, origin: req.headers.origin, host: req.headers.host });
  const params = new URL(req.url ?? '', 'http://x').searchParams;
  tapStream(ws, { log: EVENTS, url: params.get('url') ?? '', streams: STREAMS, id: ++streamSeq });
  startStream(ws, params).catch((e) => fail(ws, e));
});

// ---- outputs: the UI sends JPEG frames of an output window; served as MJPEG and optionally pushed
/** @type {Map<string, { frame: Buffer | null, clients: Set<import('node:http').ServerResponse>, sockets: Set<import('ws').WebSocket>, ff: import('node:child_process').ChildProcess | null, target: string }>} */
const outputs = new Map();
const outWss = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 40 * 1024 * 1024 }); // 10-bit UHD: 3840·2160·4 B

/** Container format for a push target, or null if the URL is not allowed. */
export function pushFormat(target) {
  if (!/^(rtmps?|srt|rtsp|udp|tcp):\/\//i.test(target) || target.length > 2048) return null;
  return /^rtmp/i.test(target) ? 'flv' : /^rtsp/i.test(target) ? 'rtsp' : 'mpegts';
}

outWss.on('connection', (ws, req) => {
  const q = new URL(req.url ?? '', 'http://x').searchParams;
  // 10-bit frames (yuv422p10le) → ffmpeg push, no MJPEG (server/out10.mjs)
  if (q.get('depth') === '10') return handleOut10(ws, q, ffmpegCandidates());
  const name = (q.get('name') ?? '').replace(/[^\w-]/g, '').slice(0, 40) || 'out';
  const fps = Math.min(60, Math.max(1, Number(q.get('fps')) || 25));
  const target = q.get('target') ?? '';
  const out = outputs.get(name) ?? { frame: null, clients: new Set(), sockets: new Set(), ff: null, target: '' };
  outputs.set(name, out);
  closeWhenIdle(name);
  const msg = (type, m) => ws.readyState === ws.OPEN && ws.send(JSON.stringify({ type, ...toMsg(m) }));
  const fmt = target ? pushFormat(target) : null;
  if (target && !fmt) msg('error', bmsg('push.scheme', 'Push target only rtmp(s)://, srt://, rtsp://, udp://'));
  // srt:// needs an ffmpeg with libsrt (the shipped one has it); frames before the start are only kept as MJPEG
  if (fmt) ffmpegFor(target).then((ffmpeg) => {
    if (ws.readyState !== ws.OPEN) return;
    if (!ffmpeg) msg('error', noFfmpegMessage(target));
    else {
      out.ff = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', 'pipe:0',
        '-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency', '-pix_fmt', 'yuv420p', '-g', String(fps * 2), '-f', fmt, target],
      { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
      out.target = target;
      let err = '';
      out.ff.stderr.on('data', (d) => { err = (err + d).slice(-1000); });
      out.ff.on('close', (code) => { if (code) { const why = err.trim().split('\n').pop() || String(code); msg('error', bmsg('push.exit', `Push ended: ${why}`, { reason: why })); } out.ff = null; });
      out.ff.stdin.on('error', () => {});
    }
  });
  msg('live', `/out/${name}.mjpeg${target ? ` → ${target}` : ''}`);
  ws.on('message', (data, isBinary) => {
    if (!isBinary) return;
    const frame = Buffer.from(data);
    out.frame = frame;
    for (const res of out.clients) {
      if (res.writableLength > frame.length * 2) continue; // slow viewer: skip
      res.write(`--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${frame.length}\r\n\r\n`);
      res.write(frame); res.write('\r\n');
    }
    for (const c of out.sockets) if (c.bufferedAmount <= frame.length * 2) c.send(frame);
    if (out.ff?.stdin.writable && out.ff.stdin.writableLength < frame.length * 3) out.ff.stdin.write(frame);
  });
  ws.on('close', () => {
    out.ff?.stdin.end(); out.ff?.kill('SIGTERM'); out.ff = null;
    for (const res of out.clients) res.end();
    for (const c of out.sockets) c.close();
    outputs.delete(name);
  });
});

function serveMjpeg(name, res) {
  const out = outputs.get(name);
  if (!out) { res.writeHead(404); return res.end('no output with this name'); }
  res.writeHead(200, { 'content-type': 'multipart/x-mixed-replace; boundary=frame', 'cache-control': 'no-cache', 'access-control-allow-origin': '*' });
  out.clients.add(res);
  res.on('close', () => { out.clients.delete(res); closeWhenIdle(name); });
}

/**
 * The same pictures over a WebSocket (/out/<name>, one JPEG per message). For a viewer that has to
 * know whether a picture is new: an MJPEG response that has died leaves the last one standing in
 * the browser, without an error – on a monitor nobody would notice (#355).
 */
const viewWss = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 1024 });
viewWss.on('connection', (ws, name) => {
  const out = outputs.get(name);
  if (!out) return ws.close();
  out.sockets.add(ws);
  if (out.frame) ws.send(out.frame);
  ws.on('close', () => { out.sockets.delete(ws); closeWhenIdle(name); });
});

/** An output window opened for an iPad belongs to it: nobody has watched for a while → close it again. */
const idleTimers = new Map();
function closeWhenIdle(name) {
  if (!Object.values(TABLET_OUTPUTS).includes(name)) return;
  clearTimeout(idleTimers.get(name));
  idleTimers.set(name, setTimeout(() => {
    idleTimers.delete(name);
    const out = outputs.get(name);
    if (out && !out.clients.size && !out.sockets.size && !out.target) void sendToApp({ cmd: 'output.close', name });
  }, OUTPUT_IDLE_MS).unref());
}

// ---- clock: passive PTP monitor and ST 2110 RTP check (server/ptp.mjs), WebSocket /clock
//   → {type:'ptp', …status, ifaces, rtp}  4 Hz
//   ← {type:'config', iface, delayReq}   {type:'rtp', group, port, rateNum, rateDen} | {type:'rtp', off:true}
const clockClients = new Set();
let ptpMon = null, ptpKey = '', rtpMon = null, clockStopTimer = null;
/** receive load and PTP hardware clocks per interface (Linux; server/st2110/netif.mjs), once a second */
const ifaceLoad = new InterfaceLoad();
let netif = { at: 0, list: [] };
const clockWss = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 16 * 1024 });

async function ensurePtp(iface, delayReq) {
  const key = `${iface}|${delayReq}`;
  if (ptpMon && ptpKey === key) return;
  ptpMon?.stop();
  ptpKey = key;
  ptpMon = new PtpMonitor({ iface, delayReq });
  await ptpMon.start();
}

/** GM time in PTP seconds from the local clock and the PTP estimate; `ref` says which. */
function clockNow() {
  const st = ptpMon?.status();
  const utcNs = nowUtcNs();
  const utcMs = Number(utcNs / 1_000_000n);
  const tai = st?.gm?.utcOffsetValid ? st.gm.currentUtcOffset : taiMinusUtc(utcMs);
  const off = st?.state === 'receiving' && st.offsetNs !== null ? st.offsetNs : null;
  return { seconds: Number(utcNs) / 1e9 + tai - (off ?? 0) / 1e9, ref: off === null ? 'system' : 'ptp' };
}

clockWss.on('connection', (ws) => {
  clockClients.add(ws);
  if (clockStopTimer) { clearTimeout(clockStopTimer); clockStopTimer = null; }
  let cfg = { iface: '', delayReq: false };
  ensurePtp(cfg.iface, cfg.delayReq).catch(() => {});
  const tick = setInterval(() => {
    if (ws.readyState !== ws.OPEN || !ptpMon) return;
    if (Date.now() - netif.at >= 1000) netif = { at: Date.now(), list: ifaceLoad.sample() };
    ws.send(JSON.stringify({
      type: 'ptp', ...ptpMon.status(), ifaces: ipv4Interfaces(), netif: netif.list, serverUtcMs: Date.now(),
      rtp: rtpMon ? { ...rtpMon.status(), ref: clockNow().ref } : null,
    }));
  }, 250);
  ws.on('message', (data, isBinary) => {
    if (isBinary) return;
    let m;
    try { m = JSON.parse(String(data)); } catch { return; }
    if (m.type === 'config') {
      const iface = typeof m.iface === 'string' && ipv4Interfaces().some((i) => i.address === m.iface) ? m.iface : '';
      cfg = { iface, delayReq: m.delayReq === true };
      ensurePtp(cfg.iface, cfg.delayReq).catch(() => {});
    } else if (m.type === 'rtp') {
      rtpMon?.stop(); rtpMon = null; rtpKey = '';
      // the panel's choice rules while it is open; "off" gives the permanent watch back
      rtpFromPanel = !m.off;
      if (m.off) applyOps();
      const port = Number(m.port), num = Number(m.rateNum) || 25, den = Number(m.rateDen) || 1;
      if (!m.off && isMulticastV4(m.group) && port >= 1024 && port <= 65535) {
        rtpMon = new RtpMonitor({ group: m.group, port, iface: cfg.iface, rateNum: num, rateDen: den, ptpNow: () => clockNow().seconds }).start();
      }
    }
  });
  ws.on('close', () => {
    clearInterval(tick);
    clockClients.delete(ws);
    if (!clockClients.size) clockStopTimer = setTimeout(() => {
      // the permanent monitor (settings) keeps running; otherwise the panel's monitors stop with it
      rtpMon?.stop(); rtpMon = null; rtpKey = ''; rtpFromPanel = false;
      if (!OPS.get().ptpMonitor) { ptpMon?.stop(); ptpMon = null; ptpKey = ''; }
      applyOps();
    }, 5000);
  });
});

// ---- ST 2110 services and pcap (#232; docs/control-api.md). Same access rule as the control API:
// captures contain facility addresses.
//   GET  /api/st2110                         → [{ id, flows, capture }]
//   GET  /api/st2110/pcap?id=&seconds=&mb=   → snapshot of all flows of the service (download)
//   POST /api/st2110/ring  {id, mode:on|off, seconds?, mb?}   rolling capture
//   POST /api/st2110/ring/save {id}          → { ok, file, url }
//   GET  /api/st2110/file?name=              → a saved capture (download)
function handleSt2110Http(req, res, path) {
  const send = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  const problem = accessProblem(req);
  if (path === '/api/st2110') {
    if (req.method !== 'GET') return st2110().handle(req, res, path, accessProblem);
    // open like the other input lists (named inputs, generators, NMOS; server/st2110/service.mjs);
    // the audio/ANC services carry facility addresses and come only with control access
    const services = problem ? [] : [...st2110Services.values()].map((s) => ({ id: s.id, flows: s.info().st2110.flows, capture: s.stats().capture }));
    res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
    return res.end(JSON.stringify({ ok: true, ...st2110().status(), services }));
  }
  if (problem) return send(problem.status, { ok: false, error: problem.error });
  const q = new URL(req.url ?? '/', 'http://x').searchParams;
  const pcap = (name, data) => {
    res.writeHead(200, { 'content-type': 'application/vnd.tcpdump.pcap', 'content-disposition': `attachment; filename="${name}"`, 'content-length': data.length });
    res.end(data);
  };
  if (path === '/api/st2110/file' && req.method === 'GET') {
    const p = savedPath(q.get('name'));
    if (!p) return send(404, { ok: false, error: 'No such capture' });
    return readFile(p).then((d) => pcap(q.get('name'), d), () => send(404, { ok: false, error: 'No such capture' }));
  }
  if (path === '/api/st2110/pcap' && req.method === 'GET') {
    const inId = q.get('id') ?? '';
    if (st2110().inputs.get(inId)) {
      return st2110().rings.snapshot(inId, { seconds: Number(q.get('seconds')) || 5, mb: Number(q.get('mb')) || 50 }).then((d) => {
        if (!d || d.length <= 24) return send(409, { ok: false, error: 'Nothing captured (is the input connected and a source open?)' });
        const name = `lz-scopes-${inId}-snapshot-${new Date().toISOString().replace(/[:]/g, '-').replace(/\..*$/, '')}.pcap`;
        writeSaved(name, d);
        return pcap(name, d);
      });
    }
    const svc = st2110Services.get(q.get('id') ?? '') ?? (st2110Services.size === 1 ? [...st2110Services.values()][0] : null);
    if (!svc) return send(404, { ok: false, error: 'No such service (GET /api/st2110 lists them)' });
    return svc.takeSnapshot({ seconds: Number(q.get('seconds')) || 5, mb: Number(q.get('mb')) || 50 })
      .then((r) => pcap(r.name, r.data), (e) => send(409, { ok: false, error: String(e.message ?? e) }));
  }
  if ((path === '/api/st2110/ring' || path === '/api/st2110/ring/save') && req.method === 'POST') {
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return send(415, { ok: false, error: 'Content-Type: application/json' });
    let body = '';
    req.on('data', (d) => { body += d; if (body.length > 4096) req.destroy(); });
    req.on('end', () => {
      let m;
      try { m = JSON.parse(body); } catch { return send(400, { ok: false, error: 'Invalid JSON' }); }
      // a network video input (st2110:net1 …): its helper process keeps the ring (#232)
      const inputId = String(m?.id ?? '');
      if (st2110().inputs.get(inputId)) {
        if (path === '/api/st2110/ring') return send(200, { ok: true, ring: st2110().rings.set(inputId, m.mode === 'on', { seconds: Number(m.seconds) || 60, mb: Number(m.mb) || 200 }) });
        const data = st2110().rings.status(inputId) ? st2110().rings.save(inputId) : null;
        if (!data || data.length <= 24) return send(409, { ok: false, error: st2110().rings.status(inputId) ? 'Nothing captured yet (is the input connected and receiving?)' : 'Rolling capture is off' });
        const name = `lz-scopes-${inputId}-ring-${new Date().toISOString().replace(/[:]/g, '-').replace(/\..*$/, '')}.pcap`;
        writeSaved(name, data);
        return send(200, { ok: true, file: name, bytes: data.length, url: `/api/st2110/file?name=${encodeURIComponent(name)}` });
      }
      const svc = st2110Services.get(String(m?.id ?? '')) ?? (st2110Services.size === 1 ? [...st2110Services.values()][0] : null);
      if (!svc) return send(404, { ok: false, error: 'No such service' });
      try {
        if (path === '/api/st2110/ring') return send(200, { ok: true, ring: svc.setRing(m.mode === 'on', { seconds: Number(m.seconds) || 60, mb: Number(m.mb) || 200 }) });
        const r = svc.saveRing();
        return send(200, { ok: true, file: r.name, bytes: r.bytes, url: `/api/st2110/file?name=${encodeURIComponent(r.name)}` });
      } catch (e) { return send(409, { ok: false, error: String(e.message ?? e) }); }
    });
    return;
  }
  return send(404, { ok: false, error: 'Unknown path' });
}

// ---- control API: HTTP POST /api/control and WebSocket /control (Companion, curl).
// The main window of the UI connects as /control?role=app, executes the commands and
// reports its state; the bridge only validates, forwards and relays.
/** @type {Set<import('ws').WebSocket>} */
const appClients = new Set();
/** @type {Set<import('ws').WebSocket>} */
const controlClients = new Set();
/** @type {Map<string, (reply: { ok: boolean, error?: string, result?: unknown }) => void>} */
const pending = new Map();
let appState = null, seq = 0;
/** State of the main window plus what only the bridge knows: its ST 2110 generators (`st2110gen`). */
// only while there are generators: the window's own state stays untouched otherwise
const controlState = () => {
  const gen = ST2110?.generators.brief() ?? [];
  return appState && gen.length ? { ...appState, st2110gen: gen } : appState;
};
/** state per app connection (named windows, #238); `appState` is the main window's */
const states = new Map();
const ndiWss = new WebSocketServer({ noServer:true, perMessageDeflate:false, maxPayload:1920*1080*4 });
const meterWss = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 4 * 1024 * 1024 });
/** MediaRecorder chunks of browser sources (server/recorder.mjs) */
const uploadWss = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
const ctlWss = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 256 * 1024 });

/** The pairing cookie of a shared page (#355): set by the share listener, sent by every later request. */
const SHARE_COOKIE = 'lzs_share';
const cookieToken = (req) => /(?:^|;\s*)lzs_share=([a-f0-9]{32})(?:;|$)/.exec(req.headers.cookie ?? '')?.[1] ?? null;
const presentedToken = (req) => {
  const auth = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? '')?.[1];
  const q = new URL(req.url ?? '', 'http://x').searchParams;
  // `token` is what the control API documents, `k` what the QR code carries. An address can outlive
  // its share (an icon on the Home Screen) while the cookie is new: the one that is valid counts.
  const all = [auth, q.get('token'), q.get('k'), cookieToken(req)];
  return all.find((t) => SHARE.accepts(t)) ?? all.find((t) => t != null) ?? null;
};
const accessProblem = (req) => {
  const presented = presentedToken(req);
  // a paired iPad counts like a client with the control token, as long as the share is on (#355)
  const token = SHARE.accepts(presented) ? SHARE.token : CONTROL_TOKEN;
  return controlAccess({ remote: req.socket.remoteAddress, token, presented, origin: req.headers.origin, host: req.headers.host });
};

// ---- share with an iPad (#355, server/tablet.mjs): a second listener of this bridge on the local
// network, switched on from the app. The pages and the control API are the same; only the listen
// address and the pairing token come from here.
/** Preferred port of the share listener: the bridge's port + 1 (LZS_SHARE_PORT overrides). */
const sharePort = () => Number(process.env.LZS_SHARE_PORT) || (server.address()?.port ?? 4192) + 1;
/**
 * What the share port hands out without the pairing token: the iPad page, the short address and
 * the icons of that page. Everything else – the app, pictures, devices, control, and whatever
 * route the bridge gains next – needs the token of the QR code, as does every WebSocket.
 */
const shareOpen = (path) => /^\/(tablet|ipad|t\/[^/]{1,32}|icons\/[\w.-]+)$/.test(path);
const shareRequest = (req, res) => {
  const presented = presentedToken(req);
  if (SHARE.accepts(presented)) {
    // The page carries the token in its address; from there the cookie rides along with every later
    // request – stream sockets, output pictures, the control API – instead of one URL after another.
    if (presented !== cookieToken(req)) res.setHeader('set-cookie', `${SHARE_COOKIE}=${presented}; Path=/; SameSite=Strict; HttpOnly`);
  } else if (!shareOpen(new URL(req.url ?? '/', 'http://x').pathname)) {
    // a person (address typed without the code, Home Screen icon of an earlier share) lands on the
    // page that says how to pair; a script gets the plain refusal
    const page = req.method === 'GET' && /\btext\/html\b/.test(req.headers.accept ?? '');
    res.writeHead(page ? 302 : 403, { ...(page ? { location: '/tablet' } : { 'content-type': 'application/json' }), 'cache-control': 'no-store' });
    return res.end(page ? '' : JSON.stringify({ ok: false, error: 'Pairing token missing or stale – scan the QR code again (LZ Scopes: Output > Share with iPad)' }));
  }
  return handleRequest(req, res);
};
const shareUpgrade = (req, socket, head) => {
  if (!SHARE.accepts(presentedToken(req))) return socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
  handleUpgrade(req, socket, head);
};
/** Told when the share goes on or off (desktop shell: covered windows have to keep running then). */
let onShare = () => {};
const SHARE = new TabletShare({
  onChange: (on) => onShare(on),
  open: async (port) => {
    const s = createServer(guardRequest(shareRequest));
    s.on('upgrade', guardUpgrade(shareUpgrade));
    /** @type {Set<import('node:net').Socket>} */
    const conns = new Set();
    s.on('connection', (c) => { conns.add(c); c.on('close', () => conns.delete(c)); });
    const listen = (p) => new Promise((ok, bad) => {
      const onError = (e) => { s.off('listening', onOk); bad(e); };
      const onOk = () => { s.off('error', onError); ok(); };
      s.once('error', onError); s.once('listening', onOk);
      s.listen(p, '0.0.0.0');
    });
    // the wanted port, otherwise any free one (another LZ Scopes may already share)
    try { await listen(port); } catch { await listen(0); }
    // once it listens, an accept failure (EMFILE …) must not end the process
    s.on('error', (e) => console.warn(`share listener: ${e.message}`));
    return {
      port: s.address().port,
      stop: () => {
        s.close();
        // open pages (and their WebSockets) of the tablets end with the share
        for (const c of conns) c.destroy();
        conns.clear();
      },
    };
  },
});

/**
 * The app on this computer, which has no token to show. What a proxy on this computer passes on comes
 * from somewhere else.
 */
const localApp = (req) => isLoopbackHost(req.headers.host)
  && !req.headers['x-forwarded-for'] && !req.headers.forwarded
  && !controlAccess({ remote: req.socket.remoteAddress, origin: req.headers.origin, host: req.headers.host });

/** The address of a tablet, without the IPv4-mapped prefix of an IPv6 socket. */
const peerIp = (req) => String(req.socket.remoteAddress ?? '').replace(/^::ffff:/, '');

/**
 * GET /api/tablet (state for the dialog) and POST /api/tablet ({ on: true|false }) – the switch
 * belongs to this computer, so both are local only. A paired tablet has two routes of its own:
 * /api/tablet/ping, its heartbeat (with `mode` it shows up in the dialog, with `bye` it leaves,
 * without either it only asks whether its token still counts), and /api/tablet/workspace, the
 * layout and the sources of the main window, for a second screen that has none of its own yet.
 */
async function handleTablet(req, res, path) {
  const send = (status, body) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
  if (path !== '/api/tablet') {
    if (!SHARE.accepts(presentedToken(req))) return send(401, { ok: false, error: 'Not paired' });
    if (path === '/api/tablet/workspace') {
      // A software-rendered frame can occupy the main window for longer than
      // the 4 s command timeout. Keep this read-only startup request pending.
      const r = await sendToApp({ cmd: 'workspace.link' }, 20_000);
      return send(r.ok ? 200 : 503, { ok: !!r.ok, link: r.result?.link ?? '' });
    }
    const q = new URL(req.url ?? '/', 'http://x').searchParams, who = { id: q.get('id') ?? '', ip: peerIp(req) };
    if (q.has('bye')) SHARE.forget(who);
    else SHARE.seen({ ...who, mode: q.get('mode') ?? '', agent: req.headers['user-agent'] ?? '', touch: q.get('touch') === '1' });
    return send(200, { ok: true });
  }
  const problem = controlAccess({ remote: req.socket.remoteAddress, origin: req.headers.origin, host: req.headers.host });
  if (problem) return send(problem.status, { ok: false, error: problem.error });
  if (req.method === 'GET') return send(200, { ok: true, ...tabletInfo(SHARE) });
  if (req.method !== 'POST') return send(405, { ok: false, error: 'GET or POST' });
  if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return send(415, { ok: false, error: 'Content-Type: application/json' });
  let body = '';
  req.on('data', (d) => { body += d; if (body.length > 4096) req.destroy(); });
  req.on('end', async () => {
    let m;
    try { m = JSON.parse(body); } catch { return send(400, { ok: false, error: 'Invalid JSON' }); }
    try {
      if (m?.on === false) await SHARE.stop(); else if (m?.on === true) await SHARE.start(sharePort(), { token: m.token });
      else return send(400, { ok: false, error: 'on: true or false' });
    } catch (e) { return send(500, { ok: false, error: String(e?.message ?? e) }); }
    send(200, { ok: true, ...tabletInfo(SHARE) });
  });
}

/** Window name of an app connection ('' = the main window); set when it connects (/control?role=app&window=name). */
const windowOf = (ws) => ws.windowName ?? '';
const matching = (ws) => !!states.get(ws)?.lampMatch?.running;
/** fixtures a window is matching, written as in LightDesk.back */
const matchedBy = (ws) => { const r = matching(ws) && parseFixtures(states.get(ws).lampMatch.fixtures); return r ? fixturesText(r) : ''; };
/**
 * The window a command goes to: the named one, or without a name the most recent main window (#238).
 * light.*: the one with a running lamp match, whatever its name, then the one with the dialog open.
 */
function targetWindow(win = '', cmd = '') {
  const all = [...appClients].filter((w) => windowOf(w) === win);
  const lamps = !win && cmd.startsWith('light.') ? [...appClients].find(matching) ?? all.findLast((w) => states.get(w)?.lampMatch?.open) : null;
  return lamps ?? all.at(-1) ?? null;
}
/** ms until a window has to answer; measuring the front light waits for calm light and for slow light meters */
const ANSWER_MS = { 'light.reference': 70_000, 'light.match': 15_000 };
const windowNames = () => [...new Set([...appClients].map(windowOf).filter(Boolean))];

/** Forward a validated command to a window of the app (default: the main window); resolves with its reply. */
export function sendToApp(command, timeoutMs = ANSWER_MS[command.cmd] ?? 4000, win = '') {
  const app = targetWindow(win, command.cmd);
  // Stop goes to every window, so that it never misses the one with the match
  if (command.cmd === 'light.stop' && !win) for (const w of appClients) if (w !== app) w.send(JSON.stringify({ type: 'command', id: `c${++seq}`, command }));
  if (!app) return Promise.resolve({ ok: false, status: win ? 404 : 503, error: win ? `No LZ Scopes window "${win}" connected (open the app with ?window=${win})` : 'No LZ Scopes main window connected' });
  const id = `c${++seq}`;
  return new Promise((ok) => {
    const timer = setTimeout(() => { pending.delete(id); ok({ ok: false, status: 504, error: win ? `Window "${win}" does not answer` : 'Main window does not answer' }); }, timeoutMs);
    pending.set(id, (reply) => { clearTimeout(timer); ok(reply); });
    app.send(JSON.stringify({ type: 'command', id, command }));
  });
}

/** … and Stop reaches the lamps in any case: a window that hangs cannot put them back. */
async function commandApp(command, win = '') {
  const reply = await sendToApp(command, undefined, win);
  if (command.cmd === 'light.stop' && !reply.ok && (!win || reply.status === 504)) await LIGHTDESK?.restore();
  return reply;
}

async function runControl(raw) {
  // remote control (control API, Bitfocus Companion) is Pro
  const lock = sperre('companion');
  if (lock) return { status: 403, body: { ok: false, error: lock.message, code: lock.code } };
  const v = validateCommand(raw);
  if (!v.ok) return { status: 400, body: { ok: false, error: v.error } };
  // ST 2110 generators live in the bridge (server/st2110/service.mjs): no main window needed
  if (BRIDGE_COMMANDS.includes(v.command.cmd)) {
    const lock2110 = sperre('st2110');
    if (lock2110) return { status: 403, body: { ok: false, error: lock2110.message, code: lock2110.code } };
    try { return { status: 200, body: { ok: true, result: await st2110().generators.control(v.command), state: controlState() } }; } catch (e) { return { status: 422, body: { ok: false, error: e.message, state: controlState() } }; }
  }
  // `window` picks the target window of the app and is not part of the command the window sees
  const { window: win = '', ...command } = v.command;
  const reply = await commandApp(command, win);
  const state = win ? states.get(targetWindow(win)) ?? null : controlState();
  return { status: reply.ok ? 200 : reply.status ?? 422, body: { ok: reply.ok, ...(reply.error ? { error: reply.error } : {}), ...(reply.result !== undefined ? { result: reply.result } : {}), state, ...(win ? { window: win } : {}) } };
}

function handleControlHttp(req, res, path) {
  const send = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  const problem = accessProblem(req);
  if (problem) return send(problem.status, { ok: false, error: problem.error });
  if (path === '/api/control/commands') return send(200, COMMANDS);
  if (req.method === 'GET') {
    // ?window=name: another window of the app (several browsers or screens on one bridge, #238)
    const win = new URL(req.url ?? '/', 'http://x').searchParams.get('window') ?? '';
    if (win && !/^[\w-]{1,40}$/.test(win)) return send(400, { ok: false, error: 'window: only letters, digits, _ and - (max. 40)' });
    const w = win ? targetWindow(win) : null;
    return send(win && !w ? 404 : 200, { ok: !win || !!w, connected: win ? !!w : [...appClients].some((c) => !windowOf(c)), state: win ? (w ? states.get(w) ?? null : null) : controlState(), windows: windowNames() });
  }
  if (req.method !== 'POST') return send(405, { ok: false, error: 'GET or POST' });
  // JSON only: a foreign web page cannot send that without a CORS preflight, which we never allow
  if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return send(415, { ok: false, error: 'Content-Type: application/json' });
  let body = '';
  req.on('data', (d) => { body += d; if (body.length > 64 * 1024) req.destroy(); });
  req.on('end', async () => {
    let raw;
    try { raw = JSON.parse(body); } catch { return send(400, { ok: false, error: 'Invalid JSON' }); }
    const r = await runControl(raw);
    send(r.status, r.body);
  });
}

ctlWss.on('connection', (ws, req) => {
  const role = new URL(req.url ?? '', 'http://x').searchParams.get('role');
  if (role === 'app') {
    // a window may name itself (?window=studio); without a name it is the main window
    const name = new URL(req.url ?? '', 'http://x').searchParams.get('window') ?? '';
    ws.windowName = /^[\w-]{1,40}$/.test(name) ? name : '';
    appClients.add(ws);
    // a window of a paired iPad belongs in the share's device list, for as long as it is connected
    // (#355): the second screen never calls the heartbeat – it is the app itself from here on
    if (SHARE.accepts(presentedToken(req))) {
      const who = { id: `screen${++seq}`, ip: peerIp(req) };
      const touch = new URL(req.url ?? '', 'http://x').searchParams.get('touch') === '1';
      const seen = () => SHARE.seen({ ...who, mode: 'screen', agent: req.headers['user-agent'] ?? '', touch });
      seen();
      const beat = setInterval(seen, 5000);
      ws.on('close', () => { clearInterval(beat); SHARE.forget(who); });
    }
    if (!ws.windowName) broadcast({ type: 'connected', connected: true });
    ws.on('message', (data, isBinary) => {
      if (isBinary) return;
      let m;
      try { m = JSON.parse(String(data)); } catch { return; }
      if (m.type === 'state') {
        states.set(ws, m.state);
        // the broadcast stays the main window's state: clients (Companion) know one state
        if (!ws.windowName) { appState = m.state; broadcast({ type: 'state', state: controlState() }); }
      }
      else if (m.type === 'result' && pending.has(m.id)) { const done = pending.get(m.id); pending.delete(m.id); done(m); }
    });
    ws.on('close', () => {
      // A page that is gone (closed, reloaded, crashed) cannot put its lamps back. One that only lost
      // this connection is here again by then (src/remote.ts) and says that it goes on matching.
      setTimeout(() => { for (const g of LIGHTDESK?.back.keys() ?? []) if (![...appClients].some((w) => matchedBy(w) === g)) void LIGHTDESK.restore(g); }, 3000);
      appClients.delete(ws); states.delete(ws);
      if (![...appClients].some((c) => !windowOf(c)) && !ws.windowName) { appState = null; broadcast({ type: 'connected', connected: false }); }
    });
    return;
  }
  controlClients.add(ws);
  ws.send(JSON.stringify({ type: 'hello', name: 'lz-scopes', connected: [...appClients].some((c) => !windowOf(c)), state: controlState(), windows: windowNames(), commands: Object.keys(COMMANDS) }));
  ws.on('message', async (data, isBinary) => {
    if (isBinary) return;
    let raw;
    try { raw = JSON.parse(String(data)); } catch { return ws.send(JSON.stringify({ type: 'result', ok: false, error: 'Invalid JSON' })); }
    const r = await runControl(raw);
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: 'result', id: raw?.id ?? null, ...r.body, state: undefined }));
  });
  ws.on('close', () => controlClients.delete(ws));
});

function broadcast(msg) {
  const text = JSON.stringify(msg);
  for (const c of controlClients) if (c.readyState === c.OPEN) c.send(text);
}

const handleUpgrade = (req, socket, head) => {
  const path = new URL(req.url ?? '', 'http://x').pathname;
  if (path === '/control') {
    // the main window is always local and same-origin; it needs no token. A paired iPad may be a
    // window of its own too (second screen, #355) – with the pairing token from its QR code.
    const isApp = new URL(req.url ?? '', 'http://x').searchParams.get('role') === 'app';
    const problem = isApp && !SHARE.accepts(presentedToken(req))
      ? controlAccess({ remote: req.socket.remoteAddress, origin: req.headers.origin, host: req.headers.host })
      : accessProblem(req);
    if (problem) {
      socket.end(`HTTP/1.1 ${problem.status} ${problem.status === 401 ? 'Unauthorized' : 'Forbidden'}\r\n\r\n`);
      return;
    }
    return acceptSocket(ctlWss, req, socket, head, (ws) => ctlWss.emit('connection', ws, req));
  }
  if (path === '/ndi-out') {
    const problem = controlAccess({ remote:req.socket.remoteAddress, origin:req.headers.origin, host:req.headers.host });
    if (problem || !req.headers.origin || sperre('ndi')) return socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    return acceptSocket(ndiWss, req, socket, head, (ws) => sendNdi(ws,new URL(req.url,'http://x').searchParams,helperPath('lz-ndi')));
  }
  if (path === '/meter') {
    // spotread drives measuring hardware: only the local app (same origin, loopback)
    const problem = controlAccess({ remote: req.socket.remoteAddress, origin: req.headers.origin, host: req.headers.host });
    if (problem) { socket.end(`HTTP/1.1 ${problem.status} Forbidden\r\n\r\n`); return; }
    return acceptSocket(meterWss, req, socket, head, (ws) => handleMeterSocket(ws));
  }
  if (path === '/clock') {
    // network details (interfaces, grandmaster) only for the local UI of the same origin
    const problem = clockAccess({ remote: req.socket.remoteAddress, origin: req.headers.origin, host: req.headers.host, store: ORIGINS });
    if (problem) { socket.end(`HTTP/1.1 ${problem.status} Forbidden\r\n\r\n`); return; }
    return acceptSocket(clockWss, req, socket, head, (ws) => clockWss.emit('connection', ws, req));
  }
  if (path === '/record-upload') {
    const allowed = !accessProblem(req);
    return acceptSocket(uploadWss, req, socket, head, (ws) => handleUploadSocket(ws, new URL(req.url ?? '', 'http://x').searchParams, { roots: RECORD_ROOTS, allowed, pro: () => sperre('aufnahme') }).catch(() => ws.close()));
  }
  const view = /^\/out\/([\w-]+)$/.exec(path);
  if (view) {
    // unlike an <img>, a page can read the pixels a socket brings: paired tablets and our own pages, no other website
    const problem = accessProblem(req);
    if (problem) return socket.end(`HTTP/1.1 ${problem.status} Forbidden\r\n\r\n`);
    return acceptSocket(viewWss, req, socket, head, (ws) => viewWss.emit('connection', ws, view[1]));
  }
  const target = path === '/stream' ? wss : path === '/out' ? outWss : null;
  if (!target) return socket.destroy();
  acceptSocket(target, req, socket, head, (ws) => target.emit('connection', ws, req));
};
server.on('upgrade', guardUpgrade(handleUpgrade));

/** GET /allow?origin=… shows the consent page; POST adds or removes an origin. */
function handleAllow(req, res) {
  if (!isLoopbackAddr(req.socket.remoteAddress)) { res.writeHead(403); return res.end(); }
  const q = new URL(req.url ?? '', 'http://x').searchParams;
  if (req.method === 'GET') { res.writeHead(200, CONSENT_HEADERS); return res.end(consentPage(q.get('origin'), ORIGINS, newNonce(), consentLang(req.headers['accept-language']))); }
  if (req.method !== 'POST') { res.writeHead(405); return res.end(); }
  // the form must come from this very page: Origin = the bridge itself, plus its one-time nonce
  let own = '';
  try { own = new URL(req.headers.origin ?? '').host; } catch { /* missing */ }
  if (own !== req.headers.host) { res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('Only through the consent page of the bridge'); }
  let body = '';
  req.on('data', (d) => { body += d; if (body.length > 4096) req.destroy(); });
  req.on('end', () => {
    const f = new URLSearchParams(body);
    if (!takeNonce(f.get('nonce') ?? '')) { res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('Page expired – please reload'); }
    const origin = f.get('origin') ?? '';
    if (f.get('action') === 'add') ORIGINS.add(origin); else if (f.get('action') === 'remove') ORIGINS.remove(origin);
    res.writeHead(200, CONSENT_HEADERS);
    res.end(consentPage(f.get('action') === 'add' ? origin : null, ORIGINS, newNonce(), consentLang(req.headers['accept-language'])));
  });
}

/**
 * Start the bridge. Used by the CLI below and by the desktop app (electron/main.cjs),
 * which passes port 0 for a free port and its own dist folder.
 */
/**
 * ffmpeg processes of the stream inputs (→ "is it recording?"). They end with their socket – but
 * when the app quits, the process is gone before a socket says 'close', and an ffmpeg waiting on a
 * silent input (UDP, nothing arrives) lives on without a parent; it does not even react to
 * SIGTERM there. So: SIGKILL; only a recording one gets SIGINT, its trailer makes the file usable.
 */
const STREAM_PROCS = new Map();
export function stopStreamProcesses() {
  for (const [p, recording] of STREAM_PROCS) {
    if (p.exitCode !== null || p.signalCode !== null) continue;
    try { p.kill(recording() ? 'SIGINT' : 'SIGKILL'); } catch { /* gone */ }
  }
}

export function startBridge({ port = 4192, host = '127.0.0.1', dist, dev = false, controlToken, watchDirs, recordDirs, mediaFiles, configDir, allowOrigins = [], nmosPort = Number(process.env.LZS_NMOS_PORT) || 0, nmosRegistry = process.env.LZS_NMOS_REGISTRY ?? '', onShare: shared } = {}) {
  if (shared) onShare = shared;
  if (dist) DIST = resolve(dist);
  ORIGINS = new OriginStore(configDir ? join(configDir, 'allowed-origins.json') : defaultOriginsFile());
  for (const o of allowOrigins) ORIGINS.allowTemporarily(o);
  if (watchDirs) WATCH_ROOTS = watchRoots(watchDirs.flatMap((d) => ['--watch-dir', d]), {});
  if (recordDirs) for (const d of recordDirs) addRecordDir(d);
  // a file that is not there must not keep the bridge from starting (CLI, LZS_MEDIA_FILE)
  if (mediaFiles) for (const f of mediaFiles) { try { addMediaFile(f); } catch (e) { console.warn(`media file not released: ${e.message}`); } }
  if (controlToken !== undefined) CONTROL_TOKEN = controlToken;
  if (configDir) OPS = new OpsConfig({ file: join(configDir, 'events.json'), start: cliOps() });
  OPS.on(applyOps);
  if (configDir && !ST2110) ST2110 = hookSt2110(new St2110Service({ dir: join(configDir, 'st2110') }));
  LIZENZ_DIR = configDir;
  if (configDir) LIGHTDESK_FILE = join(configDir, 'lightdesk.json');
  if (configDir && !COMPANION) COMPANION = new CompanionRegistry({ configDir, modulesDir: process.env.LZS_COMPANION_MODULES || undefined });
  DEV = dev;
  LISTEN_HOST = host;
  return new Promise((ok, fail) => {
    // a port in use: without this the next attempt would run it a second time
    server.once('error', (e) => { server.off('listening', up); fail(e); });
    server.listen(port, host, up);
    async function up() {
      const p = server.address().port;
      // licence file of this bridge (<configDir>/lizenz.lzlizenz) and LZ_LIZENZPFLICHT
      await ladeLizenz(configDir).catch((e) => console.warn(`licence not read: ${e.message}`));
      if (LIGHTDESK_FILE && !sperre('abgleich')) void lightDesk().resume();
      // the iPhone/iPad app finds a bridge that listens on the network via Bonjour (server/bonjour.mjs)
      const mdns = await announce({ port: p, host });
      applyOps();
      // NMOS node (IS-04/IS-05) only on request: it opens its own port on the network
      let nmos = null;
      if (nmosPort > 0) {
        try { nmos = await st2110().startNmos({ port: nmosPort, registry: nmosRegistry }); } catch (e) { console.warn(`NMOS node not started: ${e.message}`); }
      }
      ok({ port: p, bonjour: mdns?.name ?? null, nmos: nmos ? nmos.port : null, close: () => {
        mdns?.stop(); void SHARE.stop(); server.close(); ST2110?.stop(); void COMPANION?.stopAll(); void LIGHTDESK?.disconnect(); stopStreamProcesses();
        // the permanent monitors and the trap socket end with the bridge
        ptpMon?.stop(); ptpMon = null; ptpKey = ''; rtpMon?.stop(); rtpMon = null; rtpKey = ''; trapSender?.stop(); trapSender = null;
        // open sockets end too, and with them their ffmpeg processes (stream, playback, recording)
        for (const w of [wss, outWss, viewWss, clockWss, meterWss, uploadWss, ctlWss]) for (const c of w.clients) c.terminate();
      } });
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // ended in the middle of a lamp match: the lamps come back first (the desktop app: electron/main.cjs)
  for (const [sig, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) process.once(sig, () => {
    stopStreamProcesses();
    void Promise.race([releaseLamps(), new Promise((ok) => { setTimeout(ok, 1000); })]).then(() => process.exit(code));
  });
  const port = Number(arg('port', process.env.PORT ?? 4192)), host = arg('host', process.env.HOST ?? '127.0.0.1');
  const allowOrigins = args.flatMap((a, i) => (a === '--allow-origin' && args[i + 1] ? [args[i + 1]] : []));
  // --media-file <file>: release a file as the input `file:<name>` (the desktop app does this
  // from its file dialog; on the command line it makes a clip available without a server)
  const mediaFiles = args.flatMap((a, i) => (a === '--media-file' && args[i + 1] ? [args[i + 1]] : []));
  // --nmos-port <n> [--nmos-registry http://host:port]: NMOS node for the ST 2110 inputs (#240)
  const nmosPort = Number(arg('nmos-port', process.env.LZS_NMOS_PORT ?? 0)) || 0;
  startBridge({ port, host, dev: DEV, mediaFiles, configDir: arg('config-dir', process.env.LZS_CONFIG_DIR), allowOrigins, nmosPort, nmosRegistry: arg('nmos-registry', process.env.LZS_NMOS_REGISTRY ?? '') }).then(({ port: p, bonjour, nmos }) => {
    console.log(`lz-scopes bridge on http://${host}:${p}${DEV ? ' (dev)' : ''} · ffmpeg: ${ffmpegCandidates()[0] ?? 'not found'}${bonjour ? ` · Bonjour: ${bonjour}` : ''}${nmos ? ` · NMOS node on port ${nmos}` : ''}`);
  });
}
