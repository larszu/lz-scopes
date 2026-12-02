// Shading over Companion modules (#274): mapping, scales, templates, the link; and the auto setup
// step and Cb/Cr figures of the shading assistant (#211).
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SHADING_PARAMS, TEMPLATES, actionsFor, cleanMapping, fromValue, mappedPaintFields, paramsOfCommand, staleActions, templateFor, toOption, valuesFromVariables,
  type ActionDef, type Mapping, type OptionDef,
} from '../src/shading/companion';
import { CompanionLink, type CompanionSnapshot } from '../src/shading/companionLink';
import { COMPANION, DEFAULT_CHOICE, urlFor, nmosAvailable } from '../src/shading/connect';
import { busCommands, fieldAvailable, registerModeCaps } from '../src/shading/model';
import { GUIDE_STEPS, cbcr, evaluateStep, type FrameStats } from '../src/shading/guide';

const num = (id: string, min = 0, max = 255, d = 128): OptionDef => ({ id, type: 'number', min, max, default: d });
const DEFS: ActionDef[] = [
  { id: 'setIris', name: 'Iris', options: [num('value')] },
  { id: 'setBlack', name: 'Black', options: [num('r'), num('b')] },
  { id: 'lift', name: 'Lift', options: [{ id: 'cameraId', type: 'number', default: 1 }, num('red', -2, 2, 0), num('green', -2, 2, 0), num('blue', -2, 2, 0), num('luma', -2, 2, 0)] },
  { id: 'irisS', name: 'Iris list', options: [{ id: 'val', type: 'dropdown', default: '19', choices: [{ id: '19', label: 'ƒ2.0' }, { id: '18', label: 'ƒ2.2' }, { id: '17', label: 'ƒ2.4' }, { id: '0', label: 'closed' }] }] },
  { id: 'awb', name: 'AWB', options: [] },
];

describe('scales', () => {
  it('numbers: centre ± span, clamped, whole numbers on wide ranges', () => {
    expect(toOption(128, undefined, num('v'))).toBe(128);
    expect(toOption(255, undefined, num('v'))).toBe(255);
    expect(toOption(0, { centre: 48, span: 48 }, num('v', 0, 96))).toBe(0);
    expect(toOption(255, { centre: 0, span: 0.5 }, num('v', -2, 2))).toBe(0.5);
    expect(toOption(0, { centre: 0, span: 0.5 }, num('v', -2, 2))).toBe(-0.5);
    expect(toOption(255, { centre: 1, span: 2 }, num('v', -2, 2))).toBe(2);
  });
  it('dropdowns: bus spread over the choices, reversible', () => {
    const d = DEFS[3].options[0];
    expect(toOption(0, undefined, d)).toBe('19');
    expect(toOption(255, undefined, d)).toBe('0');
    expect(toOption(255, { reverse: true }, d)).toBe('19');
    expect(fromValue('19', { reverse: true }, d)).toBe(255);
    expect(fromValue('nope', undefined, d)).toBeUndefined();
  });
  it('read-back is the inverse of the scale', () => {
    for (const bus of [0, 64, 128, 200, 255]) {
      const s = { centre: 0, span: 0.5 }, def = num('v', -2, 2);
      expect(fromValue(toOption(bus, s, def), s, def)).toBe(bus);
    }
    expect(fromValue('x', undefined, num('v'))).toBeUndefined();
  });
});

describe('actionsFor', () => {
  const m: Mapping = {
    camera: 3,
    params: {
      iris: { action: 'setIris', option: 'value' },
      blackR: { action: 'lift', option: 'red', scale: { centre: 0, span: 0.5 } },
      blackG: { action: 'lift', option: 'green', scale: { centre: 0, span: 0.5 } },
      blackB: { action: 'lift', option: 'blue', scale: { centre: 0, span: 0.5 } },
      masterBlack: { action: 'lift', option: 'luma', scale: { centre: 0, span: 0.5 } },
      autoWhite: { action: 'awb' },
    },
    consts: { lift: { cameraId: '{camera}' } },
  };
  it('one parameter, one action, defaults for the rest', () => {
    expect(actionsFor(['iris'], { iris: 200 }, m, DEFS)).toEqual({ calls: [{ actionId: 'setIris', options: { value: 200 } }], missing: [], unmapped: [] });
  });
  it('parameters sharing an action go out together and must all be known', () => {
    const all = { blackR: 160, blackG: 128, blackB: 96, masterBlack: 128 };
    const r = actionsFor(['blackR'], all, m, DEFS);
    expect(r.calls).toEqual([{ actionId: 'lift', options: { cameraId: 3, red: 0.126, green: 0, blue: -0.125, luma: 0 } }]);
    const part = actionsFor(['blackR'], { blackR: 160 }, m, DEFS);
    expect(part.calls).toEqual([]);
    expect(part.missing.sort()).toEqual(['blackB', 'blackG', 'masterBlack']);
  });
  it('triggers and unmapped parameters', () => {
    expect(actionsFor(['autoWhite'], {}, m, DEFS).calls).toEqual([{ actionId: 'awb', options: {} }]);
    expect(actionsFor(['detail'], { detail: 3 }, m, DEFS)).toEqual({ calls: [], missing: [], unmapped: ['detail'] });
  });
  it('read-back from variables; stale actions are found', () => {
    const vars = [{ id: 'iris', name: 'Iris', value: 90 }, { id: 'lr', name: 'Lift R', value: '-0.25' }];
    const mm: Mapping = { params: { iris: { action: 'setIris', option: 'value', variable: 'iris' }, blackR: { action: 'lift', option: 'red', scale: { centre: 0, span: 0.5 }, variable: 'lr' }, detail: { action: 'gone', option: 'x' } } };
    expect(valuesFromVariables(mm, vars, DEFS)).toEqual({ iris: 90, blackR: 64 });
    expect(staleActions(mm, DEFS)).toEqual(['detail']);
  });
});

describe('bridge commands → parameters', () => {
  it('maps the bus vocabulary of busCommands and the auto setup', () => {
    expect(paramsOfCommand('setBlackBalance', { r: 1, g: 2, b: 3 })).toEqual({ values: { blackR: 1, blackG: 2, blackB: 3 } });
    expect(paramsOfCommand('setWhiteBalance', { r: 1, b: 3 })).toEqual({ values: { whiteR: 1, whiteB: 3 } });
    expect(paramsOfCommand('setMasterBlack', { value: 9 })).toEqual({ values: { masterBlack: 9 } });
    expect(paramsOfCommand('autoWhiteBalance', {})).toEqual({ values: {}, trigger: 'autoWhite' });
    expect(paramsOfCommand('autoBlackBalance', {})).toEqual({ values: {}, trigger: 'autoBlack' });
    expect(paramsOfCommand('setTally', {})).toBeNull();
  });
});

describe('templates', () => {
  it('every template maps only known parameters and has its consts on mapped actions', () => {
    for (const t of TEMPLATES) {
      const m = t.mapping(2);
      for (const p of Object.keys(m.params)) expect(SHADING_PARAMS).toContain(p);
      const used = new Set(Object.values(m.params).map((pm) => pm!.action));
      for (const a of Object.keys(m.consts ?? {})) expect(used.has(a)).toBe(true);
      expect(cleanMapping(JSON.parse(JSON.stringify(m)))).toEqual(m);
    }
  });
  it('found by module id; ATEM puts the camera number into cameraId', () => {
    expect(templateFor('sony-visca')?.id).toBe('sony-visca');
    expect(templateFor('unknown')).toBeNull();
    const atem = templateFor('bmd-atem')!.mapping(4);
    const defs: ActionDef[] = [{ id: 'cameraControlLensIris', name: 'Iris', options: [{ id: 'cameraId', type: 'number', default: 1 }, { id: 'isNormalised', type: 'checkbox', default: false }, num('normalised', 0, 1, 0.5)] }];
    expect(actionsFor(['iris'], { iris: 255 }, atem, defs).calls).toEqual([{ actionId: 'cameraControlLensIris', options: { cameraId: 4, isNormalised: true, normalised: 1 } }]);
  });
  it('VISCA white balance: R and B only, the G axis counts as missing', () => {
    const m = templateFor('sony-visca')!.mapping(1);
    expect(mappedPaintFields(m).sort()).toEqual(['masterBlack', 'whiteB', 'whiteR']);
    registerModeCaps('companion:test-visca', mappedPaintFields(m));
    expect(fieldAvailable('whiteR', 'companion:test-visca')).toBe(true);
    expect(fieldAvailable('whiteG', 'companion:test-visca')).toBe(false);
    expect(fieldAvailable('blackR', 'companion:test-visca')).toBe(false);
    // the bus triple then goes out with R and B only
    expect(busCommands(['whiteR'], { whiteR: 140, whiteB: 120 }, 'companion:test-visca')).toEqual({ commands: [{ cmd: 'setWhiteBalance', params: { r: 140, b: 120 } }] });
  });
  it('cleanMapping drops what does not belong', () => {
    expect(cleanMapping({ params: { iris: { action: 'a', option: 3 }, bogus: { action: 'x' } }, camera: -1 })).toEqual({ params: { iris: { action: 'a' } } });
    expect(cleanMapping(null)).toEqual({ params: {} });
  });
});

describe('connect: the Companion route', () => {
  it('needs no bridge address and offers no NMOS', () => {
    const c = { ...DEFAULT_CHOICE, bridge: COMPANION };
    expect(urlFor(c, [], { port: 9700, nmosPort: 8640 })).toBe('companion:');
    expect(nmosAvailable(c, [], 8640)).toBe(false);
  });
});

describe('CompanionLink', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const snap = (mapping: Mapping, vars: { id: string; value: unknown }[] = []): CompanionSnapshot => ({
    id: 'c1', label: 'Bühne', state: 'running', error: '', status: { status: 'ok', message: null },
    module: { id: 'lzs-mini-cam', name: 'Mini Cam', version: '0.1.0', apiVersion: '1.14.1', manufacturer: '', products: [], path: '/x' },
    config: {}, configFields: [], actions: DEFS, feedbacks: [], variables: vars.map((v) => ({ ...v, name: v.id })), log: [], mapping,
  });

  it('lists connections as cameras, reads back paint and iris, sends actions in order', async () => {
    const posts: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.body) posts.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ ok: true, connections: [] }));
    }));
    const link = new CompanionLink(() => 'http://x', () => {});
    link.status = 'open';
    const m: Mapping = { params: { iris: { action: 'setIris', option: 'value', variable: 'iris' }, masterBlack: { action: 'lift', option: 'luma', scale: { centre: 0, span: 0.5 } }, blackR: { action: 'lift', option: 'red', scale: { centre: 0, span: 0.5 } }, blackG: { action: 'lift', option: 'green', scale: { centre: 0, span: 0.5 } }, blackB: { action: 'lift', option: 'blue', scale: { centre: 0, span: 0.5 } }, autoWhite: { action: 'awb' } } };
    link.update([snap(m, [{ id: 'iris', value: 77 }])]);
    expect(link.cameras).toEqual([{ cameraNumber: 1, label: 'Bühne', mode: 'companion:c1', connected: true }]);
    expect(link.data.get(1)).toEqual({ iris: 77 });
    expect(fieldAvailable('masterBlack', 'companion:c1')).toBe(true);
    // black balance needs master black too (same action): unknown → refused with a reason
    expect(link.send(1, 'setBlackBalance', { r: 130, g: 128, b: 126 })).toBe(false);
    expect(link.lastError).toMatch(/masterBlack/);
    expect(link.states.get(1)?.paint.blackR).toBeUndefined();
    // explicit starting point: everything mapped to its neutral value
    expect(link.sendNeutral(1)).toBe(true);
    expect(link.send(1, 'setBlackBalance', { r: 130, g: 128, b: 126 })).toBe(true);
    expect(link.send(1, 'autoWhiteBalance', {})).toBe(true);
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
    expect(posts).toEqual([
      { id: 'c1', actionId: 'setIris', options: { value: 128 } },
      { id: 'c1', actionId: 'lift', options: { cameraId: 1, red: 0, green: 0, blue: 0, luma: 0 } },
      { id: 'c1', actionId: 'lift', options: { cameraId: 1, red: 0.0079, green: 0, blue: -0.0078, luma: 0 } },
      { id: 'c1', actionId: 'awb', options: {} },
    ]);
    // what was sent shows as commanded until a variable says otherwise
    expect(link.states.get(1)?.origins.masterBlack).toBe('commanded');
  });
});

describe('shading assistant (#211)', () => {
  const flat = (r: number, g: number, b: number): FrameStats => ({ r, g, b, y: 0.2126 * r + 0.7152 * g + 0.0722 * b, max: Math.max(r, g, b), clip: 0, n: 1 });
  it('starts with the auto setup at the CCU, ticked off by hand', () => {
    expect(GUIDE_STEPS[0]).toBe('autoSetup');
    expect(evaluateStep('autoSetup', flat(0.5, 0.5, 0.5), null).state).toBe('manual');
  });
  it('reports the offset also as Cb/Cr (BT.709, and the source matrix when given)', () => {
    const v = evaluateStep('blackBal', flat(0.04, 0.02, 0.01), null).values;
    const [cb, cr] = cbcr(flat(0.04, 0.02, 0.01));
    expect(v.cb).toBeCloseTo(cb, 12);
    expect(v.cr).toBeCloseTo(cr, 12);
    expect(v.cr).toBeGreaterThan(0);
    expect(v.cb).toBeLessThan(0);
    const neutral = evaluateStep('white', flat(0.9, 0.9, 0.9), null).values;
    expect(Math.abs(neutral.cb) + Math.abs(neutral.cr)).toBeLessThan(1e-12);
    const b2020 = evaluateStep('grey', flat(0.5, 0.45, 0.45), null, null, { kr: 0.2627, kb: 0.0593 }).values;
    expect(b2020.cr).toBeCloseTo(cbcr(flat(0.5, 0.45, 0.45), 0.2627, 0.0593)[1], 12);
  });
});
