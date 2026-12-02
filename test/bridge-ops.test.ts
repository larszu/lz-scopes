// The operations side of the bridge end to end (#238 window parameter, #239 settings, traps and
// permanent monitor, #232 automatic pcap save and the video ring). Real bridge on a free port,
// local sockets only; documentation addresses and loopback.
import dgram from 'node:dgram';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
// @ts-expect-error plain JS module
import { startBridge, ffmpegCandidates } from '../server/index.mjs';
// @ts-expect-error plain JS module
import { Sender, videoFlow } from '../server/st2110/generator.mjs';
// @ts-expect-error plain JS module
import { readPcap } from '../server/pcap.mjs';

const freeUdp = () => new Promise<number>((ok) => { const s = dgram.createSocket('udp4'); s.bind(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const until = async <T>(f: () => T | Promise<T>, ms = 8000): Promise<NonNullable<T>> => {
  const end = Date.now() + ms;
  for (;;) { const v = await f(); if (v) return v as NonNullable<T>; if (Date.now() > end) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 50)); }
};

let bridge: { port: number; close: () => void };
let base = '';
let dir = '';
const put = (path: string, body: unknown) => fetch(`${base}${path}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));
const post = (path: string, body: unknown) => fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'lzs-bridge-ops-'));
  process.env.LZS_PCAP_DIR = dir;
  bridge = await startBridge({ port: 0, configDir: dir });
  base = `http://127.0.0.1:${bridge.port}`;
});
afterAll(() => { bridge?.close(); rmSync(dir, { recursive: true, force: true }); });

describe('control API: target window (#238)', () => {
  /** an app connection that answers every command with its own name */
  const appWindow = (name: string) => new Promise<{ ws: WebSocket; got: Record<string, unknown>[] }>((ok) => {
    const ws = new WebSocket(`ws://127.0.0.1:${bridge.port}/control?role=app${name ? `&window=${name}` : ''}`);
    const got: Record<string, unknown>[] = [];
    ws.on('message', (d) => {
      const m = JSON.parse(String(d));
      if (m.type !== 'command') return;
      got.push(m.command);
      ws.send(JSON.stringify({ type: 'state', state: { window: name || 'main' } }));
      ws.send(JSON.stringify({ type: 'result', id: m.id, ok: true, result: name || 'main' }));
    });
    ws.on('open', () => { ws.send(JSON.stringify({ type: 'state', state: { window: name || 'main' } })); ok({ ws, got }); });
  });

  it('without a name the main window answers, with window the named one; its state is its own', async () => {
    const main = await appWindow('');
    const studio = await appWindow('studio');
    try {
      await until(async () => (await (await fetch(`${base}/api/control`)).json()).windows?.includes('studio'));
      const a = await post('/api/control', { cmd: 'freeze', mode: 'on' });
      expect(a.body).toMatchObject({ ok: true, result: 'main', state: { window: 'main' } });
      const b = await post('/api/control', { cmd: 'freeze', mode: 'off', window: 'studio' });
      expect(b.body).toMatchObject({ ok: true, result: 'studio', window: 'studio', state: { window: 'studio' } });
      // the window parameter does not reach the window as part of the command
      expect(studio.got).toEqual([{ cmd: 'freeze', mode: 'off' }]);
      expect(main.got).toEqual([{ cmd: 'freeze', mode: 'on' }]);
      const st = await (await fetch(`${base}/api/control?window=studio`)).json();
      expect(st).toMatchObject({ ok: true, connected: true, state: { window: 'studio' }, windows: ['studio'] });
      const main2 = await (await fetch(`${base}/api/control`)).json();
      expect(main2.state).toEqual({ window: 'main' });
    } finally { main.ws.close(); studio.ws.close(); }
  });

  it('a window that is not there is a 404, a bad name a 400; no main window stays a 503', async () => {
    const r = await post('/api/control', { cmd: 'freeze', window: 'nobody' });
    expect(r.status).toBe(404);
    expect(r.body.error).toMatch(/window "nobody"/);
    expect((await post('/api/control', { cmd: 'freeze', window: 'bad name' })).status).toBe(400);
    await until(async () => (await post('/api/control', { cmd: 'freeze' })).status === 503);
  });
});

describe('share links name sources (#238)', () => {
  it('knows network inputs, folders and patterns by name, and nothing else', async () => {
    const urls = ['pattern:smpte75-lz', 'st2110:net1', 'st2110:net9', 'rtsp://u:p@192.0.2.1/x', 'folder:Nowhere', 'file:none.mov', 'decklink:0'];
    const r = await (await fetch(`${base}/api/known-sources?${urls.map((u) => `url=${encodeURIComponent(u)}`).join('&')}`)).json();
    expect(r.known).toEqual({ 'pattern:smpte75-lz': true, 'st2110:net1': true, 'st2110:net9': false, 'rtsp://u:p@192.0.2.1/x': false, 'folder:Nowhere': false, 'file:none.mov': false, 'decklink:0': true });
  });
});

describe('settings, SNMP traps and the permanent monitor (#239)', () => {
  it('GET shows the defaults; a bad value is refused by name and changes nothing else', async () => {
    const g = await (await fetch(`${base}/api/events/settings`)).json();
    expect(g.settings).toMatchObject({ ptpMonitor: false, snmp: { enabled: false }, autoCapture: { enabled: false } }); // LZS_PTP_MONITOR=0 in tests
    const r = await put('/api/events/settings', { rtpWatch: 'nonsense', autoCapture: { preS: 7 } });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/rtpWatch/);
    expect(r.body.settings.autoCapture.preS).toBe(7);
    await put('/api/events/settings', { autoCapture: { preS: 10 } });
  });

  it('only JSON, only with control access (a foreign page is refused)', async () => {
    const plain = await fetch(`${base}/api/events/settings`, { method: 'PUT', headers: { 'content-type': 'text/plain' }, body: '{}' });
    expect(plain.status).toBe(415);
    const foreign = await fetch(`${base}/api/events/settings`, { headers: { origin: 'http://evil.example' } });
    expect(foreign.status).toBe(403);
  });

  it('the PTP monitor starts and stops with the setting, without a clock panel', async () => {
    const on = await put('/api/events/settings', { ptpMonitor: true });
    expect(on.body.settings.ptpMonitor).toBe(true);
    await until(async () => (await (await fetch(`${base}/api/events/settings`)).json()).status.ptpRunning);
    const off = await put('/api/events/settings', { ptpMonitor: false });
    expect(off.body.status.ptpRunning).toBe(false);
  });

  it('sends an SNMPv2c trap for an event to the target, and none when it is switched off', async () => {
    const sink = dgram.createSocket('udp4');
    const got: Buffer[] = [];
    sink.on('message', (m) => got.push(m));
    await new Promise<void>((ok) => sink.bind(0, '127.0.0.1', () => ok()));
    const port = sink.address().port;
    try {
      const r = await put('/api/events/settings', { snmp: { enabled: true, target: `127.0.0.1:${port}`, community: 'lzs', kinds: ['flow'] } });
      expect(r.status).toBe(200);
      const ws = new WebSocket(`ws://127.0.0.1:${bridge.port}/stream?url=test:bars&width=160&fps=5`);
      await new Promise<void>((ok, fail) => { ws.once('message', () => ok()); ws.once('error', fail); });
      ws.close();
      const first = await until(() => got[0]);
      expect(first[0]).toBe(0x30); // SEQUENCE
      expect(first.toString('latin1')).toContain('lzs');
      expect(first.toString('latin1')).toContain('test:bars');
      expect((await (await fetch(`${base}/api/events/settings`)).json()).status.trapsSent).toBeGreaterThan(0);
      await put('/api/events/settings', { snmp: { enabled: false } });
    } finally { sink.close(); }
  });
});

describe('pcap of the network video input and the automatic save (#232)', () => {
  const ffmpeg = ffmpegCandidates()[0];

  it.skipIf(!ffmpeg)('switches the ring of st2110:net1, keeps the video flow in it and saves it when the flow ends', async () => {
    const port = await freeUdp();
    const tx = new Sender(videoFlow({ format: 'small' }), { legs: [{ host: '127.0.0.1', port }] });
    const sdp = tx.sdp('127.0.0.1');
    const act = await fetch(`${base}/api/st2110/inputs/net1`, { method: 'PUT', headers: { 'content-type': 'application/sdp' }, body: sdp });
    expect(act.status).toBe(200);
    expect((await post('/api/st2110/ring/save', { id: 'net1' })).body.error).toMatch(/off/);
    expect((await post('/api/st2110/ring', { id: 'net1', mode: 'on', seconds: 30 })).body.ring).toMatchObject({ on: true, seconds: 30 });
    await put('/api/events/settings', { autoCapture: { enabled: true, triggers: ['flow'], preS: 20, postS: 1, minGapS: 0 } });
    await tx.start();
    const ws = new WebSocket(`ws://127.0.0.1:${bridge.port}/stream?url=st2110:net1&width=96&fps=5`);
    let frames = 0;
    ws.on('message', (_d, bin) => { if (bin) frames++; });
    try {
      await until(() => frames > 2, 20000);
      // the manual save holds the video packets
      const saved = await until(async () => { const r = await post('/api/st2110/ring/save', { id: 'net1' }); return r.status === 200 ? r.body : null; }, 10000);
      const file = Buffer.from(await (await fetch(`${base}${saved.url}`)).arrayBuffer());
      const recs = readPcap(file).records;
      expect(recs.length).toBeGreaterThan(100);
      expect(recs[0].data.readUInt16BE(22)).toBe(port);
      // snapshot of the video input: a pcap of the next second
      const snap = await fetch(`${base}/api/st2110/pcap?id=net1&seconds=1`);
      expect(snap.status).toBe(200);
      expect(readPcap(Buffer.from(await snap.arrayBuffer())).records.length).toBeGreaterThan(20);
      // the flow ends: the automatic save follows after the post-roll and is named in the event log
      ws.close();
      const entry = await until(async () => {
        const ev = (await (await fetch(`${base}/api/events`)).json()).events as { kind: string; item: string; source: string; to: string }[];
        return ev.find((e) => e.kind === 'capture' && e.source === 'net1');
      }, 15000);
      expect(entry.to).toMatch(/^lz-scopes-net1-event-.*-flow\.pcap$/);
      const auto = Buffer.from(await (await fetch(`${base}/api/st2110/file?name=${encodeURIComponent(entry.to)}`)).arrayBuffer());
      expect(readPcap(auto).records.length).toBeGreaterThan(50);
    } finally { ws.close(); tx.stop(); await post('/api/st2110/ring', { id: 'net1', mode: 'off' }); await put('/api/events/settings', { autoCapture: { enabled: false } }); }
  }, 60000);
});
