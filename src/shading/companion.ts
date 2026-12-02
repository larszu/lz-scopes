// Live shading over Bitfocus Companion modules (#274) – the pure part: which shading parameter
// goes to which module action (and which option of it), how a bus value 0..255 becomes the
// option value, and templates for camera modules whose actions are known. No DOM, no network
// (test/shadingCompanion.test.ts). The module itself runs in the LZ Scopes server
// (server/companionHost.mjs); docs/research/companion-module-host.md.

import type { PaintField } from './model';

/** What the shading assistant can move or trigger. Paint fields are the bus vocabulary of model.ts. */
export const SHADING_PARAMS = [
  'iris', 'masterBlack', 'blackR', 'blackG', 'blackB', 'whiteR', 'whiteG', 'whiteB',
  'masterGamma', 'saturation', 'masterGain', 'detail', 'autoBlack', 'autoWhite',
] as const;
export type ShadingParam = (typeof SHADING_PARAMS)[number];
export const TRIGGERS: readonly ShadingParam[] = ['autoBlack', 'autoWhite'];
export const isTrigger = (p: ShadingParam) => TRIGGERS.includes(p);
const PAINT: readonly string[] = ['blackR', 'blackG', 'blackB', 'masterBlack', 'masterGamma', 'whiteR', 'whiteG', 'whiteB', 'saturation'];
export const isPaintField = (p: string): p is PaintField => PAINT.includes(p);

/**
 * Bus value → option value. Numbers: `centre + u · span` with u = −1 at bus 0, 0 at 128, +1 at 255, clamped to min/max
 * (scale first, else the option definition). Dropdowns: bus 0..255 spread over the choices in
 * their order (`reverse`: the first choice is the top of the bus – iris lists usually start open).
 */
export interface Scale { centre?: number; span?: number; min?: number; max?: number; reverse?: boolean }

/** One parameter: which action, which of its options takes the value, which variable reads it back. */
export interface ParamMap { action?: string; option?: string; scale?: Scale; variable?: string }

export interface Mapping {
  /** template it came from (display only) */
  template?: string;
  /** camera number inside the module (ATEM camera control: cameraId), put where an option is '{camera}' */
  camera?: number;
  params: Partial<Record<ShadingParam, ParamMap>>;
  /** fixed option values per action (beside the option defaults of the module) */
  consts?: Record<string, Record<string, unknown>>;
}

/** Option definition as the module reports it (SomeCompanionActionInputField, the part we use). */
export interface OptionDef { id: string; type: string; label?: string; default?: unknown; min?: number; max?: number; choices?: { id: string | number; label: string }[] }
export interface ActionDef { id: string; name: string; options: OptionDef[] }
export interface VariableDef { id: string; name: string; value?: unknown }

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** Bus 0..255 around 128 → −1..+1: 0 is −1, 128 is 0, 255 is +1 (the bus has 128 steps down, 127 up). */
const unit = (bus: number) => { const d = clamp(bus, 0, 255) - 128; return d >= 0 ? d / 127 : d / 128; };
const fromUnit = (u: number) => 128 + (u >= 0 ? u * 127 : u * 128);

/** Bus value (0..255, centre 128) → the value of an option. */
export function toOption(bus: number, scale: Scale | undefined, def?: OptionDef): unknown {
  const s = scale ?? {};
  if (def?.type === 'dropdown' && def.choices?.length) {
    const n = def.choices.length, f = clamp(bus, 0, 255) / 255;
    const i = Math.round((s.reverse ? 1 - f : f) * (n - 1));
    return def.choices[i].id;
  }
  if (def?.type === 'checkbox') return bus >= 128;
  const lo = s.min ?? def?.min ?? -Infinity, hi = s.max ?? def?.max ?? Infinity;
  // without a scale the option's own range is used (centre in the middle, half the range as span)
  const centre = s.centre ?? (Number.isFinite(lo) && Number.isFinite(hi) ? (lo + hi) / 2 : 128);
  const span = s.span ?? (Number.isFinite(lo) && Number.isFinite(hi) ? (hi - lo) / 2 : 128);
  const v = clamp(centre + unit(bus) * span, lo, hi);
  // whole numbers on a wide integer range (0..255, 0..96, 0..128); fractions on narrow ones (−2..2, 0..1)
  const bounded = Number.isFinite(lo) && Number.isFinite(hi);
  const integer = bounded ? Number.isInteger(lo) && Number.isInteger(hi) && hi - lo >= 16 : Number.isInteger(centre) && Number.isInteger(span);
  return integer ? Math.round(v) : Math.round(v * 10000) / 10000;
}

/** The inverse for a read-back variable: module value → bus value (undefined if not a number). */
export function fromValue(value: unknown, scale: Scale | undefined, def?: OptionDef): number | undefined {
  const s = scale ?? {};
  if (def?.type === 'dropdown' && def.choices?.length) {
    const i = def.choices.findIndex((c) => String(c.id) === String(value));
    if (i < 0) return undefined;
    const f = def.choices.length > 1 ? i / (def.choices.length - 1) : 0.5;
    return Math.round((s.reverse ? 1 - f : f) * 255);
  }
  const x = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isFinite(x)) return undefined;
  const lo = s.min ?? def?.min ?? -Infinity, hi = s.max ?? def?.max ?? Infinity;
  const centre = s.centre ?? (Number.isFinite(lo) && Number.isFinite(hi) ? (lo + hi) / 2 : 128);
  const span = s.span ?? (Number.isFinite(lo) && Number.isFinite(hi) ? (hi - lo) / 2 : 128);
  if (!span) return undefined;
  return clamp(Math.round(fromUnit((x - centre) / span)), 0, 255);
}

export type Values = Partial<Record<ShadingParam, number>>;
export interface ActionCall { actionId: string; options: Record<string, unknown> }

/**
 * Actions for a set of changed parameters. Several parameters on one action (Black R/G/B on an
 * RGB lift) go out together, so every one of them must be known – like the triples of the bus.
 * Options nobody maps keep the module's default (or a const of the mapping).
 */
export function actionsFor(changed: readonly ShadingParam[], values: Values, m: Mapping, defs: readonly ActionDef[]): { calls: ActionCall[]; missing: ShadingParam[]; unmapped: ShadingParam[] } {
  const byAction = new Map<string, ShadingParam[]>();
  const unmapped: ShadingParam[] = [];
  for (const p of changed) {
    const a = m.params[p]?.action;
    if (!a) { unmapped.push(p); continue; }
    if (!byAction.has(a)) byAction.set(a, []);
  }
  for (const p of SHADING_PARAMS) {
    const a = m.params[p]?.action;
    if (a && byAction.has(a)) byAction.get(a)!.push(p);
  }
  const calls: ActionCall[] = [], missing: ShadingParam[] = [];
  for (const [actionId, params] of byAction) {
    const def = defs.find((d) => d.id === actionId);
    const options: Record<string, unknown> = {};
    for (const o of def?.options ?? []) if (o.default !== undefined) options[o.id] = o.default;
    for (const [k, v] of Object.entries(m.consts?.[actionId] ?? {})) options[k] = v === '{camera}' ? m.camera ?? 1 : v;
    let ok = true;
    for (const p of params) {
      if (isTrigger(p)) continue;
      const pm = m.params[p]!;
      if (!pm.option) continue;
      const v = values[p];
      if (v === undefined) { missing.push(p); ok = false; continue; }
      options[pm.option] = toOption(v, pm.scale, def?.options.find((o) => o.id === pm.option));
    }
    if (ok) calls.push({ actionId, options });
  }
  return { calls, missing, unmapped };
}

/** Read-back: bus values from the variables the mapping names. */
export function valuesFromVariables(m: Mapping, vars: readonly VariableDef[], defs: readonly ActionDef[]): Values {
  const out: Values = {};
  for (const p of SHADING_PARAMS) {
    const pm = m.params[p];
    if (!pm?.variable) continue;
    const v = vars.find((x) => x.id === pm.variable);
    if (!v) continue;
    const def = pm.action && pm.option ? defs.find((d) => d.id === pm.action)?.options.find((o) => o.id === pm.option) : undefined;
    const b = fromValue(v.value, pm.scale, def);
    if (b !== undefined) out[p] = b;
  }
  return out;
}

/**
 * A command in the bridge's vocabulary (model.ts busCommands, the auto setup step) → parameter
 * values or a trigger. Unknown commands → null.
 */
export function paramsOfCommand(cmd: string, params: Record<string, number>): { values: Values; trigger?: ShadingParam } | null {
  const tri = (k: 'black' | 'white') => {
    const v: Values = {};
    if (typeof params.r === 'number') v[`${k}R`] = params.r;
    if (typeof params.g === 'number') v[`${k}G`] = params.g;
    if (typeof params.b === 'number') v[`${k}B`] = params.b;
    return { values: v };
  };
  const one = (p: ShadingParam) => (typeof params.value === 'number' ? { values: { [p]: params.value } as Values } : null);
  switch (cmd) {
    case 'setBlackBalance': return tri('black');
    case 'setWhiteBalance': return tri('white');
    case 'setMasterBlack': return one('masterBlack');
    case 'setMasterGamma': return one('masterGamma');
    case 'setSaturation': return one('saturation');
    case 'setIris': return one('iris');
    case 'setMasterGain': return one('masterGain');
    case 'setDetail': return one('detail');
    case 'autoWhiteBalance': return { values: {}, trigger: 'autoWhite' };
    case 'autoBlackBalance': return { values: {}, trigger: 'autoBlack' };
    default: return null;
  }
}

/** Mapped parameters whose action the module does not (or no longer) offer. */
export function staleActions(m: Mapping, defs: readonly ActionDef[]): ShadingParam[] {
  return SHADING_PARAMS.filter((p) => m.params[p]?.action && !defs.some((d) => d.id === m.params[p]!.action));
}

/** Paint fields the mapping can move (for the Touch Shading bar's capability check). */
export function mappedPaintFields(m: Mapping | null | undefined): PaintField[] {
  if (!m) return [];
  return SHADING_PARAMS.filter((p) => isPaintField(p) && m.params[p]?.action && m.params[p]?.option) as PaintField[];
}

// ------------------------------------------------------------------ templates

export interface Template {
  id: string;
  label: string;
  /** manifest ids of the modules it fits */
  modules: string[];
  /** where the action ids were read (module source, MIT) */
  source: string;
  mapping: (camera: number) => Mapping;
}

const rgb = (prefix: 'black' | 'white', action: string, centre: number, span: number): Partial<Record<ShadingParam, ParamMap>> => ({
  [`${prefix}R`]: { action, option: 'red', scale: { centre, span } },
  [`${prefix}G`]: { action, option: 'green', scale: { centre, span } },
  [`${prefix}B`]: { action, option: 'blue', scale: { centre, span } },
});

/**
 * Templates. Action and option ids are read from the module sources named in `source`; the
 * scales are chosen (bus centre = the camera's neutral value), not measured on a camera.
 */
export const TEMPLATES: Template[] = [
  {
    id: 'bmd-atem',
    label: 'Blackmagic ATEM – camera control',
    modules: ['bmd-atem'],
    source: 'bitfocus/companion-module-bmd-atem src/actions/cameraControl/{color,lens,video}.ts',
    mapping: (camera) => ({
      template: 'bmd-atem', camera,
      params: {
        // lift: RGB and luma in one action (−2..2, neutral 0); gain: neutral 1; gamma: luma only
        ...rgb('black', 'cameraControlColorLiftAdjust', 0, 0.5),
        masterBlack: { action: 'cameraControlColorLiftAdjust', option: 'luma', scale: { centre: 0, span: 0.5 } },
        ...rgb('white', 'cameraControlColorGainAdjust', 1, 0.5),
        masterGamma: { action: 'cameraControlColorGammaAdjust', option: 'luma', scale: { centre: 0, span: 0.5 } },
        saturation: { action: 'cameraControlColorHueSaturationAdjust', option: 'saturation', scale: { centre: 1, span: 1, min: 0, max: 2 } },
        iris: { action: 'cameraControlLensIris', option: 'normalised', scale: { centre: 0.5, span: 0.5, min: 0, max: 1 } },
        masterGain: { action: 'cameraControlVideoGain', option: 'gain', scale: { centre: 64, span: 64, min: 0, max: 128 } },
        detail: { action: 'cameraControlVideoSharpeningLevel', option: 'level' },
        autoWhite: { action: 'cameraControlVideoAutoWhiteBalance' },
      },
      consts: {
        cameraControlColorLiftAdjust: { cameraId: '{camera}' },
        cameraControlColorGainAdjust: { cameraId: '{camera}', luma: 1 },
        cameraControlColorGammaAdjust: { cameraId: '{camera}', red: 0, green: 0, blue: 0 },
        cameraControlColorHueSaturationAdjust: { cameraId: '{camera}', hue: 0 },
        cameraControlLensIris: { cameraId: '{camera}', isNormalised: true },
        cameraControlVideoGain: { cameraId: '{camera}' },
        cameraControlVideoSharpeningLevel: { cameraId: '{camera}' },
        cameraControlVideoAutoWhiteBalance: { cameraId: '{camera}' },
      },
    }),
  },
  {
    id: 'sony-visca',
    label: 'Sony VISCA (PTZ)',
    modules: ['sony-visca'],
    source: 'bitfocus/companion-module-sony-visca src/actions.js (irisS, gainS, wbCustom, blackLevelDirect, wbTrigger)',
    mapping: () => ({
      template: 'sony-visca',
      params: {
        // the iris list starts open (ƒ 2.0): top of the bus = first choice
        iris: { action: 'irisS', option: 'val', scale: { reverse: true } },
        masterGain: { action: 'gainS', option: 'val' },
        // manual white balance R/B gain 0..255 (camera default 192): bus = camera value
        whiteR: { action: 'wbCustom', option: 'rVal', scale: { centre: 128, span: 128, min: 0, max: 255 } },
        whiteB: { action: 'wbCustom', option: 'bVal', scale: { centre: 128, span: 128, min: 0, max: 255 } },
        masterBlack: { action: 'blackLevelDirect', option: 'val', scale: { centre: 48, span: 48, min: 0, max: 96 } },
        autoWhite: { action: 'wbTrigger' },
      },
      consts: { wbCustom: { rSet: true, bSet: true } },
    }),
  },
  {
    id: 'panasonic-ptz',
    label: 'Panasonic PTZ',
    modules: ['panasonic-ptz'],
    source: 'bitfocus/companion-module-panasonic-ptz src/actions.js (irisS, gainS, pedS)',
    mapping: () => ({
      template: 'panasonic-ptz',
      params: {
        // list order of iris/gain/pedestal depends on the series – check the direction on the camera
        iris: { action: 'irisS', option: 'val' },
        masterGain: { action: 'gainS', option: 'val' },
        masterBlack: { action: 'pedS', option: 'val' },
      },
    }),
  },
];

export const templateFor = (moduleId: string) => TEMPLATES.find((t) => t.modules.includes(moduleId)) ?? null;
export const emptyMapping = (): Mapping => ({ params: {} });

/** A mapping read from storage – anything odd is dropped rather than trusted. */
export function cleanMapping(raw: unknown): Mapping {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const params: Mapping['params'] = {};
  const src = (r.params && typeof r.params === 'object' ? r.params : {}) as Record<string, unknown>;
  for (const p of SHADING_PARAMS) {
    const v = src[p] as Record<string, unknown> | undefined;
    if (!v || typeof v !== 'object') continue;
    const pm: ParamMap = {};
    if (typeof v.action === 'string' && v.action) pm.action = v.action;
    if (typeof v.option === 'string' && v.option) pm.option = v.option;
    if (typeof v.variable === 'string' && v.variable) pm.variable = v.variable;
    if (v.scale && typeof v.scale === 'object') {
      const s = v.scale as Record<string, unknown>, sc: Scale = {};
      for (const k of ['centre', 'span', 'min', 'max'] as const) if (typeof s[k] === 'number' && Number.isFinite(s[k])) sc[k] = s[k] as number;
      if (s.reverse === true) sc.reverse = true;
      pm.scale = sc;
    }
    if (pm.action || pm.variable) params[p] = pm;
  }
  const out: Mapping = { params };
  if (typeof r.template === 'string') out.template = r.template;
  if (typeof r.camera === 'number' && Number.isInteger(r.camera) && r.camera > 0) out.camera = r.camera;
  if (r.consts && typeof r.consts === 'object') out.consts = r.consts as Mapping['consts'];
  return out;
}
