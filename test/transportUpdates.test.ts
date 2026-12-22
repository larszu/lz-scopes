import { it,expect,vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
// @ts-expect-error plain bridge module
import { sendNdi } from '../server/ndi-output.mjs';
// @ts-expect-error plain bridge module
import { ristInput,ristCounters } from '../server/rist.mjs';
import { widgetUrl } from '../src/workspace';
// @ts-expect-error plain bridge module
import { stripCredentials } from '../server/record.mjs';

it('keeps transport secrets out of recordings and widget links and passes profiles as ffmpeg options',()=>{
  const url = 'rist://@127.0.0.1:8000?rist_profile=main&secret=a%26b';
  expect(ristInput(url)).toEqual(['-rist_profile','main','-secret','a&b','-encryption_type','128','-i','rist://@127.0.0.1:8000']);
  expect(ristInput('rist://@host:8194?rist_profile=simple')).toContain('simple');
  expect(()=>ristInput('rist://@host:8194?rist_profile=wrong')).toThrow();
  for (const src of [url,'srt://host:5000?passphrase=mysecret']) {
    expect(stripCredentials(src)).not.toContain('secret');
    expect(widgetUrl('https://localhost',{scopes:['vector'],src})).not.toContain('secret');
  }
  const callback = vi.fn(), log = ristCounters(callback);
  log('one line\nLZS_RI'); log('ST 21 3 19\nother\n');
  expect(callback).toHaveBeenCalledWith({recovered:21,lost:3,rtt:19});
});

it('isolates both NDI senders, bounds queue length and stops the helper on disconnect',()=>{
  const input = (name:string,width:number) => {
    const proc = Object.assign(new EventEmitter(), {stdin:new PassThrough(),stdout:new PassThrough(),kill:vi.fn()});
    const sock = Object.assign(new EventEmitter(),{readyState:1,send:vi.fn(),close:vi.fn()});
    const spawn = vi.fn(()=>proc);
    sendNdi(sock,new URLSearchParams({name,width:String(width)}),'test-ndi',spawn);
    return {proc,sock,spawn};
  };
  const clean = input('Clean',640), layout = input('Scopes',1280);
  expect(clean.spawn.mock.calls[0]).toContainEqual(['--send-rgba','Clean','640']);
  expect(input('Third',640).sock.close).toHaveBeenCalledWith(4009,expect.anything());
  clean.proc.stdout.emit('data',Buffer.from([1]));
  expect(clean.sock.send).toHaveBeenCalledWith('ready');
  clean.sock.emit('message',Buffer.alloc(640*360*4),true);
  expect(clean.proc.stdin.readableLength).toBe(640*360*4);
  clean.sock.emit('message',Buffer.alloc(640*360*4),true);
  expect(clean.proc.kill).toHaveBeenCalledOnce();
  expect(layout.proc.kill).not.toHaveBeenCalled();
  layout.sock.emit('close');
  expect(layout.proc.kill).toHaveBeenCalledOnce();
});
