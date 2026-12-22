// Independent FFmpeg inputs for local capture recording. Never wait for an encoder
// on the capture callback and never apply the preview frame limiter to these frames.
import { spawn } from 'node:child_process';
import { bmsg } from './messages.mjs';

export class HelperWriters {
  constructor(recorder, ffmpeg, flags, launch = spawn) {
    this.recorder = recorder;
    this.ffmpeg = ffmpeg;
    this.flags = flags;
    this.launch = launch;
    this.running = new Map();
    this.closed = false;
  }

  configure(format, filter) {
    // Metadata such as the number of embedded audio channels can arrive later.
    // These are video-only outputs, so only a different video pipeline ends a take.
    const key = JSON.stringify([format.input, filter]);
    if (this.key === key) return;
    this.key = key;
    // A raw pipe cannot change resolution, packing or cadence in the middle of a take.
    if (this.format) {
      this.format = null;
      for (const slot of [...this.running.keys()]) this.fail(slot, 'format');
    }
    this.format = format;
    this.sync();
  }

  sync() {
    const r = this.recorder;
    if (!r) return;
    if (this.closed) { void r.ended(); return; }
    for (const slot of ['rec', 'ring']) {
      const current = this.running.get(slot);
      if (current && current.session !== r[slot]) this.drain(slot);
      if (!r[slot] || !this.format || this.running.has(slot)) continue;
      const out = slot === 'rec' ? r.recOutput(3) : r.ringOutput(3);
      const proc = this.launch(this.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-nostdin',
        ...this.flags, '-probesize', '32', '-analyzeduration', '1', '-filter_threads', '2',
        ...this.format.input, ...out.args], {
        stdio: ['pipe', 'ignore', 'pipe', ...Array(out.pipes).fill('pipe')], windowsHide: true,
      });
      this.running.set(slot, { proc, session: r[slot] });
      let detail = '';
      proc.stderr.on('data', chunk => { detail = (detail + chunk).slice(-600); });
      const failed = () => {
        if (this.running.get(slot)?.proc === proc) this.fail(slot, 'encoder', detail.trim());
      };
      proc.on('error', failed);
      proc.stdin.on('error', failed);
      proc.once('close', failed);
      r.attach(proc, out);
    }
  }

  write(frame) {
    for (const [slot, { proc }] of this.running) {
      // Bound the queue to one second or 128 MiB. A silent drop would shorten
      // the recording because the raw demuxer synthesises timestamps.
      const limit = Math.min(128 * 1024 * 1024, frame.length * (this.format.fps || 25));
      if (!proc.stdin.writable || proc.stdin.writableLength + frame.length > Math.max(limit, frame.length)) {
        this.fail(slot, 'slow');
        continue;
      }
      proc.stdin.write(frame);
    }
  }

  fail(slot, reason, detail = '') {
    this.drain(slot);
    const r = this.recorder;
    const message = bmsg('record.' + reason, detail || 'Capture recording stopped', { detail });
    if (slot === 'rec') { void r.stop(reason); r.error(message); }
    else { void r.stopRing(); r.ringError(message); }
  }

  drain(slot) {
    const { proc } = this.running.get(slot);
    this.running.delete(slot);
    proc.stdin.end();
    if (proc.exitCode !== null || proc.signalCode !== null) return;
    const timeout = setTimeout(() => proc.kill('SIGKILL'), 10000);
    timeout.unref();
    proc.once('close', () => clearTimeout(timeout));
  }

  end(reason) {
    if (this.closed) return;
    this.closed = true;
    void this.recorder?.ended(reason);
    for (const slot of this.running.keys()) this.drain(slot);
  }
}
