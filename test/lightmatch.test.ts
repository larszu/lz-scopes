import dgram from 'node:dgram';
import { afterEach, describe, expect, it } from 'vitest';
import { deltaOf, LampError, matchLamp, solveModel, type Lamp, type LampMatchOptions, type LampValues, type Xyz } from '../src/lightmatch/engine';
import { neutralXyz, patchPixels, readingOf } from '../src/lightmatch/measure';
import { simKey, SimLamp } from '../src/lightmatch/sim';
import { linearToSignal } from '../src/color';
import { fixturesText, overlaps, parseFixtures, releaseMessages, setMessages } from '../server/lightcmd.mjs';
import { decodeOsc, encodeOsc, LightDesk, triggerCommand } from '../server/lightdesk.mjs';
import { validateCommand } from '../server/control.mjs';

const RGB = ['ColorRGB_R', 'ColorRGB_G', 'ColorRGB_B'];
const at = (v: number, ids = RGB) => Object.fromEntries(ids.map((k) => [k, v]));
const fakeClock = () => { let t = 0; return { now: () => t, sleep: (ms: number) => { t += ms; return Promise.resolve(); } }; };

function run(lampOpts: ConstructorParameters<typeof SimLamp>[2], o: Partial<LampMatchOptions> = {}, ids = RGB) {
  const clock = fakeClock(), lamp = new SimLamp(ids, clock, lampOpts);
  const p = matchLamp({ lamp, measure: async () => lamp.xyz(), target: simKey(), level: false, start: at(70, ids), clock, ...o });
  return { lamp, clock, p };
}

describe('Lampen-Abgleich: Regelschleife', () => {
  for (const [name, o] of Object.entries({
    'lineare Leuchte': { curve: 1, noise: 0 },
    'Dimmerkurve und Rauschen': { curve: 1.6, noise: 0.004 },
    'steile Kurve, 600 ms Verzug': { curve: 2.2, latency: 600 },
  })) it(`trifft das Kunstlicht: ${name}`, async () => {
    const { p, lamp, clock } = run(o);
    const r = await p;
    expect(r.reached).toBe(true);
    expect(r.delta.duv).toBeLessThanOrEqual(0.002);
    expect(r.before.duv).toBeGreaterThan(0.03);
    // what the lamp shows at the end is the result, not some probe step
    await clock.sleep(2000);
    expect(deltaOf(lamp.xyz(), simKey()).duv).toBeLessThan(0.003);
    expect(lamp.sent.at(-1)).toEqual(r.values);
    if ('latency' in o) expect(r.latencyMs).toBeGreaterThanOrEqual(600);
  });

  it('gleicht mit Dimmer auch die Helligkeit an', async () => {
    const { p } = run({}, { level: true, target: simKey(5600, 0.2) }, [...RGB, 'Dimmer']);
    const r = await p;
    expect(r.reached).toBe(true);
    expect(Math.abs(r.delta.ev)).toBeLessThanOrEqual(0.1);
  });

  it('nimmt vier Farbkanäle und meldet einen, der nichts bewirkt', async () => {
    expect((await run({}, {}, [...RGB, 'ColorRGB_W']).p).reached).toBe(true);
    const r = await run({ dead: ['ColorRGB_W'] }, {}, [...RGB, 'ColorRGB_W']).p;
    expect(r.dead).toEqual(['ColorRGB_W']);
    expect(r.reached).toBe(true);
  });

  it('sagt, wenn die Leuchte gar nicht reagiert', async () => {
    await expect(run({ dead: RGB }).p).rejects.toMatchObject({ code: 'no-response' });
  });

  it('nennt den Anschlag, wenn die Farbe außerhalb des Leuchtenfarbraums liegt', async () => {
    const r = await run({}, { target: [0.1, 0.4, 0.0001] }).p;
    expect(r.reached).toBe(false);
    expect(r.limits).toContain('ColorRGB_B');
  });

  it('lässt nach Stopp und nach einem Messfehler den besten Versuch stehen', async () => {
    const stop = new AbortController();
    let bestValues: LampValues = {};
    const a = run({}, { signal: stop.signal, onAttempt: (t) => { if (t.best) bestValues = t.values; if (t.n === 5) stop.abort(); } });
    const r = await a.p;
    expect(r.stopped).toBe(true);
    expect(r.values).toEqual(bestValues);
    expect(a.lamp.sent.at(-1)).toEqual(bestValues);

    const clock = fakeClock(), lamp = new SimLamp(RGB, clock);
    let tries = 0, best: LampValues = {};
    await expect(matchLamp({ lamp, target: simKey(), level: false, start: at(70), clock,
      onAttempt: (t) => { tries = t.n; if (t.best) best = t.values; },
      measure: async () => { if (tries >= 3) throw new LampError('clipped'); return lamp.xyz(); } })).rejects.toMatchObject({ code: 'clipped' });
    expect(lamp.sent.at(-1)).toEqual(best);
  });

  it('langsames Messgerät: feste Wartezeit, eine Messung je Schritt', async () => {
    let n = 0;
    const clock = fakeClock(), lamp = new SimLamp(RGB, clock, { latency: 300 });
    const r = await matchLamp({ lamp, target: simKey(), level: false, start: at(70), clock, settleMs: 600, measure: async () => { n++; return lamp.xyz(); } });
    expect(r.reached).toBe(true);
    expect(n).toBeLessThan(20);
  });

  it('Modell bleibt in 0…100 %', () => {
    const x = solveModel([[0.01, 0.002, 0.002], [0.004, 0.008, 0.001], [0, 0.001, 0.01]], [50, 50, 50], [0.7, 0.65, 0.55], [3, 0.1, 0.1], false);
    for (const v of x) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(100); }
  });
});

describe('Lampen-Abgleich: Messfläche', () => {
  const space = { transfer: 'sdr', gamut: '709', hlgLw: 1000 } as const;
  const fill = (c: number[], n = 100) => Array.from({ length: n * 3 }, (_, i) => c[i % 3]);
  it('neutrales Grau trifft das Kamera-Weiß, Übersteuerung und Schwarz werden erkannt', () => {
    const g = readingOf(fill([0.6, 0.6, 0.6]), space);
    expect(deltaOf(g.xyz, neutralXyz(space)).duv).toBeLessThan(1e-6);
    expect(g.clipped || g.dark).toBe(false);
    expect(readingOf(fill([1, 0.7, 0.6]), space).clipped).toBe(true);
    expect(readingOf(fill([0.03, 0.03, 0.03]), space).dark).toBe(true);
    const warm = readingOf(fill(linearToSignal([0.5, 0.4, 0.3], 'sdr')), space);
    expect(deltaOf(warm.xyz, neutralXyz(space)).du).toBeGreaterThan(0);
  });
  it('Messfläche bleibt im Bild', () => {
    expect(patchPixels([0.95, 0.95, 0.2, 0.2], 100, 50)).toEqual([95, 47, 100, 50]);
    expect(patchPixels([1, 1, 0, 0], 100, 50)).toEqual([99, 49, 100, 50]);
  });
});

describe('Lichtpult: Befehle', () => {
  it('liest Leuchtennummern und erkennt Überschneidungen', () => {
    expect(fixturesText(parseFixtures('101 thru 104, 110')!)).toBe('101 Thru 104 + 110');
    expect(parseFixtures('8-5')).toEqual([[5, 8]]);
    for (const bad of ['', '101; Delete Cue 1', 'Thru', '1 Thru', '0', 'Group 3', '1.5', 5]) expect(parseFixtures(bad)).toBeNull();
    expect(overlaps(parseFixtures('1 Thru 8')!, parseFixtures('8 Thru 9')!)).toBe(true);
    expect(overlaps(parseFixtures('1 Thru 8')!, parseFixtures('9')!)).toBe(false);
  });
  it('grandMA3 und Eos', () => {
    expect(setMessages('ma3', '101 thru 104', { ColorRGB_R: 50.349, ColorRGB_G: 7 }, 'gma3')).toEqual([
      { address: '/gma3/cmd', args: ['Fixture 101 Thru 104'] },
      { address: '/gma3/cmd', args: ['Attribute "ColorRGB_R" At Absolute PercentFine 50.35'] },
      { address: '/gma3/cmd', args: ['Attribute "ColorRGB_G" At Absolute PercentFine 7.00'] },
    ]);
    expect(setMessages('eos', '1 + 3', { red: 50 }).map((m) => m.address)).toEqual(['/eos/chan/1/param/red', '/eos/chan/3/param/red']);
    expect(releaseMessages('ma3', '5', ['ColorRGB_R'])[1].args).toEqual(['Off Attribute "ColorRGB_R"']);
  });
  it('lässt keinen freien Text zum Pult', () => {
    expect(() => setMessages('ma3', '1', { 'X" At 5; Delete Cue 1': 5 })).toThrow(/not allowed/);
    expect(() => setMessages('ma3', '1', { ColorRGB_R: 101 })).toThrow();
    expect(() => setMessages('ma3', '1', { ColorRGB_R: '5; Off' as unknown as number })).toThrow();
    expect(() => setMessages('eos', '1 Thru 9999', { red: 5 })).toThrow(/at most/);
  });
  it('OSC hin und zurück, Auslöser', () => {
    for (const m of [{ address: '/cmd', args: ['Fixture 1'] }, { address: '/abc', args: ['abcd', 0.5] }, { address: '/abcd', args: [] }]) expect(decodeOsc(encodeOsc(m))).toEqual(m);
    expect(encodeOsc({ address: '/cmd', args: ['abc'] }).length % 4).toBe(0);
    expect(decodeOsc(Buffer.from('kaputt'))).toBeNull();
    expect(triggerCommand({ address: '/gma3/lz/match', args: ['101 thru 104'] })).toEqual({ cmd: 'light.match', fixtures: '101 Thru 104' });
    expect(triggerCommand({ address: '/lz/match', args: [] })).toEqual({ cmd: 'light.match' });
    expect(triggerCommand({ address: '/lz/match', args: ['alles'] })).toBeNull();
    expect(triggerCommand({ address: '/xlz/match', args: [] })).toBeNull();
    expect(validateCommand({ cmd: 'light.match', fixtures: '1 thru 4' })).toEqual({ ok: true, command: { cmd: 'light.match', fixtures: '1 Thru 4' } });
    expect(validateCommand({ cmd: 'light.match', fixtures: 'Delete' }).ok).toBe(false);
  });
});

describe('Lichtpult: über echtes UDP', () => {
  const open: { close(): unknown }[] = [];
  afterEach(async () => { for (const c of open.splice(0)) await c.close(); });
  const socket = () => new Promise<dgram.Socket>((ok) => { const s = dgram.createSocket('udp4'); s.bind(0, '127.0.0.1', () => ok(s)); open.push({ close: () => s.close() }); });

  it('nachgebautes grandMA3 mit simulierter Leuchte wird angeglichen, geschützte Leuchten nicht', async () => {
    const clock = { now: () => performance.now(), sleep: (ms: number) => new Promise<void>((r) => { setTimeout(r, ms); }) };
    const lamp = new SimLamp(RGB, clock, { latency: 60 }), ma = await socket(), lines: string[] = [];
    let selected = '';
    ma.on('message', (b) => {
      const line = String(decodeOsc(b)!.args[0]);
      lines.push(line);
      const f = /^Fixture (.+)$/.exec(line), v = /^Attribute "(\w+)" At Absolute PercentFine ([\d.]+)$/.exec(line);
      if (f) selected = f[1];
      if (v && selected === '101 Thru 104') void lamp.set({ [v[1]]: Number(v[2]) });
    });
    const desk = new LightDesk();
    open.push({ close: () => desk.disconnect() });
    await desk.connect({ desk: 'ma3', host: '127.0.0.1', port: ma.address().port, protect: '1 Thru 8' });
    const remote: Lamp = { params: RGB, set: async (v) => { await desk.set('101 Thru 104', v); } };
    const r = await matchLamp({ lamp: remote, measure: async () => lamp.xyz() as Xyz, target: simKey(), level: false, start: at(70) });
    expect(r.reached).toBe(true);
    const n = lines.length;
    expect(() => desk.set('5 Thru 101', at(50))).toThrow(/Protected/);
    await clock.sleep(50);
    expect(lines.length).toBe(n);
    expect(desk.status().log.filter((l) => l.kind === 'out').length).toBeGreaterThan(0);
  }, 30_000);

  it('Auslöser nur vom eingetragenen Pult', async () => {
    const got: unknown[] = [], free = await socket(), port = free.address().port;
    free.close(); open.pop();
    const desk = new LightDesk({ onCommand: (c) => { got.push(c); } }), out = await socket();
    open.push({ close: () => desk.disconnect() });
    const fire = async () => { out.send(encodeOsc({ address: '/lz/match', args: ['7'] }), port, '127.0.0.1'); await new Promise((r) => { setTimeout(r, 80); }); };
    await desk.connect({ desk: 'ma3', host: '127.0.0.2', port: 9, listenPort: port });
    expect(desk.status().listening).toBe(true);
    await fire();
    expect(got).toEqual([]);
    await desk.connect({ desk: 'ma3', host: '127.0.0.1', port: 9, listenPort: port });
    await fire();
    expect(got).toEqual([{ cmd: 'light.match', fixtures: '7' }]);
  });
});
