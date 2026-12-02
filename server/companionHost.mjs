// Host for Bitfocus Companion modules (#274): runs a module the user installed himself as a child
// process and speaks the IPC protocol of @companion-module/base 1.x with it – the same one the
// Companion app speaks (host side: companion/lib/Instance/Wrapper.ts, module side:
// @companion-module/base dist/host-api/ipc-wrapper.js and entrypoint.js, both MIT).
//
// What it does: start, register, init with a config, read config fields, action / feedback /
// variable definitions and variable values, run an action, subscribe a feedback, stop.
// What it does not: presets, HTTP handler, OSC, shared UDP sockets, upgrade scripts of saved
// actions (we keep none), expressions in options. LZ Scopes ships no module – the user points
// at a folder (or an npm package he installed).
//
// Protocol in one paragraph: every message is { direction: 'call', name, payload, callbackId? }
// or { direction: 'response', callbackId, success, payload }; payload is EJSON text. The child
// gets MODULE_MANIFEST, CONNECTION_ID and VERIFICATION_TOKEN in its environment, calls
// `register` once (we check id and token and answer), then the host calls `init`.

import { fork } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { readFile, stat } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';

// ------------------------------------------------------------------ EJSON (the subset base uses)

/** EJSON.stringify for what crosses this IPC: Date → {$date}, Buffer/Uint8Array → {$binary}, NaN/±Infinity → {$InfNaN}. */
export function ejsonStringify(v) {
  const escaped = new WeakSet();
  return JSON.stringify(v, function (key, val) {
    const raw = this[key];
    if (raw instanceof Date) return { $date: raw.getTime() };
    if (raw instanceof Uint8Array) return { $binary: Buffer.from(raw).toString('base64') };
    if (typeof raw === 'number' && !Number.isFinite(raw)) return { $InfNaN: Number.isNaN(raw) ? 0 : raw > 0 ? 1 : -1 };
    if (raw && typeof raw === 'object' && !Array.isArray(raw) && !escaped.has(raw)) {
      const keys = Object.keys(raw);
      // a plain object that happens to look like an EJSON type is escaped, as EJSON does
      if (keys.length === 1 && keys[0].startsWith('$') && ['$date', '$binary', '$InfNaN', '$escape', '$type'].includes(keys[0])) { escaped.add(raw); return { $escape: raw }; }
    }
    return val;
  });
}

export function ejsonParse(text) {
  if (text === undefined || text === null || text === '') return undefined;
  return JSON.parse(text, (_k, v) => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return v;
    const keys = Object.keys(v);
    if (keys.length !== 1) return v;
    if (keys[0] === '$date' && typeof v.$date === 'number') return new Date(v.$date);
    if (keys[0] === '$binary' && typeof v.$binary === 'string') return Buffer.from(v.$binary, 'base64');
    if (keys[0] === '$InfNaN') return v.$InfNaN === 0 ? NaN : v.$InfNaN * Infinity;
    if (keys[0] === '$escape') return v.$escape;
    return v;
  });
}

// ------------------------------------------------------------------ module on disk

/** Supported host API: @companion-module/base 1.x (base 2.x moved the IPC into @companion-module/host). */
export const SUPPORTED_API = 'nodejs-ipc';
export const SUPPORTED_MAJOR = 1;

/**
 * Find and check a module: `dir` is the module folder (with companion/manifest.json), its
 * companion/ folder, or the manifest itself. Throws with a readable reason.
 */
export async function readModule(dir) {
  const p = resolve(String(dir ?? ''));
  const candidates = p.endsWith('.json') ? [p] : [join(p, 'companion', 'manifest.json'), join(p, 'manifest.json')];
  let manifestPath = null;
  for (const c of candidates) { try { if ((await stat(c)).isFile()) { manifestPath = c; break; } } catch { /* next */ } }
  if (!manifestPath) throw new Error(`no companion/manifest.json in ${p}`);
  let manifest;
  try { manifest = JSON.parse(await readFile(manifestPath, 'utf8')); } catch (e) { throw new Error(`manifest.json unreadable: ${e.message}`); }
  const rt = manifest?.runtime ?? {};
  if (rt.api !== SUPPORTED_API) throw new Error(`module API "${rt.api ?? '?'}" not supported (needs ${SUPPORTED_API})`);
  const ver = String(rt.apiVersion ?? '');
  const major = Number(ver.split('.')[0]);
  if (ver !== '0.0.0' && major !== SUPPORTED_MAJOR) throw new Error(`module built for @companion-module/base ${ver} – supported is ${SUPPORTED_MAJOR}.x`);
  if (typeof rt.entrypoint !== 'string' || !rt.entrypoint) throw new Error('manifest has no runtime.entrypoint');
  // Companion resolves the entrypoint against the folder of the manifest (usually "../dist/main.js")
  const entry = isAbsolute(rt.entrypoint) ? rt.entrypoint : resolve(dirname(manifestPath), rt.entrypoint);
  try { await stat(entry); } catch { throw new Error(`entrypoint ${rt.entrypoint} missing – is the module built (yarn build) or the package complete?`); }
  return {
    manifestPath, entry,
    id: String(manifest.id ?? manifest.name ?? 'module'),
    name: String(manifest.shortname ?? manifest.name ?? manifest.id ?? 'module'),
    version: String(manifest.version ?? ''),
    apiVersion: ver,
    manufacturer: String(manifest.manufacturer ?? ''),
    products: Array.isArray(manifest.products) ? manifest.products.map(String) : [],
  };
}

// ------------------------------------------------------------------ one connection

const LOG_MAX = 200;

/**
 * One running module instance ("connection" in Companion's words).
 * Events: 'change' (definitions, values, status), 'exit' ({ code, signal }).
 */
export class CompanionConnection extends EventEmitter {
  /** @param {{ module: Awaited<ReturnType<typeof readModule>>, id?: string, label?: string, config?: object, secrets?: object, nodePath?: string, timeout?: number }} o */
  constructor(o) {
    super();
    this.module = o.module;
    this.id = o.id ?? `c${randomBytes(4).toString('hex')}`;
    this.label = o.label ?? this.module.name;
    this.config = o.config ?? null;
    this.secrets = o.secrets ?? null;
    this.nodePath = o.nodePath;
    this.timeout = o.timeout ?? 5000;
    this.token = randomBytes(16).toString('hex');
    /** 'starting' | 'running' | 'stopped' | 'failed' */
    this.state = 'stopped';
    /** status the module reports (InstanceStatus: ok, connecting, bad_config, connection_failure …) */
    this.status = { status: 'unknown', message: null };
    this.error = '';
    this.configFields = [];
    this.actions = new Map();
    this.feedbacks = new Map();
    this.variables = new Map();
    this.values = new Map();
    /** feedback instance id → last value */
    this.feedbackValues = new Map();
    this.feedbackInstances = new Map();
    this.log = [];
    this.child = null;
    this.pending = new Map();
    this.nextId = 1;
    this.registered = null;
  }

  // ---------------------------------------------------------------- IPC plumbing

  send(msg) { if (this.child?.connected) this.child.send(msg); }

  call(name, payload, timeout = this.timeout) {
    if (!this.child?.connected) return Promise.reject(new Error('module not running'));
    const id = this.nextId++;
    return new Promise((ok, fail) => {
      const t = setTimeout(() => { this.pending.delete(id); fail(new Error(`${name}: module does not answer`)); }, timeout);
      this.pending.set(id, { ok, fail, t });
      this.send({ direction: 'call', name, payload: ejsonStringify(payload), callbackId: id });
    });
  }

  notify(name, payload) { this.send({ direction: 'call', name, payload: ejsonStringify(payload), callbackId: undefined }); }

  receive(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.direction === 'response') {
      const p = this.pending.get(msg.callbackId);
      if (!p) return;
      this.pending.delete(msg.callbackId);
      clearTimeout(p.t);
      let data;
      try { data = ejsonParse(msg.payload); } catch { data = undefined; }
      if (msg.success) p.ok(data);
      else p.fail(new Error(typeof data === 'object' && data && 'message' in data ? String(data.message) : String(data ?? 'failed')));
      return;
    }
    if (msg.direction !== 'call') return;
    let data;
    try { data = ejsonParse(msg.payload); } catch { data = undefined; }
    const reply = (success, payload) => {
      if (msg.callbackId) this.send({ direction: 'response', callbackId: msg.callbackId, success, payload: ejsonStringify(payload) });
    };
    Promise.resolve().then(() => this.handle(msg.name, data)).then((r) => reply(true, r), (e) => reply(false, { message: e?.message ?? String(e) }));
  }

  /** Calls from the module to the host. */
  handle(name, m) {
    switch (name) {
      case 'register': {
        if (m?.connectionId !== this.id || m?.verificationToken !== this.token) throw new Error('registration refused');
        const major = Number(String(m.apiVersion ?? '').split('.')[0]);
        if (major !== SUPPORTED_MAJOR) throw new Error(`api ${m.apiVersion} not supported`);
        this.moduleApi = String(m.apiVersion);
        // answer first, then init: the entrypoint listens for exactly one message (its own reply)
        setImmediate(() => this.registered?.ok());
        return undefined;
      }
      case 'log-message':
        this.addLog(String(m?.level ?? 'info'), String(m?.message ?? ''));
        return undefined;
      case 'set-status':
        this.status = { status: String(m?.status ?? 'unknown'), message: m?.message ?? null };
        this.changed();
        return undefined;
      case 'setActionDefinitions':
        this.actions = new Map((m?.actions ?? []).map((a) => [a.id, a]));
        this.changed();
        return undefined;
      case 'setFeedbackDefinitions':
        this.feedbacks = new Map((m?.feedbacks ?? []).map((f) => [f.id, f]));
        this.changed();
        return undefined;
      case 'setVariableDefinitions':
        this.variables = new Map((m?.variables ?? []).map((v) => [v.id, v]));
        for (const id of [...this.values.keys()]) if (!this.variables.has(id)) this.values.delete(id);
        for (const v of m?.newValues ?? []) this.values.set(v.id, v.value);
        this.changed();
        return undefined;
      case 'setVariableValues':
        for (const v of m?.newValues ?? []) this.values.set(v.id, v.value);
        this.changed();
        return undefined;
      case 'updateFeedbackValues':
        for (const v of m?.values ?? []) this.feedbackValues.set(v.id, v.value);
        this.changed();
        return undefined;
      case 'saveConfig':
        if (m?.config !== undefined) this.config = m.config;
        if (m?.secrets !== undefined) this.secrets = m.secrets;
        this.emit('saveConfig', { config: this.config, secrets: this.secrets });
        this.changed();
        return undefined;
      case 'parseVariablesInString':
        // no Companion variables here: text comes back unchanged
        return { text: String(m?.text ?? ''), variableIds: [] };
      case 'setPresetDefinitions':
      case 'recordAction':
      case 'setCustomVariable':
      case 'upgradedItems':
        return undefined;
      case 'send-osc':
      case 'sharedUdpSocketJoin':
      case 'sharedUdpSocketLeave':
      case 'sharedUdpSocketSend':
        throw new Error(`${name} is not supported by the LZ Scopes module host`);
      default:
        throw new Error(`Unknown command "${name}"`);
    }
  }

  addLog(level, message) {
    this.log.push({ t: Date.now(), level, message });
    if (this.log.length > LOG_MAX) this.log.splice(0, this.log.length - LOG_MAX);
  }

  changed() { this.emit('change'); }

  // ---------------------------------------------------------------- lifecycle

  /** Start the child, wait for registration, init with the config, read config fields. */
  async start() {
    if (this.child) return;
    this.state = 'starting';
    this.error = '';
    const registered = new Promise((ok, fail) => { this.registered = { ok, fail }; });
    const env = {
      ...process.env,
      // inside Electron the server runs in the main process: its binary must act as plain node
      ELECTRON_RUN_AS_NODE: '1',
      MODULE_MANIFEST: this.module.manifestPath,
      CONNECTION_ID: this.id,
      VERIFICATION_TOKEN: this.token,
    };
    const child = fork(this.module.entry, [], {
      cwd: dirname(this.module.entry),
      env,
      execPath: this.nodePath || process.env.LZS_COMPANION_NODE || process.execPath,
      execArgv: [],
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      serialization: 'json',
    });
    this.child = child;
    const line = (level) => (buf) => { for (const l of String(buf).split(/\r?\n/)) if (l.trim()) this.addLog(level, l); };
    child.stdout?.on('data', line('console'));
    child.stderr?.on('data', line('error'));
    child.on('message', (m) => this.receive(m));
    child.on('exit', (code, signal) => {
      if (this.child !== child) return;
      this.child = null;
      for (const p of this.pending.values()) { clearTimeout(p.t); p.fail(new Error('module exited')); }
      this.pending.clear();
      this.registered?.fail(new Error(`module exited (code ${code ?? '–'}${signal ? `, ${signal}` : ''})`));
      if (this.state !== 'stopped') { this.state = 'failed'; this.error ||= `module exited (code ${code ?? '–'})`; }
      this.emit('exit', { code, signal });
      this.changed();
    });
    child.on('error', (e) => { this.error = e.message; });
    try {
      const timer = new Promise((_ok, fail) => setTimeout(() => fail(new Error('module did not register within 10 s')), 10_000));
      await Promise.race([registered, timer]);
      const isFirstInit = this.config === null;
      const r = await this.call('init', {
        label: this.label, isFirstInit, config: this.config ?? {}, secrets: this.secrets ?? {},
        lastUpgradeIndex: -1, feedbacks: {}, actions: {},
      }, 15_000);
      if (r?.updatedConfig !== undefined) this.config = r.updatedConfig;
      if (r?.updatedSecrets !== undefined) this.secrets = r.updatedSecrets;
      await this.refreshConfigFields();
      this.state = 'running';
      this.changed();
    } catch (e) {
      this.error = e.message;
      this.state = 'failed';
      await this.stop(true);
      this.state = 'failed';
      this.changed();
      throw e;
    }
  }

  async refreshConfigFields() {
    const r = await this.call('getConfigFields', {});
    this.configFields = Array.isArray(r?.fields) ? r.fields : [];
  }

  /** New config (and label) – the module reconnects with it. */
  async setConfig(config, label = this.label) {
    this.config = { ...(this.config ?? {}), ...(config ?? {}) };
    this.label = label;
    await this.call('updateConfigAndLabel', { label, config: this.config, secrets: this.secrets ?? {} });
    await this.refreshConfigFields().catch(() => {});
    this.changed();
  }

  /** Run one action with options as they would stand on a Companion button. */
  async runAction(actionId, options = {}) {
    if (!this.actions.has(actionId)) throw new Error(`action "${actionId}" not offered by the module`);
    const r = await this.call('executeAction', {
      action: { id: `lzs-${this.nextId}`, controlId: 'lz-scopes', actionId, options, upgradeIndex: null, disabled: false },
      surfaceId: undefined,
    });
    // modules before base 1.12 answer nothing; later ones { success, errorMessage }
    if (r && r.success === false) throw new Error(r.errorMessage || `action "${actionId}" failed`);
    return true;
  }

  /** Keep a feedback running; its value arrives through updateFeedbackValues. Returns the instance id. */
  subscribeFeedback(feedbackId, options = {}) {
    if (!this.feedbacks.has(feedbackId)) throw new Error(`feedback "${feedbackId}" not offered by the module`);
    const id = `lzs-fb-${feedbackId}-${this.feedbackInstances.size + 1}`;
    const inst = { id, controlId: 'lz-scopes', feedbackId, options, isInverted: false, upgradeIndex: null, disabled: false };
    this.feedbackInstances.set(id, inst);
    this.notify('updateFeedbacks', { feedbacks: { [id]: inst } });
    return id;
  }

  unsubscribeFeedback(id) {
    if (!this.feedbackInstances.delete(id)) return;
    this.feedbackValues.delete(id);
    this.notify('updateFeedbacks', { feedbacks: { [id]: null } });
  }

  /** destroy, then end the process (after 2 s at the latest). */
  async stop(quiet = false) {
    const child = this.child;
    if (!quiet) this.state = 'stopped';
    if (!child) return;
    try { await this.call('destroy', {}, 2000); } catch { /* ends anyway */ }
    if (this.child === child) {
      const gone = new Promise((ok) => child.once('exit', ok));
      child.kill();
      await Promise.race([gone, new Promise((ok) => setTimeout(ok, 2000))]);
      if (this.child === child) { child.kill('SIGKILL'); this.child = null; }
    }
  }

  /** Everything the client shows; secrets never leave the server. */
  snapshot() {
    return {
      id: this.id, label: this.label, state: this.state, error: this.error, status: this.status,
      module: { id: this.module.id, name: this.module.name, version: this.module.version, apiVersion: this.moduleApi ?? this.module.apiVersion, manufacturer: this.module.manufacturer, products: this.module.products, path: dirname(dirname(this.module.manifestPath)) },
      config: this.config ?? {},
      configFields: this.configFields.filter((f) => !String(f?.type ?? '').startsWith('secret')),
      actions: [...this.actions.values()].map((a) => ({ id: a.id, name: a.name, description: a.description, options: a.options ?? [] })),
      feedbacks: [...this.feedbacks.values()].map((f) => ({ id: f.id, name: f.name, type: f.type, options: f.options ?? [] })),
      variables: [...this.variables.values()].map((v) => ({ id: v.id, name: v.name, value: this.values.get(v.id) })),
      feedbackValues: Object.fromEntries(this.feedbackValues),
      log: this.log.slice(-30),
    };
  }
}
