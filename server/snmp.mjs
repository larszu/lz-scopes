// Minimal SNMPv2c trap sender (#239). Only what a trap needs, so the bridge gets no heavy
// dependency: BER (ITU-T X.690) encoding of INTEGER, OCTET STRING, OBJECT IDENTIFIER, TimeTicks
// and SEQUENCE, the SNMPv2-Trap PDU (RFC 3416 §4.2.6, tag [7]) in an SNMPv2c message (RFC 3584:
// version 1, community string), and a UDP send. Traps are fire-and-forget (no acknowledgement).
//
// Varbinds of every trap (RFC 3418 / RFC 3416 §4.2.6): sysUpTime.0 first, snmpTrapOID.0 second,
// then ours. There is no registered private enterprise number for this program: the default
// branch lies under the experimental arc 1.3.6.1.3 and can be replaced by the operator's own OID
// in the settings. Event varbinds: <base>.1 = the trap OID, <base>.2.1 … .5 id, kind, source,
// item, value (from → to as text).

import dgram from 'node:dgram';

export const TRAP_BASE_OID = '1.3.6.1.3.5355';
const SYS_UPTIME = '1.3.6.1.2.1.1.3.0';
const SNMP_TRAP_OID = '1.3.6.1.6.3.1.1.4.1.0';

const TAG = { INTEGER: 0x02, OCTET_STRING: 0x04, OID: 0x06, SEQUENCE: 0x30, TIMETICKS: 0x43, TRAP_V2: 0xa7 };

/** Definite length (X.690 §8.1.3): short form below 128, else 0x80|n followed by n bytes. */
export function berLength(n) {
  if (n < 0x80) return Buffer.from([n]);
  const bytes = [];
  for (let v = n; v > 0; v = Math.floor(v / 256)) bytes.unshift(v & 0xff);
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

export const tlv = (tag, body) => Buffer.concat([Buffer.from([tag]), berLength(body.length), body]);

/** Two's-complement INTEGER with the fewest bytes (X.690 §8.3). */
export function berInteger(value, tag = TAG.INTEGER) {
  let v = BigInt(value);
  const bytes = [];
  for (;;) {
    bytes.unshift(Number(v & 0xffn));
    v >>= 8n; // arithmetic shift: negative numbers end at -1
    const last = bytes[0];
    if ((v === 0n && !(last & 0x80)) || (v === -1n && (last & 0x80))) break;
  }
  return tlv(tag, Buffer.from(bytes));
}

/** Unsigned 32-bit value with application tag (TimeTicks 0x43, Counter32 0x41, …). */
export const berUnsigned = (value, tag) => berInteger(BigInt(Math.max(0, Math.min(0xffffffff, Math.floor(value)))), tag);

export const berOctets = (text) => tlv(TAG.OCTET_STRING, Buffer.isBuffer(text) ? text : Buffer.from(String(text), 'utf8'));

/** OBJECT IDENTIFIER: first two arcs as 40·a+b, every arc base-128 with the high bit on all but the last byte (X.690 §8.19). */
export function berOid(oid) {
  const arcs = String(oid).split('.').map((x) => Number(x));
  if (arcs.length < 2 || arcs.some((a) => !Number.isInteger(a) || a < 0) || arcs[0] > 2 || (arcs[0] < 2 && arcs[1] > 39)) throw new Error(`bad OID ${oid}`);
  const out = [];
  const put = (n) => {
    const part = [n & 0x7f];
    for (let v = Math.floor(n / 128); v > 0; v = Math.floor(v / 128)) part.unshift((v & 0x7f) | 0x80);
    out.push(...part);
  };
  put(arcs[0] * 40 + arcs[1]);
  for (const a of arcs.slice(2)) put(a);
  return tlv(TAG.OID, Buffer.from(out));
}

export const berSequence = (...parts) => tlv(TAG.SEQUENCE, Buffer.concat(parts));
const varbind = (oid, value) => berSequence(berOid(oid), value);

/** True for a dotted OID this encoder accepts. */
export function validOid(oid) { try { berOid(oid); return true; } catch { return false; } }

/**
 * SNMPv2c trap message. `uptimeCs` is sysUpTime in 1/100 s, `vars` extra varbinds
 * `[oid, kind, value]` with kind `s` (text), `i` (integer) or `o` (OID).
 */
export function buildTrap({ community = 'public', requestId = 1, uptimeCs = 0, trapOid, vars = [] }) {
  const binds = [varbind(SYS_UPTIME, berUnsigned(uptimeCs, TAG.TIMETICKS)), varbind(SNMP_TRAP_OID, berOid(trapOid))];
  for (const [oid, kind, value] of vars) binds.push(varbind(oid, kind === 'i' ? berInteger(value) : kind === 'o' ? berOid(value) : berOctets(String(value).slice(0, 255))));
  const pdu = tlv(TAG.TRAP_V2, Buffer.concat([berInteger(requestId), berInteger(0), berInteger(0), berSequence(...binds)]));
  return berSequence(berInteger(1), berOctets(community), pdu);
}

/** Event-log entry → trap message (the varbinds are described in the file head). */
export function eventTrap(entry, { community, base = TRAP_BASE_OID, uptimeCs, requestId }) {
  const text = (v) => (v === null || v === undefined ? '' : String(v));
  return buildTrap({
    community, requestId, uptimeCs, trapOid: `${base}.1`,
    vars: [[`${base}.2.1`, 'i', entry.id], [`${base}.2.2`, 's', entry.kind], [`${base}.2.3`, 's', text(entry.source)], [`${base}.2.4`, 's', entry.item],
      [`${base}.2.5`, 's', entry.from === null ? text(entry.to) : `${entry.from} -> ${entry.to}`]],
  });
}

/** `host`, `host:port` or `[::1]:162` → { host, port }; null when it is not one. Port 162 is the trap default. */
export function parseTarget(text) {
  const m = /^(?:\[([0-9a-f:.]+)\]|([a-z0-9][a-z0-9.-]{0,252}))(?::(\d{1,5}))?$/i.exec(String(text ?? '').trim());
  if (!m) return null;
  const port = m[3] ? Number(m[3]) : 162;
  return port >= 1 && port <= 65535 ? { host: m[1] ?? m[2], port } : null;
}

/**
 * Sends the entries of an event log as traps. `send(buf, host, port)` can be replaced for tests.
 * Only kinds in `kinds` leave (empty = all).
 */
export class TrapSender {
  constructor({ target, community = 'public', base = TRAP_BASE_OID, kinds = [], started = Date.now(), send } = {}) {
    this.target = parseTarget(target); this.community = community; this.base = base; this.kinds = kinds; this.started = started;
    this.id = 0; this.sent = 0; this.error = '';
    this.socket = null;
    this.sendFn = send ?? ((buf, host, port) => {
      this.socket ??= dgram.createSocket(host.includes(':') ? 'udp6' : 'udp4');
      this.socket.send(buf, port, host, (e) => { this.error = e ? String(e.message ?? e) : ''; });
    });
  }
  /** Event-log listener: send this entry when its kind is wanted. */
  onEvent(entry) {
    if (!this.target || (this.kinds.length && !this.kinds.includes(entry.kind))) return false;
    try {
      this.sendFn(eventTrap(entry, { community: this.community, base: this.base, requestId: ++this.id, uptimeCs: Math.floor((Date.now() - this.started) / 10) }), this.target.host, this.target.port);
      this.sent++;
      return true;
    } catch (e) { this.error = String(e.message ?? e); return false; }
  }
  stop() { try { this.socket?.close(); } catch { /* */ } this.socket = null; }
}
