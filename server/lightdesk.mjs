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
//   Echo "text" writes a line into the Command Line History (keyword_echo.html, 2.0 or newer).
// - ETC Eos: /eos/user/<u>/chan/<n>/param/<name 1>/<name 2>=<value>,<value> and
//   /eos/user/<u>/chan/<n>/intens=<value>, 0…100 (Eos Family Online Help, "OSC Eos Control" and
//   "Eos OSC Conventions").
//
//   GET  /api/lightdesk              status and log
//   POST /api/lightdesk/connect      { desk, host, port, prefix?, listenPort?, protect? }
//   POST /api/lightdesk/disconnect   {}
//   POST /api/lightdesk/set          { fixtures, values: { <attribute>: percent }, keep?: { … } }
//   POST /api/lightdesk/release      { fixtures, attributes: [ … ] }   (grandMA3 only)
//   POST /api/lightdesk/say          { text }                          (grandMA3 only)

import dgram from 'node:dgram';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';

import { DESKS, echoMessages, fault, fixturesText, messageText, overlaps, parseFixtures, releaseMessages, setMessages } from './lightcmd.mjs';

const LOG_MAX = 200;
/** values go out once more after this time: UDP can lose a packet, and nobody would notice */
const AGAIN_MS = 200;
/** values that could not be put on the lamps are tried again, not longer than this: then the operator has taken over */
const RETRY_MS = 30_000;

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

/** T and F give true and false, N and I null. @returns {{ address: string, args: (string | number | boolean | null)[] } | null} */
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
    if ('TFNI'.includes(c)) { args.push(c === 'T' ? true : c === 'F' ? false : null); continue; }
    if ((c !== 'i' && c !== 'f') || o + 4 > buf.length) return null;
    args.push(c === 'i' ? buf.readInt32BE(o) : buf.readFloatBE(o));
    o += 4;
  }
  return { address, args };
}

/**
 * Trigger from the desk → control command: /lz/reference, /lz/match [fixtures], /lz/stop. The desk
 * may put its own prefix in front. A button sends its state along: the number 1 means pressed, as if
 * there was no value (lamps as in the dialog), 0 released. Fixture 1 alone therefore comes as a text.
 * Null: nothing to do. `error`: meant for LZ Scopes, but not readable.
 * @returns {{ cmd: string, fixtures?: string, error?: string } | null}
 */
export function triggerCommand(msg) {
  const m = /(?:^|\/)lz\/(\S*)\s*$/.exec(msg?.address ?? '');
  if (!m) return null;
  if (!['reference', 'match', 'stop'].includes(m[1])) return { cmd: '', error: `unknown: ${msg.address.trim().slice(0, 60)}` };
  const cmd = `light.${m[1]}`, v = msg.args.find((a) => a !== null && (typeof a !== 'string' || a.trim()));
  // Stop always stops, a second time does no harm
  if ((v === 0 || v === false) && cmd !== 'light.stop') return null;
  if (cmd !== 'light.match' || v === undefined || v === 1 || v === true) return { cmd };
  const ranges = parseFixtures(String(v));
  return ranges ? { cmd, fixtures: fixturesText(ranges) } : { cmd, error: `only fixture numbers like 101 Thru 104, no groups: ${String(v).slice(0, 60)}` };
}

const isIp = (v) => typeof v === 'string' && /^(\d{1,3}\.){3}\d{1,3}$/.test(v) && v.split('.').every((n) => Number(n) <= 255);
/** This computer? grandMA3 onPC beside LZ Scopes sends from whichever own address its OSC line names. */
const isOwn = (ip) => ip.startsWith('127.') || Object.values(networkInterfaces()).some((l) => l?.some((i) => i.address === ip));
const isPort = (v) => Number.isInteger(v) && v >= 1 && v <= 65535;

export class LightDesk {
  /**
   * `file`: the connection is remembered there until "disconnect", see resume().
   * @param {{ onCommand?: (c: Record<string, unknown>) => unknown, file?: string }} o
   */
  constructor(o = {}) {
    this.onCommand = o.onCommand ?? (() => {});
    this.file = o.file ?? '';
    this.cfg = null;
    this.out = null;
    this.in = null;
    this.listenError = '';
    this.log = [];
    this.queue = Promise.resolve();
    /** connecting and disconnecting, one after the other */
    this.turn = Promise.resolve();
    /** timers of the second sending: fixtures → timer */
    this.again = new Map();
    /** fixtures → messages that put them back while a match has something else on them */
    this.back = new Map();
    /** groups with values in the programmer of a grandMA3: fixtures → attribute names */
    this.held = new Map();
  }

  note(kind, text) {
    this.log.push({ t: Date.now(), kind, text });
    if (this.log.length > LOG_MAX) this.log.splice(0, this.log.length - LOG_MAX);
  }
  /** one line, however often it happens in a row */
  noteOnce(kind, text) { if (this.log.at(-1)?.text !== text) this.note(kind, text); }

  status() {
    return { connected: !!this.cfg, ...(this.cfg ?? {}), listening: !!this.in, listenError: this.listenError,
      held: [...this.held].map(([fixtures, names]) => ({ fixtures, attributes: [...names] })), log: this.log.slice(-60) };
  }

  /** Two windows, or the start of the bridge and a click: each finds what the one before has left. */
  inTurn(job) {
    const p = this.turn.then(job);
    this.turn = p.then(() => {}, () => {});
    return p;
  }
  connect(c) { return this.inTurn(() => this.open(c)); }
  disconnect() { return this.inTurn(() => this.close()); }

  async open(c) {
    if (!DESKS.includes(c?.desk)) throw fault('desk', `desk: ${DESKS.join(', ')}`);
    if (!isIp(c.host)) throw fault('host', 'host: IPv4 address of the desk');
    if (!isPort(c.port)) throw fault('port', 'port: 1 … 65535');
    const prefix = c.prefix ? String(c.prefix) : '';
    if (prefix && !/^[\w-]{1,40}$/.test(prefix)) throw fault('prefix', 'prefix: letters, digits, _ and - (no slash)');
    const listenPort = c.listenPort || 0;
    if (listenPort && !isPort(listenPort)) throw fault('listen-port', 'listenPort: 1 … 65535');
    const protect = c.protect ? parseFixtures(c.protect) : [];
    if (!protect) throw fault('protect', 'protect: numbers and ranges, e.g. 1 Thru 8');
    const last = `${c.desk} ${c.host}`;
    await this.close();
    if (this.last !== last) this.held.clear();
    this.last = last;
    this.out = dgram.createSocket('udp4');
    this.out.on('error', (e) => this.note('error', e.message));
    this.cfg = { desk: c.desk, host: c.host, port: c.port, prefix, listenPort, protect: fixturesText(protect) };
    // a desk on this computer listens on its port itself: never take that one
    if (listenPort === c.port && isOwn(c.host)) this.note('error', this.listenError = `port ${listenPort} belongs to the desk on this computer`);
    else if (listenPort) await this.listen(listenPort);
    this.note('info', `connected ${c.desk} ${c.host}:${c.port}`);
    if (this.file) try { writeFileSync(this.file, JSON.stringify(this.cfg)); } catch { /* read-only profile */ }
    return this.status();
  }

  /** Takes the last connection up again after a start: the macros on the desk work without anyone opening the dialog. */
  async resume() {
    let c;
    try { c = JSON.parse(readFileSync(this.file, 'utf8')); } catch { return; }
    await this.connect(c).catch((e) => this.note('error', e.message));
  }
  forget() { if (this.file) try { rmSync(this.file, { force: true }); } catch { /* read-only profile */ } }

  listen(port) {
    return new Promise((done) => {
      const s = dgram.createSocket('udp4');
      s.on('message', (buf, from) => {
        const desk = this.cfg?.host, msg = decodeOsc(buf);
        // the desk's own command line arrives here too (Send Command): silent unless it is meant for us
        const c = msg ? triggerCommand(msg) : /\/lz\/(reference|match|stop)/.test(buf.toString('latin1', 0, 80)) ? { cmd: '', error: 'message not readable' } : null;
        if (!c || !desk) return;
        const own = from.address === desk || (isOwn(desk) && isOwn(from.address)), text = `${c.cmd}${c.fixtures ? ` ${c.fixtures}` : ''}`;
        if (c.error) {
          if (!own) return;
          this.noteOnce('error', [c.cmd, c.error].filter(Boolean).join(': '));
          return void this.say(c.error).catch(() => {});
        }
        // only the configured desk may trigger; anyone else shows in the log
        if (!own) return this.noteOnce('error', `${text} from ${from.address} refused, the desk is ${desk}`);
        this.note('in', text);
        Promise.resolve(this.onCommand(c)).catch((e) => {
          const why = String(e?.message ?? e);
          this.note('error', why);
          void this.say(why).catch(() => {});
        });
      });
      s.once('error', (e) => { this.listenError = e.message; this.note('error', e.message); try { s.close(); } catch { /* not open */ } if (this.in === s) this.in = null; done(); });
      s.bind(port, () => { this.in = s; done(); });
    });
  }

  async close() {
    await this.restore();
    for (const t of this.again.values()) clearTimeout(t);
    this.again.clear();
    this.back.clear();
    const close = (s) => (s ? new Promise((r) => { try { s.close(() => r()); } catch { r(); } }) : null);
    const [a, b] = [this.out, this.in];
    this.out = this.in = this.cfg = null;
    this.listenError = '';
    await Promise.all([close(a), close(b)]);
  }

  guard(fixtures) {
    if (!this.cfg) throw fault('no-desk', 'No desk connected', 409);
    const r = parseFixtures(fixtures), p = this.cfg.protect ? parseFixtures(this.cfg.protect) : null;
    if (this.cfg.protect && (!p || (r && overlaps(r, p)))) throw fault('protected', `Protected fixtures: ${this.cfg.protect}`, 423);
  }

  /**
   * `keep`: what is to stay on the lamps. As long as something else is on them, the bridge can put
   * that back when the page that runs the match is gone.
   */
  async set(fixtures, values, keep) {
    this.guard(fixtures);
    const { desk, prefix } = this.cfg, group = fixturesText(parseFixtures(fixtures)), messages = setMessages(desk, fixtures, values, prefix);
    const back = keep ? setMessages(desk, fixtures, keep, prefix) : null, stays = JSON.stringify(back) === JSON.stringify(messages);
    if (back) this.back.set(group, back); else this.back.delete(group);
    if (desk === 'ma3') this.held.set(group, new Set([...(this.held.get(group) ?? []), ...Object.keys(values)]));
    try {
      const sent = await this.twice(group, messages);
      if (stays) this.done(group, back);
      return sent;
    } catch (e) {
      if (stays) this.retry(group, back);
      throw e;
    }
  }
  /** Sends the messages now and once more a moment later, unless newer ones for these fixtures have gone out by then. */
  twice(group, messages) {
    this.quiet(group);
    this.again.set(group, setTimeout(() => { this.again.delete(group); if (this.cfg) void this.send(messages, false).catch(() => {}); }, AGAIN_MS));
    return this.send(messages);
  }
  /** no second sending any more to any of these fixtures */
  quiet(group) {
    const r = parseFixtures(group) ?? [];
    for (const [g, t] of this.again) if (overlaps(r, parseFixtures(g) ?? [])) { clearTimeout(t); this.again.delete(g); }
  }
  /** `back` is on the lamps, unless there is something newer to put back */
  done(group, back) { if (this.back.get(group) === back) this.back.delete(group); }
  /** The network was gone: the values that are to stay go out as soon as it is back. */
  retry(group, back) {
    const until = Date.now() + RETRY_MS, t = setInterval(() => {
      if (!this.cfg || this.back.get(group) !== back) return clearInterval(t);
      if (Date.now() > until) { clearInterval(t); return this.done(group, back); }
      void this.send(back, false).then(() => { this.note('info', `${group}: values sent after all`); this.done(group, back); }, () => {});
    }, 1000);
    t.unref();
  }
  /** Puts the lamps back that a match has left on something else, see set(): these fixtures, or all. */
  async restore(group) {
    if (!this.cfg) return;
    for (const [g, back] of [...this.back]) {
      if (group !== undefined && g !== group) continue;
      // the second sending of what is on the lamps now would undo it
      this.quiet(g);
      this.note('info', `match interrupted, ${g} back`);
      // twice at once: afterwards the connection may be gone
      await this.send(back).then(() => this.send(back, false)).then(() => this.done(g, back), () => this.retry(g, back));
    }
  }

  async release(fixtures, attributes) {
    this.guard(fixtures);
    const messages = releaseMessages(this.cfg.desk, fixtures, attributes, this.cfg.prefix), group = fixturesText(parseFixtures(fixtures));
    this.back.delete(group);
    const sent = await this.twice(group, messages);
    this.held.delete(group);
    return sent;
  }

  /** A line for the operator at the desk; only a grandMA3 has a place for it. */
  async say(text) { return this.cfg ? this.send(echoMessages(this.cfg.desk, text, this.cfg.prefix)) : []; }

  /** One write at a time and in order. */
  send(messages, log = true) {
    const run = async () => {
      for (const m of messages) {
        if (!this.out || !this.cfg) throw fault('no-desk', 'No desk connected', 409);
        const { port, host } = this.cfg;
        await new Promise((ok, no) => { this.out.send(encodeOsc(m), port, host, (e) => (e ? no(fault('send', e.message)) : ok())); });
        if (log) this.note('out', messageText(m));
      }
      return messages.map(messageText);
    };
    const p = this.queue.then(run);
    this.queue = p.catch((e) => { this.noteOnce('error', e.message); });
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
        if (op === 'disconnect') { await desk.disconnect(); desk.forget(); return send(200, { ok: true, ...desk.status() }); }
        if (op === 'set') return send(200, { ok: true, sent: await desk.set(m.fixtures, m.values, m.keep) });
        if (op === 'say') return send(200, { ok: true, sent: await desk.say(String(m.text ?? '')) });
        if (op === 'release') return send(200, { ok: true, sent: await desk.release(m.fixtures, m.attributes) });
        return send(404, { ok: false, error: 'unknown' });
      } catch (e) {
        send(e.status ?? 422, { ok: false, error: e.message, code: e.code });
      }
    });
  };
}
