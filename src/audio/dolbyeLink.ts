// Dolby E decoding over the bridge (#234), browser side: the two channels of the pair that carries
// the Dolby E bursts go up to the bridge bit-exact (server/dolbye.mjs), the decoded programs come
// back as a sound-only source of their own.

import { S337Detector, type S337Burst } from './dsp/s337';

/** What the source card needs to know of a source to offer the decoding. */
interface Carrier { id: string; kind: string; url: string; audio: { fs: number; s337: Pick<S337Detector, 'result'> } | null }

/**
 * Pairs of `s` whose Dolby E the bridge can decode. Only sound that came through the bridge is
 * bit-exact: streams, and files opened through it (`file:<name>`) – not the `<video>` element.
 */
export function dolbyEPairs(s: Carrier): S337Burst[] {
  if (!s.audio || !(s.kind === 'stream' || (s.kind === 'file' && s.url.startsWith('file:')))) return [];
  return s.audio.s337.result(s.audio.fs).filter((b) => b.dataType === 28);
}

/** Changes when Dolby E appears, changes its programs or goes away: the source cards are drawn again then. */
export const dolbyEKey = (list: Carrier[]) =>
  list.map((s) => dolbyEPairs(s).map((b) => `${s.id}/${b.pair}/${b.bits}/${b.dolbyE?.programs ?? '?'}`).join()).filter(Boolean).join(';');

/** `dolbye:<pair 1-based>:<bits>` */
export const dolbyEUrl = (pair: number, bits: 16 | 20 | 24) => `dolbye:${pair + 1}:${bits}`;

/**
 * Interleaved bridge PCM (f32, `channels` per frame) → the pair `pair` (0-based) as s16le (16-bit
 * mode) or s24le (20/24-bit mode), interleaved A B. Exact: the floats came from integer words.
 */
export function pairPcm(pcm: Float32Array, channels: number, pair: number, bits: 16 | 20 | 24): ArrayBuffer {
  const n = Math.floor(pcm.length / channels), a = pair * 2, b = Math.min(channels - 1, a + 1);
  const bps = bits === 16 ? 2 : 3;
  const out = new Uint8Array(n * 2 * bps);
  let o = 0;
  for (let i = 0; i < n; i++) {
    for (const c of [a, b]) {
      const w = S337Detector.word(pcm[i * channels + c]);
      if (bps === 2) { out[o++] = (w >> 8) & 255; out[o++] = (w >> 16) & 255; }
      else { out[o++] = w & 255; out[o++] = (w >> 8) & 255; out[o++] = (w >> 16) & 255; }
    }
  }
  return out.buffer;
}

interface Origin { pcmTaps: Set<(pcm: Float32Array, channels: number) => void> }
interface Target { sendBridgeBinary(buf: ArrayBuffer): boolean; status: string }

/**
 * Feed `pair` of `origin` into the decoding source `target` until `alive()` says it is gone.
 * Returns a function that stops the upload.
 */
export function linkDolbyE(origin: Origin, target: Target, pair: number, bits: 16 | 20 | 24, alive: () => boolean): () => void {
  const tap = (pcm: Float32Array, channels: number) => {
    if (!alive() || target.status === 'error') { origin.pcmTaps.delete(tap); return; }
    if (pair * 2 >= channels) return;
    target.sendBridgeBinary(pairPcm(pcm, channels, pair, bits));
  };
  origin.pcmTaps.add(tap);
  return () => origin.pcmTaps.delete(tap);
}
