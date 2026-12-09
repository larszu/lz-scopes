// Saving the pcap ring automatically when an event happens (#232, event log of #239).
//
// A rolling capture (server/pcap.mjs RingCapture, per ST 2110 service or per network video
// input) always holds the last seconds of the network. When the event log writes an entry of a
// chosen kind, this saves the ring with `preS` seconds before and `postS` seconds after the
// event into one file per ring (same place and download as a manual save) and writes a
// `capture` entry into the log that names the file. Events that arrive while a save is waiting
// for its post-roll belong to that save; after a save, `minGapS` seconds pass before the next.

/**
 * Event types that can start a save. Each is a test on one log entry.
 * - loss: the watched RTP stream stops, the PTP stream breaks off or the clock lock is lost
 * - gm: the grandmaster changes or disappears
 * - lock: the time lock or the lock status the grandmaster reports is no longer "locked"
 * - flow: a stream stops, ends or fails
 * - format: picture format or sound channels change
 */
export const TRIGGERS = {
  loss: (e) => (e.kind === 'rtp' && e.item === 'receiving' && e.to === 'no')
    || (e.kind === 'ptp' && e.item === 'state' && e.from === 'receiving' && e.to !== 'receiving')
    || (e.kind === 'lock' && e.to === 'lost'),
  gm: (e) => e.kind === 'ptp' && e.item === 'grandmaster' && e.from !== null,
  lock: (e) => e.kind === 'lock' && e.to !== 'locked',
  flow: (e) => e.kind === 'flow' && ['stop', 'end', 'error'].includes(e.item),
  format: (e) => (e.kind === 'format' || e.kind === 'audio') && e.from !== null,
};
export const TRIGGER_NAMES = Object.keys(TRIGGERS);

/** Names of the triggers an entry matches. */
export const matchTriggers = (entry) => TRIGGER_NAMES.filter((k) => TRIGGERS[k](entry));

export class AutoCapture {
  /**
   * @param {{ log: import('./eventlog.mjs').EventLog, rings: () => { id: string, save: (window: { fromMs: number, toMs: number }) => Buffer | null }[],
   *   write: (name: string, data: Buffer) => unknown, settings: () => { enabled: boolean, triggers: string[], preS: number, postS: number, minGapS: number },
   *   now?: () => number, setTimer?: (fn: () => void, ms: number) => unknown }} o
   */
  constructor({ log, rings, write, settings, now = () => Date.now(), setTimer = (fn, ms) => setTimeout(fn, ms) }) {
    Object.assign(this, { log, rings, write, settings, now, setTimer });
    this.pending = null; this.lastSaveAt = -Infinity; this.saved = 0;
    this.off = log.on((e) => this.onEvent(e));
  }
  stop() { this.off?.(); }
  onEvent(entry) {
    const s = this.settings();
    if (!s.enabled || entry.kind === 'capture' || this.pending) return;
    const hit = matchTriggers(entry).find((k) => s.triggers.includes(k));
    if (!hit) return;
    const at = entry.t;
    if (at - this.lastSaveAt < s.minGapS * 1000) return;
    this.pending = { at, trigger: hit };
    this.setTimer(() => this.finish(), s.postS * 1000);
  }
  /** Writes one file per ring that holds packets in the window; logs each as a `capture` entry. */
  finish() {
    const p = this.pending; this.pending = null;
    if (!p) return [];
    const s = this.settings();
    const window = { fromMs: p.at - s.preS * 1000, toMs: p.at + s.postS * 1000 };
    const files = [];
    for (const ring of this.rings()) {
      let data = null;
      try { data = ring.save(window); } catch { data = null; }
      // a pcap with only its 24-byte header holds no packet: nothing worth a file
      if (!data || data.length <= 24) continue;
      const name = `lz-scopes-${ring.id}-event-${new Date(p.at).toISOString().replace(/[:]/g, '-').replace(/\..*$/, '')}-${p.trigger}.pcap`;
      this.write(name, data);
      files.push(name);
      this.log.add('capture', ring.id, 'saved', name);
    }
    if (files.length) { this.lastSaveAt = p.at; this.saved += files.length; }
    return files;
  }
}
