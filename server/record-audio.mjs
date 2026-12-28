// Explicit choices never fall back to a silent recording. All stream specifiers
// come from the bridge. A client can request a stereo pair, never a filter.
export function recordingAudio(choice, pair, media) {
  if (choice === undefined || choice === 'auto') return { mode: 'auto', map: media.audioMap };
  if (choice === 'off') return { mode: 'off', map: null };
  if (choice !== 'embedded' && choice !== 'measured') return null;
  const index = choice === 'embedded' ? 0 : pair;
  const channels = media.audioChannels;
  if (!Number.isInteger(index) || index < 0 || !Number.isInteger(channels) || channels > 64 || 2 * index + 2 > channels) return null;
  if (media.helperClock) return { mode: choice, pair: index, channels, map: '1:a:0', clock: 'FPTS/AUDI' };
  if (!media.audioMap || !media.sameClock) return null;
  return { mode: choice, pair: index, channels, map: media.audioMap.replace(/\?$/, ''), clock: 'ffmpeg' };
}

// Capture helpers stamp both pictures (FPTS) and PCM (AUDI) in 48 kHz ticks.
// Rawvideo and s32le carry no timestamps. Feed the two demuxers only complete,
// aligned intervals. Never splice over a dropped frame or missing audio packet.
export class CaptureStereo {
  constructor(rate, channels, pair, emit) {
    const [num, den = 1] = rate.split('/').map(Number);
    this.step = 48000 * den / num;
    this.channels = channels;
    this.pair = pair;
    this.emit = emit;
    this.pictures = [];
    this.pcm = [];
    this.buffered = 0;
    this.frames = 0;
    this.maxError = 0;
    this.first = null;
    this.tail = null;
  }
  video(frame, pts) {
    if (!Number.isSafeInteger(pts) || !Number.isFinite(this.step) || this.step < 1 || this.step > 48000) return false;
    this.buffered += frame.length;
    this.pictures.push({ frame, pts });
    return this.pictures.length <= 1 + Math.ceil(24000 / this.step) && this.buffered <= 128 * 1024 * 1024 && this.flush();
  }
  audio(data, pts, channels) {
    const n = data.length / (4 * channels);
    if (channels !== this.channels || !Number.isSafeInteger(pts) || !Number.isInteger(n) || !n || n > 48000) return false;
    if (this.tail !== null && this.tail !== pts) return false;
    const stereo = Buffer.allocUnsafe(n * 8);
    for (let i = 0; i < n; i++) {
      const offset = 4 * (i * channels + this.pair * 2);
      stereo.writeInt32LE(data.readInt32LE(offset), i * 8);
      stereo.writeInt32LE(data.readInt32LE(offset + 4), i * 8 + 4);
    }
    this.tail = pts + n;
    this.pcm.push({ pts, stereo });
    return this.flush() && (!this.pcm.length || this.tail - this.pcm[0].pts <= 48000);
  }
  flush() {
    while (this.pictures.length && this.pcm.length) {
      const { frame, pts } = this.pictures[0];
      // Ignore pre-roll before the first fully covered picture.
      if (this.first === null && pts < this.pcm[0].pts) {
        if (this.pcm[0].pts - pts > 24000) return false;
        this.pictures.shift();
        this.buffered -= frame.length;
        continue;
      }
      this.first ??= pts;
      // Round absolute boundaries, never each period (e.g. 30000/1001).
      const from = this.first + Math.round(this.frames * this.step);
      const to = this.first + Math.round((this.frames + 1) * this.step);
      const error = Math.abs(pts - from);
      if (error > 2 || this.pcm[0].pts > from) return false;
      if (this.tail < to) break;
      const sound = Buffer.allocUnsafe((to - from) * 8);
      while (this.pcm.length && this.pcm[0].pts < to) {
        const chunk = this.pcm[0], end = chunk.pts + chunk.stereo.length / 8;
        const a = Math.max(chunk.pts, from), b = Math.min(end, to);
        if (b > a) chunk.stereo.copy(sound, (a - from) * 8, (a - chunk.pts) * 8, (b - chunk.pts) * 8);
        if (end > to) break;
        this.pcm.shift();
      }
      this.pictures.shift();
      this.buffered -= frame.length;
      if (!this.emit(frame, sound)) return false;
      this.maxError = Math.max(this.maxError, error);
      this.frames++;
    }
    return true;
  }
}
