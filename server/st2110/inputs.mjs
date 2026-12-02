// Network inputs `st2110:<id>` (#228, #240): each input is an SDP file. NMOS IS-05 activations, the
// HTTP API (/api/st2110) and the UI write it; an empty file means "not connected". The files live in
// the bridge's state folder, so a connection survives a restart of the bridge.
//
// Kinds: `net1`, `net2` … picture (ST 2110-20 / 2022-6, the receiver helper watches the file),
// `aud1` … sound (ST 2110-30/-31) and `anc1` … ancillary data (ST 2110-40); the last two open the
// audio/ANC receive path of server/st2110stream.mjs and follow a new SDP without a reconnect.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseSdp2110 } from './sdp.mjs';
import { flowsFromSdp } from '../sdp.mjs';
import { pictureFlows } from './jpegxs.mjs';

export const INPUT_ID = /^[a-z0-9][a-z0-9-]{0,31}$/;
export const INPUT_KINDS = ['video', 'audio', 'anc'];
const PREFIX = { video: 'net', audio: 'aud', anc: 'anc' };
const LABEL = { video: 'Network input', audio: 'Network sound', anc: 'Network ancillary data' };

/**
 * The legs (1 or 2, ST 2022-7) an SDP offers for an input kind: [{ group, port, source }], plus the
 * flow it found. Empty legs = the SDP has nothing for this kind.
 */
export function legsOf(kind, sdp) {
  if (kind === 'video') {
    // 2110-20 / 2022-6, else ST 2110-22 JPEG XS (jpegxs.mjs)
    const { primary, secondary } = pictureFlows(sdp);
    return { legs: [primary, secondary].filter(Boolean).map((s) => ({ group: s.group, port: s.port, source: s.source })), section: primary };
  }
  const want = kind === 'audio' ? (e) => e.startsWith('audio') : (e) => e === 'anc40';
  const f = flowsFromSdp([sdp]).find((x) => want(x.essence));
  return { legs: (f?.paths ?? []).map((p) => ({ group: p.dest, port: p.port, source: p.source || null })), flow: f ?? null };
}
const KIND_ERROR = { video: 'SDP has no ST 2110-20, ST 2110-22 or ST 2022-6 video section', audio: 'SDP has no ST 2110-30/-31 audio section', anc: 'SDP has no ST 2110-40 ancillary data section' };
/** Throws when `sdp` is no SDP for this kind of input. */
export function checkSdp(kind, sdp) {
  if (typeof sdp !== 'string' || sdp.length > 65536) throw new Error('SDP missing or too long');
  if (!legsOf(kind, sdp).legs.length) throw new Error(KIND_ERROR[kind]);
}

export class NetInputs {
  /**
   * `count` picture inputs net1 … netN, `audio` sound inputs aud1 …, `anc` ancillary inputs anc1 …;
   * `legs` 2 = each input takes ST 2022-7 (two network legs).
   */
  constructor({ dir = join(tmpdir(), 'lz-scopes-st2110'), count = 2, audio = 1, anc = 1, legs = 2, onChange = () => {} } = {}) {
    this.dir = dir; this.onChange = onChange; this.listeners = new Map();
    mkdirSync(dir, { recursive: true });
    this.inputs = new Map();
    for (const [kind, n] of [['video', count], ['audio', audio], ['anc', anc]]) {
      for (let i = 1; i <= Math.max(0, Math.min(16, n)); i++) {
        const id = `${PREFIX[kind]}${i}`;
        let sdp = '';
        try { sdp = readFileSync(this.file(id), 'utf8'); } catch { /* new */ }
        this.inputs.set(id, { id, kind, label: `${LABEL[kind]} ${i}`, legs, sdp: sdp.trim() ? sdp : null, senderId: null, iface: '', since: null, stats: null, summary: summary(sdp, kind) });
      }
    }
  }
  file(id) { return join(this.dir, `${id}.sdp`); }
  get(id) { return this.inputs.get(id) ?? null; }
  list() { return [...this.inputs.values()]; }
  /** Activate an SDP (null = disconnect). Throws on an SDP without a section of the input's kind. */
  activate(id, sdp, { senderId = null } = {}) {
    const inp = this.get(id);
    if (!inp) throw new Error(`no input ${id}`);
    if (sdp !== null) checkSdp(inp.kind, sdp);
    // write next to it and rename: the watching receiver never reads half a file
    const tmp = `${this.file(id)}.tmp`;
    writeFileSync(tmp, sdp ?? '');
    renameSync(tmp, this.file(id));
    Object.assign(inp, { sdp, senderId, since: sdp ? Date.now() : null, stats: null, summary: summary(sdp ?? '', inp.kind) });
    this.onChange(inp);
    for (const fn of this.listeners.get(id) ?? []) { try { fn(inp); } catch { /* a listener must not stop the others */ } }
    return inp;
  }
  /** Called with the input after every activation; returns the unsubscribe function. */
  subscribe(id, fn) {
    if (!this.listeners.has(id)) this.listeners.set(id, new Set());
    this.listeners.get(id).add(fn);
    return () => this.listeners.get(id)?.delete(fn);
  }
  setIface(id, iface) { const inp = this.get(id); if (inp) inp.iface = iface; }
  setStats(id, stats) { const inp = this.get(id); if (inp) inp.stats = { ...stats, at: Date.now() }; }
  /** Public view (API, UI). */
  view() {
    return this.list().map((i) => ({ id: i.id, kind: i.kind, url: `st2110:${i.id}`, label: i.label, legs: i.legs, connected: !!i.sdp, senderId: i.senderId, since: i.since, summary: i.summary, stats: i.stats }));
  }
}

/** Short description of an SDP for lists: format, group:port, 2022-7. */
export function summary(sdp, kind = 'video') {
  if (!sdp || !sdp.trim()) return null;
  try {
    if (kind !== 'video') {
      const { legs, flow } = legsOf(kind, sdp);
      if (!flow) return null;
      const fmt = kind === 'audio' ? `${flow.encoding} ${flow.clock / 1000} kHz ${flow.channels} ch` : 'ST 2110-40';
      return { name: flow.name, kind, format: fmt, address: `${legs[0].group}:${legs[0].port}`, source: legs[0].source, dup: legs.length > 1 };
    }
    const s = parseSdp2110(sdp);
    const { primary: p, secondary } = pictureFlows(sdp);
    if (!p) return null;
    const fmt = p.kind === 'jxsv' ? `JPEG XS ${p.width}×${p.height}${p.interlace ? 'i' : 'p'} ${p.rate ? (p.rate.num / p.rate.den).toFixed(2).replace(/\.00$/, '') : '?'}${p.sampling ? ` ${p.sampling}` : ''}` : p.kind === 'video' ? `${p.width}×${p.height}${p.interlace ? 'i' : 'p'} ${p.rate ? (p.rate.num / p.rate.den).toFixed(2).replace(/\.00$/, '') : '?'} ${p.sampling} ${p.depth} bit${p.tcs && p.tcs !== 'SDR' ? ` ${p.tcs}` : ''}` : 'ST 2022-6';
    return { name: s.name, kind: p.kind, format: fmt, address: `${p.group}:${p.port}`, source: p.source, dup: !!secondary };
  } catch { return null; }
}
