import dgram from 'node:dgram';
import { networkInterfaces } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { deltaOf, LampError, matchLamp, solveModel, type Lamp, type LampMatchOptions, type LampValues, type Xyz } from '../src/lightmatch/engine';
import { neutralXyz, nextPicture, patchPixels, readingOf } from '../src/lightmatch/measure';
import { simKey, SimLamp } from '../src/lightmatch/sim';
import { linearToSignal } from '../src/color';
import { fixturesText, overlaps, parseFixtures, releaseMessages, setMessages } from '../server/lightcmd.mjs';
import { decodeOsc, encodeOsc, LightDesk, triggerCommand } from '../server/lightdesk.mjs';
import { validateCommand } from '../server/control.mjs';
import { Cam, type CamOptions, FakeMa3, Rig, RGB, type RigOptions } from './lightRig';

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
      measure: async () => { if (tries >= 3) throw new LampError('no-picture'); return lamp.xyz(); } })).rejects.toMatchObject({ code: 'no-picture' });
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
    const x = solveModel([[0.01, 0.002, 0.002], [0.004, 0.008, 0.001], [0, 0.001, 0.01]], [50, 50, 50], [0.7, 0.65, 0.55], [3, 0.1, 0.1], 0.65, 0.5);
    for (const v of x) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(100); }
  });
});

// The stand-ins above are kind: no fade, a new reading each time, no camera. Here is what a real
// stage does to the loop. "Matched" may only be said when the light really is.
describe('Lampen-Abgleich: wie im echten Betrieb', () => {
  async function real(lampOpts: RigOptions = {}, camOpts: CamOptions = {}, before?: number) {
    const clock = fakeClock(), lamp = new Rig(clock, lampOpts, before), cam = new Cam(clock, lamp, camOpts), next = nextPicture(cam.seq, clock);
    const r = await matchLamp({ lamp, measure: async (anyLevel) => { await next(); return cam.measure(anyLevel); }, target: cam.reference(), level: false, start: at(70), clock })
      .then((x) => ({ ...x, code: '', value: 0 }), (e: LampError) => ({ code: e.code, value: e.value ?? 0, reached: false, stray: null, latencyMs: null, settleMs: 0 }));
    const seconds = clock.now() / 1000;
    await clock.sleep(20_000);
    // the truth: a camera on manual, without noise and without the key light, averaged over flicker
    const truth = new Cam(clock, lamp, { fps: 25, noise: 0, ambient: camOpts.ambient, curve: camOpts.curve }), seen: Xyz[] = [];
    for (let i = 0; i < 60; i++) { seen.push(truth.read()); await clock.sleep(40); }
    const off = deltaOf([0, 1, 2].map((k) => seen.reduce((a, x) => a + x[k], 0) / 60) as Xyz, truth.reference()).duv;
    return { ...r, seconds, off, sent: lamp.sent };
  }
  const works: Record<string, [RigOptions, CamOptions?, number?]> = {
    'Bildverzug 1,5 s': [{}, { delay: 1500 }],
    'Bildverzug 2,7 s': [{}, { delay: 2700 }],
    'Überblendzeit 1 s': [{ fade: 1000 }],
    'Überblendzeit 3 s': [{ fade: 3000 }],
    'Lampe glättet': [{ smooth: 400 }],
    '8 Bit und steile Kurve': [{ bits: 8, curve: 2.2 }],
    'CMY-Leuchte': [{ cmy: true }],
    'Profil zählt in CMY': [{ invert: true }],
    'Profil zählt in CMY, Lampe war offen': [{ invert: true }, {}, 0],
    'Lampe war aus': [{}, {}, 0],
    'jeder 3. Befehl geht verloren': [{ loseEvery: 3 }],
    '5 Bilder/s': [{}, { fps: 5 }],
    'Bild hängt eine Sekunde': [{}, { stallAt: 2000, stallFor: 1000 }],
    'Flimmern': [{ flicker: 0.01 }],
    'Flimmern bei 60 Bildern/s und 1,5 s Verzug': [{ flicker: 0.01, curve: 2, latency: 230, fade: 300 }, { fps: 60, delay: 1500 }],
    'Flimmern bei 12,5 Bildern/s': [{ flicker: 0.01, bits: 8 }, { fps: 12.5, noise: 0.004 }, 0],
    'Rauschen': [{}, { noise: 0.01 }],
    'Umgebungslicht': [{}, { ambient: 0.03 }],
    'Kamerakennlinie anders als angegeben': [{}, { curve: true }],
  };
  for (const [name, [l, c, b]] of Object.entries(works)) it(`gleicht an: ${name}`, async () => {
    const r = await real(l, c, b);
    expect(r).toMatchObject({ code: '', reached: true });
    expect(r.off).toBeLessThanOrEqual(0.003);
    expect(r.seconds).toBeLessThan(50);
  });
  it('Bicolor-Lampe: so nah, wie warm und kalt zusammen kommen', async () => {
    const clock = fakeClock(), ids = ['Warm', 'Cold'], warm = simKey(2700, 0.5), cold = simKey(6500, 0.6);
    let v = [50, 50];
    const lamp: Lamp = { params: ids, set: async (x) => { v = ids.map((k) => x[k]); } };
    const cam = new Cam(clock, { light: () => [0, 1, 2].map((k) => warm[k] * (v[0] / 100) ** 1.5 + cold[k] * (v[1] / 100) ** 1.5 + 0.002) as Xyz }), next = nextPicture(cam.seq, clock);
    const r = await matchLamp({ lamp, measure: async (any) => { await next(); return cam.measure(any); }, target: cam.reference(), level: false, start: at(70, ids), clock });
    // the mix of two whites lies a little beside the front light's 3200 K, no value gets closer
    expect(r.before.duv).toBeGreaterThan(0.015);
    expect(r.delta.duv).toBeLessThan(0.012);
    expect(v[0]).toBeGreaterThan(v[1] * 2);
  });
  it('Alltagsfall in wenigen Sekunden', async () => {
    const r = await real({}, { delay: 100 });
    expect(r).toMatchObject({ code: '', reached: true });
    expect(r.seconds).toBeLessThan(8);
  });
  const refuses: Record<string, [LampError['code'], RigOptions, CamOptions, number?]> = {
    'Frontlicht noch an': ['stray', {}, { key: true }],
    'nur das Frontlicht leuchtet, am Pult kommt nichts an': ['no-response', { deaf: true }, { key: true }, 0],
    'am Pult kommt nichts an': ['no-response', { deaf: true }, {}],
    'Bild bleibt mittendrin stehen': ['frozen', {}, { stallAt: 2000 }],
    'Weißabgleich auf Automatik, schnell': ['unsteady', {}, { awb: 1500 }],
    'Weißabgleich auf Automatik, langsam': ['unsteady', {}, { awb: 6000 }],
    'Automatik hat sich schon angepasst, schnell': ['unsteady', {}, { awb: 1500, adapted: true }],
    'Automatik, so schnell wie das Bild': ['unsteady', { flicker: 0.01, invert: true, curve: 2 }, { awb: 400, adapted: true, fps: 5 }, 0],
    'Automatik hat sich schon angepasst, langsam': ['unsteady', {}, { awb: 6000, adapted: true }],
    'Automatik hat sich schon angepasst, sehr langsam': ['unsteady', { flicker: 0.01, fade: 300 }, { awb: 17_000, adapted: true, delay: 1500 }, 100],
    'Automatik, lange Überblendung und Verzug': ['unsteady', { cmy: true, fade: 2500 }, { awb: 2900, delay: 2500, fps: 50 }, 30],
    'Bildverzug 5 s': ['unsteady', {}, { delay: 5000 }],
  };
  for (const [name, [code, l, c, b]] of Object.entries(refuses)) it(`behauptet keinen Erfolg: ${name}`, async () => {
    const r = await real(l, c, b);
    expect(r.code).toBe(code);
    if (code === 'stray') expect(r.value).toBeGreaterThan(0.33);
    // the lamp never stays dark, whatever went wrong
    expect(Math.max(...Object.values(r.sent.at(-1)!))).toBeGreaterThan(0);
  });
  it('400 Zufallsfälle: nie „angeglichen“, wenn es nicht stimmt, und die normalen gelingen', async () => {
    let seed = 20_261_222;
    const rnd = () => { seed = (seed * 16_807) % 2_147_483_647; return seed / 2_147_483_647; }, pick = <T,>(...l: T[]) => l[Math.floor(rnd() * l.length)];
    const wrong: string[] = [], failed: string[] = [];
    let normal = 0;
    for (let i = 0; i < 400; i++) {
      const l: RigOptions = { latency: Math.round(rnd() * 250), curve: 1 + rnd() * 1.4, fade: pick(0, 0, 300, 1000, 2500), smooth: pick(0, 0, 0, 500), bits: pick(0, 8, 16), loseEvery: pick(0, 0, 0, 4, 7), flicker: pick(0, 0.005, 0.01), invert: rnd() < 0.12, cmy: rnd() < 0.12, deaf: rnd() < 0.04 };
      const c: CamOptions = { fps: pick(5, 12.5, 25, 30, 50, 60), delay: pick(0, 40, 100, 300, 800, 1500, 2500, 3500, 6000), noise: rnd() * 0.006, key: rnd() < 0.12, ambient: pick(0, 0, 0.01, 0.04), curve: rnd() < 0.2,
        ...(rnd() < 0.4 ? { awb: 300 * 10 ** (rnd() * 1.8), adapted: rnd() < 0.5 } : {}), ...(rnd() < 0.06 ? { stallAt: rnd() * 8000, stallFor: pick(500, 1500, 4000, Infinity) } : {}) };
      const before = pick(0, 30, 50, 100), r = await real(l, c, before), what = `${r.code || 'reached'} ${r.off.toFixed(4)} ${JSON.stringify([l, c, before])}`;
      if (r.reached && r.off > (c.key ? 0.005 : 0.003)) wrong.push(what);
      if (c.awb || c.key || l.deaf || c.stallAt || l.loseEvery || c.delay! > 2600) continue;
      normal++;
      if (!r.reached) failed.push(what);
    }
    expect(wrong).toEqual([]);
    expect(failed).toEqual([]);
    expect(normal).toBeGreaterThan(80);
  }, 60_000);
  it('schickt nichts, solange das Bild steht, und nennt Fremdlicht, Verzug und Überblendzeit', async () => {
    expect(await real({}, { stallAt: 0 })).toMatchObject({ code: 'frozen', sent: [] });
    const r = await real({ fade: 1000 }, { delay: 500, ambient: 0.05 });
    expect(r.stray).toBeGreaterThan(0.05);
    expect(r.latencyMs).toBeGreaterThan(500);
    expect(r.settleMs).toBeGreaterThan(700);
    expect(r.settleMs).toBeLessThan(1300);
  });
  it('Stopp, während die Lampe aus ist: Startwerte zurück', async () => {
    const clock = fakeClock(), lamp = new Rig(clock), stop = new AbortController();
    const r = await matchLamp({ lamp, measure: async () => lamp.light(), target: simKey(), level: false, start: at(70), clock, signal: stop.signal, onAttempt: (t) => { if (t.kind === 'dark') stop.abort(); } });
    expect(r).toMatchObject({ stopped: true, reached: false });
    expect(lamp.sent.at(-1)).toEqual(at(70));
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
      { address: '/gma3/cmd', args: ['ClearSelection; Fixture 101 Thru 104; Attribute "ColorRGB_R" At Absolute PercentFine 50.35; Attribute "ColorRGB_G" At Absolute PercentFine 7.00'] },
    ]);
    expect(setMessages('eos', '1 + 3', { red: 50, green: 7.126, intens: 80 })).toEqual([1, 3].flatMap((n) => [
      { address: `/eos/chan/${n}/param/red/green`, args: [50, 7.13] }, { address: `/eos/chan/${n}/intens`, args: [80] }]));
    expect(releaseMessages('ma3', '5', ['ColorRGB_R'])).toEqual([{ address: '/cmd', args: ['ClearSelection; Fixture 5; Off Attribute "ColorRGB_R"'] }]);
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
    const lamp = new SimLamp(RGB, clock, { latency: 60 }), ma = await socket(), lines: string[] = [], grandma = new FakeMa3([1, 5, 101, 102, 103, 104]);
    ma.on('message', (b) => {
      const line = String(decodeOsc(b)!.args[0]);
      lines.push(line);
      grandma.exec(line);
      void lamp.set(grandma.programmer.get(101)!);
      grandma.exec('Fixture 1 + 5');
    });
    const desk = new LightDesk();
    open.push({ close: () => desk.disconnect() });
    await desk.connect({ desk: 'ma3', host: '127.0.0.1', port: ma.address().port, protect: '1 Thru 8' });
    const remote: Lamp = { params: RGB, set: async (v) => { await desk.set('101 Thru 104', v); } };
    const r = await matchLamp({ lamp: remote, measure: async () => lamp.xyz() as Xyz, target: simKey(), level: false, start: at(70) });
    expect(r.reached).toBe(true);
    expect(grandma.touched([1, 5])).toEqual([]);
    expect(grandma.errors).toEqual([]);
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
    await desk.connect({ desk: 'ma3', host: '192.0.2.7', port: 9, listenPort: port });
    expect(desk.status().listening).toBe(true);
    await fire(); await fire();
    expect(got).toEqual([]);
    expect(desk.status().log.filter((l) => l.kind === 'error').map((l) => l.text)).toEqual(['light.match 7 from 127.0.0.1 refused, the desk is 192.0.2.7']);
    await desk.connect({ desk: 'ma3', host: '127.0.0.1', port: 9, listenPort: port });
    await fire();
    expect(got).toEqual([{ cmd: 'light.match', fixtures: '7' }]);
  });
  it('onPC auf demselben Rechner: jede eigene Adresse ist das Pult, sein Port bleibt frei', async () => {
    const lan = Object.values(networkInterfaces()).flatMap((l) => l ?? []).find((i) => i.family === 'IPv4' && !i.internal)?.address ?? '127.0.0.3';
    const got: unknown[] = [], free = await socket(), port = free.address().port;
    free.close(); open.pop();
    const desk = new LightDesk({ onCommand: (c) => { got.push(c); } }), out = await socket();
    open.push({ close: () => desk.disconnect() });
    await desk.connect({ desk: 'ma3', host: lan, port: 9, listenPort: port });
    out.send(encodeOsc({ address: '/lz/stop', args: ['1'] }), port, '127.0.0.1');
    await vi.waitFor(() => expect(got).toEqual([{ cmd: 'light.stop' }]));
    // entered for both directions: sending works, but the port is left to the desk
    expect(await desk.connect({ desk: 'ma3', host: lan, port, listenPort: port })).toMatchObject({ connected: true, listening: false, listenError: expect.stringContaining(String(port)) });
    const onpc = dgram.createSocket('udp4');
    await new Promise<void>((ok, no) => { onpc.once('error', no); onpc.bind(port, () => ok()); });
    onpc.close();
  });
});
