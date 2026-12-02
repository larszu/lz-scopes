// pcap ring for the network video inputs `st2110:<id>` (#232). The receiving process is the
// helper (receiver.mjs), not the bridge: it writes the segment files of a RingCapture into a
// folder, the bridge switches it on and off through a small control file next to the SDP file
// and reads the folder back when it saves (also for the automatic save on an event,
// server/autocapture.mjs). Like the audio/ANC services the file holds the UDP payload with a
// rebuilt IPv4/UDP header and software time stamps (server/pcap.mjs).

import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PCAP_DIR, readRingDir } from '../pcap.mjs';

export class InputRings {
  /** @param {{ file: (id: string) => string }} o `file(id)`: the SDP file of the input */
  constructor({ file }) {
    this.file = file; this.state = new Map();
    // a control file from an earlier run would switch a ring on that nobody asked for
    this.cleanup = (id) => rmSync(`${this.file(id)}.ring`, { force: true });
  }
  dir(id) { return join(PCAP_DIR(), `ring-${process.pid}-in-${id}`); }
  /** Arguments for the helper: where to write and which file tells it to. */
  args(id) { if (!this.state.has(id)) this.cleanup(id); return ['--ring-dir', this.dir(id), '--ring-file', `${this.file(id)}.ring`]; }
  /** Switch on/off; the helper picks the file up within a quarter of a second. */
  set(id, on, { seconds = 60, mb = 200 } = {}) {
    const want = on ? { on: true, seconds: Math.min(3600, Math.max(5, seconds)), mb: Math.min(2048, Math.max(1, mb)) } : null;
    const f = `${this.file(id)}.ring`;
    if (want) {
      mkdirSync(join(f, '..'), { recursive: true });
      writeFileSync(`${f}.tmp`, JSON.stringify(want)); renameSync(`${f}.tmp`, f);
      this.state.set(id, want);
    } else { rmSync(f, { force: true }); this.state.delete(id); rmSync(this.dir(id), { recursive: true, force: true }); }
    return want;
  }
  status(id) { return this.state.get(id) ?? null; }
  /**
   * Snapshot: switch the ring on for `seconds` (if it was off), then return what arrived in that time
   * as one pcap; a ring that was on stays on and the last `seconds` are returned.
   */
  async snapshot(id, { seconds = 5, mb = 50 } = {}) {
    const was = this.status(id);
    const t0 = Date.now();
    if (!was) this.set(id, true, { seconds: Math.max(5, seconds), mb });
    await new Promise((r) => setTimeout(r, Math.min(60, Math.max(0.5, seconds)) * 1000));
    const data = this.save(id, { fromMs: Math.max(t0, Date.now() - seconds * 1000), toMs: Infinity });
    if (!was) this.set(id, false);
    return data;
  }
  /** Ids with a ring switched on (the automatic save looks at these). */
  active() { return [...this.state.keys()]; }
  /** pcap of the ring (optionally one time window); null when the helper wrote nothing yet. */
  save(id, window) { return readRingDir(this.dir(id), window); }
}

/** The helper side: follows the control file, owns the RingCapture. `make` builds it (tests replace it). */
export function followRingFile(file, make) {
  let ring = null;
  const sync = () => {
    let want = null;
    try { want = JSON.parse(readFileSync(file, 'utf8')); } catch { /* no file = off */ }
    if (want?.on && !ring) ring = make(want);
    else if (!want?.on && ring) { ring.stop(); ring = null; }
  };
  // the helper ends with the viewer: its segments stay for the bridge (an automatic save after the
  // flow has ended still finds the packets before it); switching the ring off removes them
  return { sync, get ring() { return ring; }, stop: () => { ring?.stop(true); ring = null; } };
}
