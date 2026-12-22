// The lighting desk of the lamp colour match: commands and triggers (server/lightcmd.mjs), the
// connection over real UDP (server/lightdesk.mjs) and its place in the bridge (server/index.mjs).
import { execFile, spawn } from 'node:child_process';
import dgram from 'node:dgram';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { matchLamp, type Lamp, type Xyz } from '../src/lightmatch/engine';
import { simKey, SimLamp } from '../src/lightmatch/sim';
import { echoMessages, fixturesText, overlaps, parseFixtures, releaseMessages, setMessages } from '../server/lightcmd.mjs';
import { decodeOsc, encodeOsc, LightDesk, triggerCommand } from '../server/lightdesk.mjs';
import { validateCommand } from '../server/control.mjs';
// @ts-expect-error plain JS module
import { startBridge } from '../server/index.mjs';
import { FakeMa3, RGB } from './lightRig';

const at = (v: number, ids = RGB) => Object.fromEntries(ids.map((k) => [k, v]));
const sleep = (ms: number) => new Promise<void>((r) => { setTimeout(r, ms); });

describe('Lichtpult: Befehle', () => {
  it('liest Leuchtennummern und erkennt Überschneidungen', () => {
    expect(fixturesText(parseFixtures('101 thru 104, 110')!)).toBe('101 Thru 104 + 110');
    expect(parseFixtures('8-5')).toEqual([[5, 8]]);
    for (const bad of ['', '101; Delete Cue 1', 'Thru', '1 Thru', '0', 'Group 3', '1.5', 5]) expect(parseFixtures(bad)).toBeNull();
    expect(overlaps(parseFixtures('1 Thru 8')!, parseFixtures('8 Thru 9')!)).toBe(true);
    expect(overlaps(parseFixtures('1 Thru 8')!, parseFixtures('9')!)).toBe(false);
  });
  it('ein Punkt nimmt die einzelnen LED-Zellen mit, nur beim grandMA3', () => {
    expect(parseFixtures('101 thru 104. + 7')).toEqual([[101, 104, true], [7, 7]]);
    expect(fixturesText(parseFixtures('104.-101')! ?? parseFixtures('104-101.')!)).toBe('101 Thru 104.');
    expect(parseFixtures('101.', 'eos')).toBeNull();
    for (const bad of ['101..', '.101', '1.5', '101.2 Thru 3']) expect(parseFixtures(bad)).toBeNull();
    // protected is the whole lamp, with or without the dot
    expect(overlaps(parseFixtures('3.')!, parseFixtures('1 Thru 8')!)).toBe(true);
    const send = (fixtures: string) => { const d = new FakeMa3([5, 101, 102], [101, 102]); d.exec('Fixture 5'); d.exec(String(setMessages('ma3', fixtures, at(70))[0].args[0])); return d; };
    expect(send('101 Thru 102.').touched([101, 102])).toEqual([101, 102]);
    expect(send('101 Thru 102').touched([5, 101, 102])).toEqual([]);
    expect(releaseMessages('ma3', '101.', ['ColorRGB_R'])[0].args[0]).toContain('; Fixture 101.; ');
    // after a dot the selection needs the word Fixture again
    expect(send('101. + 5 + 102.').touched([5, 101, 102])).toEqual([5, 101, 102]);
    expect(send('101. + 5 + 102.').errors).toEqual([]);
  });
  it('was einmal lesbar war, bleibt es auch ausgeschrieben', () => {
    const long = Array.from({ length: 34 }, (_, i) => `${i * 10 + 1}-${i * 10 + 4}`).join(','), text = fixturesText(parseFixtures(long)!);
    expect(text.length).toBeGreaterThan(200);
    expect(parseFixtures(text)).toEqual(parseFixtures(long));
    expect(parseFixtures(Array(101).fill('1').join('+'))).toBeNull();
  });
  it('grandMA3 und Eos', () => {
    expect(setMessages('ma3', '101 thru 104', { ColorRGB_R: 50.349, ColorRGB_G: 7 }, 'gma3')).toEqual([
      { address: '/gma3/cmd', args: ['ClearSelection; Fixture 101 Thru 104; Attribute "ColorRGB_R" At Absolute PercentFine 50.35; Attribute "ColorRGB_G" At Absolute PercentFine 7.00'] },
    ]);
    // as a user of its own: the operator may be in Blind
    expect(setMessages('eos', '1 + 3', { red: 50, green: 7.126, intens: 80 })).toEqual([1, 3].flatMap((n) => [
      { address: `/eos/user/98/chan/${n}/param/red/green`, args: [50, 7.13] }, { address: `/eos/user/98/chan/${n}/intens`, args: [80] }]));
    expect(releaseMessages('ma3', '5', ['ColorRGB_R'])).toEqual([{ address: '/cmd', args: ['ClearSelection; Fixture 5; Off Absolute Attribute "ColorRGB_R"'] }]);
  });
  // what the desk has selected at that moment decides who gets the values
  describe('grandMA3: nur die eigenen Leuchten, was auch immer angewählt ist', () => {
    const key = [1, 2, 3, 4, 5, 6, 7, 8], lamps = [101, 102, 103, 104];
    const sets = setMessages('ma3', '101 Thru 104', at(70)), frees = releaseMessages('ma3', '101 Thru 104', RGB);
    const desk = (patched = [...key, ...lamps]) => { const d = new FakeMa3(patched); d.exec('Fixture 1 Thru 8'); return d; };
    it('Operator wählt vor und zwischen den Paketen das Frontlicht an', () => {
      const d = desk();
      for (const m of [...sets, ...sets]) { d.exec(String(m.args[0])); d.exec('Fixture 1 Thru 8'); }
      expect(d.touched(key)).toEqual([]);
      expect(d.touched(lamps)).toEqual(lamps);
      expect(d.errors).toEqual([]);
      d.exec(String(frees[0].args[0]));
      expect(d.touched(lamps)).toEqual([]);
    });
    it('jedes einzelne Paket darf verloren gehen', () => {
      for (const lost of [...sets.keys()]) { const d = desk(); sets.forEach((m, i) => { if (i !== lost) d.exec(String(m.args[0])); }); expect(d.touched(key)).toEqual([]); }
    });
    it('Leuchtennummern, die es nicht gibt', () => {
      const d = desk(key);
      for (const m of [...sets, ...frees]) d.exec(String(m.args[0]));
      expect(d.errors.length).toBeGreaterThan(0);
      expect(d.touched(key)).toEqual([]);
    });
  });
  it('lässt keinen freien Text zum Pult', () => {
    expect(() => setMessages('ma3', '1', { 'X" At 5; Delete Cue 1': 5 })).toThrow(/not allowed/);
    expect(() => setMessages('ma3', '1', { ColorRGB_R: 101 })).toThrow();
    expect(() => setMessages('ma3', '1', { ColorRGB_R: '5; Off' as unknown as number })).toThrow();
    expect(() => setMessages('eos', '1 Thru 9999', { red: 5 })).toThrow(/at most/);
    // the answer is a text inside quotation marks and stays one
    const [m] = echoMessages('ma3', 'Größe "x"; Delete Cue 1\nOff $Fixture → Δu′v′ 0,0021', 'gma3'), d = new FakeMa3([1]);
    expect(m).toEqual({ address: '/gma3/cmd', args: ['Echo "LZ Scopes: Groesse x Delete Cue 1 Off Fixture - duv 0,0021"'] });
    d.exec(String(m.args[0]));
    expect([d.errors, d.history.length]).toEqual([[], 1]);
    expect(echoMessages('ma3', '"";')).toEqual([]);
    // too long for the line: whole sentences, nothing cut off in the middle
    const long = String(echoMessages('ma3', `Die Lampen reagieren nicht. ${'Leuchtennummern prüfen. '.repeat(5)}${'Und noch viel mehr, was hier nicht mehr hinpasst '.repeat(5)}.`)[0].args[0]);
    expect(long).toMatch(/^Echo "LZ Scopes: Die Lampen reagieren nicht\. .*Leuchtennummern pruefen\."$/);
    expect(long.length).toBeLessThan(230);
    expect(echoMessages('eos', 'Hallo')).toEqual([]);
  });
  it('OSC hin und zurück', () => {
    for (const m of [{ address: '/cmd', args: ['Fixture 1'] }, { address: '/abc', args: ['abcd', 0.5] }, { address: '/abcd', args: [] }]) expect(decodeOsc(encodeOsc(m))).toEqual(m);
    expect(encodeOsc({ address: '/cmd', args: ['abc'] }).length % 4).toBe(0);
    expect(decodeOsc(Buffer.from('kaputt'))).toBeNull();
    // types without a payload, as SendOSC of the grandMA3 can send them
    expect(decodeOsc(Buffer.from(['/lz/match', '', '', ',sTFNI', '', '7', '', '', ''].join('\0'), 'latin1'))).toEqual({ address: '/lz/match', args: ['7', true, false, null, null] });
  });
  it('Auslöser: gedrückt, losgelassen, Leuchtennummern', () => {
    const of = (...args: (string | number | boolean | null)[]) => triggerCommand({ address: '/lz/match', args });
    expect(triggerCommand({ address: '/gma3/lz/match', args: ['101 thru 104'] })).toEqual({ cmd: 'light.match', fixtures: '101 Thru 104' });
    // a Magic Sheet button of the Eos sends 1.0 and 0.0 along, that is not fixture 1
    for (const pressed of [of(), of(1), of(true), of(null), of('')]) expect(pressed).toEqual({ cmd: 'light.match' });
    for (const released of [of(0), of(false)]) expect(released).toBeNull();
    expect(of('1')).toEqual({ cmd: 'light.match', fixtures: '1' });
    expect(of(101)).toEqual({ cmd: 'light.match', fixtures: '101' });
    expect(of('101 Thru 104', 1)).toEqual({ cmd: 'light.match', fixtures: '101 Thru 104' });
    expect(triggerCommand({ address: '/lz/reference', args: [0] })).toBeNull();
    expect(triggerCommand({ address: '/lz/reference \r', args: [1] })).toEqual({ cmd: 'light.reference' });
    // stop is stop, however the button is wired
    for (const v of [0, 1, false, 'x']) expect(triggerCommand({ address: '/lz/stop', args: [v] })).toEqual({ cmd: 'light.stop' });
    expect(of('alles')).toMatchObject({ cmd: 'light.match', error: expect.stringContaining('alles') });
    expect(triggerCommand({ address: '/lz/mach', args: [] })?.error).toContain('/lz/mach');
    expect(triggerCommand({ address: '/xlz/match', args: [] })).toBeNull();
    expect(validateCommand({ cmd: 'light.match', fixtures: '1 thru 4' })).toEqual({ ok: true, command: { cmd: 'light.match', fixtures: '1 Thru 4' } });
    expect(validateCommand({ cmd: 'light.match', fixtures: 'Delete' }).ok).toBe(false);
  });
});

const open: { close(): unknown }[] = [];
afterEach(async () => { for (const c of open.splice(0).reverse()) await c.close(); });
const socket = () => new Promise<dgram.Socket>((ok) => { const s = dgram.createSocket('udp4'); s.bind(0, '127.0.0.1', () => ok(s)); open.push({ close: () => s.close() }); });
const freePort = async () => { const s = await socket(), { port } = s.address(); s.close(); open.pop(); return port; };
/** a grandMA3 that writes down what arrives */
async function grandMa(patched = [1, 5, 101, 102, 103, 104]) {
  const s = await socket(), ma = new FakeMa3(patched), lines: string[] = [], { port } = s.address();
  s.on('message', (b) => { const m = decodeOsc(b)!; lines.push(`${m.address} ${m.args[0]}`); ma.exec(String(m.args[0])); });
  return { port, ma, lines, socket: s };
}
function lightDesk(o?: ConstructorParameters<typeof LightDesk>[0]) { const d = new LightDesk(o); open.push({ close: () => d.disconnect() }); return d; }
const HOME = '127.0.0.1';

describe('Lichtpult: über echtes UDP', () => {
  const clock = { now: () => performance.now(), sleep };
  it('nachgebautes grandMA3 mit simulierter Leuchte wird angeglichen, geschützte Leuchten nicht', async () => {
    const lamp = new SimLamp(RGB, clock, { latency: 60 }), { port, ma, lines, socket: s } = await grandMa();
    s.on('message', () => { void lamp.set(ma.programmer.get(101)!); ma.exec('Fixture 1 + 5'); });
    const desk = lightDesk();
    await desk.connect({ desk: 'ma3', host: HOME, port, protect: '1 Thru 8' });
    const remote: Lamp = { params: RGB, set: async (v, keep) => { await desk.set('101 Thru 104', v, keep); } };
    const r = await matchLamp({ lamp: remote, measure: async () => lamp.xyz() as Xyz, target: simKey(), level: false, start: at(70) });
    expect(r.reached).toBe(true);
    expect(ma.touched([1, 5])).toEqual([]);
    expect(ma.errors).toEqual([]);
    expect(desk.back.size).toBe(0);
    await sleep(300);
    const n = lines.length;
    await expect(desk.set('5 Thru 101', at(50))).rejects.toMatchObject({ code: 'protected', status: 423 });
    await expect(desk.release('5', RGB)).rejects.toMatchObject({ code: 'protected' });
    await sleep(300);
    expect(lines.length).toBe(n);
    expect(desk.status().log.filter((l) => l.kind === 'out').length).toBeGreaterThan(0);
  }, 30_000);
  it('Eos: Werte kommen je Kanal an', async () => {
    const lamp = new SimLamp(RGB, clock, { latency: 60 }), eos = await socket(), ids = ['red', 'green', 'blue'];
    eos.on('message', (b) => {
      const m = decodeOsc(b)!, q = /^\/eos\/user\/98\/chan\/101\/param\/(.+)$/.exec(m.address);
      if (q) void lamp.set(Object.fromEntries(q[1].split('/').map((n, i) => [RGB[ids.indexOf(n)], Number(m.args[i])])));
    });
    const desk = lightDesk();
    await desk.connect({ desk: 'eos', host: HOME, port: eos.address().port });
    const remote: Lamp = { params: ids, set: async (v, keep) => { await desk.set('101 Thru 104', v, keep); } };
    const r = await matchLamp({ lamp: remote, measure: async () => lamp.xyz() as Xyz, target: simKey(), level: false, start: at(70, ids) });
    expect(r.reached).toBe(true);
    // there is no programmer to take the values out of, and no place for an answer
    expect(desk.status().held).toEqual([]);
    expect(await desk.say('fertig')).toEqual([]);
  }, 30_000);
  it('schickt alles ein zweites Mal, aber nie alte Werte nach neuen', async () => {
    const { port, lines } = await grandMa(), desk = lightDesk(), red = () => lines.map((l) => Number(/PercentFine (\d+)/.exec(l)?.[1] ?? NaN));
    await desk.connect({ desk: 'ma3', host: HOME, port, prefix: 'gma3' });
    await desk.set('101', { ColorRGB_R: 10 });
    await desk.set('101', { ColorRGB_R: 20 });
    await sleep(400);
    expect(red()).toEqual([10, 20, 20]);
    expect(lines[0]).toMatch(/^\/gma3\/cmd ClearSelection; Fixture 101; /);
    // releasing: the values must not come back afterwards
    await desk.set('101', { ColorRGB_R: 30 });
    expect(desk.status().held).toEqual([{ fixtures: '101', attributes: ['ColorRGB_R'] }]);
    await desk.release('101', ['ColorRGB_R']);
    await sleep(400);
    expect(lines.slice(-2).map((l) => l.includes('Off Absolute Attribute "ColorRGB_R"'))).toEqual([true, true]);
    expect(desk.status().held).toEqual([]);
    // the repetition is not in the log: it is the same command
    expect(desk.status().log.filter((l) => l.kind === 'out')).toHaveLength(4);
  });
  it('gibt die Lampen zurück, wenn der Abgleich mittendrin wegfällt', async () => {
    const { port, ma } = await grandMa(), desk = lightDesk();
    await desk.connect({ desk: 'ma3', host: HOME, port });
    await desk.set('101 Thru 104', at(0), at(62));
    await vi.waitFor(() => expect(ma.programmer.get(101)).toEqual(at(0)));
    await desk.disconnect();
    await vi.waitFor(() => expect(ma.programmer.get(101)).toEqual(at(62)));
    // still connected (the app quits): the second sending of "dark" must not come after it
    await desk.connect({ desk: 'ma3', host: HOME, port });
    await desk.set('101 Thru 104', at(0), at(62));
    await desk.restore();
    await sleep(500);
    expect(ma.programmer.get(101)).toEqual(at(62));
    // finished properly there is nothing to put back
    await desk.connect({ desk: 'ma3', host: HOME, port });
    await desk.set('101 Thru 104', at(40), at(40));
    expect(desk.back.size).toBe(0);
  });
  it('zwei Gruppen zugleich: jede bekommt ihre eigenen Werte zurück', async () => {
    const { port, ma } = await grandMa(), desk = lightDesk();
    await desk.connect({ desk: 'ma3', host: HOME, port });
    await desk.set('101 Thru 102', at(0), at(62));
    await desk.set('103', at(0), at(30));
    await desk.restore('101 Thru 102');
    await sleep(400);
    expect([ma.programmer.get(101), ma.programmer.get(103)]).toEqual([at(62), at(0)]);
    await desk.restore();
    expect(desk.back.size).toBe(0);
    await vi.waitFor(() => expect(ma.programmer.get(103)).toEqual(at(30)));
  });
  it('Netz weg, während die Lampe aus ist: die Werte kommen nach', async () => {
    const { port, ma } = await grandMa(), desk = lightDesk() as LightDesk & { out: dgram.Socket };
    await desk.connect({ desk: 'ma3', host: HOME, port });
    await desk.set('101', at(0), at(62));
    await sleep(300);
    const real = desk.out.send;
    desk.out.send = ((_b: Buffer, _p: number, _h: string, cb: (e: Error) => void) => cb(new Error('send ENETUNREACH'))) as typeof real;
    await expect(desk.set('101', at(62), at(62))).rejects.toMatchObject({ code: 'send' });
    desk.out.send = real;
    await vi.waitFor(() => expect(ma.programmer.get(101)).toEqual(at(62)), 3000);
    await vi.waitFor(() => expect(desk.back.size).toBe(0));
  });
  it('eine lange Schutzliste schützt auch', async () => {
    const { port, ma } = await grandMa(), desk = lightDesk(), protect = Array.from({ length: 16 }, (_, i) => `${i * 10 + 1}-${i * 10 + 4}`).join(',');
    expect((await desk.connect({ desk: 'ma3', host: HOME, port, protect })).protect!.length).toBeGreaterThan(200);
    await expect(desk.set('101 Thru 104', at(0))).rejects.toMatchObject({ code: 'protected' });
    // not readable is not "nothing protected"
    (desk as unknown as { cfg: { protect: string } }).cfg.protect = '???';
    await expect(desk.set('9', at(0))).rejects.toMatchObject({ code: 'protected' });
    expect(ma.touched([101, 102, 103, 104])).toEqual([]);
  });
  it('merkt sich die Verbindung bis zum Trennen', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lzs-lightdesk-')), file = join(dir, 'lightdesk.json');
    open.push({ close: () => rmSync(dir, { recursive: true, force: true }) });
    const first = lightDesk({ file }), cfg = { desk: 'eos', host: HOME, port: 8000, protect: '1 Thru 8' } as const;
    await first.connect(cfg);
    await first.disconnect();
    const next = lightDesk({ file });
    await next.resume();
    expect(next.status()).toMatchObject({ connected: true, ...cfg });
    next.forget();
    expect(existsSync(file)).toBe(false);
    const last = lightDesk({ file });
    await last.resume();
    expect(last.status().connected).toBe(false);
  });
  it('zweimal zugleich verbunden: das letzte gilt, und nichts bleibt offen', async () => {
    const d = new LightDesk(), listenPort = await freePort(), c = { desk: 'ma3' as const, host: HOME, port: await freePort(), listenPort };
    await Promise.all([d.connect({ ...c, protect: '1 Thru 4' }), d.connect({ ...c, protect: '1 Thru 8' })]);
    expect(d.status()).toMatchObject({ connected: true, listening: true, listenError: '', protect: '1 Thru 8' });
    await d.disconnect();
    // the port is free again
    const s = dgram.createSocket('udp4');
    open.push(s);
    await new Promise<void>((ok, no) => { s.once('error', no); s.bind(listenPort, () => ok()); });
  });
  it('sagt, was an den Angaben nicht stimmt', async () => {
    const desk = lightDesk(), cfg = { desk: 'ma3', host: HOME, port: 8000 } as const;
    for (const [bad, code] of [[{ host: 'pult' }, 'host'], [{ port: 0 }, 'port'], [{ prefix: '/gma3' }, 'prefix'], [{ listenPort: 70_000 }, 'listen-port'], [{ protect: 'alle' }, 'protect']] as const) await expect(desk.connect({ ...cfg, ...bad })).rejects.toMatchObject({ code });
    await expect(desk.set('1', at(5))).rejects.toMatchObject({ code: 'no-desk', status: 409 });
  });

  it('Auslöser nur vom eingetragenen Pult', async () => {
    const got: unknown[] = [], port = await freePort();
    const desk = lightDesk({ onCommand: (c) => { got.push(c); } }), out = await socket();
    const fire = async (address = '/lz/match', args: (string | number)[] = ['7']) => { out.send(encodeOsc({ address, args }), port, HOME); await sleep(80); };
    const errors = () => desk.status().log.filter((l) => l.kind === 'error').map((l) => l.text);
    await desk.connect({ desk: 'ma3', host: '192.0.2.7', port: 9, listenPort: port });
    expect(desk.status().listening).toBe(true);
    await fire(); await fire();
    // what is not readable from someone else is not worth a line
    await fire('/lz/match', ['alles']);
    expect(got).toEqual([]);
    expect(errors()).toEqual(['light.match 7 from 127.0.0.1 refused, the desk is 192.0.2.7']);
    await desk.connect({ desk: 'ma3', host: HOME, port: 9, listenPort: port });
    await fire();
    expect(got).toEqual([{ cmd: 'light.match', fixtures: '7' }]);
    await fire('/lz/match', ['alles']); await fire('/lz/match', ['alles']); await fire('/lz/match', [0]); await fire('/cmd', ['Go+']);
    expect(got).toHaveLength(1);
    // each press is answered at the desk
    expect(errors().slice(1)).toEqual(Array(2).fill('light.match: only fixture numbers like 101 Thru 104, no groups: alles'));
  });
  it('sagt dem Pult, warum ein Auslöser nichts bewirkt hat', async () => {
    const { port, ma } = await grandMa(), listenPort = await freePort(), out = await socket();
    const desk = lightDesk({ onCommand: () => Promise.reject(new Error('Es läuft schon ein Abgleich.')) });
    await desk.connect({ desk: 'ma3', host: HOME, port, listenPort });
    out.send(encodeOsc({ address: '/lz/match', args: [] }), listenPort, HOME);
    await vi.waitFor(() => expect(ma.history).toEqual(['LZ Scopes: Es laeuft schon ein Abgleich.']));
    out.send(encodeOsc({ address: '/lz/match', args: ['Group 3'] }), listenPort, HOME);
    await vi.waitFor(() => expect(ma.history.at(-1)).toBe('LZ Scopes: only fixture numbers like 101 Thru 104, no groups: Group 3'));
  });
  it('onPC auf demselben Rechner: jede eigene Adresse ist das Pult, sein Port bleibt frei', async () => {
    const lan = Object.values(networkInterfaces()).flatMap((l) => l ?? []).find((i) => i.family === 'IPv4' && !i.internal)?.address ?? '127.0.0.3';
    const got: unknown[] = [], port = await freePort(), desk = lightDesk({ onCommand: (c) => { got.push(c); } }), out = await socket();
    await desk.connect({ desk: 'ma3', host: lan, port: 9, listenPort: port });
    out.send(encodeOsc({ address: '/lz/stop', args: ['1'] }), port, HOME);
    await vi.waitFor(() => expect(got).toEqual([{ cmd: 'light.stop' }]));
    // entered for both directions: sending works, but the port is left to the desk
    expect(await desk.connect({ desk: 'ma3', host: lan, port, listenPort: port })).toMatchObject({ connected: true, listening: false, listenError: expect.stringContaining(String(port)) });
    const onpc = dgram.createSocket('udp4');
    await new Promise<void>((ok, no) => { onpc.once('error', no); onpc.bind(port, () => ok()); });
    onpc.close();
  });
});

describe('Lichtpult: in der Bridge', () => {
  let bridge: { port: number; close: () => void }, dir = '';
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'lzs-lightdesk-'));
    bridge = await startBridge({ port: 0, configDir: dir, controlToken: 'geheim' });
  });
  afterAll(() => { bridge?.close(); rmSync(dir, { recursive: true, force: true }); });
  const call = (op: string, body: unknown = {}, headers: Record<string, string> = {}) => fetch(`http://${HOME}:${bridge.port}/api/lightdesk/${op}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));
  /** a window of the app; `running`: with a match of fixture 101 (`dead`: and it does not answer) */
  const appWindow = (running: boolean, { name = '', dead = false } = {}) => new Promise<{ ws: WebSocket; got: string[]; state(on: boolean, more?: object): void }>((ok, no) => {
    const ws = new WebSocket(`ws://${HOME}:${bridge.port}/control?role=app${name && `&window=${name}`}`), got: string[] = [];
    const state = (on: boolean, more = {}) => ws.send(JSON.stringify({ type: 'state', state: { lampMatch: { running: on, open: on, fixtures: '101', ...more } } }));
    ws.on('message', (d) => { const m = JSON.parse(String(d)); if (m.type !== 'command') return; got.push(m.command.cmd); if (!dead) ws.send(JSON.stringify({ type: 'result', id: m.id, ok: true })); });
    ws.on('open', () => { state(running); ok({ ws, got, state }); });
    ws.on('error', no);
    open.push({ close: () => ws.close() });
  });

  it('Auslöser gehen ans Fenster mit dem Abgleich, Stopp an alle, und ein geschlossenes Fenster gibt die Lampen zurück', async () => {
    const { port, ma } = await grandMa(), listenPort = await freePort(), out = await socket();
    // the app on this computer needs no token, other programs do
    expect((await call('connect', { desk: 'ma3', host: HOME, port, listenPort })).body).toMatchObject({ ok: true, connected: true, listening: true });
    expect((await call('set', { fixtures: '101', values: at(5) }, { 'x-forwarded-for': '192.0.2.9' })).status).toBe(401);
    expect(existsSync(join(dir, 'lightdesk.json'))).toBe(true);
    const busy = await appWindow(true), newer = await appWindow(false);
    const fire = (address: string) => out.send(encodeOsc({ address, args: [] }), listenPort, HOME);
    await sleep(100);
    fire('/lz/match');
    await vi.waitFor(() => expect(busy.got).toEqual(['light.match']));
    fire('/lz/stop');
    await vi.waitFor(() => { expect(busy.got).toEqual(['light.match', 'light.stop']); expect(newer.got).toEqual(['light.stop']); });
    busy.state(false);
    await sleep(100);
    fire('/lz/match');
    await vi.waitFor(() => expect(newer.got).toEqual(['light.stop', 'light.match']));
    busy.state(true);
    await call('set', { fixtures: '101', values: at(0), keep: at(55) });
    await vi.waitFor(() => expect(ma.programmer.get(101)).toEqual(at(0)));
    busy.ws.close();
    await vi.waitFor(() => expect(ma.programmer.get(101)).toEqual(at(55)), 5000);
    expect((await call('disconnect')).body).toMatchObject({ connected: false });
    expect(existsSync(join(dir, 'lightdesk.json'))).toBe(false);
  }, 20_000);
  it('Auslöser finden auch ein benanntes Fenster und das mit offenem Dialog, ein hängendes Fenster lässt die Lampen nicht dunkel', async () => {
    const { port, ma } = await grandMa(), listenPort = await freePort(), out = await socket();
    await call('connect', { desk: 'ma3', host: HOME, port, listenPort });
    const fire = (address: string) => out.send(encodeOsc({ address, args: [] }), listenPort, HOME);
    const dialog = await appWindow(false), studio = await appWindow(true, { name: 'studio2', dead: true }), newest = await appWindow(false);
    dialog.state(false, { open: true });
    await sleep(100);
    fire('/lz/match');
    await vi.waitFor(() => expect(studio.got).toEqual(['light.match']));
    // it hangs in the dark: Stop does not depend on it
    await call('set', { fixtures: '101', values: at(0), keep: at(55) });
    fire('/lz/stop');
    await vi.waitFor(() => expect(ma.programmer.get(101)).toEqual(at(55)), 6000);
    // … nor when it comes from Companion
    await call('set', { fixtures: '101', values: at(0), keep: at(45) });
    const stop = await fetch(`http://${HOME}:${bridge.port}/api/control`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer geheim' }, body: JSON.stringify({ cmd: 'light.stop' }) });
    expect(stop.status).toBe(504);
    await vi.waitFor(() => expect(ma.programmer.get(101)).toEqual(at(45)), 1000);
    studio.state(false);
    await sleep(100);
    fire('/lz/match');
    await vi.waitFor(() => expect(dialog.got).toEqual(['light.stop', 'light.stop', 'light.match']));
    expect(newest.got).toEqual(['light.stop', 'light.stop']);
    // a window that is gone gives back its own lamps, whatever another one is doing
    await call('set', { fixtures: '102', values: at(0), keep: at(20) });
    dialog.state(true, { fixtures: '101' });
    studio.ws.close();
    await vi.waitFor(() => expect(ma.programmer.get(102)).toEqual(at(20)), 5000);
    await call('disconnect');
  }, 25_000);
  it('Port belegt: der nächste Versuch läuft nicht doppelt an', async () => {
    const script = `const { startBridge } = await import(process.argv[1]);
      const { createServer } = await import('node:http');
      const busy = createServer().listen(0, '127.0.0.1', async () => {
        let first = ''; try { await startBridge({ port: busy.address().port, configDir: process.argv[2] }); } catch (e) { first = e.code; }
        const { port } = await startBridge({ port: 0, configDir: process.argv[2] });
        await new Promise((r) => setTimeout(r, 300));
        const s = await (await fetch('http://127.0.0.1:' + port + '/api/lightdesk')).json();
        console.log(JSON.stringify({ first, listening: s.listening, error: s.listenError, connected: s.log.filter((l) => l.text.startsWith('connected')).length }));
        process.exit(0);
      });`;
    const own = mkdtempSync(join(tmpdir(), 'lzs-lightdesk-'));
    open.push({ close: () => rmSync(own, { recursive: true, force: true }) });
    writeFileSync(join(own, 'lightdesk.json'), JSON.stringify({ desk: 'ma3', host: '192.0.2.7', port: 9, listenPort: await freePort() }));
    const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', script, pathToFileURL(join(import.meta.dirname, '../server/index.mjs')).href, own]);
    expect(JSON.parse(stdout.trim().split('\n').at(-1)!)).toEqual({ first: 'EADDRINUSE', listening: true, error: '', connected: 1 });
  }, 30_000);
  it.skipIf(process.platform === 'win32')('Bridge ohne App: Strg+C gibt die Lampen zurück', async () => {
    const { port, ma } = await grandMa(), own = mkdtempSync(join(tmpdir(), 'lzs-lightdesk-')), http = await freePort();
    open.push({ close: () => rmSync(own, { recursive: true, force: true }) });
    writeFileSync(join(own, 'lightdesk.json'), JSON.stringify({ desk: 'ma3', host: HOME, port }));
    const p = spawn(process.execPath, [join(import.meta.dirname, '../server/index.mjs'), '--port', String(http), '--config-dir', own], { stdio: 'ignore' });
    open.push({ close: () => p.kill('SIGKILL') });
    const post = () => fetch(`http://${HOME}:${http}/api/lightdesk/set`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fixtures: '101', values: at(0), keep: at(55) }) }).then((r) => r.ok);
    await vi.waitFor(async () => expect(await post()).toBe(true), { timeout: 20_000, interval: 200 });
    const gone = new Promise((r) => { p.once('exit', r); });
    p.kill('SIGINT');
    expect(await gone).toBe(130);
    await sleep(300);
    expect(ma.programmer.get(101)).toEqual(at(55));
  }, 30_000);
});
