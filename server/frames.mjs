// Whole-frame assembly for the raw video pipes (ffmpeg rawvideo → WebSocket).
//
// ffmpeg writes a frame as one continuous run of bytes, but the pipe hands it over in chunks
// of arbitrary size. The scopes must only ever see complete pictures – one frame, never the
// tail of one and the head of the next (no "rolling shutter" mix, no tearing). This class
// collects chunks and emits each frame as its own buffer exactly when all of its bytes are
// there; the emitted buffers never share memory with later frames.

export class FrameAssembler {
  /** @param {number} frameBytes @param {(frame: Buffer) => void} onFrame @param {number} prefixBytes optional space for a header, filled by the caller */
  constructor(frameBytes, onFrame, prefixBytes = 0) {
    this.prefixBytes = prefixBytes;
    this.frameBytes = frameBytes; this.onFrame = onFrame;
    this.frame = null;
    this.bytes = 0;
  }
  /** @param {Buffer} chunk */
  push(chunk) {
    if (!(this.frameBytes > 0)) return;
    // The destination owns the picture from the start. Raw 1080p RGBA64 would
    // otherwise allocate two more 16 MiB copies per picture on the Electron thread.
    let offset = 0;
    while (offset < chunk.length) {
      if (!this.frame) {
        this.frame = Buffer.allocUnsafe(this.prefixBytes + this.frameBytes);
        if (this.prefixBytes) this.frame.fill(0, 0, this.prefixBytes);
      }
      const n = Math.min(chunk.length - offset, this.frameBytes - this.bytes);
      chunk.copy(this.frame, this.prefixBytes + this.bytes, offset, offset + n);
      offset += n;
      this.bytes += n;
      if (this.bytes !== this.frameBytes) continue;
      const frame = this.frame;
      this.frame = null;
      this.bytes = 0;
      this.onFrame(frame);
    }
  }
  /** bytes of the next, still incomplete frame */
  get partial() { return this.bytes; }
}
