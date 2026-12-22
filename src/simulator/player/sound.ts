// Shading simulator: sound, made here without files. It starts with the first click, as browsers want it.

export type Noise = 'key' | 'keyUp' | 'tick' | 'bar' | 'step' | 'say' | 'urgent' | 'done' | 'won' | 'lost' | 'clap' | 'open';
export interface Sound { start(): void; play(n: Noise, strength?: number): void; /** 0 = control room with machines, 1 = quiet studio */ room(q: number): void; muted: boolean; dispose(): void }

export function createSound(): Sound {
  let ctx: AudioContext | null = null, out: GainNode, hum: GainNode, noise: AudioBuffer, muted = false; const last = new Map<Noise, number>();
  const burst = (at: number, len: number, f: number, q: number, g: number, type: BiquadFilterType = 'bandpass') => { const s = ctx!.createBufferSource(), b = ctx!.createBiquadFilter(), v = ctx!.createGain(); s.buffer = noise; s.loop = true; b.type = type; b.frequency.value = f; b.Q.value = q; v.gain.setValueAtTime(g, at); v.gain.exponentialRampToValueAtTime(1e-4, at + len); s.connect(b).connect(v).connect(out); s.start(at, Math.random() * 0.9); s.stop(at + len + 0.02); };
  const tone = (at: number, len: number, f: number, g: number, type: OscillatorType = 'sine', to = f) => { const o = ctx!.createOscillator(), v = ctx!.createGain(); o.type = type; o.frequency.setValueAtTime(f, at); o.frequency.exponentialRampToValueAtTime(to, at + len); v.gain.setValueAtTime(1e-4, at); v.gain.exponentialRampToValueAtTime(g, at + 0.012); v.gain.exponentialRampToValueAtTime(1e-4, at + len); o.connect(v).connect(out); o.start(at); o.stop(at + len + 0.02); };
  return {
    start() {
      if (ctx) { void ctx.resume(); return; }
      try { ctx = new AudioContext(); } catch { return; }
      out = ctx.createGain(); out.gain.value = muted ? 0 : 0.6; const limit = ctx.createDynamicsCompressor(); out.connect(limit).connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      // fans of the machines
      hum = ctx.createGain(); hum.gain.value = 0.028; const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(); s.buffer = noise; s.loop = true; f.type = 'lowpass'; f.frequency.value = 420; s.connect(f).connect(hum).connect(out); s.start();
    },
    play(n, g = 1) {
      if (!ctx || muted || ctx.state !== 'running') return; const t = ctx.currentTime + 0.002; if (t - (last.get(n) ?? -1) < (n === 'tick' ? 0.03 : 0.02)) return; last.set(n, t);
      if (n === 'key') { burst(t, 0.035, 2600, 1.2, 0.34 * g); tone(t, 0.03, 190, 0.12 * g, 'triangle', 110); }
      else if (n === 'keyUp') burst(t, 0.022, 3600, 1.4, 0.16 * g);
      else if (n === 'tick') burst(t, 0.012, 4200, 2, 0.1 * g);
      else if (n === 'bar') burst(t, 0.05, 900, 0.8, 0.05 * g);
      else if (n === 'step') { burst(t, 0.09, 260, 0.9, 0.3 * g, 'lowpass'); burst(t + 0.012, 0.05, 1500, 0.7, 0.05 * g); }
      else if (n === 'say') { burst(t, 0.07, 1900, 2.4, 0.13); tone(t + 0.02, 0.06, 1180, 0.045, 'square'); }
      else if (n === 'urgent') { for (const k of [0, 0.13]) tone(t + k, 0.09, 1420, 0.07, 'square'); burst(t, 0.08, 1900, 2.4, 0.13); }
      else if (n === 'done') { tone(t, 0.14, 660, 0.12); tone(t + 0.09, 0.24, 990, 0.12); }
      else if (n === 'won') [523, 659, 784, 1047].forEach((f, i) => tone(t + i * 0.1, 0.5, f, 0.13, 'triangle'));
      else if (n === 'lost') [392, 330, 262].forEach((f, i) => tone(t + i * 0.16, 0.4, f, 0.11, 'triangle'));
      else if (n === 'clap') for (let i = 0; i < 90 * g; i++) burst(t + Math.random() * 3.4, 0.03, 1000 + Math.random() * 1300, 1.4, 0.045 * Math.random());
      else if (n === 'open') { burst(t, 0.16, 520, 0.8, 0.12, 'lowpass'); }
    },
    room(q) { if (ctx) hum.gain.setTargetAtTime(0.028 * (1 - q) + 0.004 * q, ctx.currentTime, 0.4); },
    get muted() { return muted; }, set muted(m: boolean) { muted = m; if (ctx) out.gain.setTargetAtTime(m ? 0 : 0.6, ctx.currentTime, 0.05); },
    dispose() { void ctx?.close(); ctx = null; },
  };
}
