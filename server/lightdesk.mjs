// Light desk link of the lamp colour match (src/lightmatch, docs/research/lampen-abgleich.md).
// Sends colour values to a lighting desk over OSC/UDP and listens for triggers from it.
//
// The bridge builds every command itself from checked fixture numbers, attribute names and
// percentages. Callers cannot send free command-line text, so this path can never store, delete
// or patch anything on the desk. Protected fixtures (the reference light) are refused here, not
// only in the UI. The desk does not acknowledge: the log says "sent", and only the measurement
// shows whether the lamp followed.
//
// Syntax, from the makers' public manuals:
// - grandMA3 (help.malighting.com/grandMA3/2.4/HTML/): OSC address /cmd with one string = command
//   line (remote_inputs_osc.html); "The semicolon separates multiple commands"
//   (keyword_semicolon.html); ClearSelection (keyword_clear_selection.html); Fixture 1 Thru 4
//   (keyword_at.html); Attribute "ColorRGB_R" At Absolute … (keyword_absolute.html), PercentFine 50.35
//   (keyword_percentfine.html); Off Attribute … knocks an attribute of the selection out of the
//   programmer (keyword_attribute.html).
// - ETC Eos: /eos/chan/<n>/param/<name 1>/<name 2>=<value>,<value> and /eos/chan/<n>/intens=<value>,
//   0…100 (Eos Family Online Help, "OSC Eos Control" and "Eos OSC Conventions").
//
//   GET  /api/lightdesk              status and log
//   POST /api/lightdesk/connect      { desk, host, port, prefix?, listenPort?, protect? }
//   POST /api/lightdesk/disconnect   {}
//   POST /api/lightdesk/set          { fixtures, values: { <attribute>: percent } }
//   POST /api/lightdesk/release      { fixtures, attributes: [ … ] }   (grandMA3 only)

import dgram from 'node:dgram';
import { networkInterfaces } from 'node:os';

import { DESKS, fixturesText, messageText, overlaps, parseFixtures, releaseMessages, setMessages } from './lightcmd.mjs';

const LOG_MAX = 200;

// ---- OSC 1.0 (opensoundcontrol.stanford.edu/spec-1_0.html): only s, i and f, no bundles

const pad4 = (b) => Buffer.concat([b, Buffer.alloc(4 - (b.length % 4))]); // at least one NUL
export function encodeOsc({ address, args = [] }) {
  let tags = ',';
  const body = [];
  for (const a of args) {
    if (typeof a === 'number') { tags += 'f'; const b = Buffer.alloc(4); b.writeFloatBE(a); body.push(b); }
    else { tags += 's'; body.push(pad4(Buffer.from(String(a), 'utf8'))); }
  }
  return Buffer.concat([pad4(Buffer.from(address, 'ascii')), pad4(Buffer.from(tags, 'ascii')), ...body]);
}

/** @returns {{ address: string, args: (string | number)[] } | null} */
export function decodeOsc(buf) {
  let o = 0;
  const str = () => {
    const e = buf.indexOf(0, o);
    if (e < 0) return null;
    const s = buf.toString('utf8', o, e);
    o = e + 4 - (e % 4);
    return s;
  };
  const address = str();
  if (!address?.startsWith('/')) return null;
  if (o >= buf.length) return { address, args: [] };
  const tags = str();
  if (!tags?.startsWith(',')) return null;
  const args = [];
  for (const c of tags.slice(1)) {
    if (c === 's') { const s = str(); if (s === null) return null; args.push(s); continue; }
    if ((c !== 'i' && c !== 'f') || o + 4 > buf.length) return null;
    args.push(c === 'i' ? buf.readInt32BE(o) : buf.readFloatBE(o));
    o += 4;
  }
  return { address, args };
}

/**
 * Trigger from the desk → control command: /lz/reference, /lz/match [fixtures], /lz/stop. The desk
 * may put its own prefix in front. Anything else is null.
 */
export function triggerCommand(msg) {
  const m = /(?:^|\/)lz\/(reference|match|stop)$/.exec(msg?.address ?? '');
  if (!m) return null;
  if (m[1] !== 'match') return { cmd: `light.${m[1]}` };
  const f = msg.args.find((a) => (typeof a === 'string' && a.trim()) || typeof a === 'number');
  if (f === undefined) return { cmd: 'light.match' };
  const ranges = parseFixtures(String(f));
  return ranges ? { cmd: 'light.match', fixtures: fixturesText(ranges) } : null;
}

const isIp = (v) => typeof v === 'string' && /^(\d{1,3}\.){3}\d{1,3}$/.test(v) && v.split('.').every((n) => Number(n) <= 255);
/** This computer? grandMA3 onPC beside LZ Scopes sends from whichever own address its OSC line names. */
const isOwn = (ip) => ip.startsWith('127.') || Object.values(networkInterfaces()).some((l) => l?.some((i) => i.address === ip));
const isPort = (v) => Number.isInteger(v) && v >= 1 && v <= 65535;

export class LightDesk {
  /** @param {{ onCommand?: (c: Record<string, unknown>) => unknown }} o */
  constructor(o = {}) {
    this.onCommand = o.onCommand ?? (() => {});
    this.cfg = null;
    this.out = null;
    this.in = null;
    this.listenError = '';
    this.log = [];
    this.queue = Promise.resolve();
  }

  note(kind, text) {
    this.log.push({ t: Date.now(), kind, text });
    if (this.log.length > LOG_MAX) this.log.splice(0, this.log.length - LOG_MAX);
  }

  status() {
    return { connected: !!this.cfg, ...(this.cfg ?? {}), listening: !!this.in, listenError: this.listenError, log: this.log.slice(-60) };
  }

  async connect(c) {
    if (!DESKS.includes(c?.desk)) throw new Error(`desk: ${DESKS.join(', ')}`);
    if (!isIp(c.host)) throw new Error('host: IPv4 address of the desk');
    if (!isPort(c.port)) throw new Error('port: 1 … 65535');
    const prefix = c.prefix ? String(c.prefix) : '';
    if (prefix && !/^[\w-]{1,40}$/.test(prefix)) throw new Error('prefix: letters, digits, _ and - (no slash)');
    const listenPort = c.listenPort || 0;
    if (listenPort && !isPort(listenPort)) throw new Error('listenPort: 1 … 65535');
    const protect = c.protect ? parseFixtures(c.protect) : [];
    if (!protect) throw new Error('protect: numbers and ranges, e.g. 1 Thru 8');
    await this.disconnect();
    this.out = dgram.createSocket('udp4');
    this.out.on('error', (e) => this.note('error', e.message));
    this.cfg = { desk: c.desk, host: c.host, port: c.port, prefix, listenPort, protect: fixturesText(protect) };
    // a desk on this computer listens on its port itself: never take that one
    if (listenPort === c.port && isOwn(c.host)) this.note('error', this.listenError = `port ${listenPort} belongs to the desk on this computer`);
    else if (listenPort) await this.listen(listenPort);
    this.note('info', `connected ${c.desk} ${c.host}:${c.port}`);
    return this.status();
  }

  listen(port) {
    return new Promise((done) => {
      const s = dgram.createSocket('udp4');
      s.on('message', (buf, from) => {
        const c = triggerCommand(decodeOsc(buf)), desk = this.cfg?.host;
        if (!c || !desk) return;
        const text = `${c.cmd}${c.fixtures ? ` ${c.fixtures}` : ''}`;
        // only the configured desk may trigger; anyone else shows in the log, once in a row
        if (from.address !== desk && !(isOwn(desk) && isOwn(from.address))) {
          const no = `${text} from ${from.address} refused, the desk is ${desk}`;
          if (this.log.at(-1)?.text !== no) this.note('error', no);
          return;
        }
        this.note('in', text);
        Promise.resolve(this.onCommand(c)).catch((e) => this.note('error', String(e?.message ?? e)));
      });
      s.once('error', (e) => { this.listenError = e.message; this.note('error', e.message); try { s.close(); } catch { /* not open */ } if (this.in === s) this.in = null; done(); });
      s.bind(port, () => { this.in = s; done(); });
    });
  }

  async disconnect() {
    const close = (s) => (s ? new Promise((r) => { try { s.close(() => r()); } catch { r(); } }) : null);
    const [a, b] = [this.out, this.in];
    this.out = this.in = this.cfg = null;
    this.listenError = '';
    await Promise.all([close(a), close(b)]);
  }

  guard(fixtures) {
    if (!this.cfg) throw Object.assign(new Error('No desk connected'), { status: 409 });
    const r = parseFixtures(fixtures), p = this.cfg.protect ? parseFixtures(this.cfg.protect) : null;
    if (r && p && overlaps(r, p)) throw Object.assign(new Error(`Protected fixtures: ${this.cfg.protect}`), { status: 423, code: 'protected' });
  }

  set(fixtures, values) {
    this.guard(fixtures);
    return this.send(setMessages(this.cfg.desk, fixtures, values, this.cfg.prefix));
  }
  release(fixtures, attributes) {
    this.guard(fixtures);
    return this.send(releaseMessages(this.cfg.desk, fixtures, attributes, this.cfg.prefix));
  }

  /** One write at a time and in order. */
  send(messages) {
    const run = async () => {
      for (const m of messages) {
        if (!this.out || !this.cfg) throw new Error('No desk connected');
        const { port, host } = this.cfg;
        await new Promise((ok, no) => { this.out.send(encodeOsc(m), port, host, (e) => (e ? no(e) : ok())); });
        this.note('out', messageText(m));
      }
      return messages.map(messageText);
    };
    const p = this.queue.then(run);
    this.queue = p.catch((e) => { this.note('error', e.message); });
    return p;
  }
}

/** HTTP handler; `access(req)` is the control API's check (local or token), also for reading: the status names the desk's address. */
export function lightdeskHttp(desk, access) {
  return (req, res, path) => {
    const send = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    const problem = access(req);
    if (problem) return send(problem.status, { ok: false, error: problem.error });
    if (req.method === 'GET' && path === '/api/lightdesk') return send(200, { ok: true, ...desk.status() });
    if (req.method !== 'POST') return send(405, { ok: false, error: 'GET or POST' });
    // JSON only: a foreign page cannot send it without a preflight we never allow (as /api/control)
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return send(415, { ok: false, error: 'Content-Type: application/json' });
    let body = '';
    req.on('data', (d) => { body += d; if (body.length > 16 * 1024) req.destroy(); });
    req.on('end', async () => {
      let m;
      try { m = JSON.parse(body || '{}'); } catch { return send(400, { ok: false, error: 'Invalid JSON' }); }
      try {
        const op = path.slice('/api/lightdesk/'.length);
        if (op === 'connect') return send(200, { ok: true, ...(await desk.connect(m)) });
        if (op === 'disconnect') { await desk.disconnect(); return send(200, { ok: true, ...desk.status() }); }
        if (op === 'set') return send(200, { ok: true, sent: await desk.set(m.fixtures, m.values) });
        if (op === 'release') return send(200, { ok: true, sent: await desk.release(m.fixtures, m.attributes) });
        return send(404, { ok: false, error: 'unknown' });
      } catch (e) {
        send(e.status ?? 422, { ok: false, error: e.message, code: e.code });
      }
    });
  };
}
