// Control API commands (Bitfocus Companion, curl, …): validation and normalisation.
// Shared by the bridge (server/index.mjs) and the main window (src/main.ts), which
// executes them. Plain JS so the bridge can run without a build step.
//
// A command is a JSON object { cmd: '<name>', …arguments }. validateCommand() returns
// { ok: true, command } with defaults filled in, or { ok: false, error }.
// Panels, sources and layout presets are 1-based numbers or names/ids, as a user
// sees them; the main window resolves them.

import { fixturesText, parseFixtures } from './lightcmd.mjs';

/** Codecs of the 10-bit output stream (server/out10.mjs, src/deep.ts). */
export const CODECS10 = ['hevc10', 'hevc422', 'v210', 'prores'];

export const OVERLAY_SCOPES = ['wf-luma', 'wf-color', 'wf-skin', 'wf-rgb', 'parade', 'yrgb', 'ycbcr', 'vector', 'hls', 'cie', 'hist'];
export const AUDIO_SCOPES = ['audio-meter', 'audio-loudness', 'audio-spectrum', 'audio-phase', 'audio-check', 'audio-surround', 'audio-field', 'audio-spl', 'audio-rta', 'audio-room'];
/** Light meter views (src/opple/scopes.ts) */
export const LIGHT_SCOPES = ['light-cie', 'light-vector', 'light-bands', 'light-trend', 'light-map', 'light-spectrum', 'light-swatch'];
export const PANEL_SCOPES = ['picture', ...OVERLAY_SCOPES, 'vector3', 'wf-green', 'match', 'diamond', 'cube', 'surface', 'satlum', 'chplot', 'minmax', 'timeline', 'strip', 'qclog', 'stats', 'simulcast', 'encoder', 'lens', 'sdi', 'ipnet', 'tiles', 'noise', 'wshading', 'skinall', 'chart', 'drift', 'shguide', 'greenscreen', ...AUDIO_SCOPES, 'clock', 'genlock', ...LIGHT_SCOPES];
export const OUTPUT_VIEWS = ['grid', 'panel', 'clean', 'overlay'];
export const TRANSPORT_OPS = ['play', 'pause', 'toggle', 'stop', 'next', 'prev', 'forward', 'rewind', 'start', 'end'];
const MODES = ['toggle', 'on', 'off'];
/** Generator signals (src/audio/dsp/signals.ts) */
/** Global settings the control API can set (src/main.ts SET, described once in src/ui/schema.ts). */
export const SETTING_KEYS = ['theme', 'scheme', 'sidebar', 'display', 'hdrPreview', 'surround', 'unit', 'tint', 'precision', 'falseColour', 'skinLuma', 'skinHue', 'zebra', 'stage', 'deRef', 'lowLatency', 'refSource', 'refMode', 'refOpacity'];
export const GEN_SIGNALS = ['sine', 'square', 'triangle', 'saw', 'white', 'pink', 'pink-band', 'sweep', 'steps', 'ebu-ident', 'glits', 'ident-lr', 'polarity', 'avsync', 'blits', 'ebu-multi'];

/** Multiviewer layouts of "Split …" (src/cameras.ts LAYOUTS) and 'none'. */
export const SPLIT_LAYOUTS = ['2x2', '3x3', '4x4', '2+8', '1+5', 'none'];
/** camera views, switcher buses and source levels of src/cameraStrip.ts (#217, #262) */
export const CAMERA_VIEWS = ['single', 'compare', 'overview'];
export const FOLLOW_BUSES = ['off', 'program', 'preview'];
export const SOURCE_LEVELS = ['all', 'camera', 'input'];

/** Every command with a short description (GET /api/control/commands, docs). */
export const COMMANDS = {
  'state': 'Query the state',
  'source.select': 'Select a source: source (number, name or id), panel (optional; none = all panels)',
  'source.split': 'Split a source into cameras, one per multiviewer tile (#217): source, layout (2x2, 3x3, 4x4, 2+8, 1+5; none = remove its tile cameras), inset (border per side as share of the tile height, 0 … 0.25, optional)',
  'panel.split': 'A/B split of a picture panel (#177): panel, mode toggle|on|off, source (B, optional), spread (true = the other unpinned panels follow, optional)',
  'camera.select': 'Active camera (#217): camera (number among the cameras, name or id); the unpinned panels show it',
  'camera.next': 'Next or previous camera (#217): dir (1 = next, -1 = previous, default 1)',
  'camera.view': 'Camera view (#217): view (single, compare = reference as ghost over the active camera, overview = all cameras with a light against the reference)',
  'camera.follow': 'Follow the switcher (#217, lz-camera-bridge tally): bus (off, program, preview)',
  'sources.level': 'Which level the source selection lists (#262): level (all, camera, input)',
  'panel.follow': 'A panel follows a picture panel, its A/B split included (#177): panel, follow (picture panel; 0 = its own source again)',
  'panel.group': 'Source group of a panel (#238): panel, group (A, B, C, D or none). Panels of a group are bound to one source together: switching it in one switches all, "all panels" and new devices leave the group alone',
  'panel.captions': 'Captions on a picture panel (#235): panel, captions (off, cc1–cc4, s1–s6, tt = newest teletext subtitle page, tt:801 = that page)',
  'layout.preset': 'Layout preset: preset (1–6, id such as lc or label such as 2×2)',
  'layout.load': 'Load a saved layout configuration: name',
  'workspace.link': 'The arrangement of the window as the end of a link (#ws=…), its sources by name; changes nothing (result: name, link)',
  'panel.scope': 'Scope of a panel: panel, scope',
  'panel.maximize': 'Maximise a panel: panel, mode toggle|on|off (off without panel = back)',
  'freeze': 'Freeze: mode toggle|on|off',
  'qc.clear': 'Clear the QC log',
  'probe.list': 'Read measuring points and signal values by panel',
  'probe.set': 'Set panel, point (1..9), normalized x/y, optional name',
  'probe.delete': 'Delete point (1..9) in a picture panel',
  'light.reference': 'Lamp colour match: measure the reference light with the settings of the dialog (Output → Match lamps)',
  'light.match': 'Lamp colour match: match the lamps to the reference: fixtures (e.g. 101 Thru 104, optional; none = as in the dialog)',
  'light.stop': 'Lamp colour match: stop, the best try stays',
  'roi.clear': 'Clear the measuring frame and measuring point: source (optional; none = all)',
  'pattern.select': 'Select a test pattern: pattern (id or name), source (optional)',
  'pattern.next': 'Next test pattern: source (optional)',
  'pattern.prev': 'Previous test pattern: source (optional)',
  'ndi.start': 'Start or reconnect the saved NDI output (slot clean or scopes)',
  'ndi.stop': 'Stop the NDI output (slot clean or scopes)',
  'output.open': 'Open an output: name, view grid|panel|clean|overlay, panel, source, scene, bg picture|black, display, fullscreen, stream, target, codec (10 bit: hevc10|hevc422|v210|prores), hidden (desktop app: no window on the screen, only its stream)',
  'output.close': 'Close an output: name (none = all)',
  'scene.select': 'Select an overlay scene: scene (name or id), output (optional; none = all overlay outputs and the default)',
  'stream.start': 'Start the stream of an output: output (optional), stream (name), target (optional push target), codec (optional, 10 bit)',
  'stream.stop': 'Stop a stream: output or stream (none = all)',
  'transport': 'Video file: op play|pause|toggle|stop|next|prev|forward|rewind|start|end, source (optional)',
  'audio.reset': 'Reset loudness (I, LRA, max M/S, max TP, counters, log; Tech 3341): source (optional; none = all sources with sound)',
  'audio.pause': 'Pause/resume I and LRA (Tech 3341): mode toggle|on|off, source (optional; none = all sources with sound)',
  'av.reset': 'Clear the A/V offset measurement and its long-run history: source (optional; none = all sources with sound)',
  'generator': 'Tone generator: mode toggle|on|off, signal (optional), freq (Hz, optional), level (dBFS, optional; above −6 only with force: true)',
  'record': 'Local recording: mode toggle|on|off, source (optional; none = all recordable sources, as "record all")',
  'ring': 'Ring buffer on/off: mode toggle|on|off, source (optional; none = all bridge sources)',
  'ring.save': 'Save the ring buffers of all sources with one time mark: pre (s, optional), post (s, optional)',
  'record.mark': 'Marker in the running recordings: label (optional), source (optional; none = all)',
  'record.event': 'Event in the companion file of the running recordings: kind (letters, digits, _ . -), data (JSON value), source (optional)',
  'st2110.gen.list': 'ST 2110 test signal generators of the bridge: list (result: id, label, kind, running)',
  'st2110.gen.start': 'Start a ST 2110 generator of the bridge: id (gen1 …, restarts it) or a new one: kind video|audio|anc|sdi, host, port, host2/port2 (ST 2022-7, optional), format, sampling, depth, packing, channels, signal tone|glits|blits, freq, levelDb, fps (25, 29.97 …)',
  'st2110.gen.stop': 'Stop a ST 2110 generator of the bridge: id (optional; none = all)',
  'setting': `Set a global setting: key (${SETTING_KEYS.join(', ')}), value (choice, number, true/false, or [lo, hi] for skinLuma); state.settings lists keys, values and choices`,
};

/** Commands the bridge executes itself (the ST 2110 generators live there, not in the main window). */
export const BRIDGE_COMMANDS = ['st2110.gen.list', 'st2110.gen.start', 'st2110.gen.stop'];
export const GEN2110_KINDS = ['video', 'audio', 'anc', 'sdi'];
export const GEN2110_SIGNALS = ['tone', 'glits', 'blits'];
export const GEN2110_SAMPLINGS = ['YCbCr-4:2:2', 'YCbCr-4:4:4', 'RGB'];

const isStr = (v) => typeof v === 'string';
const ref = (v) => (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 999) || (isStr(v) && v.trim().length > 0 && v.length <= 120);
const normRef = (v) => (isStr(v) && /^\d+$/.test(v.trim()) ? Number(v.trim()) : isStr(v) ? v.trim() : v);
const name = (v) => isStr(v) && /^[\w-]{1,40}$/.test(v);

/**
 * @param {unknown} raw
 * @returns {{ ok: true, command: Record<string, unknown> & { cmd: string } } | { ok: false, error: string }}
 */
export function validateCommand(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fail('Command must be a JSON object');
  const c = /** @type {Record<string, unknown>} */ (raw);
  const cmd = c.cmd;
  if (!isStr(cmd) || !(cmd in COMMANDS)) return fail(`Unknown command ${JSON.stringify(cmd)}; known: ${Object.keys(COMMANDS).join(', ')}`);
  /** @type {Record<string, unknown> & { cmd: string }} */
  const out = { cmd };
  /** optional reference (panel/source/…) → number or trimmed string */
  const optRef = (key) => {
    if (c[key] === undefined || c[key] === null || c[key] === '') return null;
    if (!ref(c[key])) return `${key}: number from 1 or name expected`;
    out[key] = normRef(c[key]);
    return null;
  };
  const reqRef = (key) => (c[key] === undefined || c[key] === null || c[key] === '' ? `${key} missing` : optRef(key));
  const optMode = () => {
    const m = c.mode ?? 'toggle';
    if (!MODES.includes(/** @type {string} */ (m))) return 'mode: toggle, on or off';
    out.mode = m;
    return null;
  };
  const optName = (key) => {
    if (c[key] === undefined || c[key] === '') return null;
    if (!name(c[key])) return `${key}: only letters, digits, _ and - (max. 40)`;
    out[key] = c[key];
    return null;
  };
  const optTarget = () => {
    if (c.target === undefined || c.target === '') return null;
    if (!isStr(c.target) || !/^(rtmps?|srt|rtsp|udp|tcp|rtp):\/\//i.test(c.target) || c.target.length > 2048) return 'target: rtmp(s)://, srt://, rtsp://, udp://, tcp:// or rtp://';
    out.target = c.target;
    return null;
  };
  // 10-bit stream codec (server/out10.mjs): needs a push target
  const optCodec = () => {
    if (c.codec === undefined || c.codec === '') return null;
    if (!CODECS10.includes(/** @type {string} */ (c.codec))) return `codec: ${CODECS10.join(', ')}`;
    if (!out.target) return 'codec needs target';
    out.codec = c.codec;
    return null;
  };
  const errors = [];
  const check = (e) => { if (e) errors.push(e); };
  // target window of the app (several browsers or screens on one bridge); without it the main window
  if (c.window !== undefined && c.window !== '') { if (!name(c.window)) errors.push('window: only letters, digits, _ and - (max. 40)'); else out.window = c.window; }
  switch (cmd) {
    case 'state': case 'workspace.link': break;
    case 'source.select': check(reqRef('source')); check(optRef('panel')); break;
    case 'source.split': {
      check(reqRef('source'));
      if (!SPLIT_LAYOUTS.includes(/** @type {string} */ (c.layout))) errors.push(`layout: ${SPLIT_LAYOUTS.join(', ')}`); else out.layout = c.layout;
      if (c.inset !== undefined && c.inset !== '') { const v = Number(c.inset); if (!Number.isFinite(v) || v < 0 || v > 0.25) errors.push('inset: 0 … 0.25'); else out.inset = v; }
      break;
    }
    case 'panel.split':
      check(reqRef('panel')); check(optMode()); check(optRef('source'));
      if (c.spread !== undefined && typeof c.spread !== 'boolean') errors.push('spread: true/false'); else if (c.spread !== undefined) out.spread = c.spread;
      break;
    case 'camera.select': check(reqRef('camera')); break;
    case 'camera.next':
      if (c.dir === undefined || c.dir === '') out.dir = 1;
      else if (Number(c.dir) === 1 || Number(c.dir) === -1) out.dir = Number(c.dir);
      else errors.push('dir: 1 or -1');
      break;
    case 'camera.view': if (!CAMERA_VIEWS.includes(/** @type {string} */ (c.view))) errors.push(`view: ${CAMERA_VIEWS.join(', ')}`); else out.view = c.view; break;
    case 'camera.follow': if (!FOLLOW_BUSES.includes(/** @type {string} */ (c.bus))) errors.push(`bus: ${FOLLOW_BUSES.join(', ')}`); else out.bus = c.bus; break;
    case 'sources.level': if (!SOURCE_LEVELS.includes(/** @type {string} */ (c.level))) errors.push(`level: ${SOURCE_LEVELS.join(', ')}`); else out.level = c.level; break;
    case 'panel.follow':
      check(reqRef('panel'));
      if (c.follow === 0 || c.follow === '0') out.follow = 0; else check(reqRef('follow'));
      break;
    case 'panel.group':
      check(reqRef('panel'));
      if (!['A', 'B', 'C', 'D', 'none'].includes(/** @type {string} */ (c.group))) errors.push('group: A, B, C, D or none'); else out.group = c.group;
      break;
    case 'panel.captions':
      check(reqRef('panel'));
      if (typeof c.captions !== 'string' || !/^(off|cc[1-4]|s[1-6]|tt|tt:[1-8][0-9a-f]{2})$/i.test(c.captions)) errors.push('captions: off, cc1–cc4, s1–s6, tt, tt:<page>');
      else out.captions = c.captions.toLowerCase();
      break;
    case 'layout.preset': check(reqRef('preset')); break;
    case 'layout.load': check(reqRef('name')); break;
    case 'panel.scope':
      check(reqRef('panel'));
      if (!PANEL_SCOPES.includes(/** @type {string} */ (c.scope))) errors.push(`scope: ${PANEL_SCOPES.join(', ')}`);
      else out.scope = c.scope;
      break;
    case 'panel.maximize':
      check(optMode()); check(optRef('panel'));
      if (out.panel === undefined && out.mode !== 'off') errors.push('panel missing');
      break;
    case 'freeze': check(optMode()); break;
    case 'qc.clear': break;
    case 'probe.list': check(reqRef('panel')); break;
    case 'probe.set': case 'probe.delete':
      check(reqRef('panel'));
      if (typeof c.point !== 'number' || !Number.isInteger(c.point) || c.point < 1 || c.point > 9) return fail('point: 1..9');
      out.point = c.point;
      if (cmd === 'probe.set') {
        for (const k of ['x','y']) {
          const value = c[k];
          if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) return fail(k + ': 0..1');
          out[k] = value;
        }
        if (c.name !== undefined) {
          if (typeof c.name !== 'string' || /[\x00-\x1f]/.test(c.name) || c.name.length > 24) return fail('name: max. 24 characters');
          out.name = c.name.trim();
        }
      }
      break;
    case 'light.reference': case 'light.stop': break;
    case 'light.match':
      if (c.fixtures !== undefined && c.fixtures !== '') {
        const ranges = parseFixtures(typeof c.fixtures === 'number' ? String(c.fixtures) : c.fixtures);
        if (!ranges) errors.push('fixtures: numbers and ranges, e.g. 101 Thru 104 + 110'); else out.fixtures = fixturesText(ranges);
      }
      break;
    case 'roi.clear': check(optRef('source')); break;
    case 'pattern.select': check(reqRef('pattern')); check(optRef('source')); break;
    case 'pattern.next': case 'pattern.prev': check(optRef('source')); break;
    case 'ndi.start': case 'ndi.stop':
      if (c.slot !== 'clean' && c.slot !== 'scopes') return fail('slot: clean or scopes');
      out.slot = c.slot;
      break;
    case 'output.open': {
      const view = c.view ?? 'overlay';
      if (!OUTPUT_VIEWS.includes(/** @type {string} */ (view))) errors.push(`view: ${OUTPUT_VIEWS.join(', ')}`);
      out.view = view;
      check(optName('name')); check(optRef('panel')); check(optRef('source')); check(optRef('scene'));
      const bg = c.bg ?? 'picture';
      if (bg !== 'picture' && bg !== 'black') errors.push('bg: picture or black'); else out.bg = bg;
      if (c.display !== undefined && c.display !== '') {
        if (!(isStr(c.display) || typeof c.display === 'number') || !/^\d{1,12}$/.test(String(c.display))) errors.push('display: display id'); else out.display = String(c.display);
      }
      if (c.fullscreen !== undefined && typeof c.fullscreen !== 'boolean') errors.push('fullscreen: true/false'); else out.fullscreen = c.fullscreen ?? true;
      // without its stream a hidden window would be of no use to anyone
      if (c.hidden !== undefined && typeof c.hidden !== 'boolean') errors.push('hidden: true/false'); else if (c.hidden) { if (c.stream) out.hidden = true; else errors.push('hidden needs stream'); }
      check(optName('stream')); check(optTarget()); check(optCodec());
      if (out.target && !out.stream) errors.push('target needs stream');
      break;
    }
    case 'output.close': check(optName('name')); break;
    case 'scene.select': check(reqRef('scene')); check(optName('output')); break;
    case 'stream.start':
      check(optName('output'));
      if (!name(c.stream)) errors.push('stream: name of letters, digits, _ and - (max. 40)'); else out.stream = c.stream;
      check(optTarget()); check(optCodec());
      break;
    case 'stream.stop': check(optName('output')); check(optName('stream')); break;
    case 'audio.reset': case 'av.reset': check(optRef('source')); break;
    case 'audio.pause': check(optMode()); check(optRef('source')); break;
    case 'generator': {
      check(optMode());
      if (c.signal !== undefined && c.signal !== '') { if (!GEN_SIGNALS.includes(/** @type {string} */ (c.signal))) errors.push(`signal: ${GEN_SIGNALS.join(', ')}`); else out.signal = c.signal; }
      if (c.freq !== undefined && c.freq !== '') { const f = Number(c.freq); if (!Number.isFinite(f) || f < 10 || f > 20000) errors.push('freq: 10 … 20000 Hz'); else out.freq = f; }
      if (c.level !== undefined && c.level !== '') {
        const l = Number(c.level);
        if (!Number.isFinite(l) || l < -90 || l > 0) errors.push('level: −90 … 0 dBFS');
        else if (l > -6 && c.force !== true) errors.push('level above −6 dBFS only with force: true (loud)');
        else out.level = l;
      }
      break;
    }
    case 'transport':
      if (!TRANSPORT_OPS.includes(/** @type {string} */ (c.op))) errors.push(`op: ${TRANSPORT_OPS.join(', ')}`); else out.op = c.op;
      check(optRef('source'));
      break;
    case 'record': check(optMode()); check(optRef('source')); break;
    case 'ring': check(optMode()); check(optRef('source')); break;
    case 'ring.save':
      for (const k of ['pre', 'post']) {
        if (c[k] === undefined || c[k] === '') continue;
        const v = Number(c[k]);
        if (!Number.isFinite(v) || v < 0 || v > 600) errors.push(`${k}: 0 … 600 s`); else out[k] = v;
      }
      break;
    case 'record.mark':
      check(optRef('source'));
      if (c.label !== undefined && c.label !== '') { if (!isStr(c.label) || c.label.length > 200) errors.push('label: text up to 200 characters'); else out.label = c.label; }
      break;
    case 'record.event': {
      check(optRef('source'));
      if (!isStr(c.kind) || !/^[\w.-]{1,40}$/.test(c.kind)) errors.push('kind: letters, digits, _ . - (max. 40)'); else out.kind = c.kind;
      const text = JSON.stringify(c.data ?? null);
      if (text.length > 16 * 1024) errors.push('data: at most 16 KB as JSON'); else out.data = c.data ?? null;
      break;
    }
    case 'st2110.gen.list': break;
    case 'st2110.gen.stop': case 'st2110.gen.start': {
      if (c.id !== undefined && c.id !== '') {
        if (!isStr(c.id) || !/^gen\d{1,4}$/.test(c.id)) errors.push('id: gen1, gen2 …'); else out.id = c.id;
        break;
      }
      if (cmd === 'st2110.gen.stop') break;
      // a new generator: the bridge checks formats and ranges (server/st2110/service.mjs flowOf)
      if (!GEN2110_KINDS.includes(/** @type {string} */ (c.kind))) errors.push(`kind: ${GEN2110_KINDS.join(', ')}`); else out.kind = c.kind;
      const ip = (v) => isStr(v) && /^(\d{1,3}\.){3}\d{1,3}$/.test(v);
      const port = (v) => Number.isInteger(Number(v)) && Number(v) >= 1024 && Number(v) <= 65535;
      if (!ip(c.host) || !port(c.port)) errors.push('host: IPv4 address, port: 1024–65535'); else { out.host = c.host; out.port = Number(c.port); }
      if (c.host2 !== undefined && c.host2 !== '') { if (!ip(c.host2) || (c.port2 !== undefined && c.port2 !== '' && !port(c.port2))) errors.push('host2/port2: IPv4 address and port'); else { out.host2 = c.host2; if (c.port2 !== undefined && c.port2 !== '') out.port2 = Number(c.port2); } }
      if (c.format !== undefined && c.format !== '') { if (!isStr(c.format) || !/^[\w.]{1,16}$/.test(c.format)) errors.push('format: e.g. 1080p25'); else out.format = c.format; }
      if (c.sampling !== undefined && c.sampling !== '') { if (!GEN2110_SAMPLINGS.includes(/** @type {string} */ (c.sampling))) errors.push(`sampling: ${GEN2110_SAMPLINGS.join(', ')}`); else out.sampling = c.sampling; }
      if (c.depth !== undefined && c.depth !== '') { if (![8, 10, 12].includes(Number(c.depth))) errors.push('depth: 8, 10 or 12'); else out.depth = Number(c.depth); }
      if (c.packing !== undefined && c.packing !== '') { if (c.packing !== 'row' && c.packing !== 'block') errors.push('packing: row or block'); else out.packing = c.packing; }
      if (c.signal !== undefined && c.signal !== '') { if (!GEN2110_SIGNALS.includes(/** @type {string} */ (c.signal))) errors.push(`signal: ${GEN2110_SIGNALS.join(', ')}`); else out.signal = c.signal; }
      if (c.channels !== undefined && c.channels !== '') { const n = Number(c.channels); if (!Number.isInteger(n) || n < 1 || n > 64) errors.push('channels: 1 … 64'); else out.channels = n; }
      if (c.freq !== undefined && c.freq !== '') { const f = Number(c.freq); if (!Number.isFinite(f) || f < 10 || f > 20000) errors.push('freq: 10 … 20000 Hz'); else out.freq = f; }
      if (c.levelDb !== undefined && c.levelDb !== '') { const l = Number(c.levelDb); if (!Number.isFinite(l) || l < -60 || l > 0) errors.push('levelDb: −60 … 0'); else out.levelDb = l; }
      if (c.fps !== undefined && c.fps !== '') { if (!['24', '25', '29.97', '30', '50', '59.94', '60'].includes(String(c.fps))) errors.push('fps: 24, 25, 29.97, 30, 50, 59.94, 60'); else out.fps = String(c.fps); }
      break;
    }
    case 'setting': {
      if (!SETTING_KEYS.includes(/** @type {string} */ (c.key))) errors.push(`key: ${SETTING_KEYS.join(', ')}`); else out.key = c.key;
      const v = c.value;
      const okValue = (isStr(v) && v.length <= 120) || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))
        || (Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === 'number' && Number.isFinite(x)));
      if (!okValue) errors.push('value: string, number, true/false or [lo, hi]'); else out.value = v;
      break;
    }
  }
  return errors.length ? fail(`${cmd}: ${errors.join('; ')}`) : { ok: true, command: out };
}

function fail(error) { return { ok: false, error }; }

/** Loopback addresses (IPv4, IPv6, IPv4-mapped). */
export function isLoopback(address) {
  if (!address) return false;
  return address === '::1' || /^127\./.test(address) || /^::ffff:127\./.test(address);
}

/**
 * May this request use the control API? Without a token only loopback clients; with a
 * token every client that presents it (Authorization: Bearer … or ?token=…).
 * A browser page from another origin is refused (Origin header set and foreign).
 * @param {{ remote?: string, token?: string, presented?: string | null, origin?: string, host?: string }} r
 * @returns {null | { status: number, error: string }}
 */
export const isLoopbackHost = (host) => /^(127(\.\d{1,3}){3}|localhost|\[::1\])(:\d+)?$/i.test(host ?? '');

export function controlAccess({ remote, token, presented, origin, host }) {
  if (origin && host) {
    let o = '';
    try { o = new URL(origin).host; } catch { /* malformed */ }
    if (o !== host) return { status: 403, error: 'Foreign web origin' };
  }
  if (token) return presented === token ? null : { status: 401, error: 'Token missing or wrong' };
  // Host has to be a name of this computer: a foreign page whose own name was pointed at 127.0.0.1
  // (DNS rebinding) has a matching Origin and Host as well
  return isLoopback(remote) && (!host || isLoopbackHost(host)) ? null : { status: 403, error: 'Control only from 127.0.0.1 (or with a token, see docs/control-api.md)' };
}
