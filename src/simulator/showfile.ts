// Shading simulator: reads show files of other programs. No DOM (test/showfile.test.ts).
//
// Lamps come from MVR (My Virtual Rig, DIN SPEC 15801), the exchange format that lighting consoles, CAD
// programs and visualisers share: a ZIP with GeneralSceneDescription.xml and the GDTF files of the
// fixtures. Camera names come from the camera list of LZ MultiCam Planner (JSON) or from its .avplan.
//
// MVR matrix (spec, "Node Definition: Matrix"): right-handed, z up, millimetres, four rows u, v, w, o –
// the axes of the object in its parent and its place. A point p in the object lies at p·(u,v,w) + o in the
// parent. A GDTF beam shines along −z of its fixture (GDTF spec, "Beam"), so the direction is −w.
//
// The files are not trusted: every length, count and depth has a limit, and nothing here waits or loops on
// damaged data. What goes wrong is a ShowfileError; the page turns its code into a sentence.

export type Vec3 = readonly [number, number, number];

export type ShowfileProblem = 'big' | 'zip' | 'noScene' | 'xml' | 'many' | 'gdtf' | 'json' | 'version' | 'noCameras' | 'unknown';
export class ShowfileError extends Error {
  readonly code: ShowfileProblem;
  constructor(code: ShowfileProblem, detail = '') { super(detail ? `${code}: ${detail}` : code); this.name = 'ShowfileError'; this.code = code; }
}
const fail = (code: ShowfileProblem, detail = ''): never => { throw new ShowfileError(code, detail); };

const MB = 2 ** 20;
export const LIMITS = {
  /** the file itself; entries of the ZIP */
  file: 400 * MB, entries: 20_000,
  /** unpacked: scene, one GDTF file, its description, all GDTF files together */
  scene: 64 * MB, gdtf: 64 * MB, description: 24 * MB, gdtfAll: 256 * MB,
  json: 64 * MB,
  /** nesting and number of XML elements, length of one tag, fixtures, fixture types, cameras */
  depth: 100, elements: 3_000_000, tag: 64 * 1024, lamps: 5000, types: 300, cameras: 500,
};

// ------------------------------------------------------------------ ZIP

export interface ZipEntry { name: string; method: number; from: number; packed: number }

export function zipEntries(b: Uint8Array): ZipEntry[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), n = b.length, out: ZipEntry[] = [];
  let end = -1;
  // the end record is at the back, behind it at most a comment of 64 KiB
  for (let i = n - 22; i >= 0 && i >= n - 22 - 0xffff; i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) fail('zip', 'no directory');
  let count = v.getUint16(end + 10, true), p = v.getUint32(end + 16, true);
  const text = new TextDecoder(), long = (at: number) => (at + 8 > n ? fail('zip', 'directory') : v.getUint32(at, true) + v.getUint32(at + 4, true) * 2 ** 32);
  // ZIP64: some programs write it for small files as well; the real numbers are in a record of its own
  if (end >= 20 && v.getUint32(end - 20, true) === 0x07064b50) {
    const at = long(end - 12);
    if (at + 56 > n || v.getUint32(at, true) !== 0x06064b50) fail('zip', 'directory');
    count = long(at + 32); p = long(at + 48);
  }
  if (count > LIMITS.entries) fail('many', 'entries');
  for (let i = 0; i < count; i++) {
    if (p + 46 > n || v.getUint32(p, true) !== 0x02014b50) fail('zip', 'directory');
    const flags = v.getUint16(p + 8, true), method = v.getUint16(p + 10, true), nameLen = v.getUint16(p + 28, true);
    let packed = v.getUint32(p + 20, true), local = v.getUint32(p + 42, true);
    // sizes that do not fit are all ones here and stand in the extra field 1, in this order: size, packed, place
    if (packed === 0xffffffff || local === 0xffffffff) for (let x = p + 46 + nameLen, stop = Math.min(n - 4, x + v.getUint16(p + 30, true)); x < stop; x += 4 + v.getUint16(x + 2, true)) {
      if (v.getUint16(x, true) !== 1) continue;
      let at = x + 4; if (v.getUint32(p + 24, true) === 0xffffffff) at += 8;
      if (packed === 0xffffffff) { packed = long(at); at += 8; }
      if (local === 0xffffffff) local = long(at);
      break;
    }
    if (p + 46 + nameLen > n || local + 30 > n) fail('zip', 'directory');
    const name = text.decode(b.subarray(p + 46, p + 46 + nameLen));
    // the extra field of the local header may have another length than the one in the directory
    const from = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    if (from + packed > n) fail('zip', 'cut off');
    out.push({ name, method: flags & 1 ? -1 : method, from, packed });
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out;
}

/** Unpacks one entry, but never more than `limit` bytes: the size in the file may be a lie. */
export async function zipRead(b: Uint8Array, e: ZipEntry, limit: number): Promise<Uint8Array> {
  const raw = b.subarray(e.from, e.from + e.packed);
  if (e.method === 0) return raw.length > limit ? fail('big', e.name) : raw;
  if (e.method !== 8) fail('zip', e.method < 0 ? 'encrypted' : `method ${e.method}`);
  const packer = new DecompressionStream('deflate-raw'), w = packer.writable.getWriter(), r = packer.readable.getReader(), parts: Uint8Array[] = [];
  // errors of the writing side arrive at the reading side as well
  void w.write(raw as Uint8Array<ArrayBuffer>).catch(() => {}); void w.close().catch(() => {});
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await r.read();
      if (done) break;
      size += value.length;
      if (size > limit) { void r.cancel().catch(() => {}); fail('big', e.name); }
      parts.push(value);
    }
  } catch (err) { throw err instanceof ShowfileError ? err : new ShowfileError('zip', e.name); }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of parts) { out.set(c, at); at += c.length; }
  return out;
}

const decode = (b: Uint8Array) => new TextDecoder(b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : 'utf-8').decode(b);

// ------------------------------------------------------------------ XML

export interface XmlEl { tag: string; attrs: Record<string, string>; kids: XmlEl[]; text: string }

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = (s: string) => (s.includes('&') ? s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|\w{2,4});/gi, (all, e: string) => {
  if (e[0] !== '#') return ENTITY[e] ?? all;
  const c = e[1] === 'x' || e[1] === 'X' ? Number.parseInt(e.slice(2), 16) : Number.parseInt(e.slice(1), 10);
  return c <= 0x10ffff ? String.fromCodePoint(c) : all;
}) : s);

function attributes(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; ;) {
    const eq = s.indexOf('=', i);
    if (eq < 0) return out;
    let q = eq + 1;
    while (s[q] === ' ' || s[q] === '\t' || s[q] === '\n' || s[q] === '\r') q++;
    const end = s[q] === '"' || s[q] === "'" ? s.indexOf(s[q], q + 1) : -1;
    if (end < 0) return fail('xml', 'attribute');
    out[s.slice(i, eq).trim()] = plain(s.slice(q + 1, end));
    i = end + 1;
  }
}

/**
 * Elements of an XML file as a tree. Only tags for which `keep` says yes are kept, with everything else
 * goes what is inside it; that keeps the geometry of a big scene out of memory. The whole text is read
 * once from front to back.
 */
export function parseXml(s: string, keep: (tag: string) => boolean = () => true): XmlEl {
  const root: XmlEl = { tag: '', attrs: {}, kids: [], text: '' }, open: { tag: string; el: XmlEl | null }[] = [{ tag: '', el: root }];
  let i = 0, count = 0;
  const past = (what: string, from: number) => { const e = s.indexOf(what, from); return e < 0 ? fail('xml', 'cut off') : e + what.length; };
  for (;;) {
    const lt = s.indexOf('<', i), top = open[open.length - 1];
    if (lt < 0) break;
    if (top.el && lt > i) top.el.text += plain(s.slice(i, lt));
    if (s.startsWith('<!--', lt)) { i = past('-->', lt + 4); continue; }
    if (s.startsWith('<![CDATA[', lt)) { i = past(']]>', lt + 9); if (top.el) top.el.text += s.slice(lt + 9, i - 3); continue; }
    if (s[lt + 1] === '?') { i = past('?>', lt + 2); continue; }
    if (s[lt + 1] === '!') { i = past('>', lt + 2); continue; }
    // the end of the tag: the first > outside of quotes
    let end = lt + 1, quote = '';
    for (const stop = Math.min(s.length, lt + LIMITS.tag); ; end++) {
      if (end >= stop) fail('xml', 'tag');
      const c = s[end];
      if (quote) { if (c === quote) quote = ''; } else if (c === '"' || c === "'") quote = c; else if (c === '>') break;
    }
    i = end + 1;
    if (s[lt + 1] === '/') {
      if (open.length < 2 || s.slice(lt + 2, end).trim() !== top.tag) fail('xml', 'nesting');
      open.pop();
      continue;
    }
    if (++count > LIMITS.elements) fail('many', 'elements');
    const alone = s[end - 1] === '/', body = s.slice(lt + 1, alone ? end - 1 : end), gap = body.search(/\s/), tag = gap < 0 ? body : body.slice(0, gap);
    if (!tag) fail('xml', 'tag');
    let el: XmlEl | null = null;
    if (top.el && keep(tag)) top.el.kids.push((el = { tag, attrs: gap < 0 ? {} : attributes(body.slice(gap)), kids: [], text: '' }));
    if (alone) continue;
    if (open.length > LIMITS.depth) fail('xml', 'depth');
    open.push({ tag, el });
  }
  if (open.length > 1) fail('xml', 'cut off');
  return root;
}
const kid = (e: XmlEl | undefined, tag: string) => e?.kids.find((c) => c.tag === tag);

// ------------------------------------------------------------------ matrix

export type Matrix = readonly [Vec3, Vec3, Vec3, Vec3];
export const IDENTITY: Matrix = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 0]];
/** `null` = there is text, but no matrix in it. */
export function parseMatrix(text: string | undefined): Matrix | null {
  if (!text?.trim()) return IDENTITY;
  if (text.length > 2000) return null;
  const n = text.replace(/[{}]/g, ',').split(',').map((v) => v.trim()).filter(Boolean).map(Number);
  if (n.length !== 12 || n.some((v) => !Number.isFinite(v) || Math.abs(v) > 1e9)) return null;
  return [[n[0], n[1], n[2]], [n[3], n[4], n[5]], [n[6], n[7], n[8]], [n[9], n[10], n[11]]];
}
const turn = (p: Vec3, m: Matrix): Vec3 => [0, 1, 2].map((j) => p[0] * m[0][j] + p[1] * m[1][j] + p[2] * m[2][j]) as unknown as Vec3;
/** `m` inside of `parent`, seen from outside. */
export function inside(m: Matrix, parent: Matrix): Matrix {
  const o = turn(m[3], parent);
  return [turn(m[0], parent), turn(m[1], parent), turn(m[2], parent), [o[0] + parent[3][0], o[1] + parent[3][1], o[2] + parent[3][2]]];
}

// ------------------------------------------------------------------ MVR

export interface ShowLamp {
  name: string;
  /** name of the GDTF file without its ending, '' without one */
  type: string;
  /** metres, x to the right, z up, as in the file */
  pos: Vec3;
  /** unit vector along the beam; with a moving light only where its base points */
  dir: Vec3;
  /** focus point the file names for this lamp */
  focus?: Vec3;
  /** full angles in degrees from the embedded GDTF file */
  beam?: number; field?: number;
  /** true = has pan or tilt, false = has neither, undefined = the file does not say */
  moves?: boolean;
}
export interface ShowRig {
  /** program that wrote the file, as far as it says so */
  provider: string;
  lamps: ShowLamp[];
  /** lamps without a readable place */
  broken: number;
  /** objects of the set that are not used: trusses, screens, scenery … */
  other: number;
  /** y runs towards the audience: plans of LZ Light Planner before the export turned it round */
  mirrored: boolean;
  /** every lamp points where it was focused in the plan; without that a lamp that misses the way is spread along it */
  aimed: boolean;
}

const SCENE_TAGS = new Set(['GeneralSceneDescription', 'Scene', 'Layers', 'Layer', 'ChildList', 'GroupObject', 'Fixture', 'FocusPoint', 'Matrix', 'GDTFSpec', 'Focus', 'SceneObject', 'Truss', 'Support', 'VideoScreen', 'Projector', 'UserData', 'Data']);
const base = (path: string) => path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1);
const typeName = (spec: string) => base(spec.trim()).replace(/\.gdtf$/i, '');

/** Lamps of a scene description; without angles, those are in the GDTF files. */
export function readScene(xml: string): ShowRig {
  const scene = parseXml(xml, (t) => SCENE_TAGS.has(t)), doc = kid(scene, 'GeneralSceneDescription');
  if (!doc) return fail('xml', 'no scene');
  const lamps: ShowLamp[] = [], refs: (string | undefined)[] = [], points = new Map<string, Vec3>();
  let broken = 0, other = 0;
  const metres = (p: Vec3): Vec3 => [p[0] / 1000, p[1] / 1000, p[2] / 1000];
  // the depth is limited by parseXml
  const walk = (list: XmlEl | undefined, parent: Matrix | null) => {
    for (const e of list?.kids ?? []) {
      const own = parseMatrix(kid(e, 'Matrix')?.text), at = own && parent ? inside(own, parent) : null;
      if (e.tag === 'Fixture') {
        if (lamps.length + broken >= LIMITS.lamps) fail('many', 'lamps');
        const l = at ? Math.hypot(...at[2]) : 0;
        if (!at || !(l > 1e-9)) broken++;
        else {
          const type = typeName(kid(e, 'GDTFSpec')?.text ?? '');
          lamps.push({ name: (e.attrs.name ?? '').trim().slice(0, 80) || type, type, pos: metres(at[3]), dir: [-at[2][0] / l, -at[2][1] / l, -at[2][2] / l] });
          refs.push(kid(e, 'Focus')?.text.trim().toLowerCase());
        }
      } else if (e.tag === 'FocusPoint') { if (at && e.attrs.uuid) points.set(e.attrs.uuid.toLowerCase(), metres(at[3])); } else if (e.tag !== 'GroupObject' && e.tag !== 'Matrix') other++;
      walk(kid(e, 'ChildList'), at);
    }
  };
  for (const layer of kid(kid(doc, 'Scene'), 'Layers')?.kids ?? []) walk(kid(layer, 'ChildList'), parseMatrix(kid(layer, 'Matrix')?.text));
  refs.forEach((r, i) => { const p = r ? points.get(r) : undefined; if (p) lamps[i].focus = p; });
  const provider = doc.attrs.provider ?? kid(kid(doc, 'UserData'), 'Data')?.attrs.provider ?? /<!--\s*Created by ([^<>]{1,60}?)\s*-->/.exec(xml.slice(0, 500))?.[1] ?? '';
  const aimed = provider === 'LightPlanner';
  return { provider: provider.slice(0, 60), lamps, broken, other, mirrored: aimed && doc.attrs.providerVersion === '1.0', aimed };
}

/** Angles of the first beam and whether the fixture has pan or tilt. */
export function readGdtf(xml: string): Pick<ShowLamp, 'beam' | 'field' | 'moves'> {
  let beam: Record<string, string> | null = null, moves = false;
  const look = (e: XmlEl) => {
    if (e.tag === 'Beam') beam ??= e.attrs;
    if (e.tag === 'LogicalChannel' && /^(Pan|Tilt)/.test(e.attrs.Attribute ?? '')) moves = true;
    e.kids.forEach(look);
  };
  look(parseXml(xml, (t) => !/^(AttributeDefinitions|Wheels|PhysicalDescriptions|Models|Revisions|FTPresets|Protocols|ChannelFunction)$/.test(t)));
  if (!beam) return moves ? { moves } : {}; // a placeholder without a light source says nothing about pan and tilt either
  const angle = (v: string | undefined) => { const n = v ? Number(v) : 25; return n > 0.1 && n < 179 ? n : undefined; }; // 25° is the default of the format
  return { beam: angle((beam as Record<string, string>).BeamAngle), field: angle((beam as Record<string, string>).FieldAngle), moves };
}

export async function readMvr(b: Uint8Array): Promise<ShowRig> {
  if (b.length > LIMITS.file) fail('big');
  const entries = zipEntries(b), find = (name: string, list = entries) => list.find((e) => base(e.name).toLowerCase() === name.toLowerCase());
  const scene = find('GeneralSceneDescription.xml');
  if (!scene) return fail(find('description.xml') ? 'gdtf' : 'noScene');
  const rig = readScene(decode(await zipRead(b, scene, LIMITS.scene)));
  // every fixture type once; a damaged GDTF file only costs the angles
  let left = LIMITS.gdtfAll;
  for (const type of [...new Set(rig.lamps.map((l) => l.type))].slice(0, LIMITS.types)) {
    const file = type && find(`${type}.gdtf`);
    if (!file || left <= 0) continue;
    try {
      const g = await zipRead(b, file, Math.min(left, LIMITS.gdtf));
      left -= g.length;
      const d = find('description.xml', zipEntries(g));
      if (!d) continue;
      const text = await zipRead(g, d, LIMITS.description);
      left -= text.length;
      const facts = readGdtf(decode(text));
      for (const l of rig.lamps) if (l.type === type) Object.assign(l, facts);
    } catch (e) { if (!(e instanceof ShowfileError)) throw e; }
  }
  return rig;
}

// ------------------------------------------------------------------ cameras

export interface ShowCamera { name: string }

/** Names from a camera list (kind camera-list, versions 1 to 3) or from the camera part of an .avplan. */
export function readCameras(text: string): ShowCamera[] {
  type Obj = Record<string, unknown>;
  const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
  let doc: Obj;
  try { doc = obj(JSON.parse(text.replace(/^\ufeff/, ''))); } catch { return fail('json'); }
  let list: Obj = doc;
  if (doc.kind === 'avplan') {
    if (doc.formatVersion !== 1) fail('version');
    const slot = obj(obj(doc.domains).cameras);
    // older files have no list; there the cameras of the project carry the same names
    list = slot.cameraList ? obj(slot.cameraList) : { kind: 'camera-list', formatVersion: 1, cameras: slot.cameras ?? [] };
  }
  if (list.kind !== 'camera-list') fail('unknown');
  if (![1, 2, 3].includes(list.formatVersion as number)) fail('version');
  if (!Array.isArray(list.cameras)) return fail('json');
  if (list.cameras.length > LIMITS.cameras) fail('many');
  const names = list.cameras.map((c) => obj(c).label).filter((n): n is string => typeof n === 'string').map((n) => n.replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 40)).filter(Boolean);
  return names.length ? names.map((name) => ({ name })) : fail('noCameras');
}

// ------------------------------------------------------------------ which file is it

/** Show files that only their own program can read. */
export type NativeProgram = 'grandma' | 'capture' | 'vectorworks' | 'magicq';
const NATIVE: [RegExp, NativeProgram][] = [[/\.show(\.gz)?$/i, 'grandma'], [/\.c2p$/i, 'capture'], [/\.vwx$/i, 'vectorworks'], [/\.shw$/i, 'magicq']];
export const nativeProgram = (name: string): NativeProgram | null => NATIVE.find(([r]) => r.test(name))?.[1] ?? null;

export type Showfile = { kind: 'rig'; rig: ShowRig } | { kind: 'cameras'; cameras: ShowCamera[] } | { kind: 'native'; program: NativeProgram };
/** Reads a dropped file; what it is decides its content, the name only for the files of other programs. */
export async function readShowfile(name: string, size: number, load: () => Promise<Uint8Array>): Promise<Showfile> {
  const program = nativeProgram(name);
  if (program) return { kind: 'native', program };
  if (size > LIMITS.file) fail('big');
  const b = await load();
  if (b[0] === 0x50 && b[1] === 0x4b) return { kind: 'rig', rig: await readMvr(b) };
  if (/\.mvr$/i.test(name)) fail('zip', 'no zip');
  if (!/^\ufeff?\s*\{/.test(new TextDecoder().decode(b.subarray(0, 200)))) fail('unknown');
  if (b.length > LIMITS.json) fail('big');
  return { kind: 'cameras', cameras: readCameras(new TextDecoder().decode(b)) };
}
