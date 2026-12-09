// State reported by LZ Scopes (GET /api/control, WebSocket {type:'state'}) and what
// the module derives from it. Pure – no Companion, no network – so it is testable.

export interface ScopesState {
  source: { index: number; id: string; name: string; status: string } | null
  sources: { index: number; id: string; name: string; kind: string; status: string }[]
  frozen: boolean
  /** percent, rounded to 0.1; null without statistics */
  clip: number | null
  clipHigh: number | null
  clipLow: number | null
  yMin: number | null
  yMax: number | null
  layoutName: string
  preset: string
  layouts: string[]
  presets: { index: number; key: string; label: string }[]
  panels: { panel: number; scope: string; source: string }[]
  maximized: number | null
  scene: { id: string; name: string } | null
  scenes: { id: string; name: string; elements: number }[]
  outputs: { name: string; view: string; scene: string; stream: string }[]
  pattern: { id: string; name: string } | null
  patterns?: { id: string; name: string }[]
  playing: boolean | null
  /** loudness of the active source with sound (null = no source with sound) */
  audio?: {
    source: string; momentary: number | null; shortTerm: number | null; integrated: number | null; lra: number | null
    maxTP: number | null; paused: boolean; seconds: number; avOffsetMs: number | null; ident: string; identProblems: string[]
    avMeanMs?: number | null; avDriftMsPerHour?: number | null
  } | null
  generator?: { running: boolean; signal: string; level: number; freq: number; channels: number } | null
  /** ST 2110 test signal generators of the bridge (server/st2110/service.mjs brief()) */
  st2110gen?: { id: string; label: string; kind: string; running: boolean }[]
  /** local recordings: running count and which sources */
  recording?: { active: number; sources: { name: string; id: string; seconds: number; take: string | null }[]; ring?: { name: string; id: string; pre: number | null; buffered: number }[] } | null
  /** QC log: active events, total, latest event */
  qc?: { active: number; total: number; last: string } | null
}

export const EMPTY_STATE: ScopesState = {
  source: null, sources: [], frozen: false, clip: null, clipHigh: null, clipLow: null, yMin: null, yMax: null,
  layoutName: '', preset: '', layouts: [], presets: [], panels: [], maximized: null, scene: null, scenes: [],
  outputs: [], pattern: null, patterns: [], playing: null, audio: null, generator: null, qc: null,
}

/** Merge a (possibly partial or malformed) state from the bridge onto the defaults. */
export function normalizeState(raw: unknown): ScopesState {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_STATE }
  const r = raw as Partial<ScopesState>
  const arr = <T>(v: T[] | undefined): T[] => (Array.isArray(v) ? v : [])
  const numOrNull = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  return {
    ...EMPTY_STATE, ...r,
    sources: arr(r.sources), layouts: arr(r.layouts), presets: arr(r.presets), panels: arr(r.panels),
    scenes: arr(r.scenes), outputs: arr(r.outputs), patterns: arr(r.patterns),
    frozen: r.frozen === true,
    clip: numOrNull(r.clip), clipHigh: numOrNull(r.clipHigh), clipLow: numOrNull(r.clipLow),
    yMin: numOrNull(r.yMin), yMax: numOrNull(r.yMax),
    audio: r.audio && typeof r.audio === 'object' ? {
      ...r.audio, momentary: numOrNull(r.audio.momentary), shortTerm: numOrNull(r.audio.shortTerm), integrated: numOrNull(r.audio.integrated),
      lra: numOrNull(r.audio.lra), maxTP: numOrNull(r.audio.maxTP), avOffsetMs: numOrNull(r.audio.avOffsetMs),
      avMeanMs: numOrNull(r.audio.avMeanMs), avDriftMsPerHour: numOrNull(r.audio.avDriftMsPerHour),
      paused: r.audio.paused === true, identProblems: arr(r.audio.identProblems),
    } : null,
    generator: r.generator && typeof r.generator === 'object' ? { ...r.generator, running: r.generator.running === true } : null,
    st2110gen: arr(r.st2110gen).map((g) => ({ id: String(g?.id ?? ''), label: String(g?.label ?? ''), kind: String(g?.kind ?? ''), running: g?.running === true })),
    recording: r.recording && typeof r.recording === 'object' ? { active: Number(r.recording.active) || 0, sources: arr(r.recording.sources), ring: arr(r.recording.ring) } : null,
    qc: r.qc && typeof r.qc === 'object' ? { active: Number(r.qc.active) || 0, total: Number(r.qc.total) || 0, last: String(r.qc.last ?? '') } : null,
  }
}

const pct = (v: number | null) => (v === null ? '' : v.toFixed(1))
const clock = (sec: number) => { const s = Math.max(0, Math.floor(sec)); const p = (n: number) => String(n).padStart(2, '0'); return `${Math.floor(s / 3600)}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}` }

/** Companion variable values; empty strings for "unknown", never invented zeros. */
export function variableValues(s: ScopesState, connected: boolean): Record<string, string> {
  return {
    connected: connected ? 'true' : 'false',
    source: s.source?.name ?? '',
    source_index: s.source ? String(s.source.index) : '',
    frozen: s.frozen ? 'true' : 'false',
    clip: pct(s.clip),
    clip_high: pct(s.clipHigh),
    clip_low: pct(s.clipLow),
    ymin: pct(s.yMin),
    ymax: pct(s.yMax),
    layout: s.layoutName,
    scene: s.scene?.name ?? '',
    outputs: s.outputs.map((o) => o.name).join(', '),
    streams: s.outputs.filter((o) => o.stream).map((o) => o.stream).join(', '),
    pattern: s.pattern?.name ?? '',
    maximized: s.maximized === null ? '' : String(s.maximized),
    playing: s.playing === null ? '' : s.playing ? 'true' : 'false',
    loudness_source: s.audio?.source ?? '',
    loudness_m: pct(s.audio?.momentary ?? null),
    loudness_s: pct(s.audio?.shortTerm ?? null),
    loudness_i: pct(s.audio?.integrated ?? null),
    loudness_lra: pct(s.audio?.lra ?? null),
    true_peak: pct(s.audio?.maxTP ?? null),
    loudness_paused: s.audio ? (s.audio.paused ? 'true' : 'false') : '',
    av_offset: pct(s.audio?.avOffsetMs ?? null),
    av_mean: pct(s.audio?.avMeanMs ?? null),
    av_drift: pct(s.audio?.avDriftMsPerHour ?? null),
    ident: s.audio?.ident ?? '',
    ident_problems: (s.audio?.identProblems ?? []).join(' · '),
    generator: s.generator ? (s.generator.running ? s.generator.signal : 'off') : '',
    st2110_gen: (s.st2110gen ?? []).filter((g) => g.running).map((g) => `${g.id} ${g.label}`).join(' · '),
    recording: s.recording ? String(s.recording.active) : '',
    recording_time: s.recording?.sources.length ? clock(Math.max(...s.recording.sources.map((x) => x.seconds))) : '',
    qc_active: s.qc ? String(s.qc.active) : '',
    qc_last: s.qc?.last ?? '',
  }
}

export const VARIABLES: { variableId: string; name: string }[] = [
  { variableId: 'connected', name: 'Connected to LZ Scopes' },
  { variableId: 'source', name: 'Active source' },
  { variableId: 'source_index', name: 'Number of the active source' },
  { variableId: 'frozen', name: 'Frozen' },
  { variableId: 'clip', name: 'Clipping % (max. channel, top or bottom)' },
  { variableId: 'clip_high', name: 'Clipping top %' },
  { variableId: 'clip_low', name: 'Clipping bottom %' },
  { variableId: 'ymin', name: "Y' min %" },
  { variableId: 'ymax', name: "Y' max %" },
  { variableId: 'layout', name: 'Layout name' },
  { variableId: 'scene', name: 'Overlay scene' },
  { variableId: 'outputs', name: 'Open outputs' },
  { variableId: 'streams', name: 'Running streams' },
  { variableId: 'pattern', name: 'Test pattern' },
  { variableId: 'maximized', name: 'Maximised panel' },
  { variableId: 'playing', name: 'Video file playing' },
  { variableId: 'loudness_source', name: 'Loudness: source' },
  { variableId: 'loudness_m', name: 'Loudness M (LUFS)' },
  { variableId: 'loudness_s', name: 'Loudness S (LUFS)' },
  { variableId: 'loudness_i', name: 'Loudness I (LUFS)' },
  { variableId: 'loudness_lra', name: 'Loudness Range (LU)' },
  { variableId: 'true_peak', name: 'Max True Peak (dBTP)' },
  { variableId: 'loudness_paused', name: 'I/LRA paused' },
  { variableId: 'av_offset', name: 'A/V offset ms (+ = sound before picture, BT.1359)' },
  { variableId: 'av_mean', name: 'A/V offset mean over the long-run history (ms)' },
  { variableId: 'av_drift', name: 'A/V offset drift (ms per hour, last hour)' },
  { variableId: 'ident', name: 'Detected ident' },
  { variableId: 'ident_problems', name: 'Ident findings (swapped, missing, polarity)' },
  { variableId: 'generator', name: 'Tone generator (signal or off)' },
  { variableId: 'st2110_gen', name: 'ST 2110 test signals running in the bridge' },
  { variableId: 'recording', name: 'Recordings running' },
  { variableId: 'recording_time', name: 'Recording time (longest running)' },
  { variableId: 'qc_active', name: 'QC: active events' },
  { variableId: 'qc_last', name: 'QC: last event' },
]

const same = (a: string, b: unknown) => a.toLowerCase() === String(b ?? '').trim().toLowerCase()

/** Boolean feedback checks; options as Companion delivers them. */
export const checks = {
  connected: (_s: ScopesState, connected: boolean) => connected,
  frozen: (s: ScopesState) => s.frozen,
  qc_active: (s: ScopesState) => (s.qc?.active ?? 0) > 0,
  source_active: (s: ScopesState, o: Record<string, unknown>) =>
    !!s.source && (String(s.source.index) === String(o.source) || s.source.id === o.source || same(s.source.name, o.source)),
  clip_above: (s: ScopesState, o: Record<string, unknown>) => s.clip !== null && s.clip > Number(o.threshold ?? 0.5),
  ymax_above: (s: ScopesState, o: Record<string, unknown>) => s.yMax !== null && s.yMax > Number(o.threshold ?? 100),
  ymin_below: (s: ScopesState, o: Record<string, unknown>) => s.yMin !== null && s.yMin < Number(o.threshold ?? 0),
  layout_active: (s: ScopesState, o: Record<string, unknown>) => same(s.layoutName, o.layout) || same(s.preset, o.layout),
  scene_active: (s: ScopesState, o: Record<string, unknown>) => !!s.scene && (s.scene.id === o.scene || same(s.scene.name, o.scene)),
  output_open: (s: ScopesState, o: Record<string, unknown>) => s.outputs.some((x) => same(x.name, o.output)),
  streaming: (s: ScopesState, o: Record<string, unknown>) =>
    s.outputs.some((x) => x.stream && (!o.stream || same(x.stream, o.stream))),
  maximized: (s: ScopesState, o: Record<string, unknown>) => s.maximized !== null && s.maximized === Number(o.panel),
  playing: (s: ScopesState) => s.playing === true,
  generator_running: (s: ScopesState) => s.generator?.running === true,
  /** a ST 2110 generator of the bridge sends; `id` empty = any */
  st2110_gen_running: (s: ScopesState, o: Record<string, unknown>) => {
    const want = String(o.id ?? '').trim()
    return (s.st2110gen ?? []).some((g) => g.running && (!want || g.id === want))
  },
  loudness_paused: (s: ScopesState) => s.audio?.paused === true,
  true_peak_above: (s: ScopesState, o: Record<string, unknown>) => s.audio?.maxTP != null && s.audio.maxTP > Number(o.threshold ?? -1),
  ident_problem: (s: ScopesState) => (s.audio?.identProblems.length ?? 0) > 0,
  ring_active: (s: ScopesState, o: Record<string, unknown>) => {
    const list = s.recording?.ring ?? []
    const want = String(o.source ?? '').trim()
    if (!want || want === '0') return list.length > 0
    const src = s.sources.find((x) => String(x.index) === want || x.id === want || same(x.name, want))
    return list.some((x) => (src ? x.id === src.id : same(x.name, want)))
  },
  recording: (s: ScopesState, o: Record<string, unknown>) => {
    const list = s.recording?.sources ?? []
    const want = String(o.source ?? '').trim()
    if (!want || want === '0') return list.length > 0
    const src = s.sources.find((x) => String(x.index) === want || x.id === want || same(x.name, want))
    return list.some((x) => (src ? x.id === src.id : same(x.name, want)))
  },
}

/** Lists that feed dropdown choices; when this key changes the definitions are rebuilt. */
export const choicesKey = (s: ScopesState) =>
  JSON.stringify([s.sources.map((x) => x.name), s.layouts, s.presets, s.scenes.map((x) => [x.id, x.name]), (s.patterns ?? []).length, s.panels.length])
