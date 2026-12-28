import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
// @ts-expect-error plain JS module
import { HelperWriters } from '../server/helper-writers.mjs';

function child() {
  const stdin = Object.assign(new EventEmitter(), { writable: true, writableLength: 0, write: vi.fn(), end: vi.fn() });
  const pcm = Object.assign(new EventEmitter(), { writable: true, writableLength: 0, write: vi.fn(), end: vi.fn() });
  return Object.assign(new EventEmitter(), { stdin, pcm, stdio: [null, null, null, pcm], stderr: new EventEmitter(), exitCode: 0, signalCode: null });
}

function setup() {
  const children: ReturnType<typeof child>[] = [];
  const output = () => ({ args: [], pipes: 0 });
  const r = {
    rec: {} as object | null, ring: {} as object | null, recOutput: output, ringOutput: output,
    stop() { this.rec = null; writers.sync(); },
    stopRing() { this.ring = null; writers.sync(); },
    error: vi.fn(), ringError: vi.fn(), attach: vi.fn(), ended: vi.fn(),
  };
  const writers = new HelperWriters(r, 'ffmpeg', [], () => {
    const proc = child();
    children.push(proc);
    return proc;
  });
  const format = { fps: 25, rate: '25/1', input: ['-f', 'v210', '-framerate', '25', '-i', 'pipe:0'] };
  writers.configure(format);
  return { r, writers, children, format };
}

describe('native capture writers', () => {
  it('detaches a stalled encoder without dropping frames for the ring', () => {
    const { r, writers, children: [take, ring] } = setup();
    const frame = Buffer.alloc(1024);
    take.stdin.writableLength = frame.length * 25;
    writers.write(frame);
    writers.write(frame);
    expect(take.stdin.write).not.toHaveBeenCalled();
    expect(take.stdin.end).toHaveBeenCalledOnce();
    expect(r.error).toHaveBeenCalledWith(expect.objectContaining({ code: 'record.slow' }));
    expect(r.rec).toBeNull();
    expect(ring.stdin.write).toHaveBeenCalledTimes(2);
    expect(ring.stdin.end).not.toHaveBeenCalled();
    writers.end('closed');
    expect(ring.stdin.end).toHaveBeenCalledOnce();
  });

  it.each(['gap', 'format', 'slow'])('stops only the stereo take on an audio %s', reason => {
    const { r, writers, children, format } = setup();
    r.stop();
    r.rec = { audio: { clock: 'FPTS/AUDI', channels: 2, pair: 0 } };
    writers.sync();
    const [, ring, take] = children;
    const frame = Buffer.alloc(1024), audio = Buffer.alloc(8 * 1920);
    writers.write(frame, 0);
    expect(take.stdin.write).not.toHaveBeenCalled();
    writers.audio(audio, 0, 2);
    expect(take.stdin.write).toHaveBeenCalledOnce();
    expect(take.pcm.write).toHaveBeenCalledOnce();
    if (reason === 'format') writers.configure(format, undefined, { sampleRate: 44100, channels: 2, format: 's32le' });
    else if (reason === 'slow') take.pcm.writableLength = 48000 * 8;
    writers.audio(audio, reason === 'gap' ? 1921 : 1920, 2);
    writers.write(frame, 1920);
    expect(r.error).toHaveBeenCalledWith(expect.objectContaining({ code: 'record.' + (reason === 'gap' ? 'audioSync' : reason) }));
    expect(take.pcm.end).toHaveBeenCalledOnce();
    expect(take.stdin.end).toHaveBeenCalledOnce();
    expect(ring.stdin.write).toHaveBeenCalledTimes(2);
    expect(ring.pcm.write).not.toHaveBeenCalled();
    expect(ring.stdin.end).not.toHaveBeenCalled();
    writers.end('closed');
  });

  it('ignores a delayed failure of a previous take, but reports an active encoder exit', () => {
    const { r, writers, children } = setup();
    r.stop();
    r.rec = {};
    writers.sync();
    children[0].emit('close', 0);
    expect(r.error).not.toHaveBeenCalled();
    children[2].stderr.emit('data', 'encoder unavailable');
    children[2].emit('close', 1);
    expect(r.error).toHaveBeenCalledWith(expect.objectContaining({ code: 'record.encoder', params: { detail: 'encoder unavailable' } }));
    expect(r.ring).toBeTruthy();
    writers.end('closed');
  });

  it('keeps video running on a metadata update, stops both writers on changed field processing', () => {
    const { r, writers, children, format } = setup();
    writers.configure({ ...format, audio: { channels: 16 } });
    expect(children).toHaveLength(2);
    expect(r.error).not.toHaveBeenCalled();
    writers.configure(format, 'bwdif=mode=send_field');
    expect(r.error).toHaveBeenCalledWith(expect.objectContaining({ code: 'record.format' }));
    expect(r.ringError).toHaveBeenCalledWith(expect.objectContaining({ code: 'record.format' }));
    expect(children).toHaveLength(2);
  });
});
