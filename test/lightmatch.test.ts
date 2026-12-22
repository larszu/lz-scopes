import { afterEach, describe, expect, it } from 'vitest';
import { DeskError } from '../src/lightmatch/desk';
import { curveOf, deltaOf, LampError, type LampMatchResult, matchLamp, solveModel, type Lamp, type LampMatchOptions, type LampValues, type Xyz } from '../src/lightmatch/engine';
import { neutralXyz, nextPicture, patchPixels, readingOf, stampOf, steadyMean } from '../src/lightmatch/measure';
import { errorText, outcome, type Run } from '../src/lightmatch/report';
import { simKey, SimLamp } from '../src/lightmatch/sim';
import { linearToSignal } from '../src/color';
import { setLang } from '../src/i18n';
import { Source } from '../src/sources';
import { Cam, type CamOptions, ledLight, Rig, RGB, type RigOptions } from './lightRig';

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

  it('erkennt die Dimmerkurve aus den Kanaltests', () => {
    const light = [0.24, 0.55, 0.07], from = 70, to = 55;
    for (const g of [1, 1.6, 2.4]) {
      const at = (v: number, i: number) => light[i] * (v / 100) ** g;
      expect(curveOf(light.map((_, i) => [from, to, at(from, i) - at(to, i)]), light.reduce((s, _, i) => s + at(from, i), 0))).toBeCloseTo(g, 2);
    }
    // taking light away shows more than there is: these channels do not add up
    expect(curveOf([[70, 55, 1], [70, 55, 1]], 0.5)).toBeNull();
  });

  it('gibt mit jedem Befehl mit, was bleiben soll, falls der Abgleich abreißt', async () => {
    const clock = fakeClock(), inner = new SimLamp(RGB, clock), log: [LampValues, LampValues][] = [];
    let best = at(70);
    const lamp: Lamp = { params: RGB, set: async (v, keep) => { log.push([{ ...v }, { ...keep }]); expect(keep).toEqual(best); await inner.set(v); } };
    const r = await matchLamp({ lamp, measure: async () => inner.xyz(), target: simKey(), level: false, start: at(70), clock, onAttempt: (t) => { if (t.best) best = t.values; } });
    expect(r.reached).toBe(true);
    // dark once at the start and once at the end, and never as what is to stay
    expect(log.filter(([v]) => Math.max(...Object.values(v)) === 0).length).toBe(2);
    for (const [, keep] of log) expect(Math.min(...Object.values(keep))).toBeGreaterThan(0);
    expect(log.at(-1)).toEqual([r.values, r.values]);
  });

  it('misst den letzten Versuch noch einmal nach', async () => {
    const clock = fakeClock(), lamp = new SimLamp(RGB, clock);
    let n = 0, before = 0, last = 0;
    await matchLamp({ lamp, measure: async () => { n++; return lamp.xyz(); }, target: simKey(), level: false, start: at(70), clock, onAttempt: () => { last = n - before; before = n; } });
    expect(last).toBeGreaterThan(5);
  });

  it('Farbe stimmt schon, Helligkeit eine Blende daneben', async () => {
    const ids = [...RGB, 'Dimmer'];
    let v = [50, 50, 50, 60];
    const go = async (Y: number, start: LampValues) => {
      const clock = fakeClock(), light = () => ledLight(v.slice(0, 3).map((x) => x / 100)).map((c) => (c * v[3]) / 100) as Xyz;
      const lamp: Lamp = { params: ids, master: 'Dimmer', set: async (x) => { v = ids.map((k) => x[k]); } };
      const r = await matchLamp({ lamp, measure: async () => light(), target: simKey(3200, Y), level: true, start, clock });
      return { ...r, off: Math.abs(deltaOf(light(), simKey(3200, Y)).ev) };
    };
    const first = await go(0.12, at(70, ids));
    expect(first.reached).toBe(true);
    // the colours are as far open as they go, so a preset of them gives the full light
    expect(first.open).toBeGreaterThan(99);
    const again = await go(0.06, first.values);
    expect(again.reached).toBe(true);
    expect(again.off).toBeLessThan(0.15);
  });

  it('Stopp wirkt sofort, auch mitten in einer langen Messung', async () => {
    const lamp = new SimLamp(RGB, fakeClock()), stop = new AbortController();
    let n = 0;
    const measure = () => { if (++n < 3) return Promise.resolve(lamp.xyz()); queueMicrotask(() => stop.abort()); return new Promise<Xyz>(() => {}); };
    const r = await matchLamp({ lamp, measure, target: simKey(), level: false, start: at(70), clock: fakeClock(), settleMs: 500, signal: stop.signal });
    expect(r).toMatchObject({ stopped: true, reached: false, values: at(70) });
    expect(lamp.sent.at(-1)).toEqual(at(70));
  });
});

// The stand-ins above are kind: no fade, a new reading each time, no camera. Here is what a real
// stage does to the loop. "Matched" may only be said when the light really is.
describe('Lampen-Abgleich: wie im echten Betrieb', () => {
  async function real(lampOpts: RigOptions = {}, camOpts: CamOptions = {}, before?: number, level = false) {
    const clock = fakeClock(), lamp = new Rig(clock, lampOpts, before), cam = new Cam(clock, lamp, camOpts), next = nextPicture(cam.seq, clock);
    const r = await matchLamp({ lamp, measure: async (anyLevel) => { await next(); return cam.measure(anyLevel); }, target: cam.reference(), level, start: at(70, lamp.params), clock })
      .then((x) => ({ ...x, code: '', value: 0 }), (e: LampError) => ({ code: e.code, value: e.value ?? 0, reached: false, stray: null, latencyMs: null, settleMs: 0 }));
    const seconds = clock.now() / 1000;
    await clock.sleep(20_000);
    // the truth: a camera on manual, without noise and without the key light, averaged over flicker
    const truth = new Cam(clock, lamp, { fps: 25, noise: 0, ambient: camOpts.ambientAt === undefined ? camOpts.ambient : 0, curve: camOpts.curve }), seen: Xyz[] = [];
    for (let i = 0; i < 60; i++) { seen.push(truth.read()); await clock.sleep(40); }
    const { duv: off, ev } = deltaOf([0, 1, 2].map((k) => seen.reduce((a, x) => a + x[k], 0) / 60) as Xyz, truth.reference());
    return { ...r, seconds, off, ev: level ? Math.abs(ev) : 0, sent: lamp.sent };
  }
  /** What the result says about the lamp although it is not "matched": the colour is right, or nearly. True? `shift` comes with a remark of its own. */
  const untrue = (r: Awaited<ReturnType<typeof real>>, level = false) => 'delta' in r && r.delta.duv <= 0.006
    && (r.off > r.delta.duv + 0.003 + (r.shift ?? 0) || (level && Math.abs(r.ev - Math.abs(r.delta.ev)) > 0.3));
  const works: Record<string, [RigOptions, CamOptions?, number?, boolean?]> = {
    'Bildverzug 1,5 s': [{}, { delay: 1500 }],
    'Bildverzug 2,7 s': [{}, { delay: 2700 }],
    'Überblendzeit 1 s': [{ fade: 1000 }],
    'Überblendzeit 3 s': [{ fade: 3000 }],
    'Lampe glättet': [{ smooth: 400 }],
    '8 Bit und steile Kurve': [{ bits: 8, curve: 2.2 }],
    'CMY-Leuchte': [{ cmy: true }],
    'Profil zählt in CMY': [{ invert: true }],
    'Profil zählt in CMY, Lampe war offen': [{ invert: true }, {}, 0],
    'Profil zählt in CMY, zehnmal so hell wie das Frontlicht': [{ invert: true, strength: 10 }],
    'Profil zählt in CMY, mit Dimmer': [{ invert: true, dimmer: true }, {}, 50, true],
    'Profil zählt in CMY, mit Dimmer und zehnmal so hell': [{ invert: true, dimmer: true, strength: 10 }, {}, 50, true],
    'Profil zählt in CMY, Dimmer blendet weich zu, während die Farben aufgehen': [{ invert: true, dimmer: true, fade: 1000, strength: 4 }, { delay: 300, ambient: 0.01 }, 100, true],
    'CMY-Leuchte mit Dimmer, zehnmal so hell': [{ cmy: true, dimmer: true, strength: 10 }, {}, 50, true],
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
    'viermal so hell wie das Frontlicht': [{ strength: 4 }],
    'zwanzigmal so hell wie das Frontlicht': [{ strength: 20 }],
    'nur ein Viertel so hell wie das Frontlicht': [{ strength: 0.25 }],
    // a usual camera curve makes every dimmer curve look steeper
    'Rec.-709-Kamera, steile Kurve, sechsmal so hell': [{ dimmer: true, curve: 2.2, strength: 6 }, { rec709: true }, 50, true],
    'Rec.-709-Kamera, steile Kurve, zehnmal so hell': [{ dimmer: true, curve: 2.4, strength: 10 }, { rec709: true }, 50, true],
    'Dimmer mit Mindestlicht': [{ dimmer: true, strength: 10, dim: (v) => (v > 0 ? 0.01 + 0.99 * v * v : 0) }, {}, 50, true],
    'Dimmer mit Mindestlicht, Farben linear': [{ dimmer: true, strength: 10, curve: 1, dim: (v) => (v > 0 ? 0.01 + 0.99 * v * v : 0) }, {}, 50, true],
    'Dimmer logarithmisch wie bei DALI': [{ dimmer: true, strength: 2.5, dim: (v) => (v > 0 ? 10 ** (3 * v - 3) : 0) }, {}, 50, true],
    'Dimmer mit Totzone': [{ dimmer: true, strength: 8, dim: (v) => Math.max(0, (v - 0.05) / 0.95) ** 1.6 }, {}, 50, true],
    'Dimmer reagiert 500 ms nach den Farben': [{ dimmer: true, strength: 4, dimLate: 500 }, {}, 50, true],
    'Farben reagieren 500 ms nach dem Dimmer': [{ dimmer: true, strength: 4, dimLate: -500 }, {}, 50, true],
  };
  for (const [name, [l, c, b, level]] of Object.entries(works)) it(`gleicht an: ${name}`, async () => {
    const r = await real(l, c, b, level);
    expect(r).toMatchObject({ code: '', reached: true });
    expect(r.off).toBeLessThanOrEqual(0.003);
    expect(r.ev).toBeLessThan(0.2);
    expect(r.seconds).toBeLessThan(60);
  });
  it('Bild kommt 5 s zu spät: dauert länger, geht aber; 10 s zu spät geht nicht', async () => {
    expect(await real({}, { delay: 5000 })).toMatchObject({ code: '', reached: true });
    expect((await real({}, { delay: 10_000 })).reached).toBe(false);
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
  const refuses: Record<string, [LampError['code'], RigOptions, CamOptions, number?, boolean?]> = {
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
    'Automatik hat sich schon angepasst und rührt sich lange nicht': ['unsteady', {}, { awb: 1500, adapted: true, awbWait: 6000 }],
    'Automatik, die im Dunkeln stillhält, und die Lampe war dunkel': ['unsteady', { latency: 135, curve: 2.29, bits: 16, invert: true, strength: 0.45, dimmer: true }, { fps: 12.5, delay: 800, noise: 0.004, awb: 390 }, 30],
    'anderes Licht geht mittendrin an': ['unsteady', {}, { ambient: 0.1, ambientAt: 3500 }],
    'Belichtung auf Automatik, die Helligkeit soll passen': ['unsteady', {}, { ae: 800 }, 50, true],
    'Belichtung auf Automatik am Anschlag, die Lampe hat kaum noch Reserve': ['unsteady', { dimmer: true, strength: 0.17 }, { ae: 200 }, 50, true],
    'Belichtung auf Automatik verfälscht den Abzug von anderem Licht': ['unsteady', { strength: 2 }, { ae: 800, ambient: 0.01 }],
    'bleibt überbelichtet, so weit die Lampe auch gedimmt wird': ['bright', { strength: 1e6, curve: 1 }, {}],
  };
  for (const [name, [code, l, c, b, level]] of Object.entries(refuses)) it(`behauptet keinen Erfolg: ${name}`, async () => {
    const r = await real(l, c, b, level);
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
      const c: CamOptions = { fps: pick(5, 12.5, 25, 30, 50, 60), delay: pick(0, 40, 100, 300, 800, 1500, 2500, 3500, 6000), noise: rnd() * 0.006, key: rnd() < 0.12, ambient: pick(0, 0, 0.01, 0.04), curve: rnd() < 0.2, rec709: i % 3 === 0,
        ...(rnd() < 0.4 ? { awb: 300 * 10 ** (rnd() * 1.8), adapted: rnd() < 0.5 } : {}), ...(rnd() < 0.06 ? { stallAt: rnd() * 8000, stallFor: pick(500, 1500, 4000, Infinity) } : {}) };
      const before = pick(0, 30, 50, 100), r = await real(l, c, before), what = `${r.code || 'reached'} ${r.off.toFixed(4)} ${JSON.stringify([l, c, before])}`;
      if (r.reached ? r.off > (c.key ? 0.005 : 0.003) : untrue(r)) wrong.push(what);
      if (c.awb || c.key || l.deaf || c.stallAt || l.loseEvery || c.delay! > 2600) continue;
      normal++;
      if (!r.reached) failed.push(what);
    }
    expect(wrong).toEqual([]);
    expect(failed).toEqual([]);
    expect(normal).toBeGreaterThan(80);
  }, 90_000);
  it('150 Zufallsfälle mit Dimmer, Helligkeit und Lampen vom Bruchteil bis zum Zwanzigfachen des Frontlichts', async () => {
    let seed = 7919;
    const rnd = () => { seed = (seed * 16_807) % 2_147_483_647; return seed / 2_147_483_647; }, pick = <T,>(...l: T[]) => l[Math.floor(rnd() * l.length)];
    const wrong: string[] = [], failed: string[] = [];
    let normal = 0;
    for (let i = 0; i < 150; i++) {
      const l: RigOptions = { latency: Math.round(rnd() * 250), curve: 1 + rnd() * 1.4, fade: pick(0, 0, 300, 1000, 2500), smooth: pick(0, 0, 0, 500), bits: pick(0, 8, 16), loseEvery: pick(0, 0, 0, 0, 7), flicker: pick(0, 0.005, 0.01), invert: rnd() < 0.3, cmy: rnd() < 0.25, strength: 0.4 * 50 ** rnd(), dimmer: true };
      const c: CamOptions = { fps: pick(12.5, 25, 30, 50, 60), delay: pick(0, 40, 100, 300, 800, 1500, 2500), noise: rnd() * 0.006, ambient: pick(0, 0, 0.01, 0.04), curve: rnd() < 0.15, rec709: i % 3 === 0,
        ...(rnd() < 0.2 ? { awb: 300 * 10 ** (rnd() * 1.8), adapted: rnd() < 0.5 } : {}), ...(rnd() < 0.2 ? { ae: 300 * 10 ** (rnd() * 1.3) } : {}) };
      const before = pick(0, 30, 50, 100), r = await real(l, c, before, true), what = `${r.code || 'reached'} ${r.off.toFixed(4)} ${r.ev.toFixed(2)} EV ${JSON.stringify([l, c, before])}`;
      if (r.reached ? r.off > 0.003 || r.ev > 0.2 : untrue(r, true)) wrong.push(what);
      // too weak for the front light: not to be had
      if (c.awb || c.ae || l.loseEvery || l.strength! < 1.6) continue;
      normal++;
      if (!r.reached) failed.push(what);
    }
    expect(wrong).toEqual([]);
    expect(failed).toEqual([]);
    expect(normal).toBeGreaterThan(30);
  }, 90_000);
  it('120 Zufallsfälle, in denen mittendrin anderes Licht angeht: weder „angeglichen“ noch „die Farbe passt“ ist falsch', async () => {
    let seed = 7;
    const rnd = () => { seed = (seed * 16_807) % 2_147_483_647; return seed / 2_147_483_647; }, pick = <T,>(...l: T[]) => l[Math.floor(rnd() * l.length)];
    const wrong: string[] = [];
    let claims = 0;
    for (let i = 0; i < 120; i++) {
      // most of them weaker than the front light: the brightness is not to be had, the colour is
      const l: RigOptions = { latency: Math.round(rnd() * 200), curve: 1 + rnd() * 1.2, fade: pick(0, 0, 300), bits: pick(0, 16), strength: 0.15 * 8 ** rnd(), dimmer: true };
      const c: CamOptions = { fps: 25, delay: pick(40, 100, 300), noise: rnd() * 0.004, ambient: pick(0.03, 0.06), ambientAt: 3000 + rnd() * 9000 };
      const r = await real(l, c, 50, true);
      if ('delta' in r && r.delta.duv <= 0.006) claims++;
      if (untrue(r, true)) wrong.push(`${r.off.toFixed(4)} ${r.ev.toFixed(2)} EV ${JSON.stringify([l, c])}`);
    }
    expect(wrong).toEqual([]);
    expect(claims).toBeGreaterThan(10);
  }, 60_000);
  it('Lichtmesser: anderes Licht, das mittendrin angeht, ist kein Treffer', async () => {
    const wrong: string[] = [];
    let ends = 0;
    for (let on = 6000; on < 50_000; on += 1500) {
      const clock = fakeClock(), lamp = new Rig(clock, {}, 50), room = simKey(6500, 0.04);
      const measure = async () => { await clock.sleep(1500); const l = lamp.light(clock.now()); return (clock.now() > on ? l.map((v, i) => v + room[i]) : l) as Xyz; };
      const r = await matchLamp({ lamp, measure, target: simKey(), level: false, start: at(70), clock, settleMs: 500 }).catch((e: LampError) => e);
      if (!(r instanceof Error)) ends = Math.max(ends, clock.now());
      await clock.sleep(5000);
      const { duv } = deltaOf(lamp.light(clock.now()), simKey());
      if (r instanceof Error ? (r as LampError).code !== 'unsteady' : r.reached && duv > 0.004 + (r.shift ?? 0)) wrong.push(`${on} ms: ${r instanceof Error ? (r as LampError).code : duv.toFixed(4)}`);
    }
    expect(wrong).toEqual([]);
    expect(ends).toBeGreaterThan(20_000);
  });
  it('schickt nichts, solange das Bild steht, und nennt Fremdlicht, Verzug und Überblendzeit', async () => {
    expect(await real({}, { stallAt: 0 })).toMatchObject({ code: 'frozen', sent: [] });
    const r = await real({ fade: 1000 }, { delay: 500, ambient: 0.05 });
    expect(r.stray).toBeGreaterThan(0.05);
    expect(r.latencyMs).toBeGreaterThan(500);
    expect(r.settleMs).toBeGreaterThan(700);
    expect(r.settleMs).toBeLessThan(1300);
  });
  it('nur das zweite Paket geht verloren', async () => {
    const clock = fakeClock(), inner = new Rig(clock), cam = new Cam(clock, inner, { delay: 100 }), next = nextPicture(cam.seq, clock);
    let n = 0;
    const lamp: Lamp = { params: RGB, set: async (v) => { if (++n !== 2) await inner.set(v); } };
    expect((await matchLamp({ lamp, measure: async (any) => { await next(); return cam.measure(any); }, target: cam.reference(), level: false, start: at(70), clock })).reached).toBe(true);
  });
  it('anderes Licht, das beim Frontlicht noch nicht an war: sagt, um wie viel es verschiebt', async () => {
    // on the surface from the first picture on, but not in the reference
    const r = await real({}, { ambient: 0.05, ambientAt: 0 });
    expect(r).toMatchObject({ code: '', reached: true });
    expect('shift' in r && r.shift).toBeGreaterThan(0.004);
  });
  it('Stopp, während die Lampe aus ist: Startwerte zurück', async () => {
    const clock = fakeClock(), lamp = new Rig(clock), stop = new AbortController();
    const r = await matchLamp({ lamp, measure: async () => lamp.light(), target: simKey(), level: false, start: at(70), clock, signal: stop.signal, onAttempt: (t) => { if (t.kind === 'dark') stop.abort(); } });
    expect(r).toMatchObject({ stopped: true, reached: false });
    expect(lamp.sent.at(-1)).toEqual(at(70));
  });
});

describe('Lampen-Abgleich: Frontlicht messen', () => {
  /** the front light over time on a camera, `key`: what it shows of the light at rest */
  const stage = (light: (t: number) => Xyz, o: CamOptions = {}) => {
    const clock = fakeClock(), cam = new Cam(clock, { light }, o), next = nextPicture(cam.seq, clock);
    const read = async (any = false) => { await next(); const c = cam.measure(any); if (!any && c[1] < 0.015) throw new LampError('dark'); return c; };
    return { clock, key: cam.reference(), go: () => steadyMean(read, { clock }) };
  };
  const times = (k: number) => simKey().map((v) => v * k) as Xyz;
  it('ruhiges Licht: in wenigen Sekunden, auch mit Rauschen und wenigen Bildern', async () => {
    for (const o of [{}, { noise: 0.01 }, { fps: 5 }, { delay: 1500 }, { fps: 60 }]) {
      const { clock, key, go } = stage(() => simKey(), o);
      expect(deltaOf(await go(), key).duv).toBeLessThan(0.0005);
      expect(clock.now()).toBeLessThan(3000);
    }
  });
  it('wartet eine Überblendung ab', async () => {
    const { clock, key, go } = stage((t) => times(Math.min(1, 0.1 + t / 3000)));
    expect(Math.abs(deltaOf(await go(), key).ev)).toBeLessThan(0.03);
    expect(clock.now()).toBeLessThan(5000);
  });
  it('sagt, wenn das Licht nicht zur Ruhe kommt, zu dunkel oder überbelichtet ist', async () => {
    await expect(stage((t) => times(0.7 + 0.3 * Math.sin(t / 700))).go()).rejects.toMatchObject({ code: 'unsteady' });
    await expect(stage(() => times(0.001)).go()).rejects.toMatchObject({ code: 'dark' });
    await expect(stage(() => times(5)).go()).rejects.toMatchObject({ code: 'clipped' });
  });
  it('Lichtmesser: zwei Messungen, die zusammenpassen', async () => {
    let n = 0;
    const read = async () => times([0.2, 0.9, 1, 1.01][n++]);
    expect((await steadyMean(read, { clock: fakeClock(), slow: true }))[1]).toBeCloseTo(0.4 * 1.005, 4);
    expect(n).toBe(4);
  });
  it('Abbrechen wirkt sofort', async () => {
    const stop = new AbortController(), p = steadyMean(() => new Promise<Xyz>(() => {}), { signal: stop.signal });
    stop.abort(new Error('halt'));
    await expect(p).rejects.toThrow('halt');
  });
});

describe('Lampen-Abgleich: was dasteht', () => {
  afterEach(() => setLang('en'));
  const d = (duv: number, ev = 0) => ({ duv, ev, du: 0, dv: 0 });
  const r: LampMatchResult = { values: {}, delta: d(0.0012), before: d(0.045), reached: true, stopped: false, dead: [], limits: [], open: 95, full: true, latencyMs: 100, settleMs: 0, stray: 0, shift: 0 };
  const run: Run = { fixtures: '101 Thru 104', target: 'das Frontlicht', level: false, dimmer: false, desk: 'ma3' };
  it('nennt Leuchten, Ziel und was als Nächstes zu tun ist', () => {
    setLang('de');
    const say = (x: Partial<LampMatchResult>, o: Partial<Run> = {}) => outcome({ ...r, ...x }, { ...run, ...o });
    expect(say({})).toBe('101 Thru 104 angeglichen an das Frontlicht: Δu′v′ 0,0450 → 0,0012. Die Werte stehen im Programmer; am Pult als Preset speichern.');
    expect(say({}, { desk: 'eos' })).toContain('101 Thru 104 Record Only Color Palette');
    // the colour pool of the grandMA3 and the colour palettes of the Eos do not take the dimmer
    expect(say({}, { dimmer: true })).toContain('All-Preset');
    expect(say({}, { desk: 'eos', dimmer: true })).toContain('101 Thru 104 Record Only Preset');
    expect(say({}, { desk: null })).not.toContain('speichern');
    expect(say({ stopped: true, reached: false })).toBe('Angehalten. Der beste Versuch bleibt auf den Lampen.');
    // stopped before anything was tried: there is no best try
    expect(say({ stopped: true, reached: false, delta: d(NaN, NaN) })).toBe('Angehalten.');
    // the colour is there, only the light is missing: that is not the lamp's colour range
    const weak = say({ reached: false, delta: d(0.001, -1.3), limits: ['Dimmer'] });
    expect(weak).toMatch(/Farbe passt .* 1,3 EV dunkler als das Frontlicht/);
    expect(weak).not.toContain('Anschlag');
    expect(weak).toContain('näher stellen');
    // the dimmer is still half closed: something else went wrong, no lamp has to be moved
    expect(say({ reached: false, delta: d(0.001, -1.3), full: false })).not.toContain('näher');
    expect(say({ reached: false, delta: d(0.004, 0.33) }, { level: true })).toMatch(/fast angeglichen.*0,3 EV heller/);
    expect(say({ reached: false, delta: d(0.004, 0.33) })).not.toContain('EV');
    expect(say({ reached: false, delta: d(0.03), limits: ['ColorRGB_B'] })).toMatch(/das Frontlicht ist nicht erreicht.*Am Anschlag: ColorRGB_B/);
    expect(say({ reached: false, delta: d(0.004) })).toContain('fast angeglichen');
    expect(say({ shift: 0.012 })).toContain('um Δu′v′ 0,012 daneben');
    expect(say({ shift: 0.002 })).not.toContain('anderes Licht');
    expect(say({ open: 41 })).toContain('steht nur bei 41 %');
    expect(say({ reached: false, delta: d(0.004), open: 6 })).toMatch(/fast angeglichen.*steht nur bei 6 %.*Dimmer/);
    expect(say({ open: 41 }, { dimmer: true })).not.toContain('41 %');
  });
  it('übersetzt jeden Fehler und sagt je Pult, was zu prüfen ist', () => {
    setLang('de');
    expect(errorText(new LampError('no-response'), 'ma3')).toContain('Enable Input');
    expect(errorText(new LampError('no-response'), 'eos')).toContain('OSC RX');
    expect(errorText(new LampError('no-response'))).toBe('Die Lampen reagieren nicht.');
    expect(errorText(new LampError('stray', 0.62), 'ma3')).toContain('(62 %)');
    expect(errorText(new LampError('unsteady'), 'ma3', true)).toMatch(/^Der Lichtmesser(?!.*Kamera)/);
    for (const code of ['dark', 'clipped', 'bright', 'no-picture', 'frozen', 'unsteady'] as const) expect(errorText(new LampError(code), 'eos')).toMatch(/^[A-ZÄÖÜ].*\.$/);
    for (const code of ['no-bridge', 'elsewhere', 'no-desk', 'protected', 'host', 'port', 'prefix', 'listen-port', 'protect']) expect(errorText(new DeskError('English sentence', code))).not.toMatch(/English|lm\./);
    expect(errorText(new DeskError('EHOSTUNREACH', 'send'))).toContain('EHOSTUNREACH');
    expect(errorText(new Error('etwas anderes'))).toBe('etwas anderes');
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
  it('die Referenz gehört zu der Kamera, wie sie beim Messen eingestellt war', () => {
    const s = new Source('stream', 'Kamera 1', { transfer: 'sdr', colorspace: '709' }), was = stampOf(s);
    s.name = 'Kamera links';
    expect(stampOf(s)).toBe(was);
    // the menus write what was the default before
    s.settings.decodeMatrix = 'auto'; s.settings.decodeRange = 'auto';
    expect(stampOf(s)).toBe(was);
    s.settings.transfer = 'slog3';
    expect(stampOf(s)).not.toBe(was);
    s.settings.transfer = 'sdr';
    expect(stampOf(s)).toBe(was);
    s.url = 'srt://192.168.0.20:9000';
    expect(stampOf(s)).not.toBe(was);
  });
  it('Messfläche bleibt im Bild', () => {
    expect(patchPixels([0.95, 0.95, 0.2, 0.2], 100, 50)).toEqual([95, 47, 100, 50]);
    expect(patchPixels([1, 1, 0, 0], 100, 50)).toEqual([99, 49, 100, 50]);
  });
});
