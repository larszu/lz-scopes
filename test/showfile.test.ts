import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { followFair, followRun, levelById } from '../src/simulator/levels';
import { audienceBehind, placeRig } from '../src/simulator/rig';
import {
  IDENTITY, LIMITS, ShowfileError, inside, nativeProgram, parseMatrix, parseXml, readCameras, readGdtf, readMvr, readScene, readShowfile, zipEntries, zipRead, type ShowRig, type Vec3,
} from '../src/simulator/showfile';
import { LAMPS, lightAt, mixStage, plainPictures } from '../src/simulator/stage';
import type { Scene } from '../src/simulator/scene';

// ------------------------------------------------------------------ files made here

const text = (s: string) => new TextEncoder().encode(s);
/** A small ZIP, packed or stored. */
function zip(files: Record<string, string | Uint8Array>, pack = true, change: { method?: number; flags?: number } = {}): Uint8Array {
  const out: Buffer[] = [], dir: Buffer[] = [];
  let at = 0;
  for (const [name, content] of Object.entries(files)) {
    const raw = typeof content === 'string' ? text(content) : content, data = pack ? deflateRawSync(raw) : Buffer.from(raw), n = Buffer.from(name), method = change.method ?? (pack ? 8 : 0);
    const head = Buffer.alloc(30); head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(method, 8); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(raw.length, 22); head.writeUInt16LE(n.length, 26); head.writeUInt16LE(4, 28);
    const entry = Buffer.alloc(46); entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(change.flags ?? 0, 8); entry.writeUInt16LE(method, 10); entry.writeUInt32LE(data.length, 20); entry.writeUInt32LE(raw.length, 24); entry.writeUInt16LE(n.length, 28); entry.writeUInt32LE(at, 42);
    // the local header has an extra field that the directory does not have, as real files do
    out.push(head, n, Buffer.alloc(4), data); dir.push(entry, n); at += 30 + n.length + 4 + data.length;
  }
  const d = Buffer.concat(dir), end = Buffer.alloc(22), count = Object.keys(files).length;
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10); end.writeUInt32LE(d.length, 12); end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...out, d, end]));
}
/** The same file as some programs write it: every size and place in ZIP64 records. */
function zip64(b: Uint8Array): Uint8Array {
  const f = Buffer.from(b), end = f.length - 22, count = f.readUInt16LE(end + 10), from = f.readUInt32LE(end + 16), dir: Buffer[] = [];
  for (let p = from; p < end;) {
    const n = f.readUInt16LE(p + 28), e = Buffer.from(f.subarray(p, p + 46 + n)), x = Buffer.alloc(28);
    x.writeUInt16LE(1, 0); x.writeUInt16LE(24, 2); x.writeUInt32LE(e.readUInt32LE(24), 4); x.writeUInt32LE(e.readUInt32LE(20), 12); x.writeUInt32LE(e.readUInt32LE(42), 20);
    for (const at of [20, 24, 42]) e.writeUInt32LE(0xffffffff, at);
    e.writeUInt16LE(28, 30); dir.push(e, x); p += 46 + n;
  }
  const d = Buffer.concat(dir), rec = Buffer.alloc(56), loc = Buffer.alloc(20), last = Buffer.alloc(22, 0xff);
  rec.writeUInt32LE(0x06064b50, 0); rec.writeUInt32LE(44, 4); rec.writeUInt32LE(count, 24); rec.writeUInt32LE(count, 32); rec.writeUInt32LE(d.length, 40); rec.writeUInt32LE(from, 48);
  loc.writeUInt32LE(0x07064b50, 0); loc.writeUInt32LE(from + d.length, 8); loc.writeUInt32LE(1, 16);
  last.writeUInt32LE(0x06054b50, 0); last.writeUInt16LE(0, 20);
  return new Uint8Array(Buffer.concat([f.subarray(0, from), d, rec, loc, last]));
}
const m = (u: number[], v: number[], w: number[], o: number[]) => `<Matrix>${[u, v, w, o].map((r) => `{${r.join(',')}}`).join('')}</Matrix>`;
const flat = (o: number[]) => m([1, 0, 0], [0, 1, 0], [0, 0, 1], o);
const lamp = (name: string, matrix: string, more = '') => `<Fixture name="${name}" uuid="u-${name}">${matrix}${more}</Fixture>`;
const scene = (inner: string, layer = '') => `<?xml version="1.0"?><!-- a > b --><GeneralSceneDescription verMajor="1" verMinor="6" provider="Test"><Scene><AUXData><Symdef uuid="x"><ChildList><Fixture name="no lamp"/></ChildList></Symdef></AUXData><Layers><Layer name="L" uuid="l">${layer}<ChildList>${inner}</ChildList></Layer></Layers></Scene></GeneralSceneDescription>`;
const gdtf = (beam: string, channel = '') => zip({ 'description.xml': `<GDTF><FixtureType Name="X"><Geometries><Geometry Name="Base"><Axis Name="Yoke">${beam}</Axis></Geometry></Geometries><DMXModes><DMXMode Name="M"><DMXChannels><DMXChannel>${channel}</DMXChannel></DMXChannels></DMXMode></DMXModes></FixtureType></GDTF>` });
const near = (a: Vec3, b: readonly number[], digits = 5) => a.forEach((v, i) => expect(v, `${a} / ${b}`).toBeCloseTo(b[i], digits));
const code = async (p: Promise<unknown> | (() => unknown)) => { try { await (typeof p === 'function' ? p() : p); } catch (e) { expect(e).toBeInstanceOf(ShowfileError); return (e as ShowfileError).code; } return 'read'; };

describe('MVR: matrix', () => {
  it('rows are the axes, the place is the fourth row; no matrix is the identity', () => {
    expect(parseMatrix(undefined)).toEqual(IDENTITY);
    expect(parseMatrix(' {1,0,0}{0,1,0}\n{0,0,1}{1e3,-2.5,+3}')).toEqual([[1, 0, 0], [0, 1, 0], [0, 0, 1], [1000, -2.5, 3]]);
    for (const bad of ['{1,0,0}', '{a,0,0}{0,1,0}{0,0,1}{0,0,0}', '{1,0,0}{0,1,0}{0,0,1}{0,0,1e99}']) expect(parseMatrix(bad), bad).toBeNull();
  });

  it('a group turned by 90° takes its lamp along, place and direction', () => {
    // the group stands at (10, 0, 5) and is turned to the left around z: its x axis is the y axis outside
    const group = parseMatrix('{0,1,0}{-1,0,0}{0,0,1}{10000,0,5000}')!, own = parseMatrix('{1,0,0}{0,1,0}{0,0,1}{2000,0,1000}')!;
    expect(inside(own, group)[3]).toEqual([10000, 2000, 6000]);
  });
});

describe('MVR: scene', () => {
  // local −z points along +y and down: the lamp hangs in front and shines at the stage
  const tilt = m([1, 0, 0], [0, Math.SQRT1_2, Math.SQRT1_2], [0, -Math.SQRT1_2, Math.SQRT1_2], [0, 0, 0]);

  it('nested groups and the height of the layer are added up, the order of the tags does not matter', () => {
    const inner = `<GroupObject name="G2">${m([0, 1, 0], [-1, 0, 0], [0, 0, 1], [1000, 0, 0])}<ChildList>${lamp('A', tilt)}</ChildList></GroupObject>`;
    const rig = readScene(scene(`<GroupObject name="G1"><ChildList>${inner}</ChildList>${m([0, 1, 0], [-1, 0, 0], [0, 0, 1], [0, 2000, 3000])}</GroupObject>${lamp('B', flat([1, 2, 3]))}<Truss name="T"/>`, flat([0, 0, 500])));
    expect(rig.lamps.map((l) => l.name)).toEqual(['A', 'B']);
    // two quarter turns: +y becomes −y; the inner group stands 1 m along the y axis outside
    near(rig.lamps[0].pos, [0, 3, 3.5]); near(rig.lamps[0].dir, [0, -Math.SQRT1_2, -Math.SQRT1_2]);
    near(rig.lamps[1].pos, [0.001, 0.002, 0.503]); near(rig.lamps[1].dir, [0, 0, -1]);
    expect(rig).toMatchObject({ provider: 'Test', broken: 0, other: 1, mirrored: false });
  });

  it('reads focus points, names with entities and lamps on lamps; a broken matrix costs only that lamp', () => {
    const rig = readScene(scene(`${lamp('A &amp; &quot;B&quot; &#xFC;', flat([0, 0, 5000]), '<Focus>ABC</Focus>')}<FocusPoint uuid="abc">${flat([0, 4000, 1600])}</FocusPoint>${lamp('bad', '<Matrix>{1,2}</Matrix>')}${lamp('host', flat([1000, 0, 0]), `<ChildList>${lamp('guest', flat([1000, 0, 0]))}</ChildList>`)}`));
    expect(rig.lamps.map((l) => l.name)).toEqual(['A & "B" ü', 'host', 'guest']);
    expect(rig.lamps[0].focus).toEqual([0, 4, 1.6]); expect(rig.lamps[2].pos[0]).toBe(2); expect(rig.broken).toBe(1);
  });

  it('takes angles, pan and tilt from the embedded GDTF file, with or without the ending in the name', async () => {
    const spec = (s: string) => `<GDTFSpec>${s}</GDTFSpec>`;
    const rig = await readMvr(zip({
      'GeneralSceneDescription.xml': scene(lamp('a', flat([0, 0, 0]), spec('Make@Spot.gdtf')) + lamp('b', flat([0, 0, 0]), spec('Make@Par')) + lamp('c', flat([0, 0, 0]), spec('Broken.gdtf')) + lamp('d', flat([0, 0, 0]), spec('Missing.gdtf')) + lamp('e', flat([0, 0, 0]), spec('Empty.gdtf'))),
      'Make@Spot.gdtf': gdtf('<Beam BeamAngle="12.5" FieldAngle="20"/>', '<LogicalChannel Attribute="Pan"/>'), 'Make@Par.gdtf': gdtf('<Beam BeamAngle="30"/>', '<LogicalChannel Attribute="Dimmer"/>'),
      'Broken.gdtf': text('PK no zip'), 'Empty.gdtf': gdtf(''),
    }));
    expect(rig.lamps.map((l) => [l.beam, l.field, l.moves])).toEqual([[12.5, 20, true], [30, 25, false], [undefined, undefined, undefined], [undefined, undefined, undefined], [undefined, undefined, undefined]]);
    expect(readGdtf('<GDTF/>')).toEqual({});
  });

  it('cross-check: a file written by the export of LZ Light Planner', async () => {
    // plan: y down, metres; F1 hangs at (5, 12, 6.5) and is focused on (6.9, 4.6) on the floor
    const rig = await readMvr(new Uint8Array(readFileSync(new URL('./fixtures/light-planner.mvr', import.meta.url))));
    expect(rig.lamps).toHaveLength(12); expect(rig.mirrored).toBe(true);
    const f1 = rig.lamps[0], s = f1.pos[2] / -f1.dir[2];
    expect(f1.name).toBe('F1 Profil 26° "A" & B');
    near(f1.pos, [5, 12, 6.5]); near([f1.pos[0] + s * f1.dir[0], f1.pos[1] + s * f1.dir[1], 0], [6.9, 4.6, 0], 3);
    expect(audienceBehind(rig)).toBe(false);
    const p = placeRig(rig);
    expect(p).toMatchObject({ used: 10, aimed: 0, dark: 1, guessed: 10, spot: 'S1 Verfolger 1200' });
    // seen from the audience: F1 left in front, B4 right at the back
    expect(p.placed[0].pos[0]).toBeLessThan(-4); expect(p.placed[0].pos[1]).toBeLessThan(-4); expect(p.placed[9].pos[0]).toBeGreaterThan(2); expect(p.placed[9].pos[1]).toBeGreaterThan(3);
    expect(followFair(p.lamps)).toBe(true);
    // the same plan from the corrected export, y upstage: the same stage
    const now = await readMvr(new Uint8Array(readFileSync(new URL('./fixtures/light-planner-1.1.mvr', import.meta.url))));
    expect(now).toMatchObject({ mirrored: false, aimed: true }); near(now.lamps[0].pos, [5, -12, 6.5]);
    expect(audienceBehind(now)).toBe(false);
    const q = placeRig(now);
    expect(q).toMatchObject({ used: p.used, aimed: p.aimed, dark: p.dark, guessed: p.guessed, spot: p.spot });
    q.placed.forEach((l, i) => { expect(l).toMatchObject({ name: p.placed[i].name, state: p.placed[i].state }); near(l.pos, p.placed[i].pos); });
    q.lamps.forEach((l, i) => { const o = p.lamps[i]; expect(l).toMatchObject({ id: o.id, use: o.use, colour: o.colour }); expect(l.level).toBeCloseTo(o.level, 3); near(l.pos, o.pos); near(l.aim, o.aim); });
  });
});

describe('unusual but sound files', () => {
  it('reads ZIP64 records, also in a small file', async () => {
    const plain = zip({ 'GeneralSceneDescription.xml': scene(lamp('A', flat([1000, 2000, 3000]))), 'b.txt': 'second' }), long = zip64(plain);
    expect(zipEntries(long)).toEqual(zipEntries(plain));
    expect(new TextDecoder().decode(await zipRead(long, zipEntries(long)[1], 100))).toBe('second');
    // places far outside of the file are damage, not a crash
    const bad = Buffer.from(long); bad.writeUInt32LE(9, bad.length - 22 - 20 + 12);
    expect(() => zipEntries(new Uint8Array(bad))).toThrow(ShowfileError);
  });

  it('a lamp whose focus lies in the lamp itself keeps its own direction', () => {
    const at = (x: number): Vec3 => [x, -8, 6], dir: Vec3 = [0, 0.8, -0.6];
    const rig = { aimed: true, mirrored: false, lamps: [-3, 0, 3].map((x, i) => ({ name: `L${i}`, pos: at(x), dir, focus: at(x) })) } as unknown as ShowRig;
    const p = placeRig(rig);
    expect(p.lamps.length).toBeGreaterThan(0);
    for (const l of p.lamps) for (const v of [...l.pos, ...l.aim, l.level]) expect(Number.isFinite(v)).toBe(true);
  });
});

describe('damaged and unsuitable files', () => {
  const good = zip({ 'GeneralSceneDescription.xml': scene(lamp('A', flat([0, 0, 0]))) });

  it('names the reason instead of hanging', async () => {
    expect(await code(readMvr(good))).toBe('read');
    expect(await code(readMvr(new Uint8Array()))).toBe('zip');
    expect(await code(readMvr(text('PK and then nothing')))).toBe('zip');
    expect(await code(readMvr(zip({ 'readme.txt': 'x' })))).toBe('noScene');
    expect(await code(readMvr(gdtf('')))).toBe('gdtf');
    for (const xml of ['', '<a/>', '<GeneralSceneDescription>', '<GeneralSceneDescription><Scene></GeneralSceneDescription></Scene>', '<!-- open', '<![CDATA[ open', '<? open', '<a b="1', '<a b=1></a>', '</a>', '<>', '<a "></a>']) expect(await code(readMvr(zip({ 'GeneralSceneDescription.xml': xml }))), xml).toBe('xml');
    expect(await code(readMvr(zip({ 'GeneralSceneDescription.xml': 'x' }, true, { flags: 1 })))).toBe('zip');
    expect(await code(readMvr(zip({ 'GeneralSceneDescription.xml': 'x' }, true, { method: 12 })))).toBe('zip');
    expect(await code(readMvr(zip({ 'GeneralSceneDescription.xml': 'no deflate data' }, false, { method: 8 })))).toBe('zip');
  });

  it('every cut and many flipped bytes end in a lamp list or a named problem', async () => {
    for (let n = 0; n < good.length; n += 7) expect(await code(readMvr(good.slice(0, n))), `cut at ${n}`).toBe('zip');
    for (let i = 0; i < good.length; i += 3) {
      const b = good.slice(); b[i] ^= 0xff;
      expect(['read', 'zip', 'noScene', 'xml', 'many', 'big'], `byte ${i}`).toContain(await code(readMvr(b)));
    }
  }, 30_000);

  it('limits: unpacked size, nesting, length of a tag, number of lamps', async () => {
    const bomb = zip({ a: new Uint8Array(4_000_000) }), entry = zipEntries(bomb)[0];
    expect(bomb.length).toBeLessThan(10_000);
    expect(await code(zipRead(bomb, entry, 100_000))).toBe('big');
    expect((await zipRead(bomb, entry, 4_000_000)).length).toBe(4_000_000);
    expect(await code(() => parseXml('<g>'.repeat(5000)))).toBe('xml');
    expect(await code(() => parseXml(`<a ${'x'.repeat(LIMITS.tag)}`))).toBe('xml');
    expect(await code(() => readScene(scene(lamp('A', '').repeat(LIMITS.lamps + 1))))).toBe('many');
  });

  it('0 lamps are read as 0 lamps, the stage then only has its own followspot', async () => {
    const rig = await readMvr(zip({ 'GeneralSceneDescription.xml': scene('') }));
    expect(rig.lamps).toEqual([]);
    expect(placeRig(rig)).toMatchObject({ used: 0, dark: 0, spot: null, placed: [] });
    expect(placeRig(rig).lamps).toEqual(LAMPS.filter((l) => l.use === 'followspot'));
  });
});

describe('the rig on the simulated stage', () => {
  const down: Vec3 = [0, 0, -1], bar = (y: number, more: object = {}) => [-4, -2, 0, 2, 4].map((x) => ({ name: 'Wash', type: 'W', pos: [x, y, 7] as Vec3, dir: down, moves: true, beam: 25, field: 40, ...more }));
  const rigOf = (lamps: ShowRig['lamps']): ShowRig => ({ provider: '', lamps, broken: 0, other: 0, mirrored: false, aimed: false });
  const level = (lamps: typeof LAMPS, x: number) => lightAt(x, 99, lamps).slice(0, 2).reduce((s, b) => s + b[1], 0);

  it('moving lights hang straight down in the file: they are aimed, as bright as the built-in ones, and the exercise counts', () => {
    const p = placeRig(rigOf([...bar(-6), ...bar(5)]));
    expect(p).toMatchObject({ used: 10, aimed: 10, dark: 0, guessed: 0, spot: null });
    const peak = (l: typeof LAMPS) => Math.max(...Array.from({ length: 11 }, (_, i) => level(l, -2.4 + i * 0.5)));
    expect(peak(p.lamps) / peak(LAMPS)).toBeGreaterThan(0.9); expect(peak(p.lamps) / peak(LAMPS)).toBeLessThan(1.1);
    expect(followFair(p.lamps)).toBe(true);
    // warm on the left, cool on the right, as the exercise says
    const [l, r] = [-2.3, 2.5].map((x) => lightAt(x, 99, p.lamps).slice(0, 2).reduce((s, b) => [s[0] + b[0], s[1] + b[2]], [0, 0]));
    expect(l[0] / l[1]).toBeGreaterThan(1.2); expect(r[0] / r[1]).toBeLessThan(0.9);
  });

  it('a lamp that is focused somewhere else stays dark; without light from the front it is only practice', () => {
    const p = placeRig(rigOf([...bar(-6, { moves: false, dir: [0, -1, 0] }), ...bar(5)]));
    expect(p.used).toBe(5); expect(p.dark).toBe(5);
    expect(followFair(p.lamps)).toBe(false);
    expect(followFair(LAMPS)).toBe(true);
  });

  it('a followspot sits in the audience, turning the stage round puts front to back', () => {
    const spot = { name: 'Followspot 1', type: '', pos: [1, 20, 8] as Vec3, dir: down }, rig = rigOf([...bar(6), ...bar(-5), spot]);
    expect(audienceBehind(rig)).toBe(true);
    const p = placeRig(rig, true);
    expect(p.spot).toBe('Followspot 1'); expect(p.placed.at(-1)!.pos[1]).toBeLessThan(-15); expect(p.placed.at(-1)!.pos[0]).toBeCloseTo(-1);
    expect(placeRig(rig, false).spot).toBeNull();
    // the circle keeps its width: half the light at the same distance from its middle
    const own = LAMPS.find((l) => l.use === 'followspot')!, half = (l: typeof own) => Math.tan((l.beam * Math.PI) / 360) * Math.hypot(l.pos[0], l.pos[1], l.pos[2] - 1.45);
    expect(half(p.lamps.at(-1)!)).toBeCloseTo(half(own), 5);
  });

  it('the picture changes with the lamps, the run follows them', () => {
    const pictures = plainPictures(), make = (): Scene => ({ id: 'stage', w: 640, h: 360, data: new Float32Array(640 * 360 * 3) }), p = placeRig(rigOf([...bar(-6), ...bar(5)]));
    const a = mixStage(pictures, 12, make()).data, b = mixStage(pictures, 12, make(), LAMPS).data, c = mixStage(pictures, 12, make(), p.lamps).data;
    expect(a.every((v, i) => v === b[i])).toBe(true); expect(a.some((v, i) => Math.abs(v - c[i]) > 0.05)).toBe(true);
    const { start } = levelById('follow')!;
    expect(followRun(p.lamps).ideal(12, start).iris).not.toBe(followRun(LAMPS).ideal(12, start).iris);
  });
});

describe('camera list and the choice of the reader', () => {
  const list = { kind: 'camera-list', formatVersion: 3, app: 'multicam-planner', cameras: [{ id: 'a', label: ' Totale\n1 ', x: 1, presets: [] }, { id: 'b', label: 'Kran' }, null, { id: 'c', label: 5 }] };

  it('names from the list, from an .avplan with and without the list in it', () => {
    const names = (o: unknown) => readCameras(JSON.stringify(o)).map((c) => c.name);
    expect(names(list)).toEqual(['Totale 1', 'Kran']);
    expect(names({ kind: 'avplan', formatVersion: 1, venue: {}, domains: { cameras: { cameras: [{ label: 'old' }], cameraList: list } } })).toEqual(['Totale 1', 'Kran']);
    expect(names({ kind: 'avplan', formatVersion: 1, venue: {}, domains: { cameras: { cameras: [{ label: 'old' }] } } })).toEqual(['old']);
  });

  it('says what is wrong with the others', async () => {
    const of = (o: unknown) => code(() => readCameras(typeof o === 'string' ? o : JSON.stringify(o)));
    expect(await of('{broken')).toBe('json'); expect(await of('null')).toBe('unknown'); expect(await of({ kind: 'x' })).toBe('unknown');
    expect(await of({ ...list, formatVersion: 4 })).toBe('version'); expect(await of({ kind: 'avplan', formatVersion: 2 })).toBe('version');
    expect(await of({ ...list, cameras: {} })).toBe('json'); expect(await of({ ...list, cameras: [] })).toBe('noCameras'); expect(await of({ kind: 'avplan', formatVersion: 1, domains: { lighting: {} } })).toBe('noCameras');
  });

  it('files of other programs are named without reading them, everything else by its content', async () => {
    expect(['a.show', 'a.SHOW.GZ', 'b.c2p', 'c.vwx', 'd.shw', 'e.mvr', 'show.json'].map(nativeProgram)).toEqual(['grandma', 'grandma', 'capture', 'vectorworks', 'magicq', null, null]);
    const read = (name: string, b: Uint8Array) => readShowfile(name, b.length, async () => b);
    expect(await readShowfile('tour.c2p', 1e12, () => Promise.reject(new Error('not read')))).toEqual({ kind: 'native', program: 'capture' });
    expect(await read('renamed.zip', zip({ 'GeneralSceneDescription.xml': scene('') }))).toMatchObject({ kind: 'rig' });
    expect(await read('cams.json', text(`\ufeff${JSON.stringify(list)}`))).toMatchObject({ kind: 'cameras' });
    expect(await code(read('a.mvr', text('hello')))).toBe('zip'); expect(await code(read('a.txt', text('hello')))).toBe('unknown'); expect(await code(readShowfile('a.mvr', 1e12, async () => text('')))).toBe('big');
  });
});
