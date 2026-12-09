// Several ST 2110-30/-31 audio flows of one service as one sound source (#234): the channels of
// all flows side by side, in the order of the flows, aligned by their RTP time stamps.
//
// ST 2110-10 §7.3 puts the RTP clock of every flow at 0 at the SMPTE epoch, so flows of one PTP
// domain with the same sample rate carry the same time stamp for the same instant. The offset of
// flow f to the first flow is the signed 32-bit difference of their first time stamps; from then
// on each flow's own sample index (FlowReceiver: index since its first packet) plus that offset
// is the common position. Positions a flow has not delivered (loss on all paths, a flow that
// stopped) are filled with silence once the other flows are `waitFrames` ahead – counted in
// `filled`, so the gap is not hidden.

const signed32 = (x) => ((x % 0x100000000) + 0x100000000 + 0x80000000) % 0x100000000 - 0x80000000;

export class AudioMerger {
  /** `flows`: [{ channels }] in output order; `emit(interleavedFloat32, position)` */
  constructor(flows, emit, { waitFrames = 9600 } = {}) {
    this.flows = flows.map((f) => ({ channels: f.channels, ts0: null, offset: 0, chunks: [], end: null }));
    this.total = flows.reduce((n, f) => n + f.channels, 0);
    this.emit = emit; this.waitFrames = waitFrames;
    this.ref = null; this.pos = null; this.filled = 0;
  }
  /** pcm of flow i (interleaved), its sample index since its first packet, its first RTP time stamp */
  push(i, pcm, index, ts0) {
    const f = this.flows[i];
    if (f.ts0 === null) {
      f.ts0 = ts0;
      if (this.ref === null) this.ref = ts0;
      f.offset = signed32(ts0 - this.ref);
    }
    const n = pcm.length / f.channels, pos = index + f.offset;
    f.chunks.push({ pos, n, pcm });
    f.end = pos + n;
    this.drain();
  }
  drain() {
    const live = this.flows.filter((f) => f.end !== null);
    if (!live.length) return;
    const ahead = Math.max(...live.map((f) => f.end));
    if (this.pos === null) {
      // start once every flow has delivered, or the first ones waited long enough
      if (live.length < this.flows.length && ahead - Math.min(...live.map((f) => f.chunks[0]?.pos ?? f.end)) < this.waitFrames) return;
      this.pos = Math.max(...live.map((f) => f.chunks[0]?.pos ?? f.end));
    }
    // up to where all flows have data; a flow further behind than waitFrames is filled with silence
    let end = Infinity;
    for (const f of this.flows) {
      const e = f.end ?? -Infinity;
      if (ahead - e > this.waitFrames) continue;
      end = Math.min(end, e);
    }
    if (!Number.isFinite(end) || end <= this.pos) return;
    const n = end - this.pos, out = new Float32Array(n * this.total);
    let base = 0;
    for (const f of this.flows) {
      let covered = 0;
      for (const c of f.chunks) {
        const from = Math.max(this.pos, c.pos), to = Math.min(end, c.pos + c.n);
        for (let p = from; p < to; p++) {
          const src = (p - c.pos) * f.channels, dst = (p - this.pos) * this.total + base;
          for (let k = 0; k < f.channels; k++) out[dst + k] = c.pcm[src + k];
        }
        if (to > from) covered += to - from;
      }
      this.filled += n - covered;
      f.chunks = f.chunks.filter((c) => c.pos + c.n > end);
      base += f.channels;
    }
    const at = this.pos;
    this.pos = end;
    this.emit(out, at);
  }
}
