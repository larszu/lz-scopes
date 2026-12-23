// NMOS node for the ST 2110 network inputs and the test signal generator (#240, #237):
// IS-04 Node API v1.3 (self, devices, sources, flows, senders, receivers), registration at a
// registry (heartbeat, re-registration), and IS-05 Connection API v1.1 for receivers (staged/active,
// SDP in transport_file activates the receive path) and generator senders (transportfile, enable).
//
// Sources: AMWA IS-04 v1.3.3 and IS-05 v1.1 (specs.amwa.tv, GitHub AMWA-TV/is-04, is-05; digest in
// lz-camera-bridge docs/wissen/nmos.md, read 25.11.2026): resource core id/version/label/description/
// tags; version = TAI "<s>:<ns>", rises with every change; registration order node → devices →
// sources → flows → senders → receivers; heartbeat 5 s, 404 on heartbeat = register again, 200 on the
// first node POST = stale entry, delete and register again; IS-05 staged PATCH with master_enable,
// sender_id, transport_params (one entry per leg, ST 2022-7), transport_file {data, type},
// activation {mode: activate_immediate | activate_scheduled_absolute | _relative | null}.
// Device control type for IS-05 v1.1: urn:x-nmos:control:sr-ctrl/v1.1.
//
// Receivers per network input: picture (video/raw, video/SMPTE2022-6), sound (audio/L24, L16, AM824)
// and ancillary data (video/smpte291); IS-05 bulk activation (POST /bulk/receivers, /bulk/senders:
// one staged PATCH per entry, answer per entry with its own code).
//
// Not built: IS-10 authorisation and BCP-003 TLS (plain HTTP like most NMOS test set-ups; both need
// an authorisation server, certificates and their test fixtures – docs/research/st2110-netz.md),
// the deprecated IS-04 /target. AMWA nmos-testing: scripts/nmos-testing.mjs.

import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { hostname, networkInterfaces } from 'node:os';
import { guardRequest } from '../guard.mjs';
import { taiMinusUtc } from '../leap.mjs';
import { checkSdp, legsOf } from './inputs.mjs';

export const NODE_VER = 'v1.3';
export const CONN_VER = 'v1.1';
const TRANSPORT_RTP = 'urn:x-nmos:transport:rtp';

/** Stable UUID (RFC 4122 layout, version 5 style bits) from a seed: same host + name → same id. */
export function stableId(seed) {
  const h = createHash('sha1').update(seed).digest();
  h[6] = (h[6] & 0x0f) | 0x50; h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
}

/** TAI now as "<s>:<ns>" (IS-04 version), strictly rising within this process. */
let lastVer = 0n;
export function taiVersion(nowMs = Date.now()) {
  let ns = BigInt(Math.floor(nowMs)) * 1_000_000n + BigInt(taiMinusUtc(nowMs)) * 1_000_000_000n;
  if (ns <= lastVer) ns = lastVer + 1n;
  lastVer = ns;
  return `${ns / 1_000_000_000n}:${ns % 1_000_000_000n}`;
}
const taiNowSec = (nowMs = Date.now()) => nowMs / 1000 + taiMinusUtc(nowMs);
const parseTaiTime = (s) => { const m = /^(\d{1,12}):(\d{1,9})$/.exec(String(s ?? '')); return m ? Number(m[1]) + Number(m[2]) / 1e9 : null; };
const taiText = (sec) => { const s = Math.floor(sec); return `${s}:${Math.round((sec - s) * 1e9)}`; };

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const isIpv4 = (a) => IPV4.test(a) && a.split('.').every((x) => Number(x) <= 255);

/** Local IPv4 interfaces (name, address, MAC "aa-bb-…"), non-internal. */
export function localInterfaces(ifs = networkInterfaces()) {
  const out = [];
  for (const [name, list] of Object.entries(ifs)) for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) out.push({ name, address: a.address, mac: (a.mac ?? '').replace(/:/g, '-').toLowerCase() || null });
  return out;
}

/**
 * Rewrites the destination, source filter and port of an SDP from IS-05 transport parameters
 * (leg i → i-th picture section). Values "auto" or missing leave the SDP as it is.
 */
export function applyTransportParams(sdpText, legs) {
  const lines = sdpText.split(/\r?\n/);
  let sec = -1;
  const out = [];
  for (const l of lines) {
    if (l.startsWith('m=')) sec++;
    const p = sec >= 0 ? legs[sec] : null;
    if (p && l.startsWith('m=') && Number.isInteger(p.destination_port)) { const f = l.split(' '); f[1] = String(p.destination_port); out.push(f.join(' ')); continue; }
    if (p && l.startsWith('c=IN IP4 ') && isIpv4(p.multicast_ip ?? '')) { const ttl = l.split('/')[1]; out.push(`c=IN IP4 ${p.multicast_ip}${ttl ? `/${ttl}` : ''}`); continue; }
    if (p && l.startsWith('a=source-filter:') && isIpv4(p.source_ip ?? '')) { const f = l.split(' '); f[f.length - 1] = p.source_ip; if (isIpv4(p.multicast_ip ?? '')) f[f.length - 2] = p.multicast_ip; out.push(f.join(' ')); continue; }
    out.push(l);
  }
  return out.join('\r\n');
}

/** Transport parameters of the legs as an SDP says them (IS-05 /active after an activation). */
function paramsFromSdp(sdpText, legCount, ifaceIp, kind = 'video') {
  const legs = [];
  try {
    for (const s of (sdpText ? legsOf(kind, sdpText).legs : []).slice(0, legCount)) {
      legs.push({ source_ip: s?.source ?? null, multicast_ip: s?.group && /^(22[4-9]|23\d)\./.test(s.group) ? s.group : null, interface_ip: ifaceIp ?? null, destination_port: s?.port ?? 5004, rtp_enabled: !!s });
    }
  } catch { /* not readable: defaults */ }
  while (legs.length < legCount) legs.push({ source_ip: null, multicast_ip: null, interface_ip: ifaceIp ?? null, destination_port: 5004, rtp_enabled: false });
  return legs;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const isMulticast = (a) => /^(22[4-9]|23\d)\./.test(a ?? '');
const NO_ACTIVATION = { mode: null, requested_time: null, activation_time: null };
const ACTIVATION_MODES = [null, 'activate_immediate', 'activate_scheduled_absolute', 'activate_scheduled_relative'];
/** A receiver's staged state before any PATCH (IS-05 schema: IPs null, interface and port auto). */
const rxBlank = (legs) => ({ sender_id: null, master_enable: false, activation: { ...NO_ACTIVATION }, transport_file: { data: null, type: null }, transport_params: Array.from({ length: legs }, () => ({ source_ip: null, multicast_ip: null, interface_ip: 'auto', destination_port: 'auto', rtp_enabled: true })) });
const RECEIVER_PARAMS = ['source_ip', 'multicast_ip', 'interface_ip', 'destination_port', 'rtp_enabled'];
/** IS-04 receiver format and media types per input kind (server/st2110/inputs.mjs). */
const RX_KIND = {
  video: { format: 'urn:x-nmos:format:video', media: ['video/raw', 'video/SMPTE2022-6'], description: 'ST 2110-20 or ST 2022-6 picture into the scopes' },
  audio: { format: 'urn:x-nmos:format:audio', media: ['audio/L24', 'audio/L16', 'audio/AM824'], description: 'ST 2110-30/-31 sound into the audio meters' },
  anc: { format: 'urn:x-nmos:format:data', media: ['video/smpte291'], description: 'ST 2110-40 ancillary data into the VANC display' },
};
const SENDER_PARAMS = ['source_ip', 'destination_ip', 'source_port', 'destination_port', 'rtp_enabled'];

/**
 * The node. `inputs`: NetInputs (server/st2110/inputs.mjs); `generators`: GeneratorPool
 * (server/st2110/service.mjs) or null. `fetch` and `now` exist for tests.
 */
export class NmosNode {
  constructor({ inputs, generators = null, host = '', port = 0, label = `LZ Scopes (${hostname().split('.')[0]})`, registry = '', fetchImpl = globalThis.fetch, seed = hostname(), heartbeatMs = 5000 } = {}) {
    Object.assign(this, { inputs, generators, host, port, label, registry, fetchImpl, seed, heartbeatMs });
    this.nodeId = stableId(`${seed}|lz-scopes|node`);
    this.deviceId = stableId(`${seed}|lz-scopes|device`);
    this.versions = new Map(); // id → version text
    this.rx = new Map(); // receiver id → { inputId, staged, active, timer }
    this.tx = new Map(); // sender id → { staged, active, timer, gen }
    this.candidates = new Map(); this.failed = new Map(); this.bonjour = null; this.nodeAd = null;
    this.reg = { state: registry ? 'idle' : 'off', url: registry, error: '', registered: new Map(), timer: null };
    if (registry) this.candidates.set(registry, 0);
    this.server = null;
    this.ver(this.nodeId); this.ver(this.deviceId);
    for (const inp of inputs.list()) this.receiverState(inp.id);
  }

  ver(id, bump = false) { if (bump || !this.versions.has(id)) this.versions.set(id, taiVersion()); return this.versions.get(id); }
  ifaceIps() { return localInterfaces().map((i) => i.address); }
  baseHost() { return this.host && this.host !== '0.0.0.0' ? this.host : this.ifaceIps()[0] ?? '127.0.0.1'; }

  receiverId(inputId) { return stableId(`${this.seed}|lz-scopes|receiver|${inputId}`); }
  /** The address that stands for 'auto' (first IPv4 interface, else loopback). */
  autoIp() { return this.ifaceIps()[0] ?? '127.0.0.1'; }
  receiverState(inputId) {
    const id = this.receiverId(inputId);
    let r = this.rx.get(id);
    if (!r) {
      const inp = this.inputs.get(inputId);
      const legs = inp?.legs ?? 1;
      r = { inputId, staged: rxBlank(legs), active: rxBlank(legs), timer: null };
      r.active.transport_params = this.resolveRx(r.staged.transport_params, null, inp?.kind).map((p) => ({ ...p, rtp_enabled: false }));
      // an SDP written before (bridge restart): active as it is on disk
      if (inp?.sdp) this.activeFromSdp(r, inp);
      this.rx.set(id, r);
      this.ver(id);
    }
    return r;
  }
  /** IS-05 /active of a receiver from an SDP that came from elsewhere (disk, HTTP API, UI). */
  activeFromSdp(r, inp) {
    const params = paramsFromSdp(inp.sdp ?? '', inp.legs, this.autoIp(), inp.kind).map((p) => ({ ...p, rtp_enabled: !!inp.sdp && p.rtp_enabled }));
    r.active = { ...r.active, master_enable: !!inp.sdp, sender_id: inp.senderId ?? null, transport_file: inp.sdp ? { data: inp.sdp, type: 'application/sdp' } : { data: null, type: null }, transport_params: params };
  }
  /**
   * Staged receiver parameters → what /active shows: 'auto' resolved (interface: the first IPv4
   * interface; port: the SDP's, else 5004), null stays null.
   */
  resolveRx(params, sdp, kind = 'video') {
    let legs = [];
    try { legs = sdp ? legsOf(kind, sdp).legs : []; } catch { /* unreadable: no defaults from it */ }
    return params.map((p, i) => ({
      source_ip: p.source_ip ?? null, multicast_ip: p.multicast_ip ?? null,
      interface_ip: !p.interface_ip || p.interface_ip === 'auto' ? this.autoIp() : p.interface_ip,
      destination_port: p.destination_port === 'auto' || p.destination_port === undefined ? legs[i]?.port ?? 5004 : p.destination_port,
      rtp_enabled: p.rtp_enabled !== false,
    }));
  }

  /** IS-05 state of a generator sender: { staged, active, timer }, created on first use. */
  senderEntry(xid, gen) {
    let e = this.tx.get(xid);
    if (!e) {
      const staged = { receiver_id: null, master_enable: gen.running, activation: { ...NO_ACTIVATION }, transport_params: gen.legs.map((l) => ({ source_ip: 'auto', destination_ip: l.host, source_port: 'auto', destination_port: l.port, rtp_enabled: true })) };
      e = { staged, active: { ...structuredClone(staged), transport_params: this.resolveTx(staged.transport_params, gen) }, timer: null, gen };
      this.tx.set(xid, e);
    }
    e.gen = gen;
    // the generator can also be switched by the HTTP API, the UI or the control API
    e.active.master_enable = gen.running;
    return e;
  }
  /** Staged sender parameters → /active: 'auto' becomes the interface address, source port 5004, the generator's destination. */
  resolveTx(params, gen) {
    return params.map((p, i) => ({
      source_ip: p.source_ip === 'auto' || !p.source_ip ? this.autoIp() : p.source_ip,
      destination_ip: p.destination_ip === 'auto' || !p.destination_ip ? gen.legs[i]?.host ?? '127.0.0.1' : p.destination_ip,
      source_port: p.source_port === 'auto' || p.source_port === undefined ? 5004 : p.source_port,
      destination_port: p.destination_port === 'auto' || p.destination_port === undefined ? gen.legs[i]?.port ?? 5004 : p.destination_port,
      rtp_enabled: p.rtp_enabled !== false,
    }));
  }

  // ---- IS-04 resources

  self() {
    const ifs = localInterfaces();
    return {
      id: this.nodeId, version: this.ver(this.nodeId), label: this.label, description: 'LZ Scopes: ST 2110 / ST 2022-6 receiver and test signal generator', tags: {},
      href: `http://${this.baseHost()}:${this.port}/`, hostname: hostname(),
      api: { versions: [NODE_VER], endpoints: [{ host: this.baseHost(), port: this.port, protocol: 'http', authorization: false }] },
      caps: {}, services: [],
      // no PTP servo here: the clock is the system clock (linuxptp may discipline it, we cannot tell)
      clocks: [{ name: 'clk0', ref_type: 'internal' }],
      interfaces: ifs.map((i) => ({ name: i.name, chassis_id: null, port_id: i.mac && /^([0-9a-f]{2}-){5}[0-9a-f]{2}$/.test(i.mac) ? i.mac : null })),
    };
  }
  device() {
    const base = `http://${this.baseHost()}:${this.port}/x-nmos/connection/${CONN_VER}/`;
    return {
      id: this.deviceId, version: this.ver(this.deviceId), label: 'LZ Scopes', description: 'Network inputs of the scopes and test signals', tags: {},
      type: 'urn:x-nmos:device:generic', node_id: this.nodeId, senders: this.senders().map((s) => s.id), receivers: this.receivers().map((r) => r.id),
      controls: [{ type: `urn:x-nmos:control:sr-ctrl/${CONN_VER}`, href: base, authorization: false }],
    };
  }
  receivers() {
    const ifNames = localInterfaces().map((i) => i.name);
    return this.inputs.list().map((inp) => {
      const id = this.receiverId(inp.id);
      const r = this.receiverState(inp.id);
      const k = RX_KIND[inp.kind ?? 'video'];
      return {
        id, version: this.ver(id), label: inp.label, description: k.description, tags: {},
        device_id: this.deviceId, transport: TRANSPORT_RTP, interface_bindings: ifNames.slice(0, Math.max(1, inp.legs)),
        subscription: { sender_id: r.active.master_enable ? r.active.sender_id : null, active: !!r.active.master_enable },
        format: k.format, caps: { media_types: k.media },
      };
    });
  }
  /** Generator flows as source/flow/sender triples. */
  genResources() {
    const list = this.generators?.list() ?? [];
    return list.map((g) => {
      const sid = stableId(`${this.seed}|gen|${g.id}|source`), fid = stableId(`${this.seed}|gen|${g.id}|flow`), xid = stableId(`${this.seed}|gen|${g.id}|sender`);
      const core = (id, label) => ({ id, version: this.ver(id), label, description: 'LZ Scopes test signal', tags: {} });
      const f = g.flow;
      const rate = f.rate ? { numerator: f.rate.num, denominator: f.rate.den } : undefined;
      const format = f.kind === 'audio' ? 'urn:x-nmos:format:audio' : f.kind === 'anc' ? 'urn:x-nmos:format:data' : 'urn:x-nmos:format:video';
      const source = { ...core(sid, g.label), caps: {}, device_id: this.deviceId, parents: [], clock_name: 'clk0', format, ...(f.kind === 'audio' ? { channels: Array.from({ length: f.channels }, (_, i) => ({ label: `CH${i + 1}` })) } : { grain_rate: rate }) };
      let flow = { ...core(fid, g.label), source_id: sid, device_id: this.deviceId, parents: [], format };
      if (f.kind === 'video') {
        flow = {
          ...flow, grain_rate: rate, media_type: 'video/raw', frame_width: f.width, frame_height: f.height, interlace_mode: f.interlace ? 'interlaced_tff' : 'progressive', colorspace: f.colorimetry, transfer_characteristic: 'SDR',
          components: (f.sampling === 'RGB' ? ['R', 'G', 'B'] : ['Y', 'Cb', 'Cr']).map((name, i) => ({ name, width: i && f.sampling === 'YCbCr-4:2:2' ? f.width / 2 : f.width, height: f.height, bit_depth: f.depth })),
        };
      } else if (f.kind === 'audio') flow = { ...flow, media_type: 'audio/L24', sample_rate: { numerator: 48000 }, bit_depth: 24 };
      else if (f.kind === 'anc') flow = { ...flow, grain_rate: rate, media_type: 'video/smpte291' };
      else flow = { ...flow, grain_rate: rate, media_type: 'video/SMPTE2022-6' };
      const sender = {
        ...core(xid, g.label), flow_id: fid, transport: TRANSPORT_RTP, device_id: this.deviceId,
        manifest_href: `http://${this.baseHost()}:${this.port}/x-nmos/connection/${CONN_VER}/single/senders/${xid}/transportfile`,
        interface_bindings: localInterfaces().map((i) => i.name).slice(0, g.legs.length), subscription: { receiver_id: this.tx.get(xid)?.active.receiver_id ?? null, active: g.running },
      };
      return { gen: g, source, flow, sender };
    });
  }
  senders() { return this.genResources().map((x) => x.sender); }
  collection(kind) {
    if (kind === 'self') return this.self();
    if (kind === 'devices') return [this.device()];
    if (kind === 'receivers') return this.receivers();
    const g = this.genResources();
    if (kind === 'senders') return g.map((x) => x.sender);
    if (kind === 'flows') return g.map((x) => x.flow);
    if (kind === 'sources') return g.map((x) => x.source);
    return null;
  }

  // ---- IS-05

  constraints(legs) {
    const ips = this.ifaceIps();
    return Array.from({ length: legs }, () => ({
      source_ip: {}, multicast_ip: {}, interface_ip: { enum: ['auto', ...ips] }, destination_port: { minimum: 1024, maximum: 65535 }, rtp_enabled: {},
    }));
  }

  /**
   * The activation part of a staged PATCH, shared by receivers and senders. `entry` { staged, active,
   * timer }, `s` the new staged state, `run()` performs staged → active (returns an error pair or
   * null, may be async). Returns [status, body] or a promise of it.
   */
  activation(entry, s, a, run) {
    const mode = a.mode ?? null;
    if (!ACTIVATION_MODES.includes(mode)) return [400, err(400, 'activation.mode')];
    clearTimeout(entry.timer); entry.timer = null;
    if (mode === null) { s.activation = { ...NO_ACTIVATION }; entry.staged = s; return [200, entry.staged]; }
    if (mode === 'activate_immediate') {
      entry.staged = s;
      const at = taiText(taiNowSec());
      const finish = (res) => {
        if (res) return res;
        entry.active.activation = { mode, requested_time: null, activation_time: at };
        // the answer carries the activation; /staged itself goes back to no activation
        return [200, { ...structuredClone(entry.staged), activation: { mode, requested_time: null, activation_time: at } }];
      };
      const res = run();
      return res instanceof Promise ? res.then(finish) : finish(res);
    }
    const req = parseTaiTime(a.requested_time);
    if (req === null) return [400, err(400, 'activation.requested_time: "<s>:<ns>"')];
    const when = mode === 'activate_scheduled_absolute' ? req : taiNowSec() + req;
    s.activation = { mode, requested_time: a.requested_time, activation_time: taiText(when) };
    entry.staged = s;
    entry.timer = setTimeout(async () => {
      const act = structuredClone(entry.staged.activation);
      await run();
      entry.active.activation = act;
      entry.staged.activation = { ...NO_ACTIVATION };
    }, Math.max(0, (when - taiNowSec()) * 1000));
    return [202, entry.staged];
  }

  /** PATCH staged of a receiver. Returns [status, body]. */
  patchReceiver(id, body) {
    const r = this.rx.get(id);
    if (!r) return [404, err(404, 'receiver not found')];
    if (typeof body !== 'object' || body === null || Array.isArray(body)) return [400, err(400, 'JSON object expected')];
    const extra = Object.keys(body).find((k) => !['sender_id', 'master_enable', 'activation', 'transport_file', 'transport_params'].includes(k));
    if (extra) return [400, err(400, `unknown property ${extra}`)];
    const inp = this.inputs.get(r.inputId);
    const legs = inp?.legs ?? 1;
    const s = structuredClone(r.staged);
    if ('sender_id' in body) { if (body.sender_id !== null && !UUID.test(String(body.sender_id))) return [400, err(400, 'sender_id: UUID or null')]; s.sender_id = body.sender_id; }
    if ('master_enable' in body) { if (typeof body.master_enable !== 'boolean') return [400, err(400, 'master_enable: boolean')]; s.master_enable = body.master_enable; }
    if ('transport_file' in body) {
      const tf = body.transport_file ?? {};
      if (typeof tf !== 'object' || Array.isArray(tf)) return [400, err(400, 'transport_file: object')];
      if (tf.data !== null && tf.data !== undefined && (typeof tf.data !== 'string' || (tf.type && tf.type !== 'application/sdp'))) return [400, err(400, 'transport_file: SDP text with type application/sdp')];
      if (typeof tf.data === 'string') {
        try { checkSdp(inp?.kind ?? 'video', tf.data); } catch (e) { return [400, err(400, `SDP: ${e.message}`)]; }
        // the parameters the SDP states become the staged ones (transport_params in the same PATCH win)
        const fromSdp = paramsFromSdp(tf.data, legs, null, inp?.kind);
        s.transport_params = s.transport_params.map((p, i) => ({ ...p, source_ip: fromSdp[i].source_ip, multicast_ip: fromSdp[i].multicast_ip, destination_port: fromSdp[i].destination_port, rtp_enabled: fromSdp[i].rtp_enabled }));
      }
      s.transport_file = { data: tf.data ?? null, type: tf.data ? 'application/sdp' : null };
    }
    if ('transport_params' in body) {
      if (!Array.isArray(body.transport_params) || body.transport_params.length !== legs) return [400, err(400, `transport_params: ${legs} entr${legs === 1 ? 'y' : 'ies'}`)];
      for (let i = 0; i < legs; i++) {
        const p = body.transport_params[i];
        if (!p || typeof p !== 'object' || Array.isArray(p)) return [400, err(400, 'transport_params: objects')];
        for (const [k, v] of Object.entries(p)) {
          if (!RECEIVER_PARAMS.includes(k) && !k.startsWith('ext_')) return [400, err(400, `transport_params: unknown ${k}`)];
          if ((k === 'source_ip' || k === 'multicast_ip') && v !== null && !isIpv4(v)) return [400, err(400, `${k}: IPv4 address or null`)];
          if (k === 'multicast_ip' && v !== null && !isMulticast(v)) return [400, err(400, 'multicast_ip: a multicast address')];
          if (k === 'interface_ip' && v !== 'auto' && !this.ifaceIps().includes(v)) return [400, err(400, 'interface_ip: not an interface of this node')];
          if (k === 'destination_port' && v !== 'auto' && !(Number.isInteger(v) && v >= 1024 && v <= 65535)) return [400, err(400, 'destination_port: 1024–65535 or auto')];
          if (k === 'rtp_enabled' && typeof v !== 'boolean') return [400, err(400, 'rtp_enabled: boolean')];
        }
        s.transport_params[i] = { ...s.transport_params[i], ...p };
      }
    }
    const a = body.activation;
    if (a !== undefined && (a === null || typeof a !== 'object' || Array.isArray(a))) return [400, err(400, 'activation: object')];
    if (a) return this.activation(r, s, a, () => this.activate(id));
    r.staged = s;
    return [200, r.staged];
  }

  /** staged → active: the resolved parameters, and the SDP of the input (or none). Returns an error pair or null. */
  activate(id) {
    const r = this.rx.get(id);
    const s = r.staged;
    const inp = this.inputs.get(r.inputId);
    const base = s.transport_file.data ?? r.active.transport_file.data ?? inp?.sdp ?? null;
    const resolved = this.resolveRx(s.transport_params, base, inp?.kind);
    let sdp = null;
    if (s.master_enable && resolved.some((p) => p.rtp_enabled)) {
      // without an SDP the format is unknown: nothing to receive yet
      if (!base) return [400, err(400, 'no SDP: send transport_file with the activation')];
      sdp = applyTransportParams(base, resolved.map((p) => ({ multicast_ip: p.multicast_ip, source_ip: p.source_ip, destination_port: p.destination_port })));
    }
    try { this.inputs.activate(r.inputId, sdp, { senderId: s.sender_id }); } catch (e) { return [400, err(400, e.message)]; }
    const iface = s.transport_params[0]?.interface_ip;
    r.active = { ...structuredClone(s), activation: r.active.activation, transport_file: sdp ? { data: sdp, type: 'application/sdp' } : { data: null, type: null }, transport_params: resolved };
    if (iface && iface !== 'auto') this.inputs.setIface?.(r.inputId, iface);
    this.ver(id, true); this.ver(this.deviceId, false);
    this.pushResource('receiver', this.receivers().find((x) => x.id === id));
    return null;
  }

  /** PATCH staged of a generator sender. Returns a promise of [status, body]. */
  async patchSender(id, body) {
    const g = this.genResources().find((x) => x.sender.id === id);
    if (!g) return [404, err(404, 'sender not found')];
    if (!body || typeof body !== 'object' || Array.isArray(body)) return [400, err(400, 'JSON object expected')];
    const extra = Object.keys(body).find((k) => !['receiver_id', 'master_enable', 'activation', 'transport_params'].includes(k));
    if (extra) return [400, err(400, `unknown property ${extra}`)];
    const e = this.senderEntry(id, g.gen);
    const s = structuredClone(e.staged);
    if ('receiver_id' in body) { if (body.receiver_id !== null && !UUID.test(String(body.receiver_id))) return [400, err(400, 'receiver_id: UUID or null')]; s.receiver_id = body.receiver_id; }
    if ('master_enable' in body) { if (typeof body.master_enable !== 'boolean') return [400, err(400, 'master_enable: boolean')]; s.master_enable = body.master_enable; }
    if ('transport_params' in body) {
      const legs = s.transport_params.length;
      if (!Array.isArray(body.transport_params) || body.transport_params.length !== legs) return [400, err(400, `transport_params: ${legs} entr${legs === 1 ? 'y' : 'ies'}`)];
      for (let i = 0; i < legs; i++) {
        const p = body.transport_params[i];
        if (!p || typeof p !== 'object' || Array.isArray(p)) return [400, err(400, 'transport_params: objects')];
        for (const [k, v] of Object.entries(p)) {
          if (!SENDER_PARAMS.includes(k) && !k.startsWith('ext_')) return [400, err(400, `transport_params: unknown ${k}`)];
          if ((k === 'source_ip' || k === 'destination_ip') && v !== 'auto' && !isIpv4(v)) return [400, err(400, `${k}: IPv4 address or auto`)];
          if ((k === 'source_port' || k === 'destination_port') && v !== 'auto' && !(Number.isInteger(v) && v >= 1024 && v <= 65535)) return [400, err(400, `${k}: 1024–65535 or auto`)];
          if (k === 'rtp_enabled' && typeof v !== 'boolean') return [400, err(400, 'rtp_enabled: boolean')];
        }
        s.transport_params[i] = { ...s.transport_params[i], ...p };
      }
    }
    const a = body.activation;
    if (a !== undefined && (a === null || typeof a !== 'object' || Array.isArray(a))) return [400, err(400, 'activation: object')];
    if (a) return this.activation(e, s, a, () => this.activateSender(id));
    e.staged = s;
    return [200, e.staged];
  }

  /** staged → active of a sender: destinations and on/off go to the generator. Returns an error pair or null. */
  async activateSender(id) {
    const g = this.genResources().find((x) => x.sender.id === id);
    if (!g) return [404, err(404, 'sender not found')];
    const e = this.senderEntry(id, g.gen);
    const s = e.staged;
    const resolved = this.resolveTx(s.transport_params, g.gen);
    const legs = resolved.map((p) => ({ host: p.destination_ip, port: p.destination_port }));
    const same = legs.every((l, i) => l.host === g.gen.legs[i]?.host && l.port === g.gen.legs[i]?.port);
    try {
      await this.generators.update(g.gen.id, { running: s.master_enable && resolved.some((p) => p.rtp_enabled), legs: same ? undefined : legs });
    } catch (x) { return [400, err(400, x.message)]; }
    e.active = { ...structuredClone(s), activation: e.active.activation, transport_params: resolved };
    this.ver(id, true);
    this.pushResource('sender', this.genResources().find((x) => x.sender.id === id)?.sender);
    return null;
  }

  // ---- HTTP

  /** Handles /x-nmos/…; returns false for other paths. */
  handle(req, res) {
    const url = new URL(req.url ?? '/', 'http://x');
    const path = url.pathname.replace(/\/+$/, '') || '/';
    if (!path.startsWith('/x-nmos')) return false;
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, PUT, POST, PATCH, HEAD, OPTIONS, DELETE', 'access-control-allow-headers': 'Content-Type, Accept', 'access-control-max-age': '3600' };
    const send = (code, body, extra = {}) => { res.writeHead(code, { 'content-type': 'application/json', ...cors, ...extra }); res.end(req.method === 'HEAD' ? undefined : JSON.stringify(body)); };
    if (req.method === 'OPTIONS') { res.writeHead(200, cors); res.end(); return true; }
    const seg = path.split('/').filter(Boolean); // x-nmos, api, ver, …
    if (seg.length === 1) return send(200, ['node/', 'connection/']), true;
    if (seg[1] === 'node') {
      if (seg.length === 2) return send(200, [`${NODE_VER}/`]), true;
      if (seg[2] !== NODE_VER) return send(404, err(404, 'API version not served')), true;
      // the deprecated receiver /target (IS-04 v1.x): connection management is IS-05 here
      if (req.method === 'PUT' && seg[3] === 'receivers' && seg[5] === 'target' && seg.length === 6) return send(this.rx.has(seg[4]) ? 501 : 404, err(this.rx.has(seg[4]) ? 501 : 404, 'use IS-05')), true;
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, err(405, 'read only')), true;
      if (seg.length === 3) return send(200, ['self/', 'sources/', 'flows/', 'devices/', 'senders/', 'receivers/']), true;
      const c = this.collection(seg[3]);
      if (c === null) return send(404, err(404, 'not found')), true;
      if (seg.length === 4) return send(200, c), true;
      const item = Array.isArray(c) && seg.length === 5 ? c.find((x) => x.id === seg[4]) : null;
      return (item ? send(200, item) : send(404, err(404, 'not found'))), true;
    }
    if (seg[1] === 'connection') {
      if (seg.length === 2) return send(200, [`${CONN_VER}/`]), true;
      if (seg[2] !== CONN_VER) return send(404, err(404, 'API version not served')), true;
      if (seg.length === 3) return send(200, ['bulk/', 'single/']), true;
      if (seg[3] === 'bulk') return this.connBulk(req, seg.slice(4), send), true;
      if (seg[3] !== 'single') return send(404, err(404, 'not found')), true;
      if (seg.length === 4) return send(200, ['senders/', 'receivers/']), true;
      if (seg[4] === 'receivers') return this.connReceivers(req, seg.slice(5), send), true;
      if (seg[4] === 'senders') return this.connSenders(req, seg.slice(5), send, res, cors), true;
      return send(404, err(404, 'not found')), true;
    }
    send(404, err(404, 'not found'));
    return true;
  }

  connReceivers(req, rest, send) {
    if (!rest.length) return send(200, this.receivers().map((r) => `${r.id}/`));
    const r = this.rx.get(rest[0]);
    if (!r || !this.inputs.get(r.inputId)) return send(404, err(404, 'receiver not found'));
    const legs = this.inputs.get(r.inputId).legs;
    if (rest.length === 1) return send(200, ['constraints/', 'staged/', 'active/', 'transporttype/']);
    const what = rest[1];
    if (what === 'constraints') return send(200, this.constraints(legs));
    if (what === 'transporttype') return send(200, TRANSPORT_RTP);
    if (what === 'active') return send(200, r.active);
    if (what !== 'staged') return send(404, err(404, 'not found'));
    if (req.method === 'GET' || req.method === 'HEAD') return send(200, r.staged);
    if (req.method !== 'PATCH') return send(405, err(405, 'GET or PATCH'));
    return readJson(req, async (body) => { const [code, out] = body === undefined ? [400, err(400, 'invalid JSON')] : await this.patchReceiver(rest[0], body); send(code, out); });
  }

  connSenders(req, rest, send, res, cors) {
    const list = this.genResources();
    if (!rest.length) return send(200, list.map((x) => `${x.sender.id}/`));
    const g = list.find((x) => x.sender.id === rest[0]);
    if (!g) return send(404, err(404, 'sender not found'));
    if (rest.length === 1) return send(200, ['constraints/', 'staged/', 'active/', 'transportfile/', 'transporttype/']);
    const what = rest[1];
    const e = this.senderEntry(g.sender.id, g.gen);
    if (what === 'transporttype') return send(200, TRANSPORT_RTP);
    if (what === 'constraints') return send(200, e.staged.transport_params.map(() => ({ source_ip: { enum: ['auto', ...this.ifaceIps()] }, destination_ip: {}, source_port: { minimum: 1024, maximum: 65535 }, destination_port: { minimum: 1024, maximum: 65535 }, rtp_enabled: {} })));
    if (what === 'transportfile') { res.writeHead(200, { 'content-type': 'application/sdp', 'cache-control': 'no-cache', ...cors }); res.end(g.gen.sdp); return; }
    if (what === 'active') return send(200, e.active);
    if (what !== 'staged') return send(404, err(404, 'not found'));
    if (req.method === 'GET' || req.method === 'HEAD') return send(200, e.staged);
    if (req.method !== 'PATCH') return send(405, err(405, 'GET or PATCH'));
    return readJson(req, async (body) => { const [code, out] = body === undefined ? [400, err(400, 'invalid JSON')] : await this.patchSender(rest[0], body); send(code, out); });
  }

  /**
   * IS-05 bulk: POST /bulk/receivers or /bulk/senders with [{ id, params }] – each entry is a staged
   * PATCH of its own; the answer lists { id, code, error?, debug? } per entry (200 overall).
   */
  connBulk(req, rest, send) {
    if (!rest.length) return send(200, ['senders/', 'receivers/']);
    if (rest.length !== 1 || !['senders', 'receivers'].includes(rest[0])) return send(404, err(404, 'not found'));
    if (req.method !== 'POST') return send(405, err(405, 'POST only'));
    return readJson(req, async (body) => {
      if (!Array.isArray(body)) return send(400, err(400, 'JSON array of { id, params } expected'));
      const out = [];
      for (const it of body) {
        const id = typeof it?.id === 'string' ? it.id : null;
        if (!id || !it.params || typeof it.params !== 'object') { out.push({ id, code: 400, error: 'id and params expected', debug: null }); continue; }
        const [code, res] = rest[0] === 'receivers' ? await this.patchReceiver(id, it.params) : await this.patchSender(id, it.params);
        out.push(code < 300 ? { id, code } : { id, code, error: res.error ?? String(code), debug: res.debug ?? null });
      }
      send(200, out);
    });
  }

  /** An input changed outside IS-05 (HTTP API, UI): /active and the IS-04 subscription follow. */
  inputChanged(inp) {
    const id = this.receiverId(inp.id);
    const r = this.receiverState(inp.id);
    if ((r.active.transport_file.data ?? null) === (inp.sdp ?? null)) return;
    this.activeFromSdp(r, inp);
    this.ver(id, true);
    this.pushResource('receiver', this.receivers().find((x) => x.id === id));
  }

  /** Resource set changed (generator added/removed, input list): bump and re-register. */
  changed() { this.ver(this.nodeId, true); this.ver(this.deviceId, true); if (this.reg.state === 'registered') this.registerAll().catch(() => {}); }

  // ---- registration (IS-04 behaviour: registration)

  async post(type, data) {
    const r = await this.fetchImpl(`${this.reg.url.replace(/\/+$/, '')}/x-nmos/registration/${NODE_VER}/resource`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type, data }), signal: AbortSignal.timeout(this.heartbeatMs) });
    return r.status;
  }
  async registerAll() {
    const order = [['node', [this.self()]], ['device', [this.device()]], ['source', this.collection('sources')], ['flow', this.collection('flows')], ['sender', this.collection('senders')], ['receiver', this.collection('receivers')]];
    for (const [type, items] of order) {
      for (const it of items) {
        let st = await this.post(type, it);
        if (type === 'node' && st === 200 && !this.reg.registered.has(it.id)) {
          // a stale entry of an earlier run: delete it, then register afresh
          await this.fetchImpl(`${this.reg.url.replace(/\/+$/, '')}/x-nmos/registration/${NODE_VER}/resource/nodes/${it.id}`, { method: 'DELETE', signal: AbortSignal.timeout(this.heartbeatMs) }).catch(() => {});
          st = await this.post(type, it);
        }
        if (st !== 200 && st !== 201) throw new Error(`registry answered ${st} for ${type}`);
        this.reg.registered.set(it.id, type);
      }
    }
  }
  pushResource(type, data) {
    if (this.reg.state !== 'registered' || !data) return;
    this.post(type, data).catch(() => {});
  }
  /**
   * Registries to choose from (IS-04 discovery): url → priority, from --nmos-registry or DNS-SD.
   * The lowest priority value wins; one that failed is passed over for a minute (failover).
   */
  addRegistry(url, pri = 0) { this.candidates.set(url, pri); this.failed.delete(url); this.pickRegistry(); }
  dropRegistry(url) { this.candidates.delete(url); if (this.reg.url === url) this.pickRegistry(true); }
  bestRegistry() {
    const now = Date.now();
    const ok = [...this.candidates].filter(([u]) => !(now - (this.failed.get(u) ?? -Infinity) < 60000)).sort((a, b) => a[1] - b[1]);
    return ok[0]?.[0] ?? null;
  }
  /** Switch to the best registry when it is a different one (or `force`). */
  pickRegistry(force = false) {
    const best = this.bestRegistry();
    if (!best) { if (force) { this.reg.url = ''; this.reg.state = 'off'; this.advertise(true); } return; }
    if (best === this.reg.url && !force) return;
    this.startRegistration(best);
  }
  async heartbeat(depth = 0) {
    if (!this.reg.url) return;
    const url = this.reg.url, wasRegistered = this.reg.state === 'registered';
    try {
      if (this.reg.state !== 'registered') {
        this.reg.registered.clear();
        await this.registerAll();
        if (this.reg.url !== url) return;
        this.reg.state = 'registered'; this.reg.error = ''; this.reg.since = Date.now();
        // v1.3 nodes stop the _nmos-node._tcp announcement while registered (IS-04 discovery)
        this.advertise(false);
        // first heartbeat right after the registration, then on the interval from now
        clearInterval(this.reg.timer);
        this.reg.timer = setInterval(() => this.heartbeat(), this.heartbeatMs);
        this.reg.timer.unref?.();
        return this.heartbeat(depth);
      }
      const r = await this.fetchImpl(`${url.replace(/\/+$/, '')}/x-nmos/registration/${NODE_VER}/health/nodes/${this.nodeId}`, { method: 'POST', signal: AbortSignal.timeout(this.heartbeatMs) });
      if (r.status === 404) { this.reg.state = 'idle'; return this.heartbeat(depth); }
      if (r.status >= 400) throw new Error(`heartbeat ${r.status}`);
    } catch (e) {
      if (this.reg.url !== url) return;
      this.reg.state = 'error'; this.reg.error = String(e.message ?? e);
      this.advertise(true);
      // failover: the next registry by priority, right away
      if (this.candidates.size > 1 && depth < this.candidates.size) {
        this.failed.set(url, Date.now());
        const next = this.bestRegistry();
        // registered before: the registries of a cluster share their data, so the next one gets a
        // heartbeat first; only a 404 there means registering again (IS-04 behaviour)
        if (next && next !== url) { this.reg.url = next; this.reg.state = wasRegistered ? 'registered' : 'idle'; return this.heartbeat(depth + 1); }
      }
    }
  }
  startRegistration(url) {
    if (url !== undefined) this.reg.url = url;
    clearInterval(this.reg.timer);
    if (!this.reg.url) { this.reg.state = 'off'; return; }
    if (!this.candidates.has(this.reg.url)) this.candidates.set(this.reg.url, 0);
    this.reg.state = 'idle';
    this.heartbeat();
    this.reg.timer = setInterval(() => this.heartbeat(), this.heartbeatMs);
    this.reg.timer.unref?.();
  }
  async stop() {
    clearInterval(this.reg.timer);
    if (this.reg.state === 'registered') await this.fetchImpl(`${this.reg.url.replace(/\/+$/, '')}/x-nmos/registration/${NODE_VER}/resource/nodes/${this.nodeId}`, { method: 'DELETE', signal: AbortSignal.timeout(2000) }).catch(() => {});
    for (const r of this.rx.values()) clearTimeout(r.timer);
    for (const e of this.tx.values()) clearTimeout(e.timer);
    this.mdns?.stop?.();
    await new Promise((ok) => (this.server ? this.server.close(() => ok()) : ok()));
  }
  status() {
    return { nodeId: this.nodeId, port: this.port, host: this.baseHost(), registry: this.reg.url || null, registration: this.reg.state, ...(this.reg.error ? { error: this.reg.error } : {}), receivers: this.receivers().length, senders: this.senders().length };
  }

  /** Own HTTP server for the NMOS APIs (they must be reachable from the network, the bridge often is not). */
  listen(port, host = '0.0.0.0') {
    return new Promise((ok, fail) => {
      this.server = createServer(guardRequest((req, res) => { if (!this.handle(req, res)) { res.writeHead(404, { 'content-type': 'application/json' }); res.end(JSON.stringify(err(404, 'not found'))); } }));
      this.server.once('error', fail);
      this.server.listen(port, host, () => { this.port = this.server.address().port; this.host = host; ok(this); });
    });
  }

  /** Announce _nmos-node._tcp (peer-to-peer mode) or withdraw it (registered). No-op without mDNS. */
  advertise(on) {
    if (!this.bonjour || on === !!this.nodeAd) return;
    if (on) this.nodeAd = this.bonjour.publish({ name: this.label, type: 'nmos-node', protocol: 'tcp', port: this.port, txt: { api_proto: 'http', api_ver: NODE_VER, api_auth: 'false' } });
    else { try { this.nodeAd.stop?.(); } catch { /* already gone */ } this.nodeAd = null; }
  }

  /** DNS-SD: announce _nmos-node._tcp, browse _nmos-register._tcp when no registry is set. Never fatal. */
  async discover({ browse = true } = {}) {
    try {
      const { Bonjour } = await import('bonjour-service');
      const b = new Bonjour({}, () => {});
      this.bonjour = b;
      this.advertise(this.reg.state !== 'registered');
      if (browse && !this.reg.url) {
        const urlOf = (s) => `http://${(s.addresses ?? []).find((a) => isIpv4(a)) ?? s.host}:${s.port}`;
        const usable = (s) => {
          const txt = s.txt ?? {};
          if (txt.api_proto && txt.api_proto !== 'http') return false;
          if (txt.api_auth === 'true') return false;
          return !(txt.api_ver && !String(txt.api_ver).split(',').includes(NODE_VER));
        };
        const browser = b.find({ type: 'nmos-register' }, (s) => { if (usable(s)) this.addRegistry(urlOf(s), Number(s.txt?.pri ?? 100)); });
        browser.on?.('down', (s) => this.dropRegistry(urlOf(s)));
      }
      this.mdns = { stop: () => new Promise((ok) => b.unpublishAll(() => b.destroy(() => ok()))) };
    } catch { /* no mDNS here: a registry URL can still be given */ }
  }
}

function err(code, error, debug = null) { return { code, error, debug }; }

function readJson(req, done) {
  let body = '';
  req.on('data', (d) => { body += d; if (body.length > 256 * 1024) req.destroy(); });
  req.on('end', () => { let v; try { v = JSON.parse(body); } catch { v = undefined; } done(v); });
}
