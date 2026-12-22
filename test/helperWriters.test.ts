import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
// @ts-expect-error plain JS module
import { HelperWriters } from '../server/helper-writers.mjs';

function child() {
  const stdin = Object.assign(new EventEmitter(), { writable: true, writableLength: 0, write: vi.fn(), end: vi.fn() });
  return Object.assign(new EventEmitter(), { stdin, stderr: new EventEmitter(), exitCode: 0, signalCode: null });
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
  const format = { fps: 25, input: ['-f', 'v210', '-framerate', '25', '-i', 'pipe:0'] };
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
