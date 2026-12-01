// Settings of the operations side of the bridge (#239, #232): the permanent PTP/RTP monitor,
// SNMP traps and the automatic pcap save on an event. One JSON file in the bridge's config folder
// (events.json); without a folder they live in memory only. Everything is validated here, so the
// HTTP API (PUT /api/events/settings) and the file can never hold something the rest does not
// understand. CLI flags (--no-ptp-monitor, --rtp-watch) are start values that the file overrides
// only after someone has changed the setting.

import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { TRIGGER_NAMES } from './autocapture.mjs';
import { EVENT_KINDS } from './eventlog.mjs';
import { TRAP_BASE_OID, parseTarget, validOid } from './snmp.mjs';

export const DEFAULTS = {
  /** Watch PTP all the time, not only while the clock panel is open. */
  ptpMonitor: true,
  /** Watch this ST 2110 RTP stream all the time: "group:port" or "group:port@num/den" (empty = none). */
  rtpWatch: '',
  snmp: { enabled: false, target: '', community: 'public', oid: TRAP_BASE_OID, kinds: [] },
  autoCapture: { enabled: false, triggers: ['loss', 'gm', 'lock', 'flow'], preS: 10, postS: 5, minGapS: 30 },
};

const num = (v, lo, hi, fallback) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);
const bool = (v, fallback) => (typeof v === 'boolean' ? v : fallback);
const str = (v, max, fallback) => (typeof v === 'string' ? v.trim().slice(0, max) : fallback);
const list = (v, allowed, fallback) => (Array.isArray(v) ? [...new Set(v.filter((x) => allowed.includes(x)))] : fallback);

/** `group:port[@num/den]` → { group, port, rateNum, rateDen }; null when it is not one. */
export function parseRtpWatch(text) {
  const m = /^(2[23]\d(?:\.\d{1,3}){3}):(\d{4,5})(?:@(\d{1,6})(?:\/(\d{1,6}))?)?$/.exec(String(text ?? '').trim());
  if (!m) return null;
  const port = Number(m[2]);
  if (m[1].split('.').some((x) => Number(x) > 255) || port < 1024 || port > 65535) return null;
  const rateNum = m[3] ? Number(m[3]) : 25, rateDen = m[4] ? Number(m[4]) : 1;
  return rateNum > 0 && rateDen > 0 ? { group: m[1], port, rateNum, rateDen } : null;
}

/**
 * Validated settings from a stored or sent object. Unknown or invalid fields keep the value of
 * `base`; `errors` names what was refused so the API can say so.
 */
export function normalize(raw, base = DEFAULTS) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const errors = [];
  const sn = r.snmp && typeof r.snmp === 'object' ? r.snmp : {};
  const ac = r.autoCapture && typeof r.autoCapture === 'object' ? r.autoCapture : {};
  const out = {
    ptpMonitor: bool(r.ptpMonitor, base.ptpMonitor),
    rtpWatch: base.rtpWatch,
    snmp: {
      enabled: bool(sn.enabled, base.snmp.enabled), target: base.snmp.target,
      community: str(sn.community, 64, base.snmp.community) || base.snmp.community,
      oid: base.snmp.oid, kinds: list(sn.kinds, EVENT_KINDS, base.snmp.kinds),
    },
    autoCapture: {
      enabled: bool(ac.enabled, base.autoCapture.enabled), triggers: list(ac.triggers, TRIGGER_NAMES, base.autoCapture.triggers),
      preS: num(ac.preS, 0, 600, base.autoCapture.preS), postS: num(ac.postS, 0, 600, base.autoCapture.postS), minGapS: num(ac.minGapS, 0, 3600, base.autoCapture.minGapS),
    },
  };
  if (r.rtpWatch !== undefined) {
    const t = str(r.rtpWatch, 80, '');
    if (!t || parseRtpWatch(t)) out.rtpWatch = t; else errors.push('rtpWatch: multicast group and port, e.g. 239.0.0.1:5004 or 239.0.0.1:5004@30000/1001 (port 1024 – 65535)');
  }
  if (sn.target !== undefined) {
    const t = str(sn.target, 260, '');
    if (!t || parseTarget(t)) out.snmp.target = t; else errors.push('snmp.target: host or host:port');
  }
  if (sn.oid !== undefined) {
    const t = str(sn.oid, 120, '');
    if (!t) out.snmp.oid = TRAP_BASE_OID; else if (validOid(t)) out.snmp.oid = t; else errors.push('snmp.oid: dotted OID such as 1.3.6.1.4.1.…');
  }
  return { settings: out, errors };
}

export class OpsConfig {
  /** @param {{ file?: string, start?: Partial<typeof DEFAULTS> }} [o] `start`: values from the command line */
  constructor({ file = '', start = {} } = {}) {
    this.file = file;
    this.value = normalize(start, DEFAULTS).settings;
    if (file) { try { this.value = normalize(JSON.parse(readFileSync(file, 'utf8')), this.value).settings; } catch { /* no file yet */ } }
    this.listeners = new Set();
  }
  get() { return this.value; }
  /** Merge a change; returns { settings, errors }. A refused field changes nothing, the others do. */
  update(patch) {
    const r = normalize(patch, this.value);
    this.value = r.settings;
    if (this.file) { try { const tmp = `${this.file}.tmp`; writeFileSync(tmp, JSON.stringify(this.value, null, 2)); renameSync(tmp, this.file); } catch (e) { r.errors.push(`not saved: ${e.message}`); } }
    for (const fn of this.listeners) fn(this.value);
    return r;
  }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
}
