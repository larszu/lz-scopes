// Independent FFmpeg inputs for local capture recording. Never wait for an encoder
// on the capture callback and never apply the preview frame limiter to these frames.
import { spawn } from 'node:child_process';
import { CaptureStereo } from './record-audio.mjs';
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

  configure(format, filter, audio) {
    // Audio format changes affect only a take that opted into a stereo pair.
    const active = this.running.get('rec');
    if (active?.sync && (audio?.sampleRate !== 48000 || audio.format !== 's32le' || audio.channels !== active.sync.channels)) {
      this.fail('rec', 'format');
    }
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
      const sound = slot === 'rec' && r.rec.audio?.clock === 'FPTS/AUDI';
      const out = slot === 'rec' ? r.recOutput(sound ? 4 : 3) : r.ringOutput(3);
      const pcm = sound ? ['-f', 's32le', '-ar', '48000', '-ac', '2', '-probesize', '32', '-analyzeduration', '1', '-i', 'pipe:3'] : [];
      const proc = this.launch(this.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-nostdin',
        ...this.flags, '-probesize', '32', '-analyzeduration', '1', '-filter_threads', '2',
        ...this.format.input, ...pcm, ...out.args], {
        stdio: ['pipe', 'ignore', 'pipe', ...Array(out.pipes + Number(sound)).fill('pipe')], windowsHide: true,
      });
      const session = r[slot];
      const sync = sound ? new CaptureStereo(this.format.rate, session.audio.channels, session.audio.pair,
        (frame, stereo) => this.enqueue(slot, proc, frame, stereo)) : null;
      this.running.set(slot, { proc, session, sync });
      let detail = '';
      proc.stderr.on('data', chunk => { detail = (detail + chunk).slice(-600); });
      const failed = () => {
        if (this.running.get(slot)?.proc === proc) this.fail(slot, 'encoder', detail.trim());
      };
      proc.on('error', failed);
      proc.stdin.on('error', failed);
      if (sync) proc.stdio[3].on('error', failed);
      proc.once('close', failed);
      r.attach(proc, out);
    }
  }

  audio(data, pts, channels) {
    const take = this.running.get('rec');
    if (take?.sync && !take.sync.audio(data, pts, channels) && this.running.get('rec') === take) {
      this.fail('rec', 'audioSync');
    }
  }

  write(frame, pts) {
    for (const [slot, take] of this.running) {
      if (!take.sync) this.enqueue(slot, take.proc, frame);
      else if (!take.sync.video(frame, pts) && this.running.get(slot) === take) this.fail(slot, 'audioSync');
    }
  }

  enqueue(slot, proc, frame, stereo) {
    // Bound the queue to one second or 128 MiB. A silent drop would shorten
    // the recording because the raw demuxer synthesises timestamps.
    const limit = Math.min(128 * 1024 * 1024, frame.length * (this.format.fps || 25));
    if (!proc.stdin.writable || proc.stdin.writableLength + frame.length > Math.max(limit, frame.length)
        || (stereo && (!proc.stdio[3].writable || proc.stdio[3].writableLength + stereo.length > 48000 * 8))) {
      this.fail(slot, 'slow');
      return false;
    }
    proc.stdin.write(frame);
    if (stereo) proc.stdio[3].write(stereo);
    return true;
  }

  fail(slot, reason, detail = '') {
    this.drain(slot);
    const r = this.recorder;
    const message = bmsg('record.' + reason, detail || 'Capture recording stopped', { detail });
    if (slot === 'rec') { void r.stop(reason); r.error(message); }
    else { void r.stopRing(); r.ringError(message); }
  }

  drain(slot) {
    const { proc, sync, session } = this.running.get(slot);
    if (sync && session.sidecar) {
      // Input timestamp consistency, not a measurement of lip sync in the programme.
      session.sidecar.data.audio.alignment = {
        clockHz: 48000, firstTick: sync.frames ? sync.first : null, inputFrames: sync.frames,
        samples: Math.round(sync.frames * sync.step), maxErrorTicks: sync.frames ? sync.maxError : null,
        trailingFramesOmitted: sync.pictures.length,
      };
      if (!sync.frames && session.reason === 'user') {
        session.reason = 'audioSync';
        this.recorder.error(bmsg('record.audioSync', 'No complete audio/video interval received'));
      }
    }
    this.running.delete(slot);
    proc.stdin.end();
    if (sync) proc.stdio[3].end();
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
