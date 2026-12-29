import { ycbcr as probeYcbcr } from './color';
import './vendor/dockview.css';
import {
  $, button, checkbox, chip, field, filePicker, groupedSelect, h, hint, iconButton, download, modal, numberInput, openModal, popover, dropMenu, row,
  link, select, settingControl, picker, type PickItem, tabs, settingsForm, slider, statusDot, table, textInput, applySetting, describeSettings, kicker, type Kid, type Option, type PopoverEl, type Setting,
} from './ui';
import { groupSources, shortFormat, sourceGroup, type SourceGroup } from './sourceList';
import './style.css';
import { symbolIcon } from './ui/icons';
import { SIGNET, neutralInterface } from './theme';
import { DISPLAY_LABELS, FALSE_COLOR_PRESETS, falseColorName, GAMUTS, HDR_PREVIEW_LABELS, HLG_PEAKS, HLG_SURROUND_REF, LUMA, detectDisplay, setHlgSurround, transferLabel, type DisplaySpace, type GamutId, type HdrPreview } from './color';
import { CAMERA_GAMUTS, LOG_CURVES } from './camera';
import {
  CAMERA_PRESETS, CST_TARGETS, DEFAULT_CST, STAGES, STAGE_LABELS, TONEMAP_LABELS, autoPeaks, stageNote,
  type ChainSettings, type CstSettings, type Stage, type ToneMap,
} from './chain';
import { LUT_EXTENSIONS, LUTS, addLutFile, ensureLut, lutListeners, recentLuts } from './lut';
import { BBC_LUTS, BBC_LUT_REPO, LUT_SOURCES, bbcLutMismatch, bbcLutName, loadBbcLut, type BbcLut } from './lutLibrary';
import { CHANNEL_PAIRS, DIAMOND_SPLIT, DIAMOND_ZOOMS, SCOPE_LABELS, diamondZoomView, parseScopeMenu, type DiamondZoom, scopeMenu, scopeMenuValue, isAudio, isWaveform, plotRect, vectorBands, type ScopeType, type Unit, type VectorTarget, WAVE_ZOOM_LABELS, channelsOf, waveLevel, type WaveZoom } from './graticule';
import { inBox, legendPosAt, nearSplit, splitAt, splitPos } from './overlayDrag';
import { DEFAULT_SKIN, ROI_CLOSE, canSmooth, contentRect, panelFrame, legendBoxes, defaultPanel as panel, drawPanel, panelNote, frameSamples, panelSignature, resetFocusPeak, skinSources, chartSources, driftSources, tilePlan, panelView, is3d, rotate3d, roiCloseBox, setPanelView, viewLimits, waveRangeOf, type DrawOptions, type PanelState, type Tint } from './panel';
import { attachGestures, onChip } from './gestures';
import { IDENTITY, classifyWheel, isIdentity, zoomLabel } from './view';
import type { OutputHost, OutputWindowApi } from './outputView';
import { defaultScene, findScene, newId, sanitizeScenes, type OverlayScene } from './scene';
import { parseNdiMeta } from './ndiMeta';
import { isPeople, setTrackingMode, updatePeople } from './peopleTracking';
import { initPeople, openPeople, stopPeople } from './peopleUi';
import { measureEdges, type Blanking, type Edges } from './blanking';
import { connectRemote, shareToken } from './remote';
import { setupTabletShare, tabletWorkspace } from './tablet';
import { attach as attachSimulator, inSimulator } from './simFeed';
import { qcReportHtml, qcSqlitePayload } from './qcreport';
import { DEFAULT_ALARM, DEFAULT_QC, QC_LABELS, QC_TYPES, evaluate as evaluateQc, frameFingerprint, qcLog, toCsv, type AlarmSettings, type QcSettings, type QcType } from './qclog';
import { GRIDS } from './history';
import { pixelProbes, nearestProbe, type SavedProbe } from './probes';
import { STRIP_COUNTS, STRIP_STEPS, stripOpts } from './strip';
import { CUBE_SPACE_LABELS, DEFAULT_CUBE, type CubeSettings, type CubeSpace } from './cube';
import { DEFAULT_SURFACE, SURFACE_RES, TOP_VIEW, type SurfaceAxis, type SurfaceSettings } from './hecto';
import { DEFAULT_CRT, PERSIST_CHOICES, PHOSPHORS, type CrtSettings, type Phosphor } from './crt';
import type { Command } from '../server/control.mjs';
import type { GenConfig } from './audio/dsp/signals';
import { burstName } from './audio/dsp/s337';
import { audioPanelSettings, audioRow, audioSourceControls, mountGenerator, setDolbyEDecoder } from './audio/ui';
import { dolbyEKey, dolbyEUrl, linkDolbyE } from './audio/dolbyeLink';
import { setAvPathProvider } from './audio/panels';
import { setClockHooks } from './clock/panel';
import { genlockPanelSettings, setGenlockBridge } from './genlock';
import { simulcastPanelSettings } from './simulcastPanel';
import { encoderPanelSettings } from './encoderPanel';
import { lensPanelSettings } from './lensPanel';
import { sdiPanelSettings } from './sdiPanel';
import { CAPTION_PICKS, isCaptionPick, type CaptionPick } from './ancStream';
import { clockPanelSettings } from './clock/ui';
import { generator } from './audio/io';
import { PATTERNS, RESOLUTIONS, patternById } from './patterns';
import { addUserImages, favouritePatterns, isFavourite, loadUserPatterns, onUserPatternsChange, setFavourite } from './userPatterns';
import { openAvClip } from './avClip';
import { openTestImages, openTestVideos, type TestMediaHost } from './testMedia';
import { attachHeadSwipe } from './headSwipe';
import { arrangement, PRESETS, createDock, panelId, panelIdx, presetIcon } from './dock';
import { attachLongPress } from './longPress';
import { WIDGET_SCOPES, decodeWorkspace, encodeWorkspace, freeName, iframeSnippet, linkSources, nextName, readLinkSources, SHARE_KEY, shareFromHash, shareUrl, widgetUrl, type LinkSources } from './workspace';
import { applySysProfile, sysProfileAvailable, sysProfileSection } from './sysprofile';
import { openPerfTest } from './perfTest';
import { openEventLog, openValueCards } from './opsUi';
import type { ValueInput } from './valueCards';
import { isBlackmagicCamera, watchDevices, type Found } from './deviceScan';
import { openLedTool } from './led/ui';
import { mountOpple } from './opple/ui';
import { lightStore } from './opple/store';
import type { LampMatchState } from './lightmatch/ui';
import { lightControlState } from './opple/target';
import { isLight, LIGHT_SCOPES, lightPanelSettings } from './opple/panelSettings';
import { ledSettings, pictureSize } from './led/wall';
import { Renderer, type PictureMode, type SkinRange } from './renderer';
import { gsSettingsRows, zoneSettingsRows } from './greenscreen/ui';
import { isZoneMode } from './greenscreen/zones';
import { GREEN_DEFAULT } from './match/core';
import { greenSettings, matchPanelSettings, targetEditor, type MatchUi } from './match/ui';
import { beobachte, funktionFuerScope, gesperrtFunktion, gesperrtKurz, gesperrtText, initLizenz, openLizenzDialog, proAttr, proLabel, proMarke } from './lizenz';
import { openChartCorners } from './match/chartUi';
import { bindBridgeField, normaliseBridge } from './bridgeField';
import { streamRoute } from './streamRoute';
import { openSt2110Dialog, st2110Row } from './st2110';
import { openSt2110GenDialog } from './st2110Gen';
import { addAja, ajaRow, addCaptureDevice, addDeckLink, addNdi, addWincap, wincapRow, NDI_NOTICE, deckLinkRow, decodeRow, deviceRow as bridgeDeviceRow, ndiRow, folderButton, interlaceRow, STILL_WORKFLOW, type BridgeUi } from './bridgeInputs';
import { LatencyMeter } from './latency';
import { debugFlags } from './frameLink';
import { DEFAULT_LOW_LATENCY, LL_STATS, LL_WIDTHS, describeLowLatency, effectiveWidth, type LowLatencyConfig } from './lowLatency';
import { mountResolveLive } from './resolveLive';
import { attachResolvePlayback, isLocalHost, routeText } from './resolvePlayback';
import { openManual } from './manual';
import { Source, type AudioInput, type AudioStreamInfo, type SourceKind, type SourceSettings } from './sources';
import { bridgeFfmpegText, fetchBridgeHealth, formatsLine, pushFfmpegText, sourceFfmpegText, type BridgeHealth } from './ffmpegInfo';
import { SOURCE_ITEMS, mountMenu, refreshMenu, registerMenuCommand, openSimulator, type MenuActions, type MenuState } from './menu/appMenu';
import { openSettings, refreshSettings, registerSettingsSection } from './menu/settings';
import { initPlayback, onPlaybackMessage, openRecordingsDialog, playbackBar, sourceGone, transport as playbackTransport } from './record/playback';
import { freezeMoment } from './record/sync';
import { initRecording, isRecording, markAll, eventAll, onBridgeRecord, recordAll, recordAllButton, recordRow, recordSection, recordingState, ringOn, saveRingButton, saveRings, setRing, sourceStopped, startRecording, stopRecording } from './record/record';
import { aboutSection, keysSection } from './menu/pages';
import { LANG_NAMES, LANGS, lang, langPref, num, setLangPref, systemLang, t, type Key, type LangPref } from './i18n';
import { ShadingControl, SIM_URL } from './shading/ui';
import { T as SHADING_T } from './shading/text';
import { guideMeasure, type GuideState } from './shading/guidePanel';
import { GUIDE_STEPS, type GuideStep } from './shading/guide';
import { liveTrigger } from './shading/live';
import { installFeedbackLog } from './feedback/log';
import { checkGpu, openFeedback } from './feedback/dialog';
import { hasHelp, helpCard, helpOn, setHelpOn } from './help/scopeHelp';
import { hasGhost, sanitizeRef, type RefSettings } from './ghost';
import { PEAK_COLOURS, PEAK_DEFAULT, type PeakColour } from './focus';
import { MAX_TILES, TILE_SCOPES, sanitizeTiles, type TileSettings } from './tiles';
import { CameraSource, SplitSource, isDerived } from './derived';
import { FOLLOW_BUSES, LAYOUT_LABELS, SOURCE_LEVELS, followCamera, isLayout, layoutTiles, onLevel, sanitizeCamera, stepCamera, type FollowBus, type Frac, type LayoutId, type SavedCamera, type SourceLevel } from './cameras';
import { openCameraSplit, type SplitChoice } from './cameraSplit';
import { CAM_VIEWS, CameraStrip, type CamView } from './cameraStrip';

installFeedbackLog();
declare const __APP_VERSION__: string | undefined;

// ---------------------------------------------------------------- state

type PatternState = Source['pattern'];
interface NdiPreset { name:string; width:number; source?:string; solo?:number }
type NdiSlot = 'clean' | 'scopes';
interface Persisted {
  ndi?: Partial<Record<NdiSlot,NdiPreset>>;
  layout: string; panels: PanelState[]; unit: Unit; tint: Tint; falsePreset: string;
  zebra: number; zebraLow: number; maxSamples: number; bridge: string; sidebar: boolean;
  skin: SkinRange; display: 'auto' | DisplaySpace;
  /** green/grass qualifier (#55, match/core.ts GREEN_DEFAULT) */
  green?: SkinRange;
  /** picture view: HDR/log → SDR down-mapping */
  hdrPreview?: HdrPreview;
  /** surround luminance of the room in cd/m² for the HLG system gamma (#201, BT.2390 §6.2) */
  surround?: number;
  targets: VectorTarget[];
  /** default measuring stage in the CST/LUT chain (panels can override) */
  stage?: Stage;
  /** dockview layout (toJSON) */
  dock?: unknown;
  /** overlay scenes of the output windows (#1) and the one new overlay outputs use */
  scenes: OverlayScene[]; activeScene: string;
  /** name of the last loaded layout configuration ('' after a preset) */
  layoutName: string;
  /** arrangement right after the last preset (dock.ts arrangement); the header says "Custom" once it differs */
  arranged?: string;
  /** workspaces whose tab is closed (#238): still saved, opened again from the layout dialog */
  closedTabs?: string[];
  sources: { kind: SourceKind; name: string; url: string; settings: SourceSettings; pattern?: PatternState; audioIn?: AudioInput; camera?: SavedCamera }[];
  /** tone generator settings (never saved as running) and output device */
  gen?: Partial<GenConfig>;
  genSink?: string;
  /** QC log thresholds (qclog.ts) */
  qc?: Partial<QcSettings>;
  /** ΔE reference at the probe point (panel.ts deLines) */
  deRef?: string;
  /** low-latency mode for all bridge streams without their own setting (docs/research/low-latency.md) */
  lowLatency?: boolean;
  /** global low-latency settings (src/lowLatency.ts) */
  ll?: Partial<LowLatencyConfig>;
  /** reference camera for ghost traces and Δ levels (ghost.ts) */
  ref?: RefSettings;
  /** camera strip (#217, src/cameraStrip.ts): view and "follow the switcher" */
  cam?: { view?: CamView; follow?: FollowBus };
  /** which level the source selection lists (#262): all, cameras, inputs */
  sourceLevel?: SourceLevel;
}

const DEFAULT_SCOPES: ScopeType[] = ['picture', 'wf-luma', 'vector', 'parade', 'hist', 'cie', 'stats', 'yrgb', 'ycbcr'];
const STORE_KEY = 'lz-scopes.v1';

function load(): Persisted {
  const base: Persisted = {
    layout: 'lc', panels: DEFAULT_SCOPES.map(panel), unit: 'percent', tint: 'picture', falsePreset: 'ARRI', zebra: 0.95, zebraLow: 0,
    maxSamples: 1_000_000, bridge: '', sidebar: true, skin: { ...DEFAULT_SKIN }, display: 'auto', targets: [], scenes: [defaultScene()], activeScene: '', layoutName: '',
    sources: [{ kind: 'pattern', name: t('main.pattern.title'), url: '', settings: { transfer: 'auto', colorspace: 'auto', width: 960, fps: 0, depth: 8, transport: 'tcp' }, pattern: { id: 'smpte75-lz', width: 1920, height: 1080, label: '' } }],
  };
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY) ?? 'null');
    if (s && Array.isArray(s.panels)) return { ...base, ...s, scenes: sanitizeScenes(s.scenes), layout: s.layout in PRESETS ? s.layout : base.layout, panels: [...DEFAULT_SCOPES, ...Array(Math.max(0, s.panels.length - DEFAULT_SCOPES.length)).fill('wf-luma')].map((d, i) => ({ ...panel(d as ScopeType), ...s.panels[i] })) };
  } catch { /* storage unavailable */ }
  return base;
}

/** Nothing stored in this browser yet (or it stores nothing at all): the app opens here for the first time. */
const freshWindow = (() => { try { return localStorage.getItem(STORE_KEY) === null; } catch { return true; } })();
const state = load();
state.ref = sanitizeRef(state.ref);
// surround luminance of the room (#201): one value for every HLG calculation
if (state.surround) setHlgSurround(state.surround);
Source.globalLowLatency = !!state.lowLatency;
Source.globalLowLatencyConfig = state.ll ?? {};
// the render loop reports its draws to the latency meters (stamp → drawn, src/latency.ts)
LatencyMeter.drawHook = true;
neutralInterface(state);
const detected = detectDisplay();
const sources: Source[] = [];
initPeople(sources, refreshHeads);
/** Sidebar: cards unfolded, groups folded in, search text. A card starts folded (one row); a new source starts unfolded. */
const srcOpen = new Set<string>();
const GROUPS_KEY = 'lzs.srcGroupsClosed';
const srcGroupClosed = new Set<SourceGroup>((() => { try { return JSON.parse(localStorage.getItem(GROUPS_KEY) ?? '[]'); } catch { return []; } })());
let srcFilter = '';
/** The search field appears from this many sources on. */
const SRC_SEARCH_FROM = 8;
let frozen = false;
let fpsFrames = 0, displayFps = 0, fpsT = performance.now();

function save() {
  // inputs that come back on their own, and the cameras made from them (#217) in list order;
  // a camera names its input by its place in the saved list. Splits (#177) come from the panels.
  const kept = (s: Source) => s.kind === 'stream' || s.kind === 'pattern' || s.kind === 'audio';
  const list = sources.filter((s) => kept(s) || (s instanceof CameraSource && kept(s.parent)));
  const p: Persisted = {
    ...state,
    sources: list.map((s) => s instanceof CameraSource
      ? { kind: s.kind, name: s.name, url: '', settings: {} as SourceSettings, camera: savedCamera(s, list.indexOf(s.parent)) }
      : { kind: s.kind, name: s.name, url: s.url, settings: s.settings, pattern: s.pattern, ...(s.kind === 'audio' ? { audioIn: s.audioIn } : {}) }),
  };
  try { localStorage.setItem(STORE_KEY, JSON.stringify(p)); } catch { /* ignore */ }
}

const bridgeUrl = () => {
  const b = state.bridge.trim();
  if (b) return b.replace(/^http/, 'ws').replace(/\/$/, '');
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`;
};
setClockHooks(() => sources, bridgeUrl);
setGenlockBridge(bridgeUrl);

// ---------------------------------------------------------------- DOM

const app = $('#app');
// shown when the GPU slows the scopes down (Windows: integrated GPU next to a dedicated one; software rendering)
const gpuWarn = button(t('feedback.gpu.chip'), () => {}, { small: true, attrs: { id: 'gpu-warn', class: 'btn mini warn', hidden: true } });
checkGpu((title, body) => {
  gpuWarn.title = body[0];
  gpuWarn.onclick = () => openModal({ title, size: 'sm', body: body.map((p) => h('p', {}, p)) });
  gpuWarn.hidden = false;
}).catch(() => {});
const freezeBtn = button(t('main.freeze'), () => toggleFreeze(), { title: t('main.freezeTitle'), pressed: false, attrs: { id: 'freeze' } });
/** "❚❚ Einfrieren": the symbol stays, the word goes on phones (style.css, header ≤ 440 px) */
function setFreezeLabel(text: string) {
  const [, ...rest] = text.split(' ');
  freezeBtn.replaceChildren(symbolIcon(frozen ? 'play' : 'pause'), h('span', { class: 'flabel' }, ` ${rest.join(' ')}`));
  freezeBtn.setAttribute('aria-label', rest.join(' ') || text);
}
setFreezeLabel(t('main.freeze'));
const sideToggle = iconButton('◧', t('main.side.aria'), () => toggleSidebar(), { title: t('main.side.toggle'), attrs: { id: 'toggle-side' } });
sideToggle.replaceChildren(symbolIcon('sidebar'));
/** Header overflow (narrow windows): the scale and the source level of #globals. */
const moreMenu = popover({ label: '⋯', title: t('ui.more'), heading: t('ui.moreTitle'), cls: 'more-body', content: () => [field(t('settings.scopes.scale'), unitSeg()), ...levelField(),
  row(button(recordAllButton.textContent || t('record.all'), () => { recordAll(); moreMenu.close(); }, { title: t('record.allTitle') }), button(t('ring.save'), () => saveRings(), { title: t('ring.saveTitle'), disabled: !!saveRingButton.hidden }))] });
moreMenu.id = 'bar-more';
const simulatorLaptop = inSimulator();
const side = h('aside', { class: 'side', id: 'side' },
  h('h2', {}, t('main.sources')),
  // devices first, then how to add more, then the sources (UX analysis 11/2026: "+ Quelle" was
  // scrolled out of sight below two expanded cards)
  h('div', { class: 'add-group found', id: 'found', hidden: true }),
  h('div', { class: 'add', id: 'add' }),
  !simulatorLaptop && button(t('menu.simulator'), openSimulator, { attrs: { id: 'simulator-side' } }),
  h('input', { type: 'search', class: 'src-search', id: 'source-search', hidden: true, placeholder: t('main.src.search'), 'aria-label': t('main.src.search'), autocomplete: 'off', oninput: (e: Event) => { srcFilter = (e.target as HTMLInputElement).value; renderSources(); } }),
  h('div', { id: 'source-list' }),
  h('div', { class: 'resolve-live', id: 'resolve-live', hidden: true }));
// tone generator and light meter: tools in the menu (Output, Scopes), not in the sidebar (12/2026).
// Built once and kept in the DOM, so a running tone or a measurement goes on when the dialog closes.
const genDialog = modal({ id: 'gen-wrap', cls: 'gen', title: t('main.toneGen'), size: 'md', sticky: true, body: [h('div', { id: 'gen' })] });
const oppleDialog = modal({ id: 'opple-wrap', cls: 'gen', title: t('main.lightMeter'), size: 'lg', sticky: true, body: [h('div', { id: 'opple' })] });
document.body.append(genDialog.dlg, oppleDialog.dlg);
app.replaceChildren(
  h('header', { class: 'bar' },
    h('div', { class: 'brand', title: 'LZ Scopes · Lars Zumpe Medienproduktion' },
      h('img', { class: 'signet', src: SIGNET, alt: 'Lars Zumpe Medienproduktion', width: 33, height: 20 }), h('span', { class: 'product' }, 'Scopes')),
    h('div', { id: 'menubar' }),
    h('div', { class: 'tools' },
      sideToggle,
      h('div', { class: 'group', id: 'layouts' }),
      h('div', { class: 'group', id: 'globals' }),
      moreMenu,
      !simulatorLaptop && button(t('menu.simulatorShort'), openSimulator, { title: t('menu.simulator'), attrs: { id: 'simulator-btn', 'aria-label': t('menu.simulator') } })),
    h('div', { class: 'spacer' }),
    h('span', { class: 'fps', id: 'fps', title: t('main.fpsTitle') }),
    gpuWarn,
    recordAllButton,
    saveRingButton,
    freezeBtn,
    iconButton('⚙', t('common.settings'), () => openSettings(), { title: t('main.settingsTitle'), attrs: { id: 'settings-btn' } }),
    iconButton('⛶', t('main.full'), () => toggleFullscreen(), { title: t('main.fullTitle'), attrs: { id: 'full' } })),
  ...(simulatorLaptop ? [h('div', { id: 'sim-measure', class: 'sim-measure-tools', role: 'group', 'aria-label': t('shlap.measure') })] : []),
  h('div', { class: 'main' },
    side,
    // narrow windows: tapping next to the sources drawer closes it
    h('div', { class: 'side-scrim', title: t('ui.closeSidebar'), onclick: () => toggleSidebar(false) }),
    // workspace tabs (#238) above the dock; hidden until a workspace is saved
    h('div', { class: 'workarea' },
      h('nav', { class: 'ws-tabs', id: 'ws-tabs', hidden: true, 'aria-label': t('main.ws.tabs') }),
      // camera strip (#217): only with cameras
      h('div', { class: 'cam-strip', id: 'cam-strip', hidden: true, 'aria-label': t('strip.label') }),
      h('section', { class: 'dockwrap', id: 'grid' }, h('canvas', { id: 'gl' }), h('div', { id: 'dock' }),
        h('div', { class: 'cam-overview', id: 'cam-overview', hidden: true, 'aria-label': t('strip.view.overview') })))));

const grid = $('#grid');
// camera strip (#217, src/cameraStrip.ts); built further down, once the functions it calls exist
let strip: CameraStrip | null = null;
/** cameras shown somewhere (panels, reference, overview): full rate and a tile picture from the bridge */
let wantedCams = new Set<CameraSource>();
let lastSlowSync = 0;
const glCanvas = $<HTMLCanvasElement>('#gl');
const iosWebView = document.documentElement.dataset.platform === 'ios';
let renderer: Renderer;
try {
  // Keep the shared surface stable across WKWebView canvas copies (#412).
  // Debug switch {"preserveBuffer":true} for comparisons on Windows.
  renderer = new Renderer(glCanvas, { preserve: iosWebView || debugFlags().preserveBuffer === true });
  renderer.onRestored = () => { needClear = true; };
} catch (e) {
  grid.replaceChildren(h('div', { class: 'fatal' }, (e as Error).message));
  throw e;
}

// ---------------------------------------------------------------- global settings (one description, three views)
// Each global setting is described once (src/ui/schema.ts) and rendered from that description
// in the settings window, in the panel ⚙ popovers that show it, and offered to the control API
// (command "setting", docs/control-api.md).

const UNIT_OPTIONS = (): Option[] => [['percent', '%'], ['bit8', '8 bit'], ['bit10', '10 bit'], ['nits', t('settings.scopes.nitsScene')], ['stop', t('settings.scopes.stop')]];
const TINT_OPTIONS = (): Option[] => [['picture', t('settings.scopes.pictureColour')], ['green', t('settings.scopes.green')], ['white', t('settings.scopes.white')], ['amber', t('settings.scopes.amber')]];
const SET = {
  lang: { key: 'lang', kind: 'select', label: () => t('lang.label'), title: () => t('lang.title'), hint: () => t('lang.hint'),
    options: () => [['auto', t('lang.auto', { lang: LANG_NAMES[systemLang()] })], ...LANGS.map((l) => [l, LANG_NAMES[l]] as Option)],
    get: () => langPref(), set: (v) => { try { sessionStorage.setItem(REOPEN_SETTINGS, 'ui'); } catch { /* ignore */ } setLangPref(v as LangPref); } },
  sidebar: { key: 'sidebar', kind: 'toggle', label: () => t('settings.ui.sidebar'), text: () => t('settings.ui.sidebarShow'),
    get: () => state.sidebar, set: (v) => { state.sidebar = v; applySidebar(); save(); } },
  display: { key: 'display', kind: 'select', label: () => t('settings.display'), title: () => t('settings.display.spaceTitle'), hint: () => t('settings.display.spaceHint'),
    options: () => [['auto', `auto: ${DISPLAY_LABELS[detected.space]}${detected.hdr ? t('settings.display.hdrCapable') : ''}`], ...(Object.entries(DISPLAY_LABELS) as Option[])],
    get: () => state.display, set: (v) => setDisplaySpace(v as Persisted['display']) },
  hdrPreview: { key: 'hdrPreview', kind: 'select', label: () => t('settings.display.hdrPreview'), title: () => t('settings.display.hdrTitle'), hint: () => t('settings.display.hdrHint'),
    options: () => Object.entries(HDR_PREVIEW_LABELS) as Option[], get: () => state.hdrPreview ?? 'bt2408', set: (v) => { state.hdrPreview = v as HdrPreview; save(); renderHeader(); } },
  surround: { key: 'surround', kind: 'number', label: () => t('settings.display.surround'), title: () => t('settings.display.surroundTitle'), hint: () => t('settings.display.surroundHint'),
    min: 0.1, max: 1000, step: 0.1, unit: 'cd/m²',
    get: () => state.surround ?? HLG_SURROUND_REF, set: (v) => { state.surround = v; setHlgSurround(v); save(); needClear = true; renderHeader(); } },
  unit: { key: 'unit', kind: 'select', label: () => t('settings.scopes.scale'), title: () => t('main.unitTitle'),
    options: UNIT_OPTIONS, get: () => state.unit, set: (v) => { state.unit = v as Unit; save(); renderHeader(); } },
  tint: { key: 'tint', kind: 'select', label: () => t('settings.scopes.tint'), options: TINT_OPTIONS, get: () => state.tint, set: (v) => { state.tint = v as Tint; save(); } },
  precision: { key: 'precision', kind: 'select', label: () => t('settings.scopes.precision'), title: () => t('settings.scopes.samplesTitle'),
    options: () => [['250000', t('settings.scopes.fast')], ['1000000', t('settings.scopes.standard')], ['4000000', t('settings.scopes.full')]],
    get: () => String(state.maxSamples), set: (v) => { state.maxSamples = Number(v); save(); } },
  falseColour: { key: 'falseColour', kind: 'select', label: () => t('settings.scopes.falseColour'),
    options: () => Object.keys(FALSE_COLOR_PRESETS).map((k) => [k, falseColorName(k)] as Option), get: () => state.falsePreset, set: (v) => { state.falsePreset = v; save(); } },
  skinLuma: { key: 'skinLuma', kind: 'range', label: () => t('settings.scopes.skinLuma'), min: 0, max: 100, unit: '%',
    get: () => [Math.round(state.skin.lo * 100), Math.round(state.skin.hi * 100)], set: ([lo, hi]) => { state.skin.lo = lo / 100; state.skin.hi = hi / 100; save(); } },
  skinHue: { key: 'skinHue', kind: 'number', label: () => t('settings.scopes.skinHue'), min: 2, max: 45, unit: '°',
    get: () => state.skin.tol, set: (v) => { state.skin.tol = v; save(); } },
  zebra: { key: 'zebra', kind: 'number', label: () => t('settings.scopes.zebra'), min: 50, max: 109, unit: '%',
    get: () => Math.round(state.zebra * 100), set: (v) => { state.zebra = v / 100; save(); } },
  stage: { key: 'stage', kind: 'select', label: () => t('settings.stage.point'), title: () => t('settings.stage.defaultTitle'), hint: () => t('settings.stage.hint'),
    options: () => STAGES.map((st) => [st, STAGE_LABELS[st]] as Option), get: () => state.stage ?? 'signal', set: (v) => setStage(v as Stage) },
  deRef: { key: 'deRef', kind: 'select', label: () => t('settings.stage.deAt'), title: () => t('settings.stage.deTitle'), hint: () => t('settings.stage.deHint'),
    options: () => [['off', t('common.off')], ['bars', t('settings.stage.deBars')], ['targets', t('settings.stage.deTargets')], ...state.targets.map((tg) => [`target:${tg.name}`, t('settings.stage.deTarget', { name: tg.name })] as Option)],
    get: () => state.deRef ?? 'off', set: (v) => { state.deRef = v; save(); } },
  refSource: { key: 'refSource', kind: 'select', label: () => t('ghost.source'), title: () => t('ghost.sourceTitle'), hint: () => t('ghost.sourceHint'),
    options: () => [['', t('common.off')], ...sources.filter((x) => x.kind !== 'audio').map((x, i) => [x.id, `${i + 1} ${x.name}`] as Option)],
    get: () => refState().sourceId, set: (v) => setRef({ sourceId: v }) },
  refMode: { key: 'refMode', kind: 'select', label: () => t('ghost.mode'), title: () => t('ghost.modeTitle'), hint: () => t('ghost.modeHint'),
    options: () => [['live', t('ghost.live')], ['frozen', t('ghost.frozen')]], get: () => refState().mode, set: (v) => setRef({ mode: v === 'frozen' ? 'frozen' : 'live' }) },
  refOpacity: { key: 'refOpacity', kind: 'number', label: () => t('ghost.opacity'), title: () => t('ghost.opacityTitle'), min: 5, max: 100, step: 5, unit: '%',
    get: () => Math.round(refState().opacity * 100), set: (v) => setRef({ opacity: v / 100 }) },
  lowLatency: { key: 'lowLatency', kind: 'select', label: () => 'Low Latency', title: () => LOW_LATENCY_HINT,
    options: () => [['0', t('common.off')], ['1', t('settings.latency.onAll')]], get: () => (state.lowLatency ? '1' : '0'), set: (v) => setGlobalLowLatency(v === '1') },
} satisfies Record<string, Setting>;
/** Settings the control API may read and set (all of them except the language, which reloads the window). */
const REMOTE_SETTINGS: Setting[] = Object.values(SET).filter((s) => s.key !== 'lang');

// ---------------------------------------------------------------- header

/** The eight arrangements as an icon segment (#262); in the Layouts dialog since 12/2026. */
function layoutSeg() {
  return h('div', { class: 'seg layout-seg', role: 'group', 'aria-label': t('main.lay.arrangements') },
    Object.entries(PRESETS).map(([k, l], i) => {
      const b = button([presetIcon(k), k === 'lc' && h('span', { class: 'laytext' }, l.label)], () => { setLayout(k); renderLayoutMenu(); },
        { pressed: k === state.layout && !layoutDirty && !state.layoutName, title: t('main.layoutTitle', { name: l.label, n: i + 1 }), attrs: { 'aria-label': l.label, 'data-layout': k } });
      b.classList.add('lay');
      return b;
    }));
}

/**
 * The panels are arranged differently from the preset applied last. Only then does the header say
 * "Custom" instead of claiming an arrangement that is not on screen. Read off the arrangement
 * itself, not off events: resizing is no change, and putting a panel back undoes one.
 */
let layoutDirty = false;
const checkArrangement = () => { layoutDirty = state.arranged !== undefined && arrangement(state.dock) !== state.arranged; };
/** Arrange the panels like the current preset and remember how that looks. */
function applyPreset() {
  dock.applyPreset(state.layout);
  state.dock = dock.layoutJSON();
  state.arranged = arrangement(state.dock);
  layoutDirty = false;
}

const layoutLabel = () => state.layoutName || (layoutDirty ? t('main.lay.custom') : PRESETS[state.layout]?.label ?? '');

/**
 * One button for everything about layouts (12/2026): it says what is on screen and opens the
 * dialog that saves, loads and arranges. The eight preset icons took a third of the header row
 * for a function that is used once a session; saving one's own layouts was hidden in a menu.
 */
function layoutButton() {
  const name = layoutLabel();
  return button([presetIcon(state.layout), h('span', { class: 'layname' }, name)], () => openToolDialog('laymenu'),
    { title: t('main.lay.openTitle', { name }), attrs: { id: 'laybtn', class: 'btn laybtn', 'aria-haspopup': 'dialog' } });
}

/** last bit depth picked in the scale segment (the "bit" button switches 8 ↔ 10 when pressed again) */
let lastBits: Unit = 'bit10';
/** Waveform scale as a compact segment % · bit · nits · stops (#262); the settings window keeps the full list. */
function unitSeg(): HTMLElement {
  const cur = state.unit;
  if (cur === 'bit8' || cur === 'bit10') lastBits = cur;
  const opt = (u: Unit) => String(UNIT_OPTIONS().find(([k]) => k === u)?.[1] ?? u);
  const isBits = cur === 'bit8' || cur === 'bit10';
  const items: [Unit, string, string, boolean][] = [
    ['percent', '%', opt('percent'), cur === 'percent'],
    [isBits ? (cur === 'bit8' ? 'bit10' : 'bit8') : lastBits, lastBits === 'bit8' ? '8 bit' : '10 bit', t('main.unitSeg.bitTitle'), isBits],
    ['nits', 'nits', opt('nits'), cur === 'nits'],
    ['stop', t('main.unitSeg.stop'), opt('stop'), cur === 'stop'],
  ];
  return h('div', { class: 'seg unit-seg', role: 'group', 'aria-label': `${t('settings.scopes.scale')} – ${t('main.unitTitle')}` },
    items.map(([u, label, title, on]) => button(label, () => SET.unit.set(u), { pressed: on, title })));
}

/** Source level as a segment (#262): which sources the selections list – only with cameras. */
function levelSeg(): HTMLElement | null {
  if (!sources.some((x) => x instanceof CameraSource)) return null;
  const cur = state.sourceLevel ?? 'all';
  const seg = h('div', { class: 'seg level-seg', role: 'group', 'aria-label': t('level.label') },
    SOURCE_LEVELS.map((l) => button(t(`level.${l}`), () => setSourceLevel(l), { pressed: l === cur, title: t(`level.${l}Title`), attrs: { 'data-level': l } })));
  return seg;
}
/** The source level in ⋯ (narrow headers hide #globals); empty without cameras. */
function levelField(): HTMLElement[] { const seg = levelSeg(); return seg ? [field(t('level.label'), seg)] : []; }
function setSourceLevel(l: SourceLevel) { state.sourceLevel = l; save(); renderHeader(); renderPanels(); }
/** Is a source listed in the source selections on the current level (#262)? */
function listed(s: Source): boolean {
  return onLevel(state.sourceLevel ?? 'all', { isCamera: s instanceof CameraSource, isSplitInput: !isDerived(s) && sources.some((x) => x instanceof CameraSource && x.parent === s && x.fromTile) });
}

function renderHeader() {
  $('#layouts').replaceChildren(layoutButton());
  renderWsTabs();
  $('#globals').replaceChildren(...[unitSeg(), levelSeg()].filter((x): x is HTMLElement => !!x));
  moreMenu.refresh();
  refreshMenu();
  refreshSettings();
}

// ---------------------------------------------------------------- settings window (#53)
// Global settings live in one window (Einstellungen …, Cmd/Ctrl+,); panel options stay in ⚙.

registerSettingsSection({ id: 'ui', label: t('settings.ui'), order: 10, render: () => settingsForm([SET.lang, SET.sidebar]) });

registerSettingsSection({ id: 'display', label: t('settings.display'), order: 20, render: () => [
  ...settingsForm([SET.display, SET.hdrPreview, SET.surround]),
  field('', button(t('settings.display.calib'), openCalibrationDialog, { title: t('settings.display.calibTitle') })),
  ...(sysProfileAvailable() ? [sysProfileSection(() => (state.display === 'auto' ? null : state.display))] : []),
] });

registerSettingsSection({ id: 'scopes', label: t('settings.scopes'), order: 30, render: () => [
  ...settingsForm([SET.unit, SET.tint, SET.precision, SET.falseColour, SET.skinLuma, SET.skinHue, SET.zebra]),
  hint(t('settings.scopes.panelHint')),
] });

registerSettingsSection({ id: 'stage', label: t('settings.stage'), order: 40, render: () => [
  ...settingsForm([SET.stage, SET.deRef]),
  field('', button(t('main.lut.vendor'), () => showLutLibrary())),
] });

registerSettingsSection({ id: 'ref', label: t('ghost.section'), order: 45, render: () => [
  ...settingsForm([SET.refSource, SET.refMode, SET.refOpacity]),
  field('', button(t('ghost.refreeze'), () => setRef({ mode: 'frozen' }, true), { title: t('ghost.refreezeTitle') })),
  hint(t('ghost.hint')),
] });

registerSettingsSection({ id: 'latency', label: t('settings.latency'), order: 50, render: () => [
  ...settingsForm([SET.lowLatency], false),
  ...lowLatencyFields(Source.globalLowLatencyConfig, false, (patch) => setGlobalLowLatencyConfig(patch)).map(([label, el]) => field(label, el)),
  hint(LOW_LATENCY_HINT),
  hint(t('settings.latency.hint')),
] });

registerSettingsSection({ id: 'clock', label: t('settings.clock'), order: 60, render: () => [
  hint(t('settings.clock.hint')),
  field('', button(t('settings.clock.add'), () => { addScopePanel('clock'); })),
] });

registerSettingsSection({ id: 'bridge', label: t('settings.bridge'), order: 70, render: () => [
  field(t('settings.bridge.address'), bridgeInput),
  hint(t('settings.bridge.hint')),
  ffmpegInfoEl,
  field('', button(t('settings.bridge.requery'), () => refreshFfmpegInfo())),
] });

registerSettingsSection({ id: 'audio', label: t('settings.audio'), order: 80, render: () => [
  hint(t('settings.audio.hint')),
  field('', button(t('settings.audio.showGen'), () => genDialog.open())),
] });

registerSettingsSection(recordSection(85, (window as unknown as { lzsDesktop?: { recordFolder?: () => Promise<{ name: string } | null> } }).lzsDesktop?.recordFolder));
registerSettingsSection(keysSection(90));
registerSettingsSection(aboutSection(100));
// after a language switch the window reloads; bring the settings back where the user was
const REOPEN_SETTINGS = 'lz-scopes.reopen-settings';
try {
  const page = sessionStorage.getItem(REOPEN_SETTINGS);
  if (page) { sessionStorage.removeItem(REOPEN_SETTINGS); setTimeout(() => openSettings(page), 0); }
} catch { /* storage unavailable */ }

/** Display colour space changed: re-render and, if switched on, switch the system profile (#17). */
function setDisplaySpace(v: Persisted['display']) {
  state.display = v; save(); renderHeader();
  applySysProfile(v === 'auto' ? null : v).catch(() => {});
}
// The previous session restored the profile on quit; switch it again if the user left it on.
if (state.display !== 'auto') applySysProfile(state.display).catch(() => {});

function openCalibrationDialog() {
  document.querySelector<HTMLDialogElement>('dialog.settings[open]')?.close();
  const ws = bridgeUrl();
  import('./calib/ui').then((m) => m.openCalibration({
    bridgeWs: () => ws, bridgeHttp: () => ws.replace(/^ws/, 'http'),
    openPatchWindow: () => window.open(`${location.pathname}?${new URLSearchParams({ out: 'black', w: String(Math.round(screen.width * devicePixelRatio)), h: String(Math.round(screen.height * devicePixelRatio)) })}`, 'lz-scopes-pattern', 'popup,width=1280,height=720'),
  }));
}


function setLayout(k: string) {
  // a workspace tab (#238) stays active and keeps the new arrangement when it is left
  state.layout = k; if (!(state.layoutName in loadLayouts())) state.layoutName = '';
  applyPreset();
  save(); renderHeader();
}

// Layouts and Ausgabe: tool dialogs opened from the menu (Datei → Layouts …, Ausgabe → Ausgabe öffnen …)
const layoutDialog = modal({ id: 'laymenu', title: 'Layouts', size: 'md' });
layoutDialog.body.id = 'laybody';
const outputDialog = modal({ id: 'outmenu', title: t('main.output'), size: 'md' });
outputDialog.body.id = 'outbody';
document.body.append(layoutDialog.dlg, outputDialog.dlg);
function openToolDialog(id: 'laymenu' | 'outmenu') {
  if (id === 'laymenu') { renderLayoutMenu(); layoutDialog.open(); } else { renderOutputMenu(); outputDialog.open(); }
}

/** Narrow windows (drawer): the sidebar starts closed and is not saved as closed. */
const narrowQuery = matchMedia('(max-width: 940px)');
let drawerOpen = false;
function toggleSidebar(on?: boolean) {
  if (narrowQuery.matches) drawerOpen = on ?? !drawerOpen;
  else { state.sidebar = on ?? !state.sidebar; save(); }
  applySidebar();
}
function applySidebar() {
  side.classList.toggle('hidden', narrowQuery.matches ? !drawerOpen : !state.sidebar);
  refreshMenu();
}
narrowQuery.addEventListener('change', () => { drawerOpen = false; applySidebar(); });
function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen();
}
const openLed = () => openLedTool({
  sources: () => sources,
  showPattern: (id, w, hh) => {
    const s = sources.find((x) => x.kind === 'pattern') ?? addSource('pattern', t('main.src.ledWall'));
    Object.assign(s.pattern, { id, width: w, height: hh });
    save(); s.startPattern(); renderSources(); openOutput(s.pattern);
  },
  patternsChanged: () => sources.filter((s) => s.kind === 'pattern' && s.pattern.id.startsWith('led-')).forEach((s) => s.startPattern()),
});
const bridgeInput = textInput(state.bridge, (v) => setBridge(v), { placeholder: t('settings.bridge.placeholder'), attrs: { id: 'bridge' } });
function setBridge(v: string) {
  state.bridge = bridgeInput.value = normaliseBridge(v);
  save(); refreshFfmpegInfo();
}
bindBridgeField({ get: () => state.bridge, set: setBridge, setPlaceholder: (p) => { bridgeInput.placeholder = p; } });
const ffmpegInfoEl = h('p', { class: 'hint', id: 'ffmpeg-info' }, t('settings.bridge.querying'));
// which ffmpeg the bridge runs (origin, version, licence, SRT) – read by the bridge from the binary
let bridgeHealth: BridgeHealth | null = null;
async function refreshFfmpegInfo() {
  bridgeHealth = await fetchBridgeHealth(bridgeUrl().replace(/^ws/, 'http'));
  const el = ffmpegInfoEl;
  el.textContent = [bridgeFfmpegText(bridgeHealth), formatsLine(bridgeHealth?.ffmpeg)].filter(Boolean).join(' · ');
  el.title = bridgeHealth?.ffmpeg?.path ?? '';
  if (sources.some((x) => x.kind === 'stream' && /^(srt|rist):/i.test(x.url))) renderSources();
  // no answer (bridge still starting, first ffmpeg run slow): ask again, never show a stale guess
  clearTimeout(ffmpegRetry);
  if (!bridgeHealth) ffmpegRetry = setTimeout(refreshFfmpegInfo, 10_000);
}
let ffmpegRetry: ReturnType<typeof setTimeout> | undefined;
refreshFfmpegInfo();

function toggleFreeze() {
  frozen = !frozen;
  if (frozen) {
    // all sources at the same moment of the scene: each one's measured latency is taken out (#140 step 2)
    const lat = sources.map((s) => s.latency.summary()?.total.mean ?? null);
    const scene = freezeMoment(Date.now(), lat);
    sources.forEach((s, i) => s.freezeAt(scene, lat[i] ?? 0));
  } else sources.forEach((s) => (s.frozen = false));
  freezeBtn.classList.toggle('on', frozen);
  freezeBtn.setAttribute('aria-pressed', String(frozen));
  setFreezeLabel(frozen ? t('main.resume') : t('main.freeze'));
  refreshMenu();
}

// ---------------------------------------------------------------- sources

/** Analysis picture of a second screen on the network: 640 px, 25 per second = 184 Mbit/s for each 16:9 source (960 px at 50 would be 829). */
const SHARE_QUALITY: Partial<SourceSettings> = { width: 640, fps: 25 };
function addSource(kind: SourceKind, name?: string, url = '', settings?: Partial<SourceSettings>) {
  // a tablet on the Wi-Fi (#355) gets the pictures uncompressed, so it starts with the small, slower ones
  const s = new Source(kind, name, { ...(kind === 'stream' && shareToken() ? SHARE_QUALITY : {}), ...settings });
  s.url = url;
  let wasLive = false;
  s.onChange = () => {
    const live = s.status === 'live';
    if (live && !wasLive) deviceLive(s);
    wasLive = live;
    renderSources();
  };
  sources.push(s);
  srcOpen.add(s.id); // a new source is there to be set up: its card starts unfolded
  renderSources(); renderPanels(); save(); refreshMenu();
  return s;
}

// platform shells open stream sources through this hook (src/streamRoute.ts; iOS auto streams)
streamRoute.bindAdder((url, name) => { const s = addSource('stream', name, url); s.connectStream(url, bridgeUrl()); });

// several paths of a service on one time axis (#236): every source with sound
setAvPathProvider(() => sources.filter((s) => s.audio).map((s) => ({ name: s.name, a: s.audio! })));

// Dolby E (#234): the pair goes up to the bridge, the decoded programs come back as a source
setDolbyEDecoder((origin, pair, bits, programs) => {
  const url = dolbyEUrl(pair, bits);
  const s = addSource('stream', `Dolby E ${pair * 2 + 1}/${pair * 2 + 2}${programs ? ` (${programs})` : ''} · ${origin.name}`, url);
  s.connectStream(url, bridgeUrl());
  linkDolbyE(origin, s, pair, bits, () => sources.includes(s) && sources.includes(origin));
});
// the detector finds the pair only after the card was drawn: draw the cards again when that changes
let dolbyESeen = '';
setInterval(() => {
  const key = dolbyEKey(sources);
  if (key !== dolbyESeen) { dolbyESeen = key; renderSources(); }
}, 1000);

/**
 * A capture device (DeckLink, AJA, NDI, capture card) just went live: the unpinned panels switch to it,
 * and the test pattern closes – unless it is being output to a display right now (then it stays,
 * only the panels switch). Once per connection; a later manual switch back is left alone.
 */
function deviceLive(s: Source) {
  if (s.kind !== 'stream' || !/^(decklink|aja|ndi|wincap|device):/.test(s.url)) return;
  // only panels without a real signal take it over (test pattern, nothing, a source that is gone);
  // a panel that already measures another camera stays on it (#252)
  for (const q of state.panels) {
    const cur = sources.find((x) => x.id === q.sourceId);
    if (!q.pin && !inGroup(q) && (!cur || cur.kind === 'pattern' || cur === s)) q.sourceId = s.id;
  }
  if (!liveOutputs().size) for (const p of sources.filter((x) => x.kind === 'pattern')) removeSource(p);
  save(); renderPanels();
}

function removeSource(s: Source) {
  for (const c of sources.filter((x) => x instanceof CameraSource && x.parent === s)) removeSource(c);
  if (refState().sourceId === s.id) setRef({ sourceId: '' });
  s.stop();
  renderer.dropSource(s.id);
  qcFreeze.delete(s.id); qcBars.delete(s);
  sources.splice(sources.indexOf(s), 1);
  renderSources(); renderPanels(); save(); refreshMenu();
  if (s instanceof CameraSource) camerasChanged();
}

// ---------------------------------------------------------------- cameras (#217) and splits (#177)

/** A camera from `parent`, placed after the input and its other cameras. */
function addCamera(parent: Source, crop: Frac, inset: number, name: string, tile: string, more: Pick<SavedCamera, 'width' | 'fps' | 'mixer'> = {}) {
  const c = new CameraSource(parent, crop, inset, name, tile);
  c.tileWidth = more.width ?? 0; c.tileFps = more.fps ?? 0; c.mixer = more.mixer ?? 0;
  c.onChange = () => renderSources();
  let at = sources.indexOf(parent) + 1;
  while (at < sources.length && sources[at] instanceof CameraSource && (sources[at] as CameraSource).parent === parent) at++;
  sources.splice(at < 1 ? sources.length : at, 0, c);
  return c;
}
const tileCameras = (parent: Source) => sources.filter((x): x is CameraSource => x instanceof CameraSource && x.parent === parent && x.fromTile);
/** Default name of a new camera: numbers run on across all cameras of other inputs. */
const cameraName = (parent: Source, k: number) => t('cam.defaultName', { n: sources.filter((x) => x instanceof CameraSource && x.parent !== parent).length + k + 1 });

/**
 * Split an input into cameras (#217). Cameras of an earlier split of this input are re-used in
 * order (panels keep showing "Cam 2"), extra ones removed. Returns the cameras.
 */
function splitInput(parent: Source, c: SplitChoice): CameraSource[] {
  const old = tileCameras(parent);
  const frames = c.frames && c.frames.length === layoutTiles(c.layout).length ? c.frames : layoutTiles(c.layout);
  const want = frames.map((crop, k) => ({ crop, k, ...c.tiles[k] })).filter((x) => x.on !== false);
  const out = want.map((w, j) => {
    const tile = `${LAYOUT_LABELS[c.layout]} · ${w.k + 1}`, name = w.name || cameraName(parent, w.k);
    const cam = old[j];
    if (cam) { cam.name = name; cam.rehang(parent, w.crop, c.inset, tile); return cam; }
    return addCamera(parent, w.crop, c.inset, name, tile);
  });
  for (const cam of old.slice(want.length)) removeSource(cam);
  renderSources(); renderPanels(); save(); refreshMenu(); camerasChanged();
  return out;
}
/** The split as the dialog shows it again (layout from the tile label, names, left-out tiles). */
function currentSplit(parent: Source): SplitChoice | undefined {
  const cams = tileCameras(parent);
  const m = /^(.+) · \d+$/.exec(cams[0]?.tile ?? '');
  const layout = m ? (Object.keys(LAYOUT_LABELS) as LayoutId[]).find((k) => LAYOUT_LABELS[k] === m[1]) : undefined;
  if (!layout) return undefined;
  const camOf = (k: number) => cams.find((x) => x.tile === `${LAYOUT_LABELS[layout]} · ${k + 1}`);
  const tiles = layoutTiles(layout).map((_, k) => ({ name: camOf(k)?.name ?? cameraName(parent, k), on: !!camOf(k) }));
  // a grid moved in the dialog (#217): the cameras keep their own crops
  const frames = layoutTiles(layout).map((f, k) => camOf(k)?.crop ?? f);
  return { layout, inset: cams[0].inset, tiles, frames };
}
function openSplitDialog(parent: Source) {
  const has = tileCameras(parent).length > 0;
  openCameraSplit({
    input: parent, current: currentSplit(parent), defaultName: (k) => cameraName(parent, k),
    apply: (c) => { const cams = splitInput(parent, c); alertHud(t('cam.created', { n: cams.length, input: parent.name })); },
    remove: has ? () => { for (const cam of tileCameras(parent)) removeSource(cam); } : undefined,
  });
}

// ---------------------------------------------------------------- camera strip, active camera, follow the switcher (#217)

const allCameras = () => sources.filter((x): x is CameraSource => x instanceof CameraSource);
const camState = () => (state.cam ??= {});
const camView = (): CamView => (CAM_VIEWS.includes(camState().view as CamView) ? camState().view! : 'single');
const camFollow = (): FollowBus => (FOLLOW_BUSES.includes(camState().follow as FollowBus) ? camState().follow! : 'off');
/** The active camera: the camera the unpinned panels show (most of them), else null. */
function activeCamera(): CameraSource | null {
  const count = new Map<CameraSource, number>();
  for (const v of openViews()) {
    const p = state.panels[v.idx];
    if (p.pin) continue;
    const s = panelSource(p);
    if (s instanceof CameraSource) count.set(s, (count.get(s) ?? 0) + 1);
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
/** Make `c` the active camera: every unpinned panel shows it (like ⌥1…9). */
function selectCamera(c: CameraSource, why: 'key' | 'click' | 'swipe' | 'api' | 'mixer') {
  for (const q of state.panels) if (!q.pin) { q.sourceId = c.id; delete q.follow; }
  save(); renderPanels();
  if (why === 'key' || why === 'swipe' || why === 'mixer') alertHud(t(why === 'mixer' ? 'strip.hudMixer' : 'strip.hud', { n: allCameras().indexOf(c) + 1, name: c.name }));
}
function stepActiveCamera(d: number, why: 'key' | 'swipe' | 'api' = 'key') {
  const cams = allCameras();
  const id = stepCamera(cams.map((c) => c.id), activeCamera()?.id ?? '', d);
  const c = cams.find((x) => x.id === id);
  if (c) selectCamera(c, why);
  return c ?? null;
}
/**
 * Camera view: compare = the reference as a ghost over the active camera – every unpinned scope
 * that has a ghost trace shows it, picture panels wipe between the camera and the reference;
 * leaving the view takes back exactly what it switched on (camGhost/camWipe marks).
 */
function setCamView(v: CamView) {
  camState().view = v;
  const cams = allCameras(), act = activeCamera();
  if (v === 'compare' && !refState().sourceId) {
    const other = cams.find((c) => c !== act) ?? cams[0];
    if (other) setRef({ sourceId: other.id });
  }
  const ref = refState().sourceId;
  for (const p of state.panels) {
    if (v === 'compare' && !p.pin && ref) {
      if (hasGhost(p.scope) && !p.ghost) { p.ghost = true; p.camGhost = true; }
      if (p.scope === 'picture' && (!p.ab || p.ab.mode === 'off')) { p.ab = { ...(p.ab ?? { mode: 'off', b: 'stage:cst', pos: 0.5, gain: 4 }), mode: 'wipe', b: `src:${ref}` }; p.camWipe = true; }
    } else if (v !== 'compare') {
      if (p.camGhost) { p.ghost = false; delete p.camGhost; }
      if (p.camWipe) { if (p.ab) p.ab.mode = 'off'; delete p.camWipe; }
    }
  }
  save(); renderPanels(); needClear = true;
}
function setCamFollow(b: FollowBus) { camState().follow = b; lastFollowed = null; save(); if (b !== 'off') ensureFollowLink(); strip?.render(); }
/** Following needs the link to lz-camera-bridge (Touch Shading's connection); start it when it is off. */
function ensureFollowLink() { if (shading.link.status === 'off' && shading.bridgeUrl) shading.link.connect(); }
let lastFollowed: string | null = null;
let tallySig = '';
/** Four times a second: the camera on the followed bus becomes active (only when the bus changes, so a manual choice holds until the next cut). */
function followTick() {
  const cams = allCameras();
  const tallyOf = (n: number) => shading.link.data.get(n)?.tally;
  const sig = cams.map((c, i) => tallyOf(c.mixer || i + 1) ?? '-').join('') + shading.link.status;
  if (sig !== tallySig) { tallySig = sig; strip?.render(); }
  const bus = camFollow();
  if (bus === 'off' || !cams.length) return;
  const id = followCamera(cams.map((c) => ({ id: c.id, mixer: c.mixer })), tallyOf, bus);
  if (!id || id === lastFollowed) return;
  lastFollowed = id;
  const c = cams.find((x) => x.id === id);
  if (c && c !== activeCamera()) selectCamera(c, 'mixer');
}
function followProblem(): string {
  if (shading.link.status !== 'open') return t('strip.follow.noBridge');
  const cams = allCameras();
  return cams.some((c, i) => shading.link.data.get(c.mixer || i + 1)?.tally) ? '' : t('strip.follow.noTally');
}

/**
 * Tile pictures in the bridge (#217, server/tiles.mjs): for every input with tile cameras, the
 * cameras shown somewhere get a full-resolution tile cut out before scaling; the others are
 * copied from the scaled input at a slower pace (syncDerived) and only painted small in the strip.
 */
function syncTiles() {
  const want = new Set<CameraSource>();
  try { for (const v of openViews()) { const s = panelSource(state.panels[v.idx]); if (s instanceof CameraSource) want.add(s); } } catch { /* dock not built yet */ }
  const ref = sources.find((x) => x.id === refState().sourceId);
  if (ref instanceof CameraSource) want.add(ref);
  if (camView() === 'overview') allCameras().forEach((c) => want.add(c));
  wantedCams = want;
  const parents = new Set(allCameras().map((c) => c.parent));
  for (const p of sources) {
    if (isDerived(p)) continue;
    const cams = allCameras().filter((c) => c.parent === p && c.fromTile);
    p.wantTiles = cams.length > 0;
    if (!parents.has(p) && !p.tileSpecs.length) continue;
    const specs: string[] = [];
    for (const c of cams) {
      const spec = want.has(c) ? c.spec : '';
      c.bridgeSpec = spec;
      if (spec && !specs.includes(spec)) specs.push(spec);
    }
    if (p.setTiles(specs)) p.connectStream(p.url, bridgeUrl());
  }
}
/** Cameras appeared, went or changed: strip, header (level segment) and tile pictures. */
function camerasChanged() { renderHeader(); strip?.render(); syncTiles(); }
/** The camera's own data for saving (sources list and layouts). */
function savedCamera(c: CameraSource, parent: number): SavedCamera {
  return { parent, crop: c.crop, inset: c.inset, tile: c.tile, ...(c.tileWidth ? { width: c.tileWidth } : {}), ...(c.tileFps ? { fps: c.tileFps } : {}), ...(c.mixer ? { mixer: c.mixer } : {}) };
}

/** Picture panel with its A/B split switched on. */
const splitOn = (p: PanelState | undefined) => !!p && p.scope === 'picture' && !!p.ab && (p.ab.mode === 'split' || p.ab.mode === 'wipe');
const splitSourceOf = (idx: number) => sources.find((x): x is SplitSource => x instanceof SplitSource && x.panel === idx) ?? null;

/**
 * Keep one split source per open picture panel with the split on (#177), fed with its A, B
 * and line. Returns true when one appeared or went.
 */
function syncSplits(): boolean {
  let open: number[] = [];
  try { open = dock.openIdx(); } catch { return false; }
  let changed = false;
  for (const sp of sources.filter((x): x is SplitSource => x instanceof SplitSource)) {
    if (open.includes(sp.panel) && splitOn(state.panels[sp.panel])) continue;
    sp.stop(); renderer.dropSource(sp.id); sources.splice(sources.indexOf(sp), 1); changed = true;
  }
  for (const idx of open) {
    const p = state.panels[idx];
    if (!splitOn(p)) continue;
    let sp = splitSourceOf(idx);
    if (!sp) { sp = new SplitSource(idx); sp.onChange = () => renderSources(); sources.push(sp); changed = true; }
    const a = panelSource(p), bRef = p.ab!.b;
    const b = bRef.startsWith('src:') ? sources.find((x) => x.id === bRef.slice(4)) ?? null : null;
    // a split of a split would feed itself
    sp.input = { a: a instanceof SplitSource ? null : a, b: b instanceof SplitSource ? null : b, pos: splitPos(p.ab!), stageB: !bRef.startsWith('src:') };
  }
  if (changed) renderPanels();
  return changed;
}
/** Cameras and splits take the new pictures of their inputs (once per drawn frame). */
function syncDerived() {
  let moved = syncSplits();
  // cameras that are not shown take a new picture at most five times a second (load in steps, #217)
  const now = performance.now(), slow = now - lastSlowSync >= 200;
  if (slow) lastSlowSync = now;
  for (const s of sources) if (s instanceof CameraSource && (slow || wantedCams.has(s) || s.id === lampSource?.())) moved = s.sync() || moved;
  for (const s of sources) if (s instanceof SplitSource) moved = s.sync() || moved;
  if (moved) renderSources();
}

/** Switch the A/B split of picture panel `idx` on or off (head button, control API). */
function setSplit(idx: number, on: boolean, b?: Source) {
  const p = state.panels[idx];
  if (p.scope !== 'picture') return;
  const had = p.ab;
  const ab = { ...(had ?? { mode: 'off' as const, b: 'stage:cst', pos: 0.5, gain: 4 }) };
  if (on) {
    // B: as chosen; first time (or B gone): the next video input after A
    const a = panelSource(p);
    if (b) ab.b = `src:${b.id}`;
    else if (!had || (ab.b.startsWith('src:') && !sources.some((x) => `src:${x.id}` === ab.b))) {
      const vids = sources.filter((x) => x.kind !== 'audio' && !(x instanceof SplitSource));
      const next = vids.slice(vids.indexOf(a!) + 1).concat(vids).find((x) => x !== a);
      if (next) ab.b = `src:${next.id}`;
    }
    ab.mode = 'split';
  } else ab.mode = 'off';
  p.ab = ab;
  if (on && ab.spread) spreadSplit(idx);
  save(); renderPanels(); refreshPanelSettings(p);
}
/** The other unpinned panels that are not picture panels follow picture panel `idx` (#177). */
function spreadSplit(idx: number) {
  for (const j of dock.openIdx()) {
    const q = state.panels[j];
    if (j !== idx && q && !q.pin && q.scope !== 'picture' && !isAudio(q.scope) && !isLight(q.scope)) q.follow = idx;
  }
}
function followPanel(p: PanelState, idx: number | undefined) {
  if (idx === undefined || state.panels[idx] === p) delete p.follow; else p.follow = idx;
  save(); renderPanels();
}

/**
 * One row per source: unfold arrow, status, number in its identity colour, name, short format and
 * a ⋯ menu for the rare actions. Everything else sits in the body of the card (foldCard).
 */
function srcHead(s: Source, i: number, name: HTMLElement, actions: Kid[]): HTMLElement {
  const fmt = s.status === 'error' ? t('main.src.error') : shortFormat(s);
  const menu = popover({ label: '⋯', title: t('main.src.more'), cls: 'src-menu', align: 'end', content: () => actions });
  menu.panel.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('button')) menu.close(); });
  const toggle = iconButton('▸', t('main.src.fold'), () => {}, { attrs: { class: 'icon src-toggle', 'aria-expanded': String(srcOpen.has(s.id)) } });
  const head = h('div', { class: 'src-head' }, toggle, statusDot(s.status),
    h('span', { class: 'idx', style: `--src-col:${sourceColour(s)}` }, String(i + 1)), name,
    h('span', { class: 'src-fmt', 'data-fmt': s.id, title: s.status === 'error' ? s.message : '' }, fmt), menu);
  // a click on the row (not on a field or button) folds the card too
  head.addEventListener('click', (e) => { if (!(e.target as HTMLElement).closest('input, button, select, .pop')) toggle.click(); });
  return head;
}

/** Wrap everything below the head in the body of the card and apply the unfolded state. */
function foldCard(card: HTMLElement, s: Source): HTMLElement {
  card.dataset.idx = String(sources.indexOf(s)); // position in the list: the groups reorder the cards
  const head = card.firstElementChild as HTMLElement;
  const body = h('div', { class: 'src-body' }, ...[...card.children].slice(1));
  card.append(body);
  const toggle = head.querySelector<HTMLButtonElement>('.src-toggle')!;
  const apply = (open: boolean) => { card.classList.toggle('open', open); body.hidden = !open; toggle.setAttribute('aria-expanded', String(open)); toggle.textContent = open ? '▾' : '▸'; };
  apply(srcOpen.has(s.id));
  toggle.onclick = () => { if (srcOpen.has(s.id)) srcOpen.delete(s.id); else srcOpen.add(s.id); apply(srcOpen.has(s.id)); };
  return card;
}

/** Card of a camera or a split: what it is made of; colour and chain belong to the input. */
function derivedCard(s: CameraSource | SplitSource, i: number): HTMLElement {
  const head = srcHead(s, i,
    s instanceof CameraSource
      ? h('input', { class: 'name', value: s.name, 'aria-label': t('main.sources'), onchange: (e: Event) => { s.name = (e.target as HTMLInputElement).value; save(); renderPanels(); } })
      : h('span', { class: 'name' }, s.name),
    [button(s instanceof CameraSource ? t('main.src.remove') : t('panel.splitOff'), () => (s instanceof CameraSource ? removeSource(s) : setSplit(s.panel, false)), { variant: 'danger' })]);
  const card = h('div', { class: `src derived ${s.status}`, 'data-derived': s.kind }, head);
  if (s instanceof CameraSource) {
    const size = s.cropSize;
    const inputs = sources.filter((x) => x !== s.parent && x.kind !== 'audio' && !isDerived(x));
    const sz = size ? `${size[0]}×${size[1]}` : '–';
    card.append(
      row(!s.fromTile ? chip(t('cam.whole'))
        : s.viaBridge ? chip(t('cam.badgeBridge', { size: sz }), { tone: 'ok', cls: 'camchip', title: t('cam.badgeBridgeTitle'), attrs: { 'data-cam-bridge': '' } })
          : chip(t('cam.badge', { size: sz }), { tone: 'warn', cls: 'camchip', title: t('cam.badgeTitle') }),
        h('span', { class: 'hint' }, s.tile ? t('cam.ofTile', { input: s.parent.name, tile: s.tile }) : t('cam.of', { input: s.parent.name }))),
      ...(inputs.length ? [row(select('', [['', t('cam.replace')], ...inputs.map((x) => [x.id, `${sources.indexOf(x) + 1} ${x.name}`] as [string, string])], (v) => {
        const to = sources.find((x) => x.id === v);
        if (to) { s.rehang(to); save(); renderSources(); renderPanels(); }
      }, t('cam.replaceTitle')))] : []),
      // tile picture in the bridge (width, rate) and the camera's number at the switcher (#217)
      classRow('opts',
        ...(s.fromTile ? [
          select(String(s.tileWidth), [['0', t('cam.width.own')], ['1920', '1920'], ['960', '960'], ['480', '480']], (v) => { s.tileWidth = Number(v); save(); syncTiles(); }, t('cam.widthTitle')),
          select(String(s.tileFps), [['0', t('cam.fps.input')], ['25', '25 fps'], ['10', '10 fps'], ['5', '5 fps']], (v) => { s.tileFps = Number(v); save(); syncTiles(); }, t('cam.fpsTitle')),
        ] : []),
        select(String(s.mixer), [['0', t('cam.mixer.auto', { n: allCameras().indexOf(s) + 1 })], ...Array.from({ length: 20 }, (_, k) => [String(k + 1), t('cam.mixer.n', { n: k + 1 })] as [string, string])],
          (v) => { s.mixer = Number(v); save(); strip?.render(); }, t('cam.mixerTitle'))),
      hint(t('cam.colour', { input: s.parent.name })));
  } else card.append(hint(t('split.card', { n: s.panel + 1 })));
  card.append(h('div', { class: 'msg', 'data-msg': s.id, role: s.status === 'error' ? 'alert' : null }, s.message));
  return foldCard(card, s);
}

/** A control row with a layout class: 'opts' = grid of short selects, 'stack' = one long select per line. */
function classRow(cls: 'opts' | 'stack', ...kids: Parameters<typeof row>) { const r = row(...kids); r.classList.add(cls); return r; }

function renderSources() {
  const cards = sources.map((s, i) => {
    if (isDerived(s)) return derivedCard(s, i);
    const set = s.settings;
    const upd = (patch: Partial<SourceSettings>, reconnect = false) => {
      Object.assign(s.settings, patch); save();
      if (reconnect && (s.kind === 'stream' || isBridgeFile(s)) && s.status !== 'idle') s.connectStream(s.url, bridgeUrl());
      renderSources();
    };
    const running = s.status === 'live' || s.status === 'connecting';
    const card = h('div', { class: `src ${s.status}` },
      srcHead(s, i,
        h('input', { class: 'name', value: s.name, 'aria-label': t('main.sources'), onchange: (e: Event) => { s.name = (e.target as HTMLInputElement).value; save(); renderPanels(); } }),
        [s.kind !== 'audio' && button(t('cam.split'), () => openSplitDialog(s), { title: t('cam.splitTitle'), attrs: { class: 'btn camsplit-open' } }),
          button(t('main.src.remove'), () => removeSource(s), { variant: 'danger' })]),
    );
    if (s.kind === 'stream') {
      const urlIn = textInput(s.url, () => {}, { placeholder: 'rtsp://host/stream · rist://@host:8194', mono: true, onEnter: () => connect(), attrs: { class: 'url', 'aria-label': t('ui.address') } });
      const deck = s.url.startsWith('decklink:');
      const connectButton = running ? button(t('main.src.disconnect'), () => s.stop()) : button(t('main.src.connect'), () => connect(), { variant: 'primary' });
      const connect = () => {
        const wasRist = /^rist:/i.test(s.url);
        s.url = streamRoute.normalise(urlIn.value.trim()); urlIn.value = s.url;
        save(); s.connectStream(s.url,bridgeUrl());
        if (wasRist !== /^rist:/i.test(s.url) || deck !== s.url.startsWith('decklink:')) renderSources();
      };
      const bridgeUi: BridgeUi = {
        http: () => bridgeUrl().replace(/^ws/, 'http'), hud: alertHud, upd,
        connect: (url, name) => { urlIn.value = url; if (name) s.name = name; if (url !== s.url) { s.settings.device = {}; if (/^(decklink|aja|ndi|wincap|folder|file):/.test(url)) s.settings.depth = 16; if (url.startsWith('decklink:')) s.settings.deckLinkBits ??= 10; if (url.startsWith('aja:')) s.settings.ajaBits ??= 10; } connect(); renderSources(); },
      };
      card.append(
        row(urlIn, connectButton),
        ...(deck ? [h('strong', { class: 'src-section' }, t('ui.input')), deckLinkRow(s, bridgeUi), decodeRow(s, bridgeUi), interlaceRow(s, bridgeUi)].filter((el): el is Node => !!el) : []),
        ...(/^rist:/i.test(s.url) ? [row(chip('',{ attrs:{'data-rist':s.id} }))] : []),
        // a released file typed in here as `file:<name>` brings its transport along (#191)
        ...(s.clip ? transportControls(s) : []),
        h('div', { class: 'preview-controls' },
          h('strong', { class: 'src-section' }, t('ui.preview')),
          h('div', { class: 'source-grid' },
            ...bridgeQualitySelects(s, upd),
            sourceField(t('ui.sound'), select(set.audio === false ? '0' : '1', [['1', t('main.src.audio')], ['0', t('main.src.noAudio')]], (v) => upd({ audio: v === '1' }, true), t('main.src.audioTitle'))),
            ...trackSelect(s, upd),
            ...(!deck ? [
              sourceField(t('ui.transport'), select(set.transport, [['tcp', 'TCP'], ['udp', 'UDP']], (v) => upd({ transport: v as 'tcp' | 'udp' }, true), t('main.src.transportTitle'))),
              sourceField(t('ui.codec'), select(set.codec ?? 'raw', [['raw', t('main.src.raw')], ['h264', 'H.264 · 8 bit']], (v) => upd({ codec: v as 'raw' | 'h264' }, true), t('main.src.codecTitle'))),
              sourceField(t('ui.qc'), select(set.signalStats ? '1' : '0', [['0', t('tools.qc.signalOff')], ['1', t('tools.qc.signalOn')]],
                (v) => upd({ signalStats: v === '1' }, true), t('tools.qc.signalTitle'))),
            ] : []))),
        row(
          select(set.lowLatency === undefined ? '' : set.lowLatency ? '1' : '0', [['', t('main.src.llGlobal', { mode: state.lowLatency ? 'Low Latency' : t('main.normal') })], ['1', 'Low Latency'], ['0', t('main.src.llNormal')]],
            (v) => { upd({ lowLatency: v === '' ? undefined : v === '1' }, true); refreshHeads(); }, LOW_LATENCY_HINT),
          h('span', { class: 'llmeasure', 'data-llsrc': s.id, title: t('main.src.llMeasureTitle') }, latencyMeasureText(s))),
        ...(s.lowLatency ? [h('details', { class: 'llsettings' },
          h('summary', { title: describeLowLatency(s.llConfig) }, `Low Latency: ${describeLowLatency(s.llConfig)}`),
          ...lowLatencyFields(set.ll ?? {}, true, (patch) => {
            const ll: Partial<LowLatencyConfig> = { ...set.ll, ...patch };
            for (const k of Object.keys(ll) as (keyof LowLatencyConfig)[]) if (ll[k] === undefined) delete ll[k];
            upd({ ll }, true); refreshHeads();
          }).map(([label, el]) => field(label, el)))] : []),
        ...(!deck ? [row(
          h('div', { class: 'presets' }, ...['bars', 'ramp', 'testsrc', 'colors'].map((p) =>
            button(p, () => { urlIn.value = `test:${p}`; connect(); }, { small: true, title: t('main.src.testN', { name: p }) })),
            // devices (DeckLink, AJA, NDI®, ST 2110, capture devices) are added from "+ Quelle" and "Gefunden" (#221)
            folderButton(bridgeUi, (window as unknown as { lzsDesktop?: DesktopApi }).lzsDesktop?.watchFolder)))] : []),
        ...[bridgeDeviceRow(s, bridgeUi, renderSources), blackmagicCameraHint(s.url.startsWith('device:') ? s.url.replace(/#.*$/, '') : '', s), ajaRow(s, bridgeUi), ndiRow(s), wincapRow(s), st2110Row(s, bridgeUi), ...(!deck ? [decodeRow(s, bridgeUi), interlaceRow(s, bridgeUi)] : [])].filter((x): x is Node => !!x),
        ...(sourceFfmpegText(s.url, bridgeHealth) ? [h('p', { class: 'hint', 'data-ffmpeg-source': '' }, sourceFfmpegText(s.url, bridgeHealth))] : []),
      );
    } else if (s.url === SIM_URL) {
      card.append(hint(SHADING_T.simCard));
    } else if (s.kind === 'pattern') {
      card.append(...patternControls(s));
    } else if (s.kind === 'audio') {
      card.append(...audioSourceControls(s, save, renderSources, bridgeUrl));
    } else {
      if (s.hasTransport) card.append(...transportControls(s));
      if (s.kind === 'file') card.append(...fileControls(s, upd));
      if (s.kind === 'webcam') card.append(deviceRow(s));
      if ((s.kind === 'screen' || s.kind === 'webcam' || s.isVideoFile) && running) {
        card.append(row(
          button(t('main.src.crop'), () => { if (!s.cropToRoi()) alertHud(t('main.src.dragFirst')); renderSources(); }, { small: true, title: t('main.src.cropTitle') }),
          s.crop && button(t('main.src.cropOff'), () => { s.clearCrop(); renderSources(); }, { small: true })));
      }
      card.append(row(
        running ? button(t('main.src.stop'), () => s.stop())
          : button(s.kind === 'file' ? t('main.src.chooseFile') : s.kind === 'folder' ? t('main.src.chooseFolder') : t('main.src.start'), () => startLocal(s), { variant: 'primary' })));
      if (s.kind === 'folder') card.append(h('details', { class: 'hint' }, h('summary', {}, 'Lightroom, Capture One, Resolve'), STILL_WORKFLOW()));
    }
    const ar = audioRow(s, renderSources);
    if (ar) card.append(ar);
    // conversion, matrix, gamut and CST/LUT fold into "Colour" (#256): the cards stay short
    if (s.kind !== 'audio') card.append(colourDetails(s, classRow('stack',
      groupedSelect(set.transfer, transferGroups(`auto: ${transferLabel(s.transfer)} (${s.transferOrigin})`),
        (v) => { const f = transferFunktion(v); if (f && gesperrtFunktion(f)) { alertHud(gesperrtText(f)); renderSources(); return; } upd({ transfer: v as SourceSettings['transfer'] }); }, t('main.src.transferTitle')),
      select(set.colorspace, [['auto', `Matrix auto: ${s.colorspace} (${s.colorspaceOrigin})`], ['709', 'Rec.709'], ['2020', 'Rec.2020'], ['601', 'Rec.601 525 (SMPTE-C)'], ['601-625', 'Rec.601 625 (EBU)']], (v) => upd({ colorspace: v as SourceSettings['colorspace'] }), t('main.src.matrixTitle'))),
      row(
        groupedSelect(set.gamut ?? 'auto', [
          ['', [['auto', `Gamut auto (${GAMUTS[s.gamut].name})`]]],
          ['Video', (['709', 'p3', '2020', '601', '601-625'] as GamutId[]).map((k) => [k, GAMUTS[k].name])],
          [t('main.src.camAces'), (Object.keys(CAMERA_GAMUTS) as GamutId[]).map((k) => [k, GAMUTS[k].name])],
        ], (v) => upd({ gamut: v as SourceSettings['gamut'] }), t('main.src.gamutTitle')),
        s.transfer === 'hlg' ? select(String(s.hlgLw), HLG_PEAKS.map((n) => [String(n), t('main.src.hlgDisplay', { n })]), (v) => upd({ hlgLw: Number(v) }), t('main.src.hlgTitle')) : ''),
      chainControls(s, upd)));
    if (s.url === 'resolve:' && s.status === 'live') card.append(resolveRouteRow(s));
    const rr = recordRow(s);
    if (rr) {
      rr.classList.add('source-record');
      if (s.url.startsWith('decklink:')) {
        const take = h('div', { class: 'source-take' },
          h('strong', { class: 'src-section' }, s.audio ? t('record.settings') : t('ui.videoOnly')), rr);
        card.insertBefore(take, card.querySelector('.preview-controls'));
      } else card.append(rr);
    }
    // always there, empty when there is nothing to say (CSS hides it): the status text changes
    // with every statistics message and is updated in place instead of rebuilding the card
    card.append(h('div', { class: 'msg', 'data-msg': s.id, role: s.status === 'error' ? 'alert' : null }, s.message));
    if (s.kind === 'webcam' && s.status === 'live') card.append(row(chip('', { attrs: { 'data-srcfps': s.id } })));
    // LUT files dropped on a source card: LUT 1, with Shift LUT 2
    card.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); card.classList.add('drop'); } });
    card.addEventListener('dragleave', () => card.classList.remove('drop'));
    card.addEventListener('drop', (e) => { card.classList.remove('drop'); const f = [...(e.dataTransfer?.files ?? [])]; if (f.length && isLutFile(f[0])) { e.preventDefault(); loadLutInto(s, f[0], e.shiftKey ? 'lut2' : 'lut1'); } });
    return foldCard(card, s);
  });
  const q = srcFilter.trim().toLowerCase();
  const search = $<HTMLInputElement>('#source-search');
  search.hidden = sources.length < SRC_SEARCH_FROM;
  if (search.hidden && srcFilter) { srcFilter = ''; search.value = ''; }
  const match = (s: Source) => !q || `${s.name} ${s.url} ${shortFormat(s)}`.toLowerCase().includes(q);
  const pb = playbackBar();
  const groups = groupSources(sources, (s) => ({ kind: s.kind, url: s.url, derived: isDerived(s) }));
  const grouped = groups.length > 1;
  const parts = groups.map((g) => {
    const rows = g.items.filter((x) => match(x.item)).map((x) => cards[x.index]);
    if (!rows.length) return null;
    const closed = grouped && !q && srcGroupClosed.has(g.group);
    const name = t(`main.srcg.${g.group}` as 'main.srcg.devices');
    return h('section', { class: `src-group${closed ? ' closed' : ''}`, 'data-group': g.group },
      grouped && h('button', { type: 'button', class: 'src-ghead', 'aria-expanded': String(!closed), title: t('main.srcg.toggle', { name }), onclick: () => { if (srcGroupClosed.has(g.group)) srcGroupClosed.delete(g.group); else srcGroupClosed.add(g.group); try { localStorage.setItem(GROUPS_KEY, JSON.stringify([...srcGroupClosed])); } catch { /* ignore */ } renderSources(); } },
        h('span', { class: 'src-gcaret', 'aria-hidden': 'true' }, closed ? '▸' : '▾'), h('span', { class: 'src-gname' }, name), h('span', { class: 'src-gcount' }, String(rows.length))),
      h('div', { class: 'src-gbody', hidden: closed }, ...rows));
  }).filter((x): x is HTMLElement => !!x);
  $('#source-list').replaceChildren(...(pb ? [pb] : []), ...(parts.length ? parts : [h('p', { class: 'hint' }, t('main.src.noMatch'))]));
}

/** Source cards whose "Colour" block is open (kept across rebuilds of the list). */
const colourOpen = new Set<string>();
function colourDetails(s: Source, ...kids: Kid[]): HTMLElement {
  const d = h('details', { class: 'src-colour', open: colourOpen.has(s.id) || null },
    h('summary', { title: t('main.src.colourTitle') }, `${t('main.src.colour')}: ${transferLabel(s.transfer)} · ${s.colorspace} · ${GAMUTS[s.gamut].name}`),
    ...kids);
  d.addEventListener('toggle', () => { if ((d as HTMLDetailsElement).open) colourOpen.add(s.id); else colourOpen.delete(s.id); });
  return d;
}

const isLutFile = (f: File) => LUT_EXTENSIONS.some((x) => f.name.toLowerCase().endsWith(x));

async function loadLutInto(s: Source, f: File, slot: 'lut1' | 'lut2') {
  try {
    await addLutFile(f);
    s.settings.chain = { ...s.settings.chain, [slot]: f.name };
    save(); await refreshRecent(); renderSources(); refreshHeads(); needClear = true;
    alertHud(t('main.lut.loaded', { file: f.name, slot: slot === 'lut1' ? 'LUT 1' : 'LUT 2', source: s.name }));
  } catch (e) { alertHud(t('main.lut.unreadable', { error: (e as Error).message })); }
}

let recentLutNames: string[] = [];
async function refreshRecent() { recentLutNames = await recentLuts(); }

/** Free/Pro: PQ and HLG are HDR, the camera log curves belong to log/LUT. */
const transferFunktion = (v: string) => (v === 'pq' || v === 'hlg' ? 'hdr' : v in LOG_CURVES ? 'log-lut' : null);

function transferGroups(autoLabel: string, withAuto = true): [string, [string, string][]][] {
  return [
    ['', withAuto ? [['auto', autoLabel]] : []],
    ['Display (SDR)', [['sdr', `SDR BT.1886 (γ ${num(2.4, 1)})`], ['g22', `Gamma ${num(2.2, 1)}`], ['g26', `Gamma ${num(2.6, 1)}`], ['g28', `Gamma ${num(2.8, 1)}`], ['srgb', 'sRGB'], ['linear', 'Linear']]],
    ['HDR', [['pq', proLabel('PQ ST 2084', 'hdr')], ['hlg', proLabel('HLG', 'hdr')]]],
    [t('main.tr.camLog'), Object.entries(LOG_CURVES).map(([k, c]) => [k, proLabel(c.name, 'log-lut')] as [string, string])],
  ];
}
const gamutGroups = (): [string, [string, string][]][] => [
  ['Video', (['709', 'p3', '2020', '601', '601-625'] as GamutId[]).map((k) => [k, GAMUTS[k].name])],
  [t('main.src.camAces'), (Object.keys(CAMERA_GAMUTS) as GamutId[]).map((k) => [k, GAMUTS[k].name])],
];

/** CST / LUT block of a source card (chain.ts). */
function chainControls(s: Source, upd: (p: Partial<SourceSettings>) => void): Node {
  // Free/Pro: CST, camera presets and LUTs are log/LUT; locked, the block stays visible with its mark
  if (gesperrtFunktion('log-lut')) return h('details', { class: 'chain' }, h('summary', {}, 'CST / LUT ', proMarke('log-lut')), hint(gesperrtText('log-lut')));
  const ch: ChainSettings = s.settings.chain ?? {};
  const cst: CstSettings = { ...DEFAULT_CST, ...ch.cst };
  const setChain = (patch: Partial<ChainSettings>) => { upd({ chain: { ...ch, ...patch } }); refreshHeads(); needClear = true; };
  const setCst = (patch: Partial<CstSettings>) => setChain({ cst: { ...cst, ...patch } });
  const peaks = autoPeaks({ transfer: s.transfer, gamut: s.gamut, lw: s.hlgLw }, { transfer: cst.transfer, gamut: cst.gamut, lw: cst.lw ?? 1000 });
  const num = (v: number | undefined, auto: number, title: string, set: (n: number) => void) =>
    numberInput(v || '', (n) => set(n || 0), { min: 0, title, placeholder: `auto ${Math.round(auto)}`, size: 'l' });
  const lutSel = (slot: 'lut1' | 'lut2') => {
    const cur = ch[slot] ?? '';
    const file = filePicker(LUT_EXTENSIONS.join(','), ([f]) => loadLutInto(s, f, slot));
    const names = [...new Set([...recentLutNames, ...LUTS.keys()])];
    const opts: [string, string][] = [['', slot === 'lut1' ? t('main.lut.none1') : t('main.lut.none2')],
      ...names.map((n) => [n, `${slot === 'lut1' ? 'LUT 1' : 'LUT 2'}: ${n}`] as [string, string]), ['__load', t('main.lut.load')]];
    if (cur && !names.includes(cur)) opts.splice(1, 0, [cur, t('main.lut.notLoaded', { name: cur })]);
    const sel = select(cur, opts, async (v) => {
      if (v === '__load') { file.pick(); return; }
      if (v && !(await ensureLut(v))) { alertHud(t('main.lut.notStored', { name: v })); return; }
      setChain({ [slot]: v || undefined });
    }, t('main.lut.fileTitle'));
    return h('span', { class: 'lutslot' }, sel, file.input);
  };
  const out = ch.lutOut ?? {};
  const summary = [cst.on ? `CST → ${GAMUTS[cst.gamut].name} ${transferLabel(cst.transfer)}` : '', ch.lut1 ? `LUT ${ch.lut1}` : '', ch.lut2 ? `LUT ${ch.lut2}` : ''].filter(Boolean).join(' · ');
  return h('details', { class: 'chain', open: !!summary },
    h('summary', { title: t('main.chain.summaryTitle') }, `CST / LUT${summary ? `: ${summary}` : ''}`),
    row(
      select('', [['', t('main.chain.camPreset')], ...CAMERA_PRESETS.map((p) => [p.id, `${p.name} → Rec.709`] as [string, string])], (v) => {
        const p = CAMERA_PRESETS.find((x) => x.id === v);
        if (!p) return;
        const t = CST_TARGETS[0];
        upd({ transfer: p.curve, gamut: 'auto', chain: { ...ch, cst: { ...cst, on: true, gamut: t.gamut, transfer: t.transfer, tonemap: t.tonemap } } });
        refreshHeads(); needClear = true;
      }, t('main.chain.camPresetTitle')),
      select('', [['', t('main.chain.target')], ...CST_TARGETS.map((t) => [t.id, t.name] as [string, string])], (v) => {
        const t = CST_TARGETS.find((x) => x.id === v);
        if (t) setCst({ on: true, gamut: t.gamut, transfer: t.transfer, tonemap: t.tonemap, lw: 1000 });
      })),
    row(
      checkbox(cst.on, 'CST', (v) => setCst({ on: v }), t('main.chain.cstTitle')),
      groupedSelect(cst.gamut, gamutGroups(), (v) => setCst({ gamut: v as GamutId }), t('main.chain.tgtGamut')),
      groupedSelect(cst.transfer, transferGroups('', false), (v) => setCst({ transfer: v as CstSettings['transfer'] }), t('main.chain.tgtTransfer'))),
    row(
      select(cst.tonemap ?? 'bt2390', Object.entries(TONEMAP_LABELS) as [string, string][], (v) => setCst({ tonemap: v as ToneMap }), t('main.chain.tonemapTitle')),
      num(cst.srcPeak, peaks.src, t('main.chain.srcPeak'), (n) => setCst({ srcPeak: n })),
      num(cst.tgtPeak, peaks.tgt, t('main.chain.tgtPeak'), (n) => setCst({ tgtPeak: n })),
      cst.transfer === 'hlg' ? select(String(cst.lw ?? 1000), HLG_PEAKS.map((n) => [String(n), t('main.chain.tgtHlg', { n })]), (v) => setCst({ lw: Number(v) })) : ''),
    row(lutSel('lut1'), lutSel('lut2')),
    (ch.lut1 || ch.lut2) && row(
      groupedSelect(out.transfer ?? 'auto', transferGroups(t('main.chain.lutOutTransfer')), (v) => setChain({ lutOut: { ...out, transfer: v === 'auto' ? undefined : v as CstSettings['transfer'] } }), t('main.chain.lutOutTitle')),
      groupedSelect(out.gamut ?? 'auto', [['', [['auto', t('main.chain.lutOutGamut')]]], ...gamutGroups()], (v) => setChain({ lutOut: { ...out, gamut: v === 'auto' ? undefined : v as GamutId } }))),
    row(button(t('main.lut.vendor'), () => showLutLibrary(s), { small: true, title: t('main.lut.vendorTitle') })),
    hint(t('main.chain.dropHint')));
}

/** Download a BBC HDR LUT into LUT 1 of a source; its output space becomes the LUT output (#210). */
async function loadBbcInto(s: Source | undefined, l: BbcLut, m: { close(): void }) {
  try {
    await loadBbcLut(l);
    if (!s) { await refreshRecent(); renderSources(); alertHud(t('main.lut.bbcStored', { name: bbcLutName(l) })); return; }
    const ch = s.settings.chain ?? {};
    // what reaches LUT 1: the CST output if the CST is on, else the source itself
    const at = ch.cst?.on ? { transfer: ch.cst.transfer, gamut: ch.cst.gamut } : { transfer: s.transfer, gamut: s.gamut };
    s.settings.chain = { ...ch, lut1: bbcLutName(l), lutOut: { transfer: l.out.transfer, gamut: l.out.gamut, lw: l.lw } };
    save(); await refreshRecent(); renderSources(); refreshHeads(); needClear = true;
    m.close();
    const warn = bbcLutMismatch(l, at);
    alertHud(t('main.lut.loaded', { file: bbcLutName(l), slot: 'LUT 1', source: s.name }) + (warn ? ` – ⚠ ${warn}` : ''));
  } catch (e) { alertHud(t('main.lut.bbcFailed', { error: (e as Error).message })); }
}

function showLutLibrary(s?: Source) {
  const m = openModal({ title: t('main.lut.vendorHead'), cls: 'lutlib', size: 'lg', body: [
    kicker(t('main.lut.bbcHead')),
    hint(t('main.lut.bbcHint')),
    h('div', { class: 'table-wrap' }, table(BBC_LUTS.map((l) => [l.id, l.label,
      button(s ? t('main.lut.bbcLoad') : t('main.lut.bbcStore'), () => void loadBbcInto(s, l, m), { small: true, title: s ? t('main.lut.bbcLoadTitle', { source: s.name }) : t('main.lut.bbcStoreTitle') })]))),
    h('p', { class: 'hint' }, link(BBC_LUT_REPO, t('main.lut.bbcRepo'))),
    kicker(t('main.lut.vendorKicker')),
    hint(t('main.lut.vendorHint')),
    h('div', { class: 'table-wrap' }, table(LUT_SOURCES.map((l) => [l.vendor, l.looks, l.url ? link(l.url, t('main.lut.download')) : '–', h('span', { class: 'hint' }, l.note)]))),
  ] });
}

function patternSelect(value: string, onchange: (id: string) => void) {
  const groups = [...new Set(PATTERNS.map((p) => p.group))];
  const favs = favouritePatterns();
  return h('select', { class: 'pattern', title: t('main.pattern.title'), onchange: (e: Event) => onchange((e.target as HTMLSelectElement).value) },
    // favourites first (#52); the same pattern also stays in its own group
    ...(favs.length ? [h('optgroup', { label: t('main.pattern.favs') }, ...favs.map((p) => h('option', { value: p.id, selected: p.id === value }, p.name)))] : []),
    ...groups.map((g) => h('optgroup', { label: g },
      ...PATTERNS.filter((p) => p.group === g).map((p) => h('option', { value: p.id, selected: p.id === value && !favs.includes(p) }, p.name)))));
}

function patternControls(s: Source): Node[] {
  const pt = s.pattern;
  const apply = (patch: Partial<PatternState>) => { Object.assign(pt, patch); save(); s.startPattern(); };
  const step = (d: number) => {
    const i = PATTERNS.findIndex((p) => p.id === pt.id);
    apply({ id: PATTERNS[(i + d + PATTERNS.length) % PATTERNS.length].id });
  };
  const label = textInput(pt.label, (v) => apply({ label: v }), { placeholder: t('main.pattern.label'), attrs: { class: 'url' } });
  const imgs = filePicker('image/*', async (files) => {
    const r = await addUserImages(files);
    r.errors.forEach(alertHud);
    if (r.added.length) { apply({ id: r.added[0].id }); renderSources(); }
  }, true);
  const fav = isFavourite(pt.id);
  return [
    row(
      iconButton('◀', t('main.pattern.prev'), () => step(-1), { small: true }),
      patternSelect(pt.id, (id) => { apply({ id }); renderSources(); }),
      iconButton('▶', t('main.pattern.next'), () => step(1), { small: true }),
      button(fav ? '★' : '☆', () => setFavourite(pt.id, !fav), { small: true, pressed: fav, title: fav ? t('main.pattern.unfav') : t('main.pattern.fav'), attrs: { class: `btn mini fav${fav ? ' on' : ''}` } })),
    row(
      resolutionControls(pt, apply),
      label),
    ...(patternById(pt.id).note ? [hint(patternById(pt.id).note!)] : []),
    row(
      button(t('main.pattern.out'), () => openOutput(pt), { variant: 'primary', title: t('main.pattern.outTitle') }),
      button(t('main.pattern.images'), () => imgs.pick(), { title: t('main.pattern.imagesTitle') }), imgs.input,
      button(t('main.pattern.manage'), () => openTestImages(testMediaHost), { title: t('main.pattern.manageTitle') }),
      button(t('main.pattern.videos'), () => openTestVideos(testMediaHost), { title: t('main.pattern.videosTitle') })),
  ];
}

/** Preset resolutions, the LED wall's picture size, or any size (free, e.g. an LED wall). */
function resolutionControls(pt: PatternState, applyPt: (p: Partial<PatternState>) => void): Node {
  const apply = (p: Partial<PatternState>) => { applyPt(p); renderSources(); };
  const cur = `${pt.width}x${pt.height}`, wall = pictureSize(ledSettings().wall), wallKey = `${wall.w}x${wall.h}`;
  const opts: [string, string][] = RESOLUTIONS.map(([w, hh]) => [`${w}x${hh}`, `${w}×${hh}`]);
  if (!opts.some(([k]) => k === wallKey)) opts.push([wallKey, t('main.res.ledWall', { w: wall.w, h: wall.h })]);
  if (!opts.some(([k]) => k === cur)) opts.push([cur, `${pt.width}×${pt.height}`]);
  const size = (v: number) => Math.max(16, Math.min(16384, Math.round(v) || 16));
  const both = () => apply({ width: size(Number(w.value)), height: size(Number(hh.value)) });
  const w = numberInput(pt.width, both, { min: 16, max: 16384, title: t('main.res.wTitle'), size: 'l' });
  const hh = numberInput(pt.height, both, { min: 16, max: 16384, title: t('main.res.hTitle'), size: 'l' });
  return h('span', { class: 'row' },
    select(cur, opts, (v) => { const [a, b] = v.split('x').map(Number); apply({ width: a, height: b }); }, t('main.res.title')), w, '×', hh);
}

function openOutput(pt: PatternState) {
  const q = new URLSearchParams({ out: pt.id, w: String(pt.width), h: String(pt.height), label: pt.label });
  window.open(`${location.pathname}?${q}`, 'lz-scopes-pattern', 'popup,width=1280,height=720');
}

// own pictures, logo, favourites and test videos (#52)
const testMediaHost: TestMediaHost = {
  usePattern: (id) => {
    const s = sources.find((x) => x.kind === 'pattern') ?? addSource('pattern', t('main.pattern.title'));
    s.pattern.id = id; save(); s.startPattern(); renderSources();
  },
  openVideo: (url, v) => {
    const s = addSource('file', `${v.title} ${v.version}`.slice(0, 40));
    // the HDR encodes carry no colour tags: set what the publisher states
    if (v.transfer) s.settings.transfer = v.transfer;
    if (v.gamut) s.settings.gamut = v.gamut;
    s.openVideoUrl(url, `${v.title} ${v.version}`.slice(0, 40)).then(() => { renderSources(); renderPanels(); });
  },
  hud: (m) => alertHud(m),
};
onUserPatternsChange(() => {
  // the logo patterns follow the chosen logo
  sources.filter((x) => x.kind === 'pattern' && (x.pattern.id === 'logo' || x.pattern.id === 'testcard-logo' || x.pattern.id.startsWith('img:'))).forEach((x) => x.startPattern());
  renderSources();
});
registerMenuCommand('sources', { id: 'testimages', label: t('menu.testImages') }, () => { if (gesperrtFunktion('testbild')) return alertHud(gesperrtText('testbild')); openTestImages(testMediaHost); });
registerMenuCommand('sources', { id: 'testvideos', label: t('menu.testVideos'), title: t('menu.testVideosTitle') }, () => { if (gesperrtFunktion('testbild')) return alertHud(gesperrtText('testbild')); openTestVideos(testMediaHost); });

async function startLocal(s: Source) {
  if (s.kind === 'pattern') return s.startPattern();
  if (s.kind === 'folder') return s.startFolder();
  if (s.kind === 'screen' && desktop?.captureSources) return pickWindow(s);
  if (s.kind === 'webcam' || s.kind === 'screen') return s.startCapture(s.kind).then(() => refreshDevices().then(renderSources));
  // file through the bridge (#188): ffmpeg decodes it, so the file's own depth and codec survive
  const pick = fileRoute(s) === 'bridge' ? mediaFilePicker() : null;
  if (pick) {
    const f = await pick();
    if (!f) return;
    s.openBridgeFile(f.url, f.file.slice(0, 40), bridgeUrl());
    renderSources(); renderPanels();
    return;
  }
  filePicker('video/*,image/*', ([f]) => { s.openFile(f).then(renderPanels); }).pick();
}

/**
 * File sources (#188). The bridge decodes with ffmpeg (ProRes, DNxHR, v210, 10-bit HEVC,
 * 16-bit stills, up to 16 bit), the browser path with `<video>` (8 bit, but with transport).
 * The bridge path needs the desktop app (it releases the file) and a bridge on this computer.
 */
const mediaFilePicker = () => (desktop?.mediaFile && isLocalHost(bridgeUrl()) ? desktop.mediaFile : null);
const isBridgeFile = (s: Source) => s.kind === 'file' && s.url.startsWith('file:');
const fileRoute = (s: Source) => s.settings.fileRoute ?? (mediaFilePicker() ? 'bridge' : 'video');

function fileControls(s: Source, upd: (patch: Partial<SourceSettings>, reconnect?: boolean) => void): Node[] {
  const out: Node[] = [];
  if (mediaFilePicker()) {
    out.push(row(select(fileRoute(s), [['bridge', t('main.src.fileBridge')], ['video', t('main.src.fileVideo')]],
      (v) => { s.stop(); upd({ fileRoute: v as 'bridge' | 'video' }); }, t('main.src.fileRouteTitle'))));
  }
  if (isBridgeFile(s)) {
    out.push(h('div', { class: 'source-grid' }, ...bridgeQualitySelects(s, upd), ...trackSelect(s, upd)));
    out.push(h('p', { class: 'hint' }, t('main.src.fileBridgeHint')));
  }
  return out;
}

/** Sound tracks of a file with more than one (#362): mono tracks as pairs, one group is measured at a time. */
function trackSelect(s: Source, upd: (patch: Partial<SourceSettings>, reconnect?: boolean) => void): Node[] {
  const a = s.url.startsWith('file:') ? (s.info?.audio as AudioStreamInfo | null | undefined) : null;
  if (!a?.groups || a.groups.length < 2) return [];
  return [sourceField(t('ui.track'), select(a.track ?? a.groups[0].id, a.groups.map((g) => [g.id, g.id === 'all' ? t('main.src.trackAll', { ch: g.channels }) : t('main.src.track', { id: g.id, ch: g.channels })] as [string, string]),
    (v) => upd({ audioTrack: v }, true), t('main.src.trackTitle')))];
}

function sourceField(label: string, control: HTMLSelectElement) {
  return h('label', { class: 'source-field' }, h('span', {}, label), control);
}

/** Analysis width, frame rate and bit depth of a bridge source (stream card and file card). */
function bridgeQualitySelects(s: Source, upd: (patch: Partial<SourceSettings>, reconnect?: boolean) => void): Node[] {
  const set = s.settings;
  return [
    sourceField(t('ui.width'), select(String(set.width), [['640', '640 px'], ['960', '960 px'], ['1280', '1280 px'], ['1920', '1920 px'], ['0', t('main.native')]], (v) => upd({ width: Number(v) }, true), s.lowLatency && effectiveWidth(set.width, true, s.llConfig.width) !== set.width ? t('main.src.widthLimited', { px: s.llConfig.width }) : t('main.src.widthTitle'))),
    sourceField(t('ui.rate'), select(String(set.fps), [['0', t('main.src.fpsAll')], ['10', '10 fps'], ['25', '25 fps'], ['30', '30 fps']], (v) => upd({ fps: Number(v) }, true), t('main.src.fpsTitle'))),
    sourceField(t('ui.depth'), select(set.yuv ? 'yuv' : String(set.depth), [['8', '8 bit'], ['16', '16 bit'], ['yuv', '16 bit Y′CbCr']], (v) => upd(v === 'yuv' ? { depth: 16, yuv: true } : { depth: Number(v) as 8 | 16, yuv: false }, true), t('main.src.depthTitle'))),
    // delay (#244): fastest (varies) or fixed after capture (constant, nothing dropped for speed)
    sourceField(t('ui.delay'), select(set.latency === 'fixed' ? String(set.latencyMs ?? 200) : 'fast',
      [['fast', t('main.src.latFast')], ...[100, 200, 300, 500].map((ms) => [String(ms), t('main.src.latFixed', { ms })] as [string, string])],
      (v) => upd(v === 'fast' ? { latency: 'fast' } : { latency: 'fixed', latencyMs: Number(v) }, true), t('main.src.latTitle'))),
  ];
}

/** Camera / USB capture device selection (labels are only known after the first permission). */
let videoDevices: MediaDeviceInfo[] = [];
async function refreshDevices() {
  try { videoDevices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput'); } catch { videoDevices = []; }
}
navigator.mediaDevices?.addEventListener?.('devicechange', () => refreshDevices().then(renderSources));
function deviceRow(s: Source): Node {
  if (!videoDevices.length) refreshDevices().then(() => { if (videoDevices.length) renderSources(); });
  const opts: [string, string][] = videoDevices.map((d, i) => [d.deviceId, d.label || t('main.dev.n', { n: i + 1 })]);
  const pick = row(select(s.deviceId, opts.length ? opts : [['', t('main.dev.default')]], (id) => {
    s.name = videoDevices.find((d) => d.deviceId === id)?.label.replace(/\s*\([0-9a-f:]+\)$/i, '').slice(0, 40) || s.name;
    s.startCapture('webcam', id).then(() => { refreshDevices().then(renderSources); });
  }, t('main.dev.title')));
  const bm = blackmagicCameraHint(videoDevices.find((d) => d.deviceId === s.deviceId)?.label ?? s.name, s);
  return bm ? h('div', {}, pick, bm) : pick;
}

/**
 * Desktop Video also offers the card as a system camera (macOS camera, Windows "Blackmagic WDM
 * Device"): 8 bit, converted by the system, no sound, on Windows often no picture at all (#221) –
 * the DeckLink path measures the signal itself (10 bit, sound, timecode).
 */
function blackmagicCameraHint(name: string, s?: Source): HTMLElement | null {
  if (!name || !isBlackmagicCamera(name)) return null;
  return h('div', { class: 'row', 'data-blackmagic-camera': '' }, hint(t('main.dev.blackmagicHint')),
    button(t('main.dev.useDecklink'), () => void addDeckLinkSource(s), { variant: 'primary', small: true }));
}

/** Desktop app: choose a window or screen (thumbnails), e.g. DaVinci Resolve's viewer. */
async function pickWindow(s: Source) {
  const list = await desktop!.captureSources!();
  const m = openModal({ title: t('main.pick.title'), size: 'xl', body: [
    hint(t('main.pick.hint')),
    h('div', { class: 'thumbs' }, ...list.map((c) => h('button', { class: 'thumb', title: c.name, onclick: () => { m.close(); s.name = c.name.slice(0, 40); s.startCapture('screen', undefined, c.id); } },
      h('img', { src: c.thumb, alt: '' }), h('span', {}, c.name)))),
  ], actions: [button(t('common.cancel'), () => m.close())] });
}

/** Resolve source card (#88): which route the picture takes now, why, and how colour-accurate it is. */
function resolveRouteRow(s: Source) {
  const r = s.resolveRoute ?? { route: 'still' as const, playing: false };
  const { label, detail } = routeText(r);
  const pick = !desktop?.captureSources && r.playing && r.why === 'browser'
    ? button(t('source.resolve.pickWindow'), () => { void resolvePlayback.pickWindow(s); }, { small: true, title: t('source.resolve.pickWindowTitle') }) : '';
  return h('div', { class: 'resolve-route', 'data-route': r.route },
    row(h('span', { class: `route-chip route-${r.route}` }, label), pick),
    hint(detail));
}

function addResolve() {
  const s = addSource('stream', 'DaVinci Resolve', 'resolve:', { depth: 16, fps: 10, width: 1920 });
  s.connectStream('resolve:', bridgeUrl());
}

/** DeckLink/UltraStudio through the bridge's helper: 10 bit (v210) into the 16-bit transport, with sound. */
function addDeckLinkSource(replace?: Source) {
  return addDeckLink(() => bridgeUrl().replace(/^ws/, 'http'), alertHud, (url, name) => {
    if (replace) removeSource(replace);
    state.sidebar = true; applySidebar();
    const s = addSource('stream', name, url, { depth: 16, deckLinkBits: 10 });
    s.connectStream(url, bridgeUrl());
  });
}

/** AJA card through the bridge's helper: 10 bit (v210) into the 16-bit transport, with sound. */
function addAjaSource() {
  return addAja(() => bridgeUrl().replace(/^ws/, 'http'), alertHud, (url, name) => {
    state.sidebar = true; applySidebar();
    const s = addSource('stream', name, url, { depth: 16, ajaBits: 10 });
    s.connectStream(url, bridgeUrl());
  });
}

/** Capture device of the bridge's machine through ffmpeg (dshow / AVFoundation / V4L2). */
function addBridgeSource(pick: typeof addNdi, settings: Partial<SourceSettings>) {
  return pick(() => bridgeUrl().replace(/^ws/, 'http'), alertHud, (url, name) => {
    state.sidebar = true; applySidebar();
    const s = addSource('stream', name, url, settings);
    s.connectStream(url, bridgeUrl());
  });
}

/**
 * Free/Pro function of an add-source kind (src/lizenz.ts). 'stream' asks for a URL first: RTSP and
 * RTMP are Free, the URL decides when the source connects.
 */
const KIND_FUNKTION: Record<string, string | null> = {
  pattern: 'testbild', stream: null, resolve: 'bildschirm', decklink: 'decklink', aja: 'aja', device: 'kamera', ndi: 'ndi', wincap: 'bildschirm',
  st2110: 'st2110', st2110gen: 'st2110', webcam: 'kamera', screen: 'bildschirm', file: 'datei-8bit', 'file-video': 'datei-8bit', folder: 'datei-8bit',
  audio: 'kamera', generator: 'testbild', playback: 'aufnahme', testimages: 'testbild', testvideos: 'testbild',
};
const kindFunktion = (kind: string) => (kind === 'file' && mediaFilePicker() ? 'datei-16bit' : KIND_FUNKTION[kind] ?? null);

/** Add a source of a kind (sidebar buttons and Quellen menu). */
function addSourceOfKind(kind: string) {
  const f = kindFunktion(kind);
  if (f && gesperrtFunktion(f)) { alertHud(gesperrtText(f)); return; }
  switch (kind) {
    case 'pattern': return void startLocal(addSource('pattern', t('main.src.patternN', { n: sources.length + 1 })));
    case 'stream': { state.sidebar = true; applySidebar(); save(); return void addSource('stream', `Stream ${sources.length + 1}`); }
    case 'resolve': return addResolve();
    case 'decklink': return addDeckLinkSource();
    case 'aja': return addAjaSource();
    case 'device': return addBridgeSource(addCaptureDevice, {});
    case 'ndi': return addBridgeSource(addNdi, { depth: 16 });
    case 'wincap': return addBridgeSource(addWincap, { depth: 16 });
    // ST 2110-30/-31/-40 from the network (#226): the dialog builds the st2110: URL
    case 'st2110': return openSt2110Dialog({
      http: () => bridgeUrl().replace(/^ws/, 'http'), hud: alertHud, upd: () => {},
      connect: (url, name) => { state.sidebar = true; applySidebar(); const s = addSource('stream', name ?? 'ST 2110', url); s.connectStream(url, bridgeUrl()); },
    });
    // ST 2110 test signal generators of the bridge (#237)
    case 'st2110gen': return openSt2110GenDialog({ http: () => bridgeUrl().replace(/^ws/, 'http'), hud: alertHud, upd: () => {}, connect: () => {} });
    case 'webcam': case 'screen': case 'file': case 'folder': return void startLocal(addSource(kind));
    // the browser path on purpose (#191): 8 bit, but with crop, ROI and the clip's own sound
    case 'file-video': { const s = addSource('file'); s.settings.fileRoute = 'video'; return void startLocal(s); }
    case 'audio': return addAudioSource('device');
    case 'generator': return addAudioSource('generator');
  }
}
/**
 * The "+ Quelle" bar, in groups (UX analysis 11/2026, #221): devices, network, files & this
 * computer, test & sound. Built after start-up, because it asks the desktop app.
 */
const ADD_KEY = 'lzs.addClosed';
const addClosed = () => { try { return !!localStorage.getItem(ADD_KEY); } catch { return false; } };
function renderAddMenu() {
  $('#add').classList.toggle('closed', addClosed());
  // every kind stays listed; a Pro kind carries a quiet mark ("Pro", locked: "🔒 In Pro")
  const b = (kind: string, label: string, title = '') => button(label, () => addSourceOfKind(kind), { title, small: true, attrs: { 'data-add-kind': kind, ...proAttr(kindFunktion(kind)) } });
  // each group is a dropdown (Lars 12/2026): one row per group, the kinds in its menu
  const group = (id: 'devices' | 'network' | 'files' | 'test', label: string, ...items: HTMLElement[]) =>
    h('div', { class: 'add-group' }, dropMenu({ id: `add-${id}`, label, items, icon: symbolIcon(id), cls: 'add-menu', data: { 'data-add-group': id } }));
  $('#add').replaceChildren(
    // the buttons fold away once the sources are set up (kept per user)
    h('button', { type: 'button', class: 'add-title', 'aria-expanded': String(!addClosed()), title: t('main.add.fold'), onclick: () => { try { localStorage.setItem(ADD_KEY, addClosed() ? '' : '1'); } catch { /* ignore */ } renderAddMenu(); } }, `${addClosed() ? '▸' : '▾'} ${t('main.add.source')}`),
    group('devices', t('main.add.gDevices'), b('decklink', 'Blackmagic DeckLink', t('main.add.decklinkTitle')), b('aja', 'AJA', t('main.add.ajaTitle')),
      b('device', t('main.add.device'), t('main.add.deviceTitle')), b('webcam', t('main.add.webcam'), t('main.add.webcamTitle'))),
    group('network', t('main.add.gNetwork'), b('stream', t('main.add.stream'), t('menu.src.streamTitle')), b('ndi', 'NDI®', `${t('bridgeui.ndiTitle')} ${NDI_NOTICE}`),
      b('wincap', t('main.add.wincap'), t('bridgeui.wincapTitle')),
      b('st2110', 'ST 2110…', t('st2110.buttonTitle')), b('st2110gen', t('gen2110.button'), t('gen2110.buttonTitle')),
      b('resolve', 'DaVinci Resolve', t('main.add.resolveTitle'))),
    group('files', t('main.add.gFiles'),
      b('file', t('main.add.file')),
      // desktop app: the file goes through the bridge by default (full depth). The browser path
      // stays one click away – it is 8 bit, but it crops and brings the clip's own sound.
      ...(mediaFilePicker() ? [b('file-video', t('main.add.fileVideo'), t('main.add.fileVideoTitle'))] : []),
      b('folder', t('main.add.folder'), t('main.add.folderTitle')), b('screen', t('main.add.screen'), t('main.add.screenTitle')),
      button(t('playback.add'), () => { if (gesperrtFunktion('aufnahme')) { alertHud(gesperrtText('aufnahme')); return; } openRecordingsDialog(); }, { title: t('playback.addTitle'), small: true, attrs: proAttr('aufnahme') })),
    group('test', t('main.add.gTest'), b('pattern', t('main.pattern.title')), b('audio', 'Audio', t('main.add.audioTitle'))),
  );
}

const FOUND_KIND: Record<Found['kind'], string> = { decklink: 'DeckLink', aja: 'AJA', ndi: 'NDI®', device: 'Capture', st2110: 'ST 2110' };
/**
 * Inputs the bridge sees but that are no source yet (src/deviceScan.ts): one click adds them. A
 * Blackmagic card that only shows as a system camera gets the way to the DeckLink source instead.
 */
function renderFound(list: Found[]) {
  const el = $('#found');
  el.hidden = !list.length;
  const add = list.filter((f) => !f.blackmagicCamera), bm = list.find((f) => f.blackmagicCamera);
  el.replaceChildren(...(list.length ? [
    h('span', { class: 'add-label' }, t('main.add.found')),
    h('div', { class: 'add-btns' }, ...add.map((f) => button(`+ ${f.name}`, () => addFound(f), { small: true, variant: 'primary', title: t('main.add.foundTitle', { kind: FOUND_KIND[f.kind], url: f.url }) })),
      ...(bm ? [h('div', { 'data-found-blackmagic': '' }, hint(t('main.add.foundBlackmagic', { name: bm.name })),
        button(t('main.dev.useDecklink'), () => void addDeckLinkSource(), { small: true, variant: 'primary', title: t('main.add.decklinkTitle') }))] : [])),
  ] : []));
}
function addFound(f: Found) {
  const fn = KIND_FUNKTION[f.kind] ?? null;
  if (fn && gesperrtFunktion(fn)) { alertHud(gesperrtText(fn)); return; }
  state.sidebar = true; applySidebar();
  const s = addSource('stream', f.name, f.url, f.kind === 'decklink' ? { depth: 16, deckLinkBits: 10 } : f.kind === 'aja' ? { depth: 16, ajaBits: 10 } : f.kind === 'ndi' ? { depth: 16 } : {});
  s.connectStream(f.url, bridgeUrl());
  renderFound([]);
}

/** Add an audio source and, if no audio panel is open, a pinned level/loudness panel for it. */
function addAudioSource(mode: AudioInput['mode']) {
  const s = addSource('audio', mode === 'generator' ? 'Generator' : `Audio ${sources.length + 1}`);
  s.audioIn.mode = mode;
  save();
  if (!openViews().some((v) => isAudio(state.panels[v.idx].scope))) {
    const idx = state.panels.length;
    state.panels.push({ ...panel('audio-meter'), sourceId: s.id, pin: true });
    save();
    dock.addPanel(idx);
  }
  s.startAudio().then(renderSources);
  renderSources();
}

// ---------------------------------------------------------------- panels

interface PanelView {
  idx: number; el: HTMLElement; head: HTMLElement; body: HTMLElement; blit: HTMLCanvasElement; overlay: HTMLCanvasElement; zoom: HTMLButtonElement;
  /** the one-time gesture hint in the body: its text follows the scope (3D scopes rotate) */
  hint: HTMLElement;
  /** amber flag in the head while this panel smooths (#179); the full sentence is its tooltip */
  sig?: HTMLButtonElement;
  /** the ⚙ popover; kept across head refreshes so an open popover stays open */
  pop?: PopoverEl; popScope?: ScopeType;
  /** the ? help card (src/help/scopeHelp.ts), when the scope help is switched on */
  help?: PopoverEl; helpScope?: ScopeType;
}
const views = new Map<number, PanelView>();
/** Views of the panels currently in the dock. */
const openViews = () => dock.openIdx().map((i) => views.get(i)).filter((v): v is PanelView => !!v);

/** Identity colour of a source (by its place in the list): source card, panel head and dock tab. */
const SOURCE_COLOURS = ['#4cc2ff', '#ffb347', '#7be08a', '#ff7aa8', '#c39bff', '#ffd84d', '#5fe0d2', '#ff8a5c'];
const sourceColour = (s: Source | null) => (s ? SOURCE_COLOURS[Math.max(0, sources.indexOf(s)) % SOURCE_COLOURS.length] : 'transparent');

function panelSource(p: PanelState, depth = 0): Source | null {
  // following a picture panel (#177): its split while that is a source, else whatever it shows
  if (p.follow !== undefined && depth < 4) {
    const q = state.panels[p.follow];
    if (q && q !== p && q.scope === 'picture') {
      if (splitOn(q) && q.ab!.b.startsWith('src:')) { const sp = splitSourceOf(p.follow); if (sp) return sp; }
      return panelSource(q, depth + 1);
    }
  }
  return sources.find((s) => s.id === p.sourceId) ?? sources[0] ?? null;
}

const panelTitle = (idx: number) => `${idx + 1} · ${SCOPE_LABELS[state.panels[idx]?.scope ?? 'picture']}`;

/** The element dockview shows for a panel; built once, its header re-filled on changes. */
function panelElement(idx: number): HTMLElement {
  let v = views.get(idx);
  if (!v) {
    state.panels[idx] ??= panel('wf-luma');
    const p = () => state.panels[idx];
    const blit = h('canvas', { class: 'blit' });
    const overlay = h('canvas', { class: 'overlay' });
    // zoom level (#89): shown while zoomed, click resets
    const zoom = h('button', { class: 'zoomchip', hidden: true, 'data-zoom': '1', title: t('gesture.chipTitle'), onclick: () => resetView(idx), onpointerdown: (e: Event) => e.stopPropagation() });
    // one-time hint until the first zoom (UX analysis 11/2026: the gestures were only in a tooltip
    // of a chip that appears after zooming); hidden by CSS for scopes without zoom
    const hint = h('span', { class: 'gesture-hint', 'aria-hidden': 'true' }, gestureText(p().scope));
    const body = h('div', { class: 'body' }, blit, overlay, zoom, hint);
    // one row with the dock tab (#261, src/dock.ts places it); right click = the ⚙ popover
    const head = h('div', { class: 'phead', 'data-panel': String(idx), ondblclick: () => toggleSolo(idx),
      oncontextmenu: (e: Event) => { e.preventDefault(); views.get(idx)?.pop?.open(); } });
    const el = h('div', { class: 'panel', 'data-panel': String(idx) }, head, body);
    // swipe up / down on the head = full screen and back (#185)
    attachHeadSwipe(head, () => dock.isMaximized(idx), () => toggleSolo(idx));
    // double click: reset a zoomed view, otherwise solo
    body.addEventListener('dblclick', (e) => { if ((e.target as HTMLElement).closest('.zoomchip')) return; resetView(idx); });
    shading.attach(body, idx, p);
    attachPanelGestures(idx, p, body);
    attachPointer(p(), body);
    attachSkinDrag(p(), body);
    // long press (touch, pen) = the panel's ⚙ settings (#185)
    attachLongPress(el, body, () => views.get(idx)?.pop?.open(), () => shading.owns(p().scope));
    body.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const panel = p(), s = panelSource(panel);
      if (!s) return;
      const b = body.getBoundingClientRect(), r = contentRect(panel, b.width, b.height, s.width / s.height);
      const points = panel.probes ?? [];
      const hit = panel.scope === 'picture' ? nearestProbe(points.map(q => ({ x: q.x*r.w, y: q.y*r.h })),
        e.clientX-b.left-r.x, e.clientY-b.top-r.y, 14) : -1;
      if (hit >= 0) setProbes(panel, s, points.filter((_,i) => i !== hit));
      else { clearMeasurements(s, panel.scope === 'picture' ? panel : undefined); save(); }
      refreshHeads();
    });
    v = { idx, el, head, body, blit, overlay, zoom, hint };
    views.set(idx, v);
    fillHead(v);
  }
  return v.el;
}

/**
 * Panel head: scope, source, stage chip, pin | chips, ⚙ popover | solo. The parts are refilled
 * on changes; the ⚙ popover is kept (an open one stays open) unless the scope changes.
 */
/** Source identity colour at the panel's tab edge (#256); the dock may not exist yet while it builds. */
function tintTab(idx: number, on: boolean) {
  let tab: HTMLElement | null = null;
  try { tab = dock.tabEl(idx); } catch { return; }
  if (!tab) return;
  tab.classList.toggle('srccol', on);
  tab.style.setProperty('--src-col', sourceColour(panelSource(state.panels[idx])));
}

function fillHead(v: PanelView) {
  const idx = v.idx, p = state.panels[idx];
  if (!v.head.firstChild) {
    // Smoothing changes what is measured, so it is disclosed in the head (#179). A button, not a
    // chip: touch has no tooltip, and this way the switches that caused it are one tap away.
    // It sits beside .pchips, not in it – the ≤ 480 px container rule hides those, and a
    // measurement disclosure must not be hidden to save space.
    v.sig = button([h('span', { class: 'sigword' }, t('panel.sig.chip')), h('span', { class: 'sigmark', 'aria-hidden': 'true' }, '≈')],
      () => views.get(idx)?.pop?.open(), { small: true, attrs: { class: 'btn mini warn sigchip', 'aria-label': t('panel.sig.chip') } });
    v.sig.hidden = true;
    v.head.append(h('span', { class: 'plead' }), h('div', { class: 'opts', title: t('panel.moveDrag') }, h('span', { class: 'pchips' }), v.sig),
      iconButton('⤢', t('panel.solo'), () => toggleSolo(idx)));
  }
  const [lead, opts] = [v.head.children[0] as HTMLElement, v.head.children[1] as HTMLElement];
  const multi = sources.length > 1 && !isLight(p.scope) && p.scope !== 'tiles';
  // picture panels this one can follow (#177)
  let followable: number[] = [];
  try { followable = dock.openIdx().filter((j) => j !== idx && state.panels[j]?.scope === 'picture'); } catch { /* dock not built yet */ }
  // the scope by name on panel and head (tests and the control API find panels by it)
  v.el.dataset.scope = p.scope; v.head.dataset.scope = p.scope;
  // the source's identity colour also at the tab edge (#256), with more than one source
  tintTab(idx, multi);
  lead.replaceChildren(...[
    groupedSelect(scopeMenuValue(p.scope, p.picture), scopeMenu().map(([g, o]) => [g, o.map(([v, l]) => [v, proLabel(l, funktionFuerScope(v))])] as [string, [string, string][]]), (val) => {
      const m = parseScopeMenu(val);
      // Free/Pro: a locked panel type stays listed, choosing it says why
      const pf = funktionFuerScope(m.scope);
      if (pf && gesperrtFunktion(pf)) { alertHud(gesperrtText(pf)); fillHead(v); return; }
      p.scope = m.scope; if (m.picture) p.picture = m.picture; p.view = undefined; if (m.scope === 'vector' || m.scope === 'hls' || m.scope === 'cie') p.colorize = true; save(); fillHead(v); dock.setTitle(idx);
    }, SCOPE_LABELS[p.scope], { 'aria-label': t('ui.scope') }),
    multi && picker({
      value: p.follow !== undefined && followable.includes(p.follow) ? `follow:${p.follow}` : panelSource(p)?.id ?? '',
      title: t('panel.sourceTitle'), cls: 'srcsel', style: `--src-col:${sourceColour(panelSource(p))}`, recentKey: 'lzs.recentSources',
      searchLabel: t('panel.srcSearch'), recentLabel: t('panel.srcRecent'), emptyLabel: t('panel.srcNone'),
      items: [
        // the level in the header (#262): cameras or inputs; the panel's own source always stays listed
        ...groupSources(sources, (s) => ({ kind: s.kind, url: s.url, derived: isDerived(s) })).flatMap((g) => g.items).filter(({ item: s }) => listed(s) || s === panelSource(p)).map(({ item: s, index: i }): PickItem => ({ value: s.id, label: `${i + 1} ${s.name}`, compactLabel: String(i + 1), group: t(`main.srcg.${sourceGroup({ kind: s.kind, url: s.url, derived: isDerived(s) })}` as 'main.srcg.devices'), colour: sourceColour(s), status: s.status, meta: shortFormat(s) })),
        ...followable.map((j): PickItem => ({ value: `follow:${j}`, compactLabel: `↳${j + 1}`, label: t('panel.followPanel', { n: j + 1 }), group: t('panel.followGroup') })),
        ...sources.map((s, i) => [s, i] as const).filter(([s]) => listed(s)).map(([s, i]): PickItem => ({ value: `all:${s.id}`, label: t('panel.allPanelsTo', { n: i + 1, name: s.name }), group: t('panel.allPanels') })),
      ],
      onChange: (val) => (val.startsWith('all:') ? switchAll(val.slice(4)) : val.startsWith('follow:') ? followPanel(p, Number(val.slice(7))) : switchSource(p, val)),
    }),
    // A/B split in one click (#177); ⚙ holds B, the line and "other panels follow"
    p.scope === 'picture' && iconButton('◧', splitOn(p) ? t('panel.splitOff') : t('panel.splitOn'), () => setSplit(idx, !splitOn(p)), { pressed: splitOn(p), attrs: { class: `icon splitbtn${splitOn(p) ? ' on' : ''}` } }),
    stageChip(p),
    multi && iconButton('📌', p.pin ? t('panel.pinned') : t('panel.pin'), () => { p.pin = !p.pin; save(); fillHead(v); }, { pressed: !!p.pin, attrs: { class: `icon pin${p.pin ? ' on' : ''}` } }),
    // source group (#238): one click goes A → B → C → D → none; the members of a group share their source
    multi && iconButton(inGroup(p) ? p.group! : '◫', inGroup(p) ? t('panel.groupOf', { group: p.group! }) : t('panel.group'), () => {
      const next = inGroup(p) ? PANEL_GROUPS[PANEL_GROUPS.indexOf(p.group as typeof PANEL_GROUPS[number]) + 1] ?? '' : PANEL_GROUPS[0];
      setGroup(p, next);
    }, { pressed: inGroup(p), attrs: { class: `icon srcgroup${inGroup(p) ? ' on' : ''}`, 'data-group': p.group ?? '' } }),
  ].filter((x): x is HTMLElement => !!x));
  (opts.firstChild as HTMLElement).replaceChildren(...[latencyChip(p), cameraChip(p), roiChip(p)].filter((x): x is HTMLElement => !!x));
  if (!v.pop || v.popScope !== p.scope) {
    v.pop?.remove();
    // In small panels pin and group move here to keep the picker and settings reachable.
    v.pop = popover({ label: [symbolIcon('settings'), h('span', { class: 'plabel' }, t('common.settings'))], title: t('panel.settingsOf', { scope: SCOPE_LABELS[p.scope] }), heading: SCOPE_LABELS[p.scope], align: 'end', cls: 'psettings', content: () => [...noteRow(state.panels[idx]), ...compactSourceSettings(v), ...panelSettings(state.panels[idx])],
      // tablets: a sheet over this panel (#185); the head may sit in the dock's group header (#261)
      over: () => v.el.getBoundingClientRect() });
    v.popScope = p.scope;
    opts.append(v.pop);
  }
  const wantHelp = helpOn() && hasHelp(p.scope);
  if (v.help && (!wantHelp || v.helpScope !== p.scope)) { v.help.remove(); v.help = undefined; }
  if (wantHelp && !v.help) {
    v.help = popover({ label: symbolIcon('help'), title: t('help.open', { scope: SCOPE_LABELS[p.scope] }), heading: SCOPE_LABELS[p.scope], align: 'end', cls: 'scopehelp', triggerCls: 'icon pop-trigger help-trigger', content: () => helpCard(state.panels[idx].scope, Object.keys(SCOPE_LABELS)),
      // beside the panel, so the card does not cover the trace it explains (#256)
      beside: (tr) => tr.closest('.dv-groupview, .panel')?.getBoundingClientRect() });
    v.helpScope = p.scope;
    opts.insertBefore(v.help, v.pop ?? null);
  }
}

/** What this panel smooths, in full, on top of its ⚙ popover (#179): touch has no tooltip. */
function noteRow(p: PanelState): Node[] {
  const note = panelNote(p, panelSource(p), sources);
  return note ? [h('p', { class: 'hint signote' }, note)] : [];
}

/** Measuring stage in the panel head, honest about stages that have nothing to apply. */
function stageChip(p: PanelState): HTMLElement | null {
  if (isAudio(p.scope) || p.scope === 'clock' || p.scope === 'genlock' || p.scope === 'simulcast' || p.scope === 'encoder' || p.scope === 'lens' || p.scope === 'sdi' || p.scope === 'ipnet' || isLight(p.scope)) return null;
  const n = stageNote(panelSource(p), p.stage ?? state.stage ?? 'signal');
  return n.text ? chip(n.text, { tone: n.warn ? 'warn' : undefined, cls: 'stagechip', title: t('panel.stageChipTitle') }) : null;
}

/** Re-fill all panel headers (sources or settings changed). */
function renderPanels() {
  views.forEach(fillHead);
  needClear = true;
  strip?.render(); syncTiles();
}

function addScopePanel(scope: ScopeType = 'wf-luma') {
  const idx = state.panels.length;
  state.panels.push(panel(scope));
  save();
  dock.addPanel(idx);
}

/** Settings of one measuring tool, shown in its ⚙ menu. */
/** Rebuild the rows of a panel's open ⚙ popover (rows appear or disappear). */
function refreshPanelSettings(p: PanelState) {
  p = innerOf.get(p) ?? p;
  const v = [...views.values()].find((x) => state.panels[x.idx] === p);
  if (v) { fillHead(v); v.pop?.refresh(); }
}

/** Tile panels show the settings of their inner scope through a view of the panel state (proxy → panel). */
const innerOf = new WeakMap<PanelState, PanelState>();

function tileSettings(p: PanelState): Node[] {
  const ts = sanitizeTiles(p.tiles);
  const setT = (patch: Partial<TileSettings>) => { p.tiles = { ...ts, ...patch }; Object.assign(ts, patch); save(); refreshPanelSettings(p); };
  const video = sources.filter((s) => s.kind !== 'audio');
  const rows: Node[] = [
    field(t('tiles.scope'), select(ts.scope, TILE_SCOPES.map((sc) => [sc, SCOPE_LABELS[sc]] as Option), (v) => setT({ scope: v as TileSettings['scope'] }), t('tiles.scopeTitle'))),
    field(t('tiles.sources'), ...video.map((s) => checkbox(ts.sources.includes(s.id), `${sources.indexOf(s) + 1} ${s.name}`, (on) => {
      const want = new Set(ts.sources); if (on) want.add(s.id); else want.delete(s.id);
      setT({ sources: video.filter((x) => want.has(x.id)).map((x) => x.id).slice(0, MAX_TILES) });
    }))),
    hint(t('tiles.hint', { max: MAX_TILES })),
  ];
  const inner = new Proxy(p, { get: (o, k) => (k === 'scope' ? ts.scope : Reflect.get(o, k)) });
  innerOf.set(inner, p);
  return [...rows, ...panelSettings(inner)];
}

/** Current diamond plot rect of a panel (for the magnifier presets). */
function diamondFrame(p: PanelState) {
  const v = [...views.values()].find((x) => state.panels[x.idx] === p);
  const b = v?.body.getBoundingClientRect();
  return plotRect('diamond', b?.width || 400, b?.height || 600);
}

function panelSettings(p: PanelState): Node[] {
  if (p.scope === 'tiles') return tileSettings(p);
  if (isAudio(p.scope)) return audioPanelSettings(p, save, () => refreshPanelSettings(p));
  if (isLight(p.scope)) return lightPanelSettings(p, save);
  if (p.scope === 'simulcast') return simulcastPanelSettings(p, save);
  if (p.scope === 'encoder') return encoderPanelSettings(p, save, sources);
  if (p.scope === 'lens') return lensPanelSettings(p, save, () => panelSource(p), () => refreshPanelSettings(p));
  if (p.scope === 'sdi') { const sr = panelSource(p); return sdiPanelSettings(sr, (patch) => { if (!sr) return; Object.assign(sr.settings, patch); save(); renderSources(); renderPanels(); refreshPanelSettings(p); }); }
  if (p.scope === 'genlock') return genlockPanelSettings(p, save);
  if (p.scope === 'clock') return clockPanelSettings(p, save, sources, () => refreshPanelSettings(p));
  const rows: Node[] = [];
  const row = (label: string, ...kids: Kid[]) => rows.push(field(label, ...kids));
  /** a global setting, rendered from its one description (label can differ in the panel) */
  const global = (s: Setting, label?: string) => rows.push(field(label ?? s.label(), ...settingControl(s)));
  row(t('settings.stage.point'), select(p.stage ?? 'auto', [['auto', t('panel.stageDefault', { stage: STAGE_LABELS[state.stage ?? 'signal'] })], ...STAGES.map((st) => [st, STAGE_LABELS[st]] as [string, string])],
    (v) => { p.stage = v === 'auto' ? undefined : v as Stage; save(); refreshHeads(); }, t('panel.stageTitle')));
  const check = (key: 'colorize' | 'log' | 'r103' | 'marks' | 'cieUv' | 'skinBand' | 'greenBand' | 'greenWedge' | 'centreBox', label: string, dflt = false) =>
    checkbox(p[key] ?? dflt, label, (v) => { p[key] = v; save(); refreshHeads(); });
  const scatter = canSmooth(p.scope);
  if (scatter) {
    row(t('panel.brightness'), slider(Math.log2(p.gain), (v) => { p.gain = 2 ** v; save(); }, { min: -3, max: 3, step: 0.1, reset: 0, title: t('panel.gainTitle') }));
  }
  // signal and display of this panel (#179): its own scale, and the two ways to smooth
  if (scatter || p.scope === 'hist' || p.scope === 'picture') {
    if (isWaveform(p.scope)) {
      const units = UNIT_OPTIONS();
      row(t('panel.sig.scale'), select(p.unit ?? '', [['', t('panel.sig.scaleGlobal', { unit: String(units.find(([u]) => u === state.unit)?.[1] ?? state.unit) })], ...units],
        (v) => { p.unit = (v || undefined) as Unit | undefined; save(); }, t('panel.sig.scaleTitle')));
    }
    if (scatter && (!p.crt?.on || p.smooth)) {
      row(t('panel.sig.signal'), select(String(p.smooth ?? 0), [['0', t('common.off')], ['1', '3×3'], ['2', '5×5']],
        (v) => { p.smooth = Number(v) as PanelState['smooth']; save(); refreshPanelSettings(p); }, t('panel.sig.signalTitle')));
      if (isWaveform(p.scope) && !p.crt?.on) {
        row(t('panel.sig.trace'), select(String(p.persist ?? 0), [['0', t('common.off')], ['300', `${num(0.3, 1)} s`], ['1000', '1 s'], ['3000', '3 s']],
          (v) => { p.persist = Number(v); save(); refreshPanelSettings(p); }, t('panel.sig.traceTitle')));
      }
      if (p.smooth || (p.persist && isWaveform(p.scope))) rows.push(hint(t('panel.sig.hint')));
    }
  }
  if (p.scope === 'parade' || p.scope === 'yrgb' || p.scope === 'wf-rgb') {
    row(t('panel.colour'), select(p.paradeColor ?? (p.scope === 'wf-rgb' || p.colorize ? 'channel' : 'mono'),
      [['mono', 'Mono'], ['channel', t('panel.channelColours')], ['source', t('panel.sourceColours')]], (v) => { p.paradeColor = v as PanelState['paradeColor']; save(); }));
  } else if (scatter && p.scope !== 'wf-skin' && p.scope !== 'wf-green' && p.scope !== 'wf-color' && p.scope !== 'surface') {
    row(t('panel.colour'), check('colorize', t('panel.traceInColour')));
  }
  if (p.scope === 'diamond') {
    row(t('panel.zoom'), select(p.view ? p.diamondZoom ?? 'full' : 'full', DIAMOND_ZOOMS.map((z) => [z, t(`scope.dzoom.${z}`)] as [string, string]),
      (v) => { p.diamondZoom = v as DiamondZoom; p.view = diamondZoomView(p.diamondZoom, diamondFrame(p), p.diamondSplit ? DIAMOND_SPLIT : 0); save(); }, t('panel.zoomTitle')));
    row('Split', checkbox(!!p.diamondSplit, t('panel.diamondSplit'), (v) => { p.diamondSplit = v; p.view = undefined; p.diamondZoom = 'full'; save(); refreshPanelSettings(p); }, t('panel.diamondSplitTitle')));
  }
  if (isWaveform(p.scope)) {
    global(SET.unit);
    row(t('panel.marks'), check('marks', t('panel.marksText'), true));
    row('EBU R 103', check('r103', t('panel.r103Text')));
    row(t('panel.waveFilter'), select(p.waveFilter ?? 'flat', [['flat', t('panel.waveFilterFlat')], ['recon', t('panel.waveFilterRecon')], ['lowpass', t('panel.waveFilterLow')]],
      (v) => { p.waveFilter = v as PanelState['waveFilter']; save(); refreshHeads(); refreshPanelSettings(p); }, t('panel.waveFilterTitle')));
    row(t('panel.zoom'), select(p.waveZoom ?? 'full', Object.entries(WAVE_ZOOM_LABELS) as [string, string][], (v) => { p.waveZoom = v as WaveZoom; p.view = undefined; save(); }, t('panel.zoomTitle')));
    const chans = channelsOf(p.scope);
    if (chans.length) {
      row(t('panel.channels'), ...chans.map((c) => checkbox(p.channels?.[c.key] !== false, c.name, (v) => { p.channels = { ...p.channels, [c.key]: v }; save(); })));
    }
    row(t('panel.labels'), checkbox(p.names !== false, t('panel.labelsText'), (v) => { p.names = v; save(); }));
  }
  if (hasGhost(p.scope)) {
    row(t('ghost.trace'), checkbox(!!p.ghost, t('ghost.traceText'), (v) => { p.ghost = v; save(); refreshPanelSettings(p); }, t('ghost.traceTitle')));
    if (p.ghost) {
      global(SET.refSource);
      global(SET.refMode);
      global(SET.refOpacity);
      if (refState().mode === 'frozen') row('', button(t('ghost.refreeze'), () => setRef({ mode: 'frozen' }, true), { small: true, title: t('ghost.refreezeTitle') }));
    }
  }
  if (p.scope === 'wf-skin') row(t('panel.skinRange'), check('skinBand', t('panel.skinBand'), true));
  if (p.scope === 'wf-green') row(t('panel.greenRange'), check('greenBand', t('panel.greenBand'), true));
  if (p.scope === 'match') return [...rows, ...matchPanelSettings(p, panelSource(p), matchUi(p))];
  if (p.scope === 'cube') {
    const c = { ...DEFAULT_CUBE, ...p.cube };
    const setCube = (patch: Partial<CubeSettings>) => { p.cube = { ...c, ...patch }; Object.assign(c, patch); save(); };
    row(t('panel.cube.space'), select(c.space, (Object.keys(CUBE_SPACE_LABELS) as CubeSpace[]).map((k) => [k, CUBE_SPACE_LABELS[k]] as [string, string]), (v) => setCube({ space: v as CubeSpace }),
      t('panel.cube.spaceTitle')));
    row(t('panel.cube.wire'), select(c.gamut, [['709', 'Rec.709'], ['p3', 'P3-D65'], ['2020', 'Rec.2020']], (v) => setCube({ gamut: v as CubeSettings['gamut'] }), t('panel.cube.wireTitle')));
    row(t('panel.colour'), check('colorize', t('panel.dotsInColour')));
    row(t('panel.cube.lutVolume'), select(c.lut ?? '', [['', t('common.off')], ...[...LUTS.keys()].map((n) => [n, n] as [string, string])], (v) => setCube({ lut: v || undefined }),
      t('panel.cube.lutTitle')));
    if (c.lut) {
      row(t('panel.cube.grid'), select(String(c.lutGrid ?? 17), [['9', '9³'], ['17', '17³'], ['33', '33³']], (v) => setCube({ lutGrid: Number(v) })));
      row('', checkbox(!!c.lutInput, t('panel.cube.inputGrid'), (v) => setCube({ lutInput: v })), checkbox(!!c.lutOnly, t('panel.cube.lutOnly'), (v) => setCube({ lutOnly: v })));
    }
    rows.push(hint(t('panel.cube.hint')));
  }
  if (p.scope === 'surface') {
    const c = { ...DEFAULT_SURFACE, ...p.surface };
    const setSurf = (patch: Partial<SurfaceSettings>) => { p.surface = { ...c, ...patch }; Object.assign(c, patch); save(); };
    row(t('panel.surface.axis'), select(c.axis, (['luma', 'r', 'g', 'b', 'sat'] as SurfaceAxis[]).map((k) => [k, t(`scope.surface.axis.${k}`)] as [string, string]), (v) => setSurf({ axis: v as SurfaceAxis }),
      t('panel.surface.axisTitle')));
    row(t('panel.colour'), select(c.colour, [['height', t('panel.surface.height')], ['source', t('panel.sourceColours')]], (v) => setSurf({ colour: v as SurfaceSettings['colour'] })));
    row(t('panel.surface.res'), select(String(c.res), SURFACE_RES.map((n) => [String(n), t('panel.surface.cols', { n })] as [string, string]), (v) => setSurf({ res: Number(v) }),
      t('panel.surface.resTitle')));
    row(t('panel.surface.view'), button(t('panel.surface.top'), () => { setSurf({ ...TOP_VIEW, colour: 'height' }); refreshPanelSettings(p); }, { small: true, title: t('panel.surface.topTitle') }),
      button(t('panel.surface.angled'), () => setSurf({ yaw: DEFAULT_SURFACE.yaw, pitch: DEFAULT_SURFACE.pitch }), { small: true }));
    rows.push(hint(t('panel.surface.hint')));
  }
  if (p.scope === 'chplot') {
    row(t('panel.channels'), select(String(p.pair ?? 0), CHANNEL_PAIRS.map((n, i) => [String(i), n] as [string, string]), (v) => { p.pair = Number(v); save(); }));
    row(t('panel.colour'), check('colorize', t('panel.dotsInColour')));
  }
  if (p.scope === 'minmax') {
    row(t('panel.minmax.limits'), select(p.minmax?.limits ?? 'r103', [['r103', 'EBU R 103 −5/105 %'], ['legal', t('panel.legal')]], (v) => { p.minmax = { ...p.minmax, limits: v as 'r103' }; save(); }));
    row(t('panel.minmax.targetLines'), textInput((p.minmax?.targets ?? []).join(', '), (val) => { p.minmax = { ...p.minmax, targets: val.split(/[,; ]+/).map(Number).filter((v) => Number.isFinite(v)).slice(0, 4) }; save(); }, { placeholder: t('panel.minmax.targets') }));
  }
  if (p.scope === 'satlum') row(t('panel.colour'), check('colorize', t('panel.dotsInColour')));
  if (p.scope === 'vector3') {
    // the two boundaries between shadows, mids and highlights, and which circle is shown alone
    const b = p.bands ?? [30, 70];
    const setBand = (i: 0 | 1, v: number) => {
      const n: [number, number] = [...b] as [number, number];
      n[i] = v;
      // vectorBands keeps the two in order and apart – the drawing uses exactly the same rule
      const [low, mid] = vectorBands(n);
      p.bands = [Math.round(low[1] * 100), Math.round(mid[1] * 100)];
      save(); refreshPanelSettings(p);
    };
    row(t('panel.vec3.limits'), numberInput(b[0], (v) => setBand(0, v), { min: 1, max: 98, size: 's' }), '%',
      numberInput(b[1], (v) => setBand(1, v), { min: 2, max: 99, size: 's' }), '% Y′');
    row(t('panel.vec3.big'), select(String(p.big ?? 0), [['0', t('panel.vec3.all')], ['1', t('panel.vec3.low')], ['2', t('panel.vec3.mid')], ['3', t('panel.vec3.high')]],
      (v) => { p.big = Number(v) as PanelState['big']; save(); }, t('panel.vec3.limitsTitle')));
    rows.push(hint(t('panel.vec3.hint')));
  }
  if (p.scope === 'qclog') {
    const q = { ...DEFAULT_QC, ...state.qc };
    const setQc = (patch: Partial<QcSettings>) => { state.qc = { ...q, ...patch }; Object.assign(q, patch); save(); };
    row(t('panel.qc.check'), checkbox(q.on, t('panel.qc.all'), (v) => setQc({ on: v })));
    const shown = new Set(p.qcTypes ?? QC_TYPES);
    rows.push(field('', ...QC_TYPES.map((qt) => checkbox(shown.has(qt), QC_LABELS[qt], (v) => { if (v) shown.add(qt); else shown.delete(qt); p.qcTypes = QC_TYPES.filter((x) => shown.has(x)); save(); }))));
    const qcNum = (value: number, min: number, max: number, set: (v: number) => void) => numberInput(value, set, { min, max, size: 's' });
    row(t('panel.qc.clip'), qcNum(q.clip * 100, 0.1, 10, (v) => setQc({ clip: v / 100 })), t('panel.qc.ofPixels'));
    row(t('panel.qc.black'), qcNum(q.black * 100, 0.5, 10, (v) => setQc({ black: v / 100 })), '% Y′');
    row(t('panel.qc.silence'), qcNum(-q.silenceDb, 30, 90, (v) => setQc({ silenceDb: -v })), '−dBFS');
    row(t('panel.qc.freeze'), qcNum(q.freezeMs / 1000, 0.5, 30, (v) => setQc({ freezeMs: v * 1000 })), 's');
    // thresholds of the bridge metrics (#202); the values come from ffmpeg signalstats
    row(t('tools.qc.tout'), qcNum(q.tout * 100, 0.001, 5, (v) => setQc({ tout: v / 100 })), t('panel.qc.ofPixels'));
    row(t('tools.qc.vrep'), qcNum(q.vrep * 100, 0.1, 50, (v) => setQc({ vrep: v / 100 })), t('tools.qc.ofLinesShort'));
    row(t('tools.qc.brng'), qcNum(q.brng * 100, 0.1, 50, (v) => setQc({ brng: v / 100 })), t('panel.qc.ofPixels'));
    // unexpected black bars (#310): expected border per side and tolerance, in % of width / height
    const bx = q.barsExpect ?? [0, 0, 0, 0];
    row(t('tools.qc.barsExpect'), ...(['L', 'T', 'R', 'B'] as const).map((side, k) => numberInput(bx[k], (v) => { const n = [...(q.barsExpect ?? bx)] as [number, number, number, number]; n[k] = v; setQc({ barsExpect: n }); }, { min: 0, max: 49, size: 's', title: side })), '% L T R B');
    row(t('tools.qc.barsTol'), qcNum(q.barsTol ?? 0.5, 0, 10, (v) => setQc({ barsTol: v })), '%');
    row(t('tools.qc.barsFrames'), qcNum(q.barsFrames ?? 3, 1, 40, (v) => setQc({ barsFrames: Math.round(v) })), t('tools.qc.barsFramesUnit'));
    rows.push(hint(t('tools.qc.signalHint')));
    row('', button(t('panel.qc.csv'), () => download(`lz-scopes-qc-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.csv`, toCsv(qcLog.events, p.qcTypes ?? QC_TYPES), 'text/csv;charset=utf-8'), { small: true }),
      button(t('panel.qc.html'), () => qcReportPrint(qcReportHtml(qcLog.events.filter((e) => (p.qcTypes ?? QC_TYPES).includes(e.type)), qcMeta())), { small: true }),
      button(t('panel.qc.stills'), () => qcStillsDialog(p.qcTypes ?? QC_TYPES), { small: true }),
      button(t('panel.qc.sqlite'), () => { void qcSqliteExport(p.qcTypes ?? QC_TYPES); }, { small: true }),
      button(t('panel.qc.clear'), () => qcLog.clear(), { small: true }));
  }
  // alarm frame (#182): which QC conditions of this panel's source light it up
  if (!isAudio(p.scope) && p.scope !== 'qclog') {
    const a = p.alarm ?? { on: false };
    const setA = (patch: Partial<AlarmSettings>) => { p.alarm = { ...a, ...patch }; save(); refreshPanelSettings(p); };
    row(t('panel.alarm.frame'), checkbox(a.on, t('panel.alarm.frameText'), (v) => setA({ on: v }), t('panel.alarm.frameTitle')));
    if (a.on) {
      const shown = new Set(a.types ?? QC_TYPES);
      rows.push(field('', ...QC_TYPES.map((qt) => checkbox(shown.has(qt), QC_LABELS[qt], (v) => {
        if (v) shown.add(qt); else shown.delete(qt);
        setA({ types: QC_TYPES.filter((x) => shown.has(x)) });
      }))));
      row(t('panel.alarm.hold'), numberInput((a.hold ?? DEFAULT_ALARM.hold) / 1000, (v) => setA({ hold: Math.max(0, v) * 1000 }), { min: 0, max: 120, size: 's' }), 's',
        numberInput(a.width ?? DEFAULT_ALARM.width, (v) => setA({ width: v }), { min: 1, max: 16, size: 's' }), t('panel.alarm.px'));
      row('', checkbox(a.green !== false, t('panel.alarm.green'), (v) => setA({ green: v }), t('panel.alarm.greenTitle')));
      rows.push(hint(t('panel.alarm.hint')));
    }
  }
  if (p.scope === 'timeline') {
    row(t('panel.tl.span'), select(String(p.span ?? 10), [['10', '10 s'], ['60', '1 min'], ['300', '5 min']], (v) => { p.span = Number(v) as PanelState['span']; save(); }));
    row(t('panel.tl.sampling'), checkbox(!!p.everyFrame, t('panel.tl.everyFrame'), (v) => { p.everyFrame = v; save(); }, t('panel.tl.samplingTitle')));
    row(t('panel.tl.grid'), select(String(p.grid ?? 96), GRIDS.map((g) => [String(g), `${g}×${Math.round((g * 9) / 16)}`] as [string, string]), (v) => { p.grid = Number(v); save(); }, t('panel.tl.gridTitle')));
    row('', button(t('panel.tl.clear'), () => panelSource(p)?.history.clear(), { small: true }));
    rows.push(hint(t('panel.tl.hint')));
  }
  if (p.scope === 'strip') {
    const so = stripOpts(p.strip);
    const setS = (patch: Partial<typeof so>, rebuild = false) => { p.strip = { ...so, ...patch }; save(); if (rebuild) refreshPanelSettings(p); };
    row(t('panel.strip.count'), select(String(so.count), STRIP_COUNTS.map((n) => [String(n), String(n)] as [string, string]), (v) => setS({ count: Number(v) })));
    row(t('panel.strip.step'), select(String(so.step), STRIP_STEPS.map((n) => [String(n), `${num(n, n < 1 ? 1 : 0)} s`] as [string, string]), (v) => setS({ step: Number(v) }), t('panel.strip.stepTitle')));
    row(t('panel.strip.wave'), select(so.wave, [['auto', t('panel.strip.waveAuto')], ['audio', t('panel.strip.waveAudio')], ['luma', t('panel.strip.waveLuma')], ['off', t('common.off')]],
      (v) => setS({ wave: v as typeof so.wave }, true)));
    if (so.wave === 'auto' || so.wave === 'audio') {
      row(t('panel.strip.channels'), select(so.channels, [['stereo', t('panel.strip.stereo')], ['all', t('panel.strip.all')]], (v) => setS({ channels: v as typeof so.channels })));
    }
    row('', button(t('panel.strip.clear'), () => { const s = panelSource(p); s?.stills.clear(); s?.history.clear(); s?.audio?.env.clear(); }, { small: true }));
    rows.push(hint(t('panel.strip.hint')));
  }
  if ((p.scope === 'vector' || p.scope === 'vector3' || p.scope === 'hls' || p.scope === 'cie' || p.scope === 'diamond' || p.scope === 'cube' || p.scope === 'satlum' || p.scope === 'chplot') && !p.crt?.on) {
    row(t('panel.persist'), select(String(p.persist ?? 0), [['0', t('common.off')], ['300', `${num(0.3, 1)} s`], ['1000', '1 s'], ['3000', '3 s'], ['10000', '10 s'], ['-1', t('panel.infinite')]], (v) => { p.persist = Number(v); save(); },
      t('panel.persistTitle')));
  }
  if (p.scope === 'cie') {
    row(t('panel.cie.diagram'), check('cieUv', t('panel.cie.uv')));
    // share outside the target gamut (#181) – same target and same rule as the gamut warning in the picture
    row(t('panel.cie.target'), select(p.gamutTarget ?? '709', [['709', 'Rec.709'], ['p3', 'P3-D65'], ['2020', 'Rec.2020']],
      (v) => { p.gamutTarget = v as PanelState['gamutTarget']; save(); }, t('panel.cie.targetTitle')));
    row(t('panel.cie.share'), checkbox(p.gamutShare !== false, t('panel.cie.shareText'), (v) => { p.gamutShare = v; save(); refreshPanelSettings(p); }));
    if (p.gamutShare !== false) rows.push(hint(t('panel.cie.shareHint')));
  }
  if (scatter && p.scope !== 'surface') {
    const c = { ...DEFAULT_CRT, ...p.crt };
    const setCrt = (patch: Partial<CrtSettings>, rebuild = false) => { p.crt = { ...c, ...patch }; Object.assign(c, patch); save(); if (rebuild) refreshPanelSettings(p); };
    row(t('panel.display'), select(c.on ? 'crt' : 'digital', [['digital', 'digital'], ['crt', t('panel.crt')]], (v) => setCrt({ on: v === 'crt' }, true),
      t('panel.crtTitle')));
    if (c.on) {
      row('Phosphor', select(c.phosphor, (Object.keys(PHOSPHORS) as Phosphor[]).map((k) => [k, PHOSPHORS[k].name] as [string, string]),
        (v) => setCrt({ phosphor: v as Phosphor, persist: PHOSPHORS[v as Phosphor].tau }, true), t('panel.phosphorTitle', { note: PHOSPHORS[c.phosphor].note })));
      const persist = PERSIST_CHOICES.some(([ms]) => ms === c.persist) ? PERSIST_CHOICES : [...PERSIST_CHOICES, [c.persist, `${c.persist} ms`] as [number, string]];
      row(t('panel.persist'), select(String(c.persist), persist.map(([ms, l]) => [String(ms), l] as [string, string]), (v) => setCrt({ persist: Number(v) }), t('panel.crtPersistTitle')));
      row('Glow', slider(c.glow, (v) => setCrt({ glow: v }), { min: 0, max: 1, step: 0.05, title: t('panel.glowTitle') }));
      row(t('panel.beam'), select(String(c.beam), [['1', '1 px'], ['1.5', `${num(1.5, 1)} px`], ['2', '2 px'], ['3', '3 px'], ['4', '4 px']], (v) => setCrt({ beam: Number(v) }), t('panel.beamTitle')));
    } else global(SET.tint, t('panel.monoTint'));
  }
  if (p.scope === 'vector') {
    row(t('panel.vzoom'), select(String(p.zoom), [['1', '×1'], ['2', '×2'], ['5', '×5']], (v) => { p.zoom = Number(v); p.view = undefined; save(); }));
    const gbox = (g: '709' | 'p3' | '2020', label: string) =>
      checkbox((p.gamuts ?? []).includes(g), label, (on) => { const set = new Set(p.gamuts ?? []); if (on) set.add(g); else set.delete(g); p.gamuts = [...set]; save(); });
    row(t('panel.gamutLimits'), gbox('709', '709'), gbox('p3', 'P3'), gbox('2020', '2020'));
    row(t('panel.greenWedge'), check('greenWedge', t('panel.greenWedgeText')));
    row(t('panel.centreBox'), check('centreBox', t('panel.centreBoxText'), true));
    rows.push(...targetEditor(panelSource(p), matchUi(p)));
  }
  if (p.scope === 'wf-green' || (p.scope === 'vector' && p.greenWedge) || (p.scope === 'picture' && p.picture === 'green')) rows.push(...greenSettings(greenState(), panelSource(p), matchUi(p), p.scope === 'wf-green'));
  if (p.scope === 'wf-skin' || p.scope === 'vector' || (p.scope === 'picture' && p.picture === 'skin')) {
    global(SET.skinLuma);
    global(SET.skinHue);
    if (p.scope === 'wf-skin') {
      row('', button(t('panel.skin.fromRoi'), () => skinFromRoi(p), { title: t('panel.skin.fromRoiTitle') }));
      rows.push(hint(t('panel.skin.hint')));
    }
  }
  if (p.scope === 'picture' || p.scope === 'wf-skin' || isWaveform(p.scope) || p.scope === 'vector' || p.scope === 'hist') {
    const s = panelSource(p);
    if (s) {
      row(t('panel.mask'), button(s.qualifier ? '✓ ' + t('panel.maskEdit') : t('panel.maskEdit'), async () => {
        const { editQualifier } = await import('./qualifierUi');
        editQualifier(s, q => { s.qualifier = q; refreshHeads(); refreshPanelSettings(p); });
      }, { small: true, disabled: !s.ready, attrs: { 'data-mask-edit': '' } }));
      row(t('panel.faces'), select(s.faceMode, [
        ['off', t('panel.offCap')], ['detect', t('panel.facesDetect')], ['all', t('panel.facesAll')],
        ['people', t('panel.people.manual')], ['peopleAuto', t('panel.people.auto')],
      ], v => {
        setTrackingMode(s, v as Source['faceMode']);
        if (s.faceTrack) { faceLoadError = ''; if (faceMod) faceMod.faceStatus.error = ''; }
        refreshHeads(); refreshPanelSettings(p);
      }, t('panel.facesTitle')));
      row('', button(t('panel.people.title'), () => openPeople(s, sources, refreshHeads), { small: true, attrs: { 'data-people': s.id } }));
      const fe = faceLoadError || faceMod?.faceStatus.error;
      if (fe) row('', h('p', { class: 'hint warn', role: 'alert' }, t('panel.facesFailed', { error: fe })));
      else if (s.faceTrack && faceMod?.faceStatus.delegate === 'CPU') row('', h('p', { class: 'hint' }, t('panel.facesCpu')));
    }
  }
  if (p.scope === 'skinall') {
    const sk = p.skinall ?? {};
    const chosen = new Set(sk.sources ?? []);
    const video = sources.filter((s) => s.kind !== 'audio');
    row(t('tiles.sources'), ...video.map((s) => checkbox(chosen.has(s.id), `${sources.indexOf(s) + 1} ${s.name}`, (on) => {
      if (on) chosen.add(s.id); else chosen.delete(s.id);
      p.skinall = { ...p.skinall, sources: video.filter((x) => chosen.has(x.id)).map((x) => x.id).slice(0, MAX_TILES) }; save();
    })));
    row(t('panel.vzoom'), select(String(sk.zoom ?? 2), [['1', '×1'], ['2', '×2'], ['5', '×5']], (v) => { p.skinall = { ...p.skinall, zoom: Number(v) }; save(); }));
    row('', button(t('skinall.findFaces'), () => {
      for (const s of skinSources(p, drawOptions()).list) setTrackingMode(s, 'all');
      faceLoadError = ''; refreshHeads();
    }, { small: true, title: t('skinall.findFacesTitle') }));
    global(SET.skinLuma);
    global(SET.skinHue);
    rows.push(hint(t('skinall.hint')));
  }
  if (p.scope === 'greenscreen') {
    rows.push(...gsSettingsRows(p.gs, { set: (patch, rebuild) => { p.gs = { ...p.gs, ...patch }; save(); if (rebuild) refreshPanelSettings(p); }, sources, http: () => bridgeUrl().replace(/^ws/, 'http') }));
  }
  if (p.scope === 'drift') {
    const dr = p.drift ?? {};
    const chosen = new Set(dr.sources ?? []);
    const video = sources.filter((s) => s.kind !== 'audio');
    row(t('tiles.sources'), ...video.map((s) => checkbox(chosen.has(s.id), `${sources.indexOf(s) + 1} ${s.name}`, (on) => {
      if (on) chosen.add(s.id); else chosen.delete(s.id);
      p.drift = { ...p.drift, sources: video.filter((x) => chosen.has(x.id)).map((x) => x.id).slice(0, MAX_TILES) }; save();
    })));
    row(t('drift.tol'), select(String(dr.tol ?? 1), [['0.5', '0,5 %'], ['1', '1 %'], ['2', '2 %'], ['3', '3 %']], (v) => { p.drift = { ...p.drift, tol: Number(v) }; save(); }));
    rows.push(hint(t('drift.hint')));
  }
  if (p.scope === 'chart') {
    const ch = p.chart ?? {};
    const chosen = new Set(ch.sources ?? []);
    const video = sources.filter((s) => s.kind !== 'audio');
    row(t('tiles.sources'), ...video.map((s) => checkbox(chosen.has(s.id), `${sources.indexOf(s) + 1} ${s.name}`, (on) => {
      if (on) chosen.add(s.id); else chosen.delete(s.id);
      p.chart = { ...p.chart, sources: video.filter((x) => chosen.has(x.id)).map((x) => x.id).slice(0, MAX_TILES) }; save();
    })));
    row(t('chart.setCorners'), ...chartSources(p, drawOptions()).list.map((s) => button(`${sources.indexOf(s) + 1} ${s.name}`, () => openChartCorners(s, p.chart?.corners?.[s.id], (pts) => {
      const corners = { ...p.chart?.corners };
      if (pts) corners[s.id] = pts; else delete corners[s.id];
      p.chart = { ...p.chart, corners }; save();
    }), { small: true })));
    row(t('chart.tol'), select(String(ch.tol ?? 3), [['1', '1'], ['2', '2'], ['3', '3'], ['5', '5']], (v) => { p.chart = { ...p.chart, tol: Number(v) }; save(); }));
    // reference: another camera, or the chart's own reference values (#200)
    row(t('chart.refMode'), select(ch.reference ?? 'camera', [['camera', t('chart.refModeCamera')], ['values', t('chart.refModeValues')]],
      (v) => { p.chart = { ...p.chart, reference: v as 'camera' | 'values' }; save(); refreshPanelSettings(p); }, t('chart.refModeTitle')));
    if (ch.reference === 'values') rows.push(hint(t('chart.refHint')));
    rows.push(hint(t('chart.hint')));
  }
  if (p.scope === 'wshading') {
    const ws = p.wshading ?? {};
    const setW = (patch: NonNullable<PanelState['wshading']>) => { p.wshading = { ...p.wshading, ...patch }; save(); };
    row(t('wshading.map'), select(ws.map ?? 'Y', [['Y', 'Y′'], ['R', 'R′'], ['G', 'G′'], ['B', 'B′'], ['colour', t('wshading.colour')]], (v) => setW({ map: v as 'Y' }), t('wshading.mapTitle')));
    row(t('wshading.scale'), select(String(ws.scale ?? 5), [['2', '± 2 %'], ['5', '± 5 %'], ['10', '± 10 %'], ['20', '± 20 %']], (v) => setW({ scale: Number(v) })));
    row(t('wshading.region'), checkbox(!!ws.roi, t('wshading.roiOnly'), (v) => setW({ roi: v }), t('wshading.roiTitle')));
    rows.push(hint(t('wshading.hint')));
  }
  if (p.scope === 'shguide') {
    const g = p.shguide ?? {}, step = g.step ?? GUIDE_STEPS[0], done = g.done ?? [];
    const setG = (patch: Partial<GuideState>) => { p.shguide = { ...p.shguide, ...patch }; save(); refreshPanelSettings(p); };
    const idx = GUIDE_STEPS.indexOf(step);
    row(t('shguide.stepLabel'), select(step, GUIDE_STEPS.map((s, i) => [s, `${i + 1} ${t(`shguide.step.${s}` as Key)}`] as [string, string]), (v) => setG({ step: v as GuideStep })));
    row('', button(t('shguide.back'), () => setG({ step: GUIDE_STEPS[Math.max(0, idx - 1)] }), { small: true, disabled: idx === 0 }),
      button(t('shguide.next'), () => setG({ done: [...new Set([...done, step])], step: GUIDE_STEPS[Math.min(GUIDE_STEPS.length - 1, idx + 1)] }), { attrs: { 'data-shguide-next': '' } }));
    // auto setup at the CCU (#211): ABB / AWB at the Touch Shading target, the next steps check it
    if (step === 'autoSetup') {
      const fire = (cmd: 'autoBlackBalance' | 'autoWhiteBalance', key: 'abb' | 'awb') => {
        const ok = liveTrigger(cmd);
        setG({ auto: { ...g.auto, ...(ok ? { [key]: Date.now(), failed: false } : { failed: true }) } });
      };
      row(t('shguide.autoLabel'), button(t('shguide.autoBlack'), () => fire('autoBlackBalance', 'abb'), { small: true, title: t('shguide.autoBlackTitle'), attrs: { 'data-shguide-abb': '' } }),
        button(t('shguide.autoWhite'), () => fire('autoWhiteBalance', 'awb'), { small: true, title: t('shguide.autoWhiteTitle'), attrs: { 'data-shguide-awb': '' } }));
    }
    if (step === 'black' || step === 'blackBal' || step === 'flare') row(t('shguide.closedLabel'), button(t('shguide.remember'), () => {
      const s = panelSource(p), m = s ? guideMeasure(s) : null;
      if (m?.area) setG({ closed: { r: m.area.r, g: m.area.g, b: m.area.b, y: m.area.y } });
    }, { small: true, title: t('shguide.rememberTitle') }), h('span', { class: 'hint' }, g.closed ? t('shguide.closedSet', { y: (g.closed.y * 100).toFixed(1) }) : t('shguide.closedNone')));
    row('', button(t('shguide.restart'), () => setG({ step: GUIDE_STEPS[0], done: [], closed: undefined, auto: undefined }), { small: true }));
    rows.push(hint(t('shguide.hint')));
  }
  if (p.scope === 'noise') {
    row(t('noise.detrend'), checkbox(p.noise?.detrend !== false, t('noise.detrendText'), (v) => { p.noise = { ...p.noise, detrend: v }; save(); }, t('noise.detrendTitle')));
    rows.push(hint(t('noise.hint')));
  }
  if (p.scope === 'stats') {
    row(t('panel.hdr10'), button(t('panel.hdr10Reset'), () => { panelSource(p)?.resetLightLevel(); }, { small: true, title: t('panel.hdr10Title') }));
  }
  if (p.scope === 'picture') {
    row('Overlay', select(p.picture, [['normal', t('panel.ov.normal')], ['false', t('settings.scopes.falseColour')], ['zebra', 'Zebra'], ['clip', 'Clipping'], ['skin', t('panel.ov.skin')], ['green', t('panel.ov.green')], ['luma', 'Luma'], ['gamut', t('panel.ov.gamut')], ['r103', 'EBU R 103'], ['neutral', t('panel.ov.neutral')], ['peaking', t('focus.overlay')],
      ['zone916', t('scope.ov.zone916')], ['zone45', t('scope.ov.zone45')], ['zone11', t('scope.ov.zone11')], ['thirds', t('scope.ov.thirds')], ['letterbox', t('scope.ov.letterbox')]], (v) => { p.picture = v as PictureMode; save(); refreshHeads(); refreshPanelSettings(p); }));
    if (isZoneMode(p.picture)) rows.push(...zoneSettingsRows(p.picture, p.zone?.ratio, (r) => { p.zone = { ...p.zone, ratio: r }; save(); }, { http: () => bridgeUrl().replace(/^ws/, 'http') }));
    const ab = p.ab ?? { mode: 'off' as const, b: 'stage:cst', pos: 0.5, gain: 4 };
    const setAb = (patch: Partial<NonNullable<PanelState['ab']>>, rebuild = false) => {
      const wasOn = splitOn(p);
      p.ab = { ...ab, ...patch }; Object.assign(ab, patch);
      const idx = state.panels.indexOf(p);
      if (!wasOn && splitOn(p) && ab.spread && idx >= 0) spreadSplit(idx);
      save(); renderPanels();
      if (rebuild) refreshPanelSettings(p);
    };
    row(t('panel.ab'), select(ab.mode === 'wipe' ? 'split' : ab.mode, [['off', t('common.off')], ['split', t('panel.abSplit')], ['diff', t('panel.abDiff')], ['crop', t('panel.abCrop')], ['butterfly', t('panel.abButterfly')]], (v) => setAb({ mode: v as 'off' }, true),
      t('panel.abTitle')));
    if (ab.mode !== 'off') {
      const own = panelSource(p);
      row('B', select(ab.b, [
        ...STAGES.map((st) => [`stage:${st}`, `${own?.name ?? t('panel.source')} · ${STAGE_LABELS[st]}`] as [string, string]),
        ['rgc', p.rgc ? t('panel.abRgcOff') : t('panel.abRgcOn')],
        ...sources.filter((s) => s !== own && s.kind !== 'audio').map((s) => [`src:${s.id}`, s.name] as [string, string]),
      ], (v) => setAb({ b: v })));
      if (ab.mode === 'crop' || ab.mode === 'butterfly') rows.push(hint(t('panel.abCropHint')));
      if (ab.mode === 'split' || ab.mode === 'wipe') {
        row(t('panel.wipePos'), slider(splitPos(ab), (v) => setAb({ pos: v }), { min: 0, max: 1, step: 0.01, reset: 0.5, title: t('panel.wipeDrag') }));
        // the split as a source for the other panels (#177)
        row('', checkbox(!!ab.spread, t('panel.abSpread'), (v) => setAb({ spread: v }), t('panel.abSpreadTitle')));
        rows.push(hint(ab.b.startsWith('src:') ? t('panel.abSplitSource', { name: t('split.name', { n: state.panels.indexOf(p) + 1 }) }) : t('panel.abSplitStage')));
      }
      if (ab.mode === 'diff') row(t('panel.gainAb'), select(String(ab.gain ?? 4), [['1', '×1'], ['4', '×4'], ['16', '×16'], ['64', '×64']], (v) => setAb({ gain: Number(v) }), t('panel.gainAbTitle')));
    }
    row(t('panel.rgc'), checkbox(!!p.rgc, t('panel.rgcPreview'), (v) => { p.rgc = v; save(); refreshHeads(); }, t('panel.rgcTitle')));
    if (p.picture === 'neutral') {
      row(t('panel.threshold'), select(String(p.neutral?.threshold ?? 5), [['2', '2 %'], ['5', '5 %'], ['10', '10 %']], (v) => { p.neutral = { ...p.neutral, threshold: Number(v) }; save(); }, t('panel.neutralTitle')));
      row(t('panel.range'), select(p.neutral?.range ?? 'all', [['all', t('panel.rangeAll')], ['shadows', t('panel.shadows')], ['mids', t('panel.mids')], ['highlights', t('panel.highlights')]], (v) => { p.neutral = { ...p.neutral, range: v as 'all' }; save(); }));
    }
    if (p.picture === 'peaking') {
      const pk = { ...PEAK_DEFAULT, ...p.peak };
      row(t('focus.threshold'), slider(pk.threshold, (v) => { p.peak = { ...p.peak, threshold: v }; save(); }, { min: 0.03, max: 0.5, step: 0.01, reset: PEAK_DEFAULT.threshold, title: t('focus.thresholdTitle') }));
      row(t('focus.colour'), select(pk.colour, (Object.keys(PEAK_COLOURS) as PeakColour[]).map((c) => [c, t(`focus.colour.${c}`)] as Option), (v) => { p.peak = { ...p.peak, colour: v as PeakColour }; save(); }));
      row('', button(t('focus.reset'), () => { const s = panelSource(p); if (s) resetFocusPeak(s.id); }, { small: true, title: t('focus.resetTitle') }));
      rows.push(hint(t('focus.hint')));
    }
    if (p.picture === 'gamut') row(t('panel.tgtGamut'), select(p.gamutTarget ?? '709', [['709', 'Rec.709'], ['p3', 'P3-D65'], ['2020', 'Rec.2020']], (v) => { p.gamutTarget = v as PanelState['gamutTarget']; save(); }, t('panel.tgtGamutTitle')));
    if (p.picture === 'false') global(SET.falseColour);
    if (p.picture === 'zebra') {
      row(t('panel.zebraFrom'), slider(Math.round(state.zebra * 100), (v) => { state.zebra = v / 100; save(); }, { min: 50, max: 109, step: 1, reset: 95, number: true, unit: '%', title: t('panel.zebraTitle') }));
      row(t('panel.zebraLow'), slider(Math.round(state.zebraLow * 100), (v) => { state.zebraLow = v / 100; save(); }, { min: 0, max: 100, step: 1, reset: 0, number: true, unit: '%', title: t('panel.zebraLowTitle') }));
    }
    row('Alpha', select(String(p.alphaBg ?? 0), [['0', t('panel.offCap')], ['1', t('panel.checker')], ['2', t('panel.colour')], ['3', t('panel.gradient')]],
      v => { p.alphaBg = Number(v); save(); refreshPanelSettings(p); }),
      ...(p.alphaBg === 2 ? [h('input', { type: 'color', value: p.alphaColor ?? '#00ff00', oninput: (e: Event) => { p.alphaColor = (e.target as HTMLInputElement).value; save(); } })] : []));
    row(t('panel.info'), checkbox(p.probeInfo !== false, t('panel.probeInfo'), (v) => { p.probeInfo = v; save(); }));
    for (const [i,q] of (p.probes ?? []).entries()) {
      row(t('settings.stage.point')+' '+(i+1),textInput(q.name ?? '', name => {
        const s = panelSource(p);
        if (!s || !p.probes?.[i]) return;
        const points = p.probes.map((pt,j) => i===j ? {...pt,name:name.trim().slice(0,24)} : pt);
        setProbes(p,s,points);
      },{ attrs:{ maxlength:'24' }, placeholder:(i+1)+' · '+Math.round(q.x*100)+'% / '+Math.round(q.y*100)+'%' }));
    }
    row(t('panel.clock'), checkbox(!!p.clockOverlay, t('panel.clockText'), (v) => { p.clockOverlay = v; save(); }, t('panel.clockTitle')));
    row(t('panel.fps'), checkbox(!!p.fpsOverlay, t('panel.fpsText'), (v) => { p.fpsOverlay = v; save(); }, t('panel.fpsTitle')));
    row(t('captions.row'), select(p.captions ?? 'off', captionOptions(panelSource(p), p.captions), (v) => { p.captions = isCaptionPick(v) ? v : 'off'; save(); }, t('captions.title')));
    global(SET.display);
    global(SET.hdrPreview);
    row(t('main.src.audio'), checkbox(p.audioBar !== false, t('panel.audioBar'), (v) => { p.audioBar = v; save(); refreshHeads(); }, t('panel.audioBarTitle')));
    rows.push(hint(t('panel.pictureHint')));
  }
  if (p.scope === 'wf-luma') row('Alpha', checkbox(!!p.alpha, 'A', v => { p.alpha = v; save(); }));
  if (p.scope === 'hist') {
    row(t('panel.display'), select(p.hist, [['rgb', 'RGB'], ['luma', 'Luma'], ['split', t('panel.histSplit')], ['alpha', 'Alpha']], (v) => { p.hist = v as PanelState['hist']; save(); }));
    row(t('settings.scopes.scale'), check('log', t('panel.log')));
  }
  if (scatter) global(SET.precision);
  if (WIDGET_SCOPES.includes(p.scope)) row(t('main.wg.row'), button(t('main.wg.button'), () => widgetDialog(p), { small: true, title: t('main.wg.buttonTitle') }));
  return rows;
}

/** Caption choices of a picture panel (#235): 608 channels, 708 services, teletext (newest subtitle page and the pages seen). */
function captionOptions(src: Source | null, cur: CaptionPick | undefined): [string, string][] {
  const name = (k: CaptionPick) => (k === 'off' ? t('captions.off') : k.startsWith('cc') ? `608 ${k.toUpperCase()}` : k.startsWith('s') ? t('captions.service', { n: k.slice(1) }) : t('captions.teletext'));
  const opts: [string, string][] = CAPTION_PICKS.map((k) => [k, name(k)]);
  const pages = new Set([...(src?.anc?.teletext.seen.keys() ?? [])]);
  if (cur?.startsWith('tt:')) pages.add(cur.slice(3));
  for (const pg of [...pages].sort()) opts.push([`tt:${pg}`, t('captions.page', { page: pg })]);
  return opts;
}

function refreshHeads() { views.forEach(fillHead); }

/** Panel-head chip for a camera from a multiviewer tile (#217): its size, and what it is not good for. */
function cameraChip(p: PanelState): Node | string {
  const s = panelSource(p);
  if (!(s instanceof CameraSource) || !s.fromTile || isAudio(p.scope) || isLight(p.scope)) return '';
  const size = s.cropSize;
  // sharpness, noise and focus peaking say little on a scaled tile: there the chip warns
  const weak = p.scope === 'noise' || (p.scope === 'picture' && p.picture === 'peaking');
  return chip(t('cam.badge', { size: size ? `${size[0]}×${size[1]}` : '–' }), { tone: weak ? 'warn' : undefined, cls: 'camchip', title: t('cam.badgeTitle') });
}

/** Header chip while a ROI is active: shows it and switches it off with one click. */
function roiChip(p: PanelState): Node | string {
  const s = panelSource(p);
  if (!s || isLight(p.scope)) return '';
  if (isPeople(s)) return h('span', { class: 'row' },
    button('P · ' + s.faceSel.size, () => openPeople(s, sources, refreshHeads), { small: true, title: t('panel.people.title') }),
    button('■', () => stopPeople(sources, refreshHeads), { small: true, title: t('panel.people.stop'), attrs: { 'aria-label': t('panel.people.stop') } }));
  const n = s.activeRois().length;
  const label = s.faceTrack ? `☺ ${s.faceMode === 'all' ? t('panel.facesAllChip') : n ? t('panel.facesN', { n }) : t('panel.faceClick')} ✕` : t('panel.frameChip');
  if (!s.faceTrack && !s.roi) return '';
  return button(label, () => { s.roi = null; setTrackingMode(s, 'off'); refreshHeads(); }, { small: true, title: t('panel.roiOffTitle'), attrs: { class: 'btn mini roichip' } });
}

// face tracking (MediaPipe is only loaded once someone switches it on)
let faceLoadError = '';
let faceMod: typeof import('./face') | null = null;
let faceTick = 0;
setInterval(() => {
  if (!sources.some((s) => s.faceTrack)) return;
  // on the CPU (GPU delegate refused) detection costs more main-thread time: 5 instead of 10 per second
  if (faceMod?.faceStatus.delegate === 'CPU' && faceTick++ % 2) return;
  import('./face').then((m) => { faceMod = m; return m.trackFaces(sources, refreshHeads); }).catch((e) => {
    // the MediaPipe module or its WASM did not load (offline browser, blocked file …)
    console.warn('face tracking: module not loaded', e);
    faceLoadError = (e as Error).message || String(e);
    for (const s of sources) setTrackingMode(s, 'off');
    refreshHeads();
  });
}, 100);

function toggleSolo(idx: number) {
  dock.toggleMaximize(idx);
}

/** Source groups of panels (#238): letters A to D. */
const PANEL_GROUPS = ['A', 'B', 'C', 'D'] as const;
const inGroup = (p: PanelState) => !!p.group && (PANEL_GROUPS as readonly string[]).includes(p.group);
/** Switching the source in one panel changes only this panel – and the panels of its group, which are bound together. */
function switchSource(from: PanelState, id: string) {
  // only this panel (#252): several signals side by side are the point of a multi-panel layout
  from.sourceId = id; delete from.follow;
  if (inGroup(from)) for (const q of state.panels) if (q.group === from.group) { q.sourceId = id; delete q.follow; }
  save(); renderPanels();
}
/** Put a panel into a group (or out of it with ''); it takes the source its group already shows. */
function setGroup(p: PanelState, group: string) {
  if (!group || !(PANEL_GROUPS as readonly string[]).includes(group)) delete p.group;
  else {
    p.group = group;
    const mate = state.panels.find((q) => q !== p && q.group === group && q.sourceId);
    if (mate) { p.sourceId = mate.sourceId; delete p.follow; }
  }
  save(); renderPanels();
}
function compactSourceSettings(v: { idx: number; head: HTMLElement }): Node[] {
  const p = state.panels[v.idx];
  const pin = v.head.querySelector('button.pin');
  if (!pin || pin.getClientRects().length) return [];
  return [
    checkbox(!!p.pin, t('panel.keepSource'), value => { p.pin = value; save(); refreshHeads(); }, t('panel.pin')),
    field(t('panel.groupLabel'), select(p.group || '', [['', t('common.off')], ...PANEL_GROUPS.map(g => [g, g] as const)],
      value => { setGroup(p, value); refreshPanelSettings(p); }, t('panel.group'))),
  ];
}

/** Every panel that is not pinned (and not bound in a group) shows this source (the old behaviour, now an explicit command). */
function switchAll(id: string) {
  for (const q of state.panels) if (!q.pin && !inGroup(q)) { q.sourceId = id; delete q.follow; }
  save(); renderPanels();
}

function skinFromRoi(p: PanelState) {
  const s = panelSource(p);
  if (!s) return;
  const { kr, kb } = LUMA[s.colorspace];
  const r = s.skinLumaRange(kr, kb, state.skin.tol);
  if (!r) { alertHud(t('panel.skin.none')); return; }
  state.skin.lo = Math.round(r.lo * 100) / 100; state.skin.hi = Math.round(r.hi * 100) / 100;
  save(); renderHeader();
  alertHud(t('panel.skin.set', { lo: Math.round(r.lo * 100), hi: Math.round(r.hi * 100), n: r.n }));
}

function alertHud(msg: string) {
  $('#fps').textContent = msg;
  // the frame counter shares the field and is written every second: it waits until this can have been read
  hudUntil = performance.now() + Math.min(12_000, 3000 + msg.length * 60);
}
let hudUntil = 0;

/** A hand-drawn rectangle around a face: ask once whether that face should be tracked. */
async function offerFaceTracking(s: Source, body: HTMLElement) {
  // The simulator uses an exact chart rectangle, not face detection; its single-file laptop
  // deliberately has no external model/wasm fetch route. Keep real ROI and normal-app face tools.
  if (simulatorLaptop) return;
  const rect = s.roi;
  if (!rect) return;
  let face: [number, number, number, number] | null = null;
  try { face = await (await import('./face')).faceInRect(s, rect); } catch { return; }
  if (!face || s.roi !== rect || s.faceTrack) return;
  body.querySelector('.ask')?.remove();
  const ask = h('div', { class: 'ask', role: 'status' }, h('span', {}, t('panel.face.ask')),
    button(t('panel.face.track'), () => {
      ask.remove();
      if (s.roi !== rect || s.faceTrack) return;
      s.faces = [{ id: -1, box: face! }]; s.faceSel = new Set([-1]); s.faceMode = 'detect'; s.roi = null; refreshHeads();
    }, { variant: 'primary' }),
    button(t('panel.people.manual'), async () => {
      ask.remove();
      if (s.roi !== rect || s.faceTrack || !s.ready || s.frozen || s.status !== 'live') return;
      // The box offered a few seconds ago may no longer contain the same person.
      const current = await import('./face').then(m => m.faceInRect(s, rect, true)).catch(() => null);
      if (!current || !sources.includes(s) || s.roi !== rect || s.faceTrack || !s.ready || s.frozen || s.status !== 'live') {
        alertHud(t('panel.people.stale')); return;
      }
      setTrackingMode(s, 'people');
      s.roi = null;
      s.faces = [{ id: -1, box: current }];
      updatePeople(s);
      refreshHeads();
      openPeople(s, sources, refreshHeads, -1);
    }),
    button(t('panel.face.frameOnly'), () => ask.remove()));
  body.append(ask);
  setTimeout(() => ask.remove(), 8000);
}

function hitRoiClose(e: PointerEvent, s: Source, body: HTMLElement, p: PanelState) {
  const b = body.getBoundingClientRect();
  const r = contentRect(p, b.width, b.height, s.width / s.height);
  const [x0, y0, x1] = s.roi!;
  const [bx, by] = roiCloseBox(r.x + (x0 / s.width) * r.w, r.y + (y0 / s.height) * r.h, ((x1 - x0) / s.width) * r.w);
  const px = e.clientX - b.left, py = e.clientY - b.top;
  return px >= bx - 4 && px <= bx + ROI_CLOSE + 4 && py >= by - 4 && py <= by + ROI_CLOSE + 4;
}

/**
 * Zoom and pan for every scope (#89, gestures.ts); the 3D volume also rotates (drag: horizontal =
 * yaw, vertical = pitch).
 */
function attachPanelGestures(idx: number, p: () => PanelState, body: HTMLElement) {
  const frame = () => {
    const b = body.getBoundingClientRect(), s = panelSource(p());
    return panelFrame(p(), b.width, b.height, s?.width ? s.width / s.height : 16 / 9);
  };
  attachGestures(body, {
    limits: () => viewLimits(p().scope),
    view: () => panelView(p()),
    frame,
    set: (v) => { setPanelView(p(), v); syncPanelChips(idx); gesturesSeen(); },
    commit: () => save(),
    blocked: () => shading.owns(p().scope),
    primaryTaken: () => ['picture', 'wf-skin', 'wf-green'].includes(p().scope),
    rotates: () => is3d(p().scope),
    rotate: (dx, dy) => rotate3d(p(), dx, dy),
    wheelTaken: () => p().scope === 'wf-skin' || p().scope === 'wf-green',
    wheelAtCentre: () => p().scope === 'vector' || p().scope === 'hls',
  }, () => { resetView(idx); });
}

/** Back to the unzoomed view (3D volume: also the default rotation). False if nothing to reset. */
function resetView(idx: number): boolean {
  const p = state.panels[idx];
  if (!p) return false;
  if (p.scope === 'cube') {
    const c = { ...DEFAULT_CUBE, ...p.cube };
    if (isIdentity(panelView(p)) && c.yaw === DEFAULT_CUBE.yaw && c.pitch === DEFAULT_CUBE.pitch) return false;
    p.cube = { ...c, yaw: DEFAULT_CUBE.yaw, pitch: DEFAULT_CUBE.pitch };
  } else if (p.scope === 'surface') {
    const c = { ...DEFAULT_SURFACE, ...p.surface };
    if (isIdentity(panelView(p)) && c.yaw === DEFAULT_SURFACE.yaw && c.pitch === DEFAULT_SURFACE.pitch) return false;
    p.surface = { ...c, yaw: DEFAULT_SURFACE.yaw, pitch: DEFAULT_SURFACE.pitch };
  } else if (isIdentity(panelView(p))) return false;
  setPanelView(p, IDENTITY);
  save(); syncPanelChips(idx);
  return true;
}

/** After the first zoom the gesture hints go for good (per computer). */
const GESTURE_SEEN = 'lzs.gesturesSeen';
function gesturesSeen() {
  if (document.documentElement.classList.contains('gestures-seen')) return;
  document.documentElement.classList.add('gestures-seen');
  try { localStorage.setItem(GESTURE_SEEN, '1'); } catch { /* private mode */ }
}
try { if (localStorage.getItem(GESTURE_SEEN)) document.documentElement.classList.add('gestures-seen'); } catch { /* private mode */ }

/** The chips of a panel: ×2.5 while zoomed, the smoothing flag, and the one-time gesture hint. */
function syncPanelChips(idx: number) {
  const v = views.get(idx), p = state.panels[idx];
  if (!v || !p) return;
  const z = viewLimits(p.scope) ? panelView(p).z : 1;
  const on = viewLimits(p.scope) !== null && !isIdentity(panelView(p));
  v.zoom.hidden = !on;
  v.zoom.textContent = on ? `${zoomLabel(z)} ⟲` : '';
  v.zoom.dataset.zoom = String(Math.round(z * 1000) / 1000);
  // What this panel smooths (#179): one word in the head, the sentence in the tooltip and on top of
  // the ⚙ popover. Written only when it changed – this runs in the draw loop, between the panels'
  // getBoundingClientRect calls, where every write costs a layout.
  const note = panelNote(p, panelSource(p), sources);
  if (v.sig && v.sig.title !== note) { v.sig.title = note; v.sig.hidden = !note; }
  v.body.classList.toggle('show-hint', idx === 0);
  // the 3D scopes turn instead of moving; their gestures used to be painted across the plot
  v.body.dataset.zoomable = viewLimits(p.scope) || is3d(p.scope) ? '1' : '';
  const gestures = gestureText(p.scope);
  if (v.hint.textContent !== gestures) v.hint.textContent = gestures;
}
const coarsePointer = matchMedia('(pointer: coarse)');
/** The gestures of a scope in one sentence (one-time hint on the first panel). */
const gestureText = (s: ScopeType) => (s === 'cube' ? t('scope.cube.hint') : s === 'surface' ? t('scope.surface.hint')
  : coarsePointer.matches ? t('gesture.hintTouch') : t('gesture.hint'));

/** Skin and green waveforms: drag the lo/hi lines, mouse wheel = hue tolerance. */
function attachSkinDrag(p: PanelState, body: HTMLElement) {
  const range = () => (p.scope === 'wf-skin' ? state.skin : p.scope === 'wf-green' ? greenState() : null);
  const levelAt = (e: PointerEvent | WheelEvent) => {
    const b = body.getBoundingClientRect();
    const r = plotRect(p.scope, b.width, b.height);
    return waveLevel(r, e.clientY - b.top, waveRangeOf(p));
  };
  let which: 'lo' | 'hi' | null = null;
  body.addEventListener('pointerdown', (e) => {
    const q = range();
    if (!q || e.button !== 0) return;
    const v = levelAt(e);
    which = Math.abs(v - q.lo) < Math.abs(v - q.hi) ? 'lo' : 'hi';
    try { body.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
    q[which] = Math.min(1.05, Math.max(0, v));
  });
  body.addEventListener('pointermove', (e) => {
    const q = range();
    if (!which || !q) return;
    const v = Math.min(1.05, Math.max(0, levelAt(e)));
    q[which] = v;
    if (q.lo > q.hi) { const t = q.lo; q.lo = q.hi; q.hi = t; which = which === 'lo' ? 'hi' : 'lo'; }
  });
  body.addEventListener('pointerup', () => { if (which) { which = null; save(); renderHeader(); } });
  body.addEventListener('lzs-gesture-cancel', () => { if (which) { which = null; save(); } });
  body.addEventListener('wheel', (e) => {
    const q = range();
    // trackpad pinch and scroll zoom/pan (gestures.ts); the mouse wheel sets the tolerance
    if (!q || classifyWheel(e as WheelEvent & { wheelDeltaY?: number }) !== 'wheel') return;
    e.preventDefault();
    q.tol = Math.min(p.scope === 'wf-green' ? 60 : 45, Math.max(2, q.tol + (e.deltaY < 0 ? 1 : -1)));
    save();
  }, { passive: false });
}

/** Picture panel: click = probe, drag = region of interest (highlighted in all scopes). */
function attachPointer(p: PanelState, body: HTMLElement) {
  const toSrc = (e: PointerEvent, s: Source, clamp: boolean) => {
    const b = body.getBoundingClientRect();
    const r = contentRect(p, b.width, b.height, s.width / s.height);
    let fx = (e.clientX - b.left - r.x) / r.w, fy = (e.clientY - b.top - r.y) / r.h;
    if (!clamp && (fx < 0 || fy < 0 || fx > 1 || fy > 1)) return null;
    fx = Math.min(1, Math.max(0, fx)); fy = Math.min(1, Math.max(0, fy));
    return { x: Math.min(s.width - 1, Math.floor(fx * s.width)), y: Math.min(s.height - 1, Math.floor(fy * s.height)) };
  };
  let start: { x: number; y: number; cx: number; cy: number; roi: Source['roi']; shift?: boolean } | null = null;
  // drag the A/B split line or the overlay legend instead of probe / ROI
  let drag: { kind: 'split' } | { kind: 'legend'; dx: number; dy: number; w: number; h: number } | null = null;
  const local = (e: PointerEvent) => { const b = body.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top, b }; };
  const frameOf = (s: Source, b: DOMRect) => panelFrame(p, b.width, b.height, s.width / s.height);
  const startOverlayDrag = (e: PointerEvent, s: Source) => {
    const { x, y, b } = local(e);
    const lb = legendBoxes.get(p);
    if (lb && inBox(lb, x, y)) drag = { kind: 'legend', dx: x - lb.x, dy: y - lb.y, w: lb.w, h: lb.h };
    else if (p.ab && (p.ab.mode === 'split' || p.ab.mode === 'wipe') && nearSplit(x, frameOf(s, b), splitPos(p.ab))) drag = { kind: 'split' };
    else return false;
    try { body.setPointerCapture(e.pointerId); } catch { /* synthetic events */ }
    return true;
  };
  body.addEventListener('pointermove', (e) => {
    const s = panelSource(p);
    if (!drag || !s) return;
    const { x, y, b } = local(e), f = frameOf(s, b);
    if (drag.kind === 'split' && p.ab) p.ab = { ...p.ab, mode: 'split', pos: splitAt(x, f) };
    else if (drag.kind === 'legend') p.legendPos = legendPosAt(f, drag.w, drag.h, x - drag.dx, y - drag.dy);
  });
  body.addEventListener('pointerup', () => { if (drag) { drag = null; save(); } });
  // a pinch began after the first finger: put the ROI back as it was, no probe
  body.addEventListener('lzs-gesture-cancel', () => { const s = panelSource(p); if (start && s) s.roi = start.roi; start = null; });
  body.addEventListener('pointerdown', (e) => {
    const s = panelSource(p);
    if (p.scope !== 'picture' || !s?.width || e.button !== 0 || onChip(e)) return;
    if (startOverlayDrag(e, s)) return;
    if (s.roi && !s.faceTrack && hitRoiClose(e, s, body, p)) { s.roi = null; refreshHeads(); return; }
    const pt = toSrc(e, s, false);
    if (pt && s.faceTrack) {
      const hit = s.faces.find(({ box: f }) => pt.x >= f[0] && pt.x < f[2] && pt.y >= f[1] && pt.y < f[3]);
      if (hit) {
        if (isPeople(s)) { openPeople(s, sources, refreshHeads, hit.id); return; }
        if (s.faceMode === 'all') { s.faceMode = 'detect'; s.faceSel = new Set([hit.id]); }
        else if (s.faceSel.has(hit.id)) s.faceSel.delete(hit.id); else s.faceSel.add(hit.id);
        refreshHeads(); return;
      }
    }
    if (!pt) return;
    start = { ...pt, cx: e.clientX, cy: e.clientY, roi: s.roi, shift: e.shiftKey };
    try { body.setPointerCapture(e.pointerId); } catch { /* synthetic events */ }
  });
  body.addEventListener('pointermove', (e) => {
    const s = panelSource(p);
    if (!start || !s) return;
    if (Math.hypot(e.clientX - start.cx, e.clientY - start.cy) < 5) return;
    const pt = toSrc(e, s, true)!;
    if (s.faceTrack) { setTrackingMode(s, 'off'); }
    s.roi = [Math.min(start.x, pt.x), Math.min(start.y, pt.y), Math.max(start.x, pt.x) + 1, Math.max(start.y, pt.y) + 1];
  });
  body.addEventListener('pointerup', (e) => {
    const s = panelSource(p);
    if (start && s && Math.hypot(e.clientX - start.cx, e.clientY - start.cy) < 5) {
      const points = start.shift ? p.probes ?? [] : [];
      const { x, y } = start;
      if (points.length < 9 && !pixelProbes(points,s.width,s.height).some(q => x === q.x && y === q.y))
        setProbes(p, s, [...points, { x:(x+.5)/s.width, y:(y+.5)/s.height }]);
    }
    else if (start && s?.roi) { setTrackingMode(s, 'off'); refreshHeads(); offerFaceTracking(s, body); }
    start = null;
  });
}

// ------------------------------------------- transport (video files and clips in the bridge)

/** The file shown in the most panels (fallback: any open file), browser path or bridge. */
function activeVideo(): Source | null {
  const shown = openViews().map((v) => panelSource(state.panels[v.idx])).filter((s): s is Source => !!s && s.hasTransport);
  return shown[0] ?? sources.find((s) => s.hasTransport) ?? null;
}

function transportControls(s: Source): Node[] {
  const range = slider(0, (val) => { const d = s.duration; if (d) { s.pause(); s.seek((val / 1000) * d); } }, { min: 0, max: 1000, step: 1, title: 'Playhead', attrs: { class: 'playhead', 'data-src': s.id } });
  const btn = (label: string, title: string, fn: () => void, attrs: Record<string, string> = {}) => iconButton(label, title, fn, { small: true, attrs });
  return [
    row(range),
    h('div', { class: 'row transport', role: 'toolbar', 'aria-label': 'Transport' },
      btn('⏮', t('main.tp.start'), () => s.seek(0)),
      btn('◀◀', t('main.tp.rev'), () => s.shuttle(-1)),
      btn('◀|', t('main.tp.back'), () => s.step(-1)),
      btn(s.playing ? '❚❚' : '▶', t('main.tp.play'), () => s.togglePlay(), { 'data-play': s.id }),
      btn('|▶', t('main.tp.fwdFrame'), () => s.step(1)),
      btn('▶▶', t('main.tp.fwd'), () => s.shuttle(1)),
      h('span', { class: 'tc', 'data-tc': s.id }, s.timecode())),
  ];
}

/** Write the status text of every source into its card without re-rendering the list. */
function updateSourceText() {
  for (const s of sources) {
    const el = document.querySelector<HTMLElement>(`[data-msg="${s.id}"]`);
    if (el && el.textContent !== s.message) el.textContent = s.message;
    const fm = document.querySelector<HTMLElement>(`[data-fmt="${s.id}"]`), ft = s.status === 'error' ? t('main.src.error') : shortFormat(s);
    if (fm && fm.textContent !== ft) fm.textContent = ft;
    // NDI metadata (#306): at most four updates a second come from the helper; show them as they are
    const box = document.querySelector<HTMLElement>(`[data-ndimeta-box="${s.id}"]`);
    if (box) {
      box.style.display = s.ndiMeta ? '' : 'none';
      const xml = s.ndiMeta?.xml ?? '', pre = box.querySelector<HTMLElement>('pre'), fields = box.querySelector<HTMLElement>('[data-ndimeta-fields]');
      if (pre && pre.dataset.src !== xml) {
        pre.dataset.src = xml;
        const m = parseNdiMeta(xml,lang());
        pre.textContent = m.pretty;
        if (fields) fields.textContent = m.fields.map(([k, v]) => `${k}: ${v}`).join(' · ');
      }
    }
  }
}

/** Move playheads and timecodes without re-rendering the source list. */
function updateTransport() {
  for (const s of sources) {
    if (!s.hasTransport) continue;
    const pos = s.position(), dur = s.duration;
    // the play button follows without rebuilding the card: a clip reports its playhead every
    // second, and a card rebuilt that often cannot be clicked on a busy machine
    const pb = document.querySelector<HTMLElement>(`button[data-play="${s.id}"] span`);
    if (pb) pb.textContent = s.playing ? '❚❚' : '▶';
    const r = document.querySelector<HTMLInputElement>(`input.playhead[data-src="${s.id}"]`);
    if (r && document.activeElement !== r && dur) r.value = String(Math.round((pos / dur) * 1000));
    const tc = document.querySelector<HTMLElement>(`[data-tc="${s.id}"]`);
    if (tc) tc.textContent = `${s.timecode(pos)} / ${s.timecode(dur)}${s.playing && s.rate !== 1 ? ` ×${s.rate}` : ''}${s.reverseSpeed ? ` ◀×${s.reverseSpeed}` : ''}`;
  }
}

// ---------------------------------------------------------------- render loop

let lastStats = 0, lastQc = 0;
/** freeze detection per source: last fingerprint and since when it is unchanged */
const qcBars = new WeakMap<Source, { sig: string; n: number; seq: number; e: Edges }>();
const qcFreeze = new Map<string, { fp: string; since: number }>();
/** QC log (qclog.ts): four checks per second on every live source */
function runQc(now: number) {
  const s0 = { ...DEFAULT_QC, ...state.qc };
  if (!s0.on) return;
  for (const s of sources) {
    if (s.status !== 'live' || !s.ready) { qcBars.delete(s); qcFreeze.delete(s.id); qcLog.closeSource(s.id); continue; }
    const { kr, kb } = LUMA[s.colorspace]; s.updateStats(kr, kb);
    const live = s.kind === 'stream' || s.kind === 'webcam' || s.kind === 'screen' || (s.kind === 'file' && (s.clip ? s.playing : !!s.video && !s.video.paused));
    // freeze check only where pictures are expected to change
    const f = live ? s.cpuFrame() : null, fp = f ? frameFingerprint(f.px, f.w, f.h, f.decode) : '';
    const fz = qcFreeze.get(s.id);
    if (!fz || fz.fp !== fp) qcFreeze.set(s.id, { fp, since: now });
    // black bars (#310): the edges must hold over barsFrames checks (four a second) before they count
    let blanking: Blanking | null = null;
    if (f) {
      const prev = qcBars.get(s);
      const e = prev?.seq === s.frameSeq ? prev.e : measureEdges(f);
      const sig = [e.full, ...[e.l, e.t, e.r, e.b].map(x => Math.round(x * 200))].join(':');
      const n = prev?.sig === sig ? prev.n + Number(prev.seq !== s.frameSeq) : 1;
      qcBars.set(s, { sig, n, seq: s.frameSeq, e });
      if (n >= (s0.barsFrames ?? 3)) blanking = { edges: e, srcW: s.info?.sourceWidth || s.width, srcH: s.info?.sourceHeight || s.height };
    } else qcBars.delete(s);
    const a = s.audio && !s.audio.stale ? s.audio : null;
    let peak: number | null = null;
    if (a) { let tp = 0; for (let c = 0; c < a.channels; c++) tp = Math.max(tp, a.level.truePeakOver(c, s0.silenceMs)); peak = tp > 0 ? 20 * Math.log10(tp) : -Infinity; }
    // R 103 only means something on the unclipped Y′CbCr path (R′G′B′ sources are clipped to 0–100 %)
    // QC metrics of the bridge (#202) count as fresh for two seconds; afterwards the source is
    // not delivering them any more and the conditions must not keep standing on an old value
    const sig = s.signal && performance.now() - s.signal.at < 2000 ? s.signal : null;
    const cond = evaluateQc({ stats: s.stats, r103: s.yuv ? s.r103Stats() : null, peakDb: peak, unchangedMs: now - (qcFreeze.get(s.id)?.since ?? now), freezeApplies: live && !s.frozen, signal: sig, blanking }, s0);
    const pos = s.hasTransport ? s.position() : undefined;
    let still: string | null | undefined;
    qcLog.update(s.id, s.name, cond, s.tc?.tc ?? (pos !== undefined ? s.timecode(pos) : null), Date.now(),
      () => still === undefined ? (still = f ? qcStill(f) : null) : still, pos);
  }
}
let needClear = true;
const panelSigs = new Map<number, string>();

function frame(now: number) {
  requestAnimationFrame(frame);
  drawAll(now);
  fpsFrames++;
  if (now - fpsT >= 1000) {
    displayFps = Math.round((fpsFrames * 1000) / (now - fpsT)); fpsFrames = 0; fpsT = now;
    if (now > hudUntil) $('#fps').textContent = `${displayFps} fps`;
    updateLatencyChips();
    updateSourceFps();
  }
}

/**
 * Pictures per second a camera or capture really delivers (requestVideoFrameCallback). Cameras
 * lengthen the exposure in low light and then send fewer pictures than promised.
 */
function updateSourceFps() {
  for (const el of document.querySelectorAll<HTMLElement>('[data-rist]')) {
    const stats = sources.find(x=>x.id===el.dataset.rist)?.ristStats;
    el.textContent = stats ? t('main.ristStats',stats) : 'RIST · —';
    el.classList.toggle('warn',!!stats?.lost);
  }
  for (const el of document.querySelectorAll<HTMLElement>('[data-srcfps]')) {
    const s = sources.find((x) => x.id === el.dataset.srcfps);
    if (!s || s.status !== 'live') continue;
    const slow = s.nominalFps > 0 && s.fps < s.nominalFps * 0.8;
    el.textContent = t('main.src.deliveredFps', { fps: s.fps, nominal: s.nominalFps || '?' });
    el.classList.toggle('warn', slow);
    el.title = slow ? t('main.src.deliveredSlow', { nominal: s.nominalFps }) : t('main.src.deliveredTitle');
  }
}

/**
 * Low-latency mode: draw a bridge frame when it arrives instead of at the next animation
 * frame (measured in docs/research/low-latency.md). The next animation frame then finds
 * the panels unchanged and skips them. Debug switch: {"drawOnArrive":false}.
 */
Source.onArrive = (s) => {
  if (!s.lowLatency || !s.llConfig.drawOnArrive || debugFlags().drawOnArrive === false || document.hidden) return;
  drawAll(performance.now());
};

function drawAll(now: number) {
  syncDerived();
  strip?.tick(now);
  const g = grid.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const displaySpace = state.display === 'auto' ? detected.space : state.display;
  renderer.setOutputSpace(displaySpace === 'p3' ? 'display-p3' : 'srgb');
  if (renderer.resize(g.width, g.height, dpr)) needClear = true;
  renderer.beginFrame(needClear);
  if (needClear) { panelSigs.clear(); needClear = false; }
  updateTransport(); updateSourceText();

  // CPU statistics every 100 ms; low-latency sources at their own rate (fewer main-thread stalls)
  if (now - lastQc > 250) { lastQc = now; runQc(now); }
  if (now - lastStats > 100) {
    lastStats = now;
    const used = new Set(openViews().map((v) => panelSource(state.panels[v.idx])).filter(Boolean) as Source[]);
    const refSrc = state.ref?.sourceId && state.panels.some((q) => q.ghost) ? sources.find((x) => x.id === state.ref!.sourceId) : undefined;
    if (refSrc) used.add(refSrc);
    // tile panels: every source they show
    for (const v of openViews()) {
      const p = state.panels[v.idx];
      if (p.scope === 'tiles') for (const tl of tilePlan(p, { w: 1, h: 1 }, drawOptions()).tiles) used.add(tl.src);
      if (p.scope === 'skinall') for (const s of skinSources(p, drawOptions()).list) used.add(s);
      if (p.scope === 'chart') for (const s of chartSources(p, drawOptions()).list) used.add(s);
      if (p.scope === 'drift') for (const s of driftSources(p, drawOptions()).list) used.add(s);
    }
    used.forEach((s) => {
      const every = s.kind === 'stream' && s.lowLatency ? s.llConfig.statsMs : 100;
      if (now - (statsAt.get(s) ?? -Infinity) < every - 1) return;
      statsAt.set(s, now);
      const { kr, kb } = LUMA[s.colorspace]; s.updateStats(kr, kb);
    });
  }
  // timeline panels: 10 samples per second of their sources (history.ts)
  for (const v of openViews()) { const p = state.panels[v.idx]; if (p.scope === 'timeline') panelSource(p)?.sampleHistory(now, { everyFrame: !!p.everyFrame, grid: p.grid }); }
  // picture history panels (strip.ts, #196): stills per source at the shortest spacing, kept for the longest span; luma for the waveform
  const strips = new Map<Source, { step: number; span: number }>();
  for (const v of openViews()) {
    const p = state.panels[v.idx], s = p.scope === 'strip' ? panelSource(p) : null;
    if (!s) continue;
    const so = stripOpts(p.strip), had = strips.get(s);
    strips.set(s, { step: Math.min(had?.step ?? Infinity, so.step), span: Math.max(had?.span ?? 0, so.count * so.step) });
    if (so.wave === 'luma' || (so.wave === 'auto' && !s.audio)) s.sampleHistory(now);
  }
  strips.forEach(({ step, span }, s) => s.sampleStills(now, Math.ceil(span / step) + 1, step));

  syncProbes();
  // CRT persistence still fading: redraw those panels although nothing else changed
  for (const k of renderer.settling) panelSigs.delete(Number(k.slice(1)));
  for (const v of openViews()) {
    if (renderer.lost) break; // drawn again once the context is back (onRestored)
    const p = state.panels[v.idx];
    const src = panelSource(p);
    const b = v.body.getBoundingClientRect();
    if (b.width < 4 || b.height < 4) continue; // hidden tab
    const bodyRect = { x: b.left - g.left, y: b.top - g.top, w: b.width, h: b.height };
    const opts = drawOptions();
    // Skip panels whose inputs did not change: no GPU work, no overlay redraw.
    const sig = panelSignature(p, src, bodyRect, opts) + dpr + shading.sig();
    if (panelSigs.get(v.idx) === sig) continue;
    // Never reuse a camera presentation surface for a different scope on iOS.
    // Replace it before painting, so a failed upload cannot expose the old picture.
    if (iosWebView) {
      if (v.blit.dataset.scope && v.blit.dataset.scope !== p.scope) {
        const next = h('canvas', { class: 'blit' });
        v.blit.replaceWith(next);
        v.blit.width = v.blit.height = 0;
        v.blit = next;
        panelSigs.delete(v.idx);
      }
      v.blit.dataset.scope = p.scope;
      if (src?.kind === 'webcam' && src.ready && !renderer.prepareCamera(src)) continue;
    }
    syncPanelChips(v.idx);
    if (src?.latency.waiting && !drawnSources.has(src)) drawnSources.set(src, Date.now());
    const W = Math.round(b.width * dpr), H = Math.round(b.height * dpr);
    for (const c of [v.overlay, v.blit]) if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const ctx = v.overlay.getContext('2d', { colorSpace: displaySpace === 'p3' ? 'display-p3' : 'srgb' })!; // colour space fixed at first use (light-swatch reads it)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, b.width, b.height);
    renderer.clearRect(bodyRect, [0.043, 0.047, 0.055]);
    // Free/Pro: a saved panel of a locked type stays in the layout and says why instead of measuring
    const pf = funktionFuerScope(p.scope);
    if (pf && gesperrtFunktion(pf)) drawLocked(ctx, b.width, b.height, gesperrtKurz(pf));
    else {
      try { drawPanel(renderer, ctx, `p${v.idx}`, p, src, bodyRect, opts); }
      catch (e) { if (!renderer.lost) throw e; break; } // context lost meanwhile: drawn again once it is back
    }
    shading.drawOverlay(ctx, v.idx, p, b.width, b.height);
    // The WebGL canvas is off-screen; copy this panel's region into its own canvas.
    v.blit.getContext('2d', { alpha: !iosWebView })!.drawImage(glCanvas, Math.round(bodyRect.x * dpr), Math.round(bodyRect.y * dpr), W, H, 0, 0, W, H);
    panelSigs.set(v.idx, sig);
  }
  // latency: a stamped frame counts as drawn once all its panels were issued (src/latency.ts)
  if (drawnSources.size) {
    const end = Date.now();
    drawnSources.forEach((start, s) => s.latency.drawn(start, end));
    drawnSources.clear();
  }
}
const drawnSources = new Map<Source, number>();

/** A panel whose type is locked (Free/Pro): one quiet line in the middle. */
function drawLocked(ctx: CanvasRenderingContext2D, w: number, hh: number, text: string) {
  ctx.save();
  ctx.fillStyle = 'rgba(230, 215, 170, 0.7)';
  ctx.font = '13px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, hh / 2, Math.max(40, w - 24));
  ctx.restore();
}
const statsAt = new WeakMap<Source, number>();

/** Panel-head chip "Low Latency · 104 ms": mode plus the measured latency (stamped test pictures only). */
function latencyChip(p: PanelState): Node | string {
  const s = panelSource(p);
  if (!s || s.kind !== 'stream' || !s.lowLatency) return '';
  return chip(latencyChipText(s), { cls: 'llchip', title: LOW_LATENCY_HINT, attrs: { 'data-src': s.id } });
}
function latencyChipText(s: Source) {
  const l = s.latency.summary();
  return l ? `Low Latency · ${Math.round(l.total.mean)} ms` : 'Low Latency';
}
function updateLatencyChips() {
  document.querySelectorAll<HTMLElement>('.llchip').forEach((el) => {
    const s = sources.find((x) => x.id === el.dataset.src);
    if (s) el.textContent = latencyChipText(s);
  });
  document.querySelectorAll<HTMLElement>('.llmeasure').forEach((el) => {
    const s = sources.find((x) => x.id === el.dataset.llsrc);
    if (s) el.textContent = latencyMeasureText(s);
  });
}
/** Measured latency next to the mode switch in the source card. */
function latencyMeasureText(s: Source) {
  const l = s.latency.summary();
  return l ? t('main.ll.measured', { mean: Math.round(l.total.mean), min: Math.round(l.total.min), max: Math.round(l.total.max) }) : t('main.ll.notMeasured');
}

/**
 * The four low-latency settings as [label, select]. `inherit` adds a "global" choice per
 * field (source card); without it the values are the global ones (Settings menu).
 */
function lowLatencyFields(cfg: Partial<LowLatencyConfig>, inherit: boolean, set: (patch: Partial<LowLatencyConfig>) => void): [string, HTMLElement][] {
  const g = { ...DEFAULT_LOW_LATENCY, ...Source.globalLowLatencyConfig };
  const opt = <K extends keyof LowLatencyConfig>(k: K, options: [string, string][], parse: (v: string) => LowLatencyConfig[K], label: (v: LowLatencyConfig[K]) => string) => {
    const cur = cfg[k];
    const list: [string, string][] = inherit ? [['', `global (${label(g[k])})`], ...options] : options;
    return select(cur === undefined ? (inherit ? '' : String(g[k])) : String(cur), list, (v) => set({ [k]: v === '' ? undefined : parse(v) } as Partial<LowLatencyConfig>));
  };
  const onOff: [string, string][] = [['1', t('common.on')], ['0', t('common.off')]];
  const yes = (v: boolean) => (v ? t('common.on') : t('common.off'));
  const field = (label: string, hint: string, el: HTMLElement): [string, HTMLElement] => { el.title = hint; return [label, el]; };
  return [
    field(t('main.ll.width'), t('main.ll.widthHint'), opt('width', LL_WIDTHS, Number, (v) => (v ? `${v} px` : t('main.native')))),
    field(t('main.ll.draw'), t('main.ll.drawHint'), opt('drawOnArrive', onOff, (v) => v === '1', yes)),
    field(t('main.ll.rtp'), t('main.ll.rtpHint'), opt('ownRtp', onOff, (v) => v === '1', yes)),
    field(t('main.ll.stats'), t('main.ll.statsHint'), opt('statsMs', LL_STATS, Number, (v) => `${v} ms`)),
  ];
}

function setGlobalLowLatencyConfig(patch: Partial<LowLatencyConfig>) {
  state.ll = { ...state.ll, ...patch };
  Source.globalLowLatencyConfig = state.ll; save();
  for (const s of sources) if (s.kind === 'stream' && s.lowLatency && s.status !== 'idle') s.connectStream(s.url, bridgeUrl());
  renderHeader(); renderSources(); refreshHeads();
}

const LOW_LATENCY_HINT = t('main.ll.hint');

function setGlobalLowLatency(on: boolean) {
  state.lowLatency = on; Source.globalLowLatency = on; save();
  for (const s of sources) if (s.kind === 'stream' && s.settings.lowLatency === undefined && s.status !== 'idle') s.connectStream(s.url, bridgeUrl());
  renderSources(); refreshHeads();
}

/** Green qualifier state (created with defaults on first use). */
function greenState(): SkinRange { return (state.green ??= { ...GREEN_DEFAULT }); }

/** Hooks of the colour-target UI (match/ui.ts) for one panel's menu. */
function matchUi(p: PanelState): MatchUi {
  return {
    targets: state.targets, sources, save: () => { save(); refreshHeads(); }, alert: alertHud,
    refresh: () => refreshPanelSettings(p),
  };
}

function drawOptions(): DrawOptions {
  const displaySpace = state.display === 'auto' ? detected.space : state.display;
  return {
    unit: state.unit, tint: state.tint, maxSamples: state.maxSamples, falsePreset: state.falsePreset,
    zebra: state.zebra, zebraLow: state.zebraLow, frozen, displayFps, skin: state.skin, green: greenState(), display: displaySpace, hdrPreview: state.hdrPreview, targets: state.targets,
    stage: state.stage ?? 'signal',
    sourceById: (id) => sources.find((s) => s.id === id) ?? null,
    deRef: state.deRef ?? 'off',
    sourceList: () => sources,
    ...refDraw(),
  };
}

// ---------------------------------------------------------------- reference camera (ghost.ts, #140 step 1)

const refState = () => (state.ref ??= sanitizeRef(undefined));
const REF_TAG = 'ref';
/** Frozen reference: the renderer holds the frame, these are its R′G′B′ samples; seq counts freezes. */
let refFrozen: { samples: number[][]; seq: number } | null = null;
let refSeq = 0;

/** Change the reference; switching to frozen (or `refreeze`) grabs the current picture. */
function setRef(patch: Partial<RefSettings>, refreeze = false) {
  const before = refState();
  const next = sanitizeRef({ ...before, ...patch });
  state.ref = next;
  if (next.mode === 'live' || !next.sourceId) dropRefFreeze();
  else if (refreeze || before.mode !== 'frozen' || before.sourceId !== next.sourceId) freezeRef();
  save(); refreshSettings(); views.forEach((v) => { if (state.panels[v.idx].ghost) v.pop?.refresh(); }); needClear = true;
}
function dropRefFreeze() { renderer.dropSnapshot(REF_TAG); refFrozen = null; }
/** Take the frozen reference from the reference source's current frame; false when it has none yet. */
function freezeRef(): boolean {
  const src = sources.find((x) => x.id === refState().sourceId);
  if (!src?.ready || !renderer.snapshot(src, REF_TAG)) { dropRefFreeze(); return false; }
  refFrozen = { samples: frameSamples(src).map((v) => [...v]), seq: ++refSeq };
  return true;
}
function refDraw(): Pick<DrawOptions, 'ref'> {
  const r = refState();
  const src = r.sourceId ? sources.find((x) => x.id === r.sourceId) ?? null : null;
  if (!src) return {};
  // a frozen reference after a reload has no picture yet: take it as soon as the source delivers
  if (r.mode === 'frozen' && !refFrozen) freezeRef();
  const frozen = r.mode === 'frozen' && !!refFrozen;
  const f = refFrozen;
  return { ref: {
    source: () => src, opacity: r.opacity, name: src.name, frozen,
    ...(frozen && f ? { snapshot: REF_TAG, samples: () => f.samples } : {}),
    sig: `${src.id}:${frozen ? `f${f?.seq}` : `${src.frameSeq}:${src.statsVersion}:${src.status}`}:${r.opacity}`,
  } };
}

function setStage(st: Stage) {
  state.stage = st; save(); renderHeader(); refreshHeads(); needClear = true;
  alertHud(t('main.stageSet', { stage: STAGE_LABELS[st] }));
}

// ---------------------------------------------------------------- saved layout configurations

const LAYOUTS_KEY = 'lz-scopes.layouts';
interface LayoutConfig {
  /** file format of the saved layout; older files have none */
  version?: number;
  /** the arrangement it was built from – the fallback when the saved dock cannot be restored */
  layout?: string;
  reference?: { source: string; mode: RefSettings['mode']; opacity: number };
  ndi?: Persisted['ndi'];
  dock: unknown; panels: PanelState[];
  /** overlay scenes (#1); older files have none */
  scenes?: OverlayScene[]; activeScene?: string;
  settings: Pick<Persisted, 'unit' | 'tint' | 'skin' | 'green' | 'falsePreset' | 'zebra' | 'zebraLow' | 'display' | 'hdrPreview' | 'maxSamples' | 'targets' | 'stage'>;
  /** CST/LUT chain per source, by source name (LUT files themselves stay in the browser's LUT store) */
  chains?: Record<string, ChainSettings>;
  /**
   * The camera set (#217): cameras by the name of their input (no address), with crop, border,
   * tile picture and switcher number; `panelCameras` names the camera each panel showed, so a
   * layout taken to another machine finds its cameras again. Camera view and following too.
   */
  cameras?: (Omit<SavedCamera, 'parent'> & { input: string; name: string })[];
  panelCameras?: (string | null)[];
  cam?: Persisted['cam'];
  /** only in a share link (#238): the names of the sources the panels show, never their addresses */
  link?: LinkSources;
  saved: string;
}
/** Cameras of the layout: every input named in it gets exactly these cameras (re-used in order, like a split). */
function applyCameraSet(c: LayoutConfig) {
  if (!c.cameras) return;
  const byInput = new Map<string, NonNullable<LayoutConfig['cameras']>>();
  for (const cam of c.cameras) if (cam && typeof cam.input === 'string') byInput.set(cam.input, [...(byInput.get(cam.input) ?? []), cam]);
  for (const [input, list] of byInput) {
    const parent = sources.find((x) => !isDerived(x) && x.kind !== 'audio' && x.name === input);
    if (!parent) continue;
    const old = allCameras().filter((x) => x.parent === parent);
    list.forEach((saved, k) => {
      const cam = sanitizeCamera({ ...saved, parent: 0 });
      if (!cam) return;
      const have = old[k];
      if (!have) { addCamera(parent, cam.crop, cam.inset, saved.name, cam.tile ?? '', cam); return; }
      have.rehang(parent, cam.crop, cam.inset, cam.tile ?? ''); have.name = saved.name;
      have.tileWidth = cam.width ?? 0; have.tileFps = cam.fps ?? 0; have.mixer = cam.mixer ?? 0;
    });
    for (const extra of old.slice(list.length)) removeSource(extra);
  }
  // panels that showed a camera show the camera of that name again
  c.panelCameras?.forEach((name, i) => {
    const cam = name ? allCameras().find((x) => x.name === name) : undefined;
    if (cam && state.panels[i]) state.panels[i].sourceId = cam.id;
  });
  if (c.cam) state.cam = { ...c.cam };
  camerasChanged();
}
function loadLayouts(): Record<string, LayoutConfig> {
  try { return JSON.parse(localStorage.getItem(LAYOUTS_KEY) ?? '{}'); } catch { return {}; }
}
/** false when the browser storage refused it (full, private mode): the caller has to say so. */
function storeLayouts(l: Record<string, LayoutConfig>): boolean {
  try { localStorage.setItem(LAYOUTS_KEY, JSON.stringify(l)); return true; } catch { return false; }
}
function currentLayout(): LayoutConfig {
  const { unit, tint, skin, green, falsePreset, zebra, zebraLow, display, hdrPreview, maxSamples, targets, stage } = state;
  const chains = Object.fromEntries(sources.filter((s) => s.settings.chain).map((s) => [s.name, structuredClone(s.settings.chain!)]));
  const cams = allCameras();
  const cameras = cams.map((c) => { const { parent: _p, ...rest } = savedCamera(c, 0); return { ...rest, input: c.parent.name, name: c.name }; });
  const panelCameras = state.panels.map((p) => { const s = sources.find((x) => x.id === p.sourceId); return s instanceof CameraSource ? s.name : null; });
  const ref = refState();
  const reference = { source: sources.find(s => s.id === ref.sourceId)?.name ?? '', mode: ref.mode, opacity: ref.opacity };
  return { version: 1, layout: state.layout, dock: dock.layoutJSON(), ndi: structuredClone(state.ndi), reference, panels: structuredClone(state.panels), scenes: structuredClone(state.scenes), activeScene: state.activeScene, settings: structuredClone({ unit, tint, skin, green, falsePreset, zebra, zebraLow, display, hdrPreview, maxSamples, targets, stage }), chains,
    ...(cams.length ? { cameras, panelCameras, cam: structuredClone(state.cam ?? {}) } : {}), saved: new Date().toISOString() };
}
function applyLayout(c: LayoutConfig) {
  // mutate in place: panel views hold references to their state objects
  c.panels.forEach((p, i) => { if (state.panels[i]) { delete state.panels[i].stage; delete state.panels[i].probes; delete state.panels[i].probeInfo; Object.assign(state.panels[i], p); } else state.panels.push(p); });
  Object.assign(state, structuredClone(c.settings));
  state.ndi = structuredClone(c.ndi); // a layout never starts network transmission by itself
  neutralInterface(state);
  for (const [name, chain] of Object.entries(c.chains ?? {})) {
    const s = sources.find((x) => x.name === name);
    if (!s) continue;
    s.settings.chain = structuredClone(chain);
    [chain.lut1, chain.lut2].forEach((n) => { if (n) ensureLut(n).then(() => { refreshHeads(); needClear = true; }); });
  }
  renderSources();
  applyCameraSet(c);
  if (c.reference) {
    // Match by input name on this machine. A frozen reference is recaptured here.
    dropRefFreeze();
    const matching = sources.filter(s => s.name === c.reference?.source);
    state.ref = sanitizeRef({ ...c.reference, sourceId: matching.length === 1 ? matching[0].id : '' });
  }
  if (c.scenes) {
    // merge by id, in place: open output windows hold the scene objects
    for (const sc of sanitizeScenes(c.scenes)) {
      const have = state.scenes.find((x) => x.id === sc.id);
      if (have) Object.assign(have, sc); else state.scenes.push(sc);
    }
    if (c.activeScene && state.scenes.some((x) => x.id === c.activeScene)) state.activeScene = c.activeScene;
  }
  if (!dock.restore(c.dock)) { if (c.layout && c.layout in PRESETS) state.layout = c.layout; applyPreset(); }
  state.dock = dock.layoutJSON();
  checkArrangement();
  save(); renderHeader(); refreshHeads(); needClear = true;
}

/** Header data of the QC report (#303): the source the panel looks at and the bridge's device. */
/** Small JPEG of a CPU frame for a QC event (#303, #310). */
function qcStill(f: { px: ArrayLike<number>; w: number; h: number; decode: (px: ArrayLike<number>, i: number) => number[] }): string | null {
  try {
    const w = Math.min(160, f.w), h = Math.max(1, Math.round((f.h * w) / f.w));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d'); if (!ctx) return null;
    const img = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = f.decode(f.px, (Math.min(f.h - 1, Math.floor((y / h) * f.h)) * f.w + Math.min(f.w - 1, Math.floor((x / w) * f.w))) * 4), o = (y * w + x) * 4;
      img.data[o] = Math.max(0, Math.min(255, Math.round(v[0] * 255))); img.data[o + 1] = Math.max(0, Math.min(255, Math.round(v[1] * 255))); img.data[o + 2] = Math.max(0, Math.min(255, Math.round(v[2] * 255))); img.data[o + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return c.toDataURL('image/jpeg', 0.7);
  } catch { return null; }
}
/** Events with their stills: the picture and time code to look at (#310). */
function qcStillsDialog(types: readonly string[]) {
  const list = qcLog.events.filter((e) => types.includes(e.type)).slice(-60).reverse();
  const m = openModal({ title: t('panel.qc.stills'), size: 'lg', body: list.length ? list.map((e) => h('div', { style: 'display:flex;gap:10px;align-items:center;margin:4px 0' },
    e.position !== undefined && sources.some(s => s.id === e.sourceId && s.hasTransport)
      ? button(t('tools.qc.jump'), () => {
        const s = sources.find(x => x.id === e.sourceId);
        if (s?.hasTransport) { s.pause(); s.seek(e.position!); m.close(); }
      }) : null,
    e.shot ? h('img', { src: e.shot, alt: '', style: 'width:160px;border-radius:4px' }) : h('span', { style: 'width:160px' }, '–'),
    h('span', {}, `${new Date(e.start).toLocaleTimeString()} · TC ${e.tcStart ?? '–'} · ${QC_LABELS[e.type as QcType]} · ${e.detail}`))) : [h('p', {}, t('tools.qc.empty'))] });
}
function qcMeta() {
  const a = activeSource();
  return { source: a ? `${a.kind}${a.info?.codec ? ` · ${a.info.codec.split(' · ')[0]}` : ''}` : '', format: a?.width ? `${a.info?.sourceWidth ?? a.width}×${a.info?.sourceHeight ?? a.height} · ${a.depth} bit · ${Math.round((a.fps || 0) * 10) / 10} fps` : '',
    transfer: a ? transferLabel(a.transfer) : '', matrix: a?.colorspace ?? '', device: bridgeHealth?.ffmpeg ? `ffmpeg ${bridgeHealth.ffmpeg.version ?? '?'}` : '',
    version: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '' };
}
/** Print through a hidden frame: works in the browser and in the desktop app (no pop-up needed). */
function qcReportPrint(html: string) {
  const fr = document.createElement('iframe');
  fr.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
  fr.srcdoc = html;
  fr.onload = () => { fr.contentWindow?.print(); setTimeout(() => fr.remove(), 60_000); };
  document.body.append(fr);
}
/** Events into a SQLite file; the bridge writes it (node:sqlite), so it has to be running. */
async function qcSqliteExport(types: readonly string[]) {
  try {
    const r = await fetch(`${bridgeUrl().replace(/^ws/, 'http')}/api/qc/sqlite`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(qcSqlitePayload(qcLog.events.filter((e) => types.includes(e.type)), qcMeta())) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    download(`lz-scopes-qc-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.db`, await r.blob(), 'application/vnd.sqlite3');
  } catch (e) { openModal({ title: t('panel.qc.sqlite'), size: 'sm', body: [h('p', {}, t('panel.qc.sqliteFail', { e: String((e as Error).message ?? e) }))] }); }
}
const downloadJson = (obj: unknown, fname: string) => download(fname, JSON.stringify(obj, null, 2), 'application/json');
/** Choose a layout file and add its configurations; then `done`. */
function importLayouts(done: () => void = () => {}) {
  filePicker('application/json,.json', async ([f]) => {
    try {
      const data = JSON.parse(await f.text());
      const entries: Record<string, LayoutConfig> = data.panels ? { [f.name.replace(/\.json$/i, '')]: data } : data;
      storeLayouts({ ...loadLayouts(), ...entries }); done();
      alertHud(t('main.lay.imported', { n: Object.keys(entries).length }));
    } catch (e) { alertHud(t('main.lay.importFailed', { error: (e as Error).message })); }
  }).pick();
}

/** The saved layout whose name is being edited in the dialog; '' while none is. */
let renaming = '';

/**
 * One surface for everything about layouts (12/2026): the user's own layouts with save, load,
 * rename, overwrite, share and delete, and below them the eight arrangements. Reached from the
 * header button and from Datei → Layouts …; the tab row above the dock recalls them in one click.
 */
function renderLayoutMenu() {
  const all = loadLayouts();
  // store order, the same order as the tab row – two orders for one list confuse more than they sort
  const names = Object.keys(all);
  const savedAt = (n: string) => t('main.lay.load', { date: new Date(all[n].saved).toLocaleString(lang() === 'de' ? 'de-DE' : 'en-GB') });
  /** write, say it when the browser refused, and show the result */
  const put = (l: Record<string, LayoutConfig>) => {
    if (!storeLayouts(l)) alertHud(t('main.lay.full'));
    renderLayoutMenu(); renderHeader();
  };
  const commitRename = (from: string, to: string) => {
    if (renaming !== from) return; // cancelled, or already stored by Enter
    const next = to.trim().slice(0, 80);
    renaming = '';
    const fresh = loadLayouts();
    if (!next || next === from || !Object.hasOwn(fresh, from)) { renderLayoutMenu(); return; }
    if (Object.hasOwn(fresh, next)) { alertHud(t('main.lay.taken', { name: next })); renderLayoutMenu(); return; }
    // keep its place in the list: the tab row and this list stay in the same order
    const renamed = Object.fromEntries(Object.entries(fresh).map(([k, v]) => [k === from ? next : k, v]));
    if (state.layoutName === from) state.layoutName = next;
    state.closedTabs = state.closedTabs?.map((x) => (x === from ? next : x));
    save();
    put(renamed);
  };
  const removeLayout = (n: string) => {
    if (!confirm(t('main.lay.deleteConfirm', { name: n }))) return;
    const fresh = loadLayouts();
    delete fresh[n];
    // the app must not keep pointing at a layout that is gone
    if (state.layoutName === n) { state.layoutName = ''; save(); }
    put(fresh);
  };
  const saveAs = () => {
    const n = name.value.trim().slice(0, 80);
    if (!n) return;
    const fresh = loadLayouts();
    fresh[n] = currentLayout();
    state.layoutName = n; save();
    put(fresh);
  };
  const saveLabel = () => {
    const n = name.value.trim();
    return n && n !== state.layoutName && Object.hasOwn(all, n) ? t('main.lay.overwriteName', { name: n }) : t('main.lay.save');
  };
  // prefilled with the active layout, so saving again updates it; the label warns when another one would be replaced
  const name = textInput(state.layoutName, () => { saveBtn.textContent = saveLabel(); }, { placeholder: t('main.lay.namePh'), onEnter: saveAs, live: true });
  const saveBtn = button(saveLabel(), saveAs, { variant: 'primary', attrs: { class: 'btn primary lsave' } });
  const cancelRename = () => { renaming = ''; renderLayoutMenu(); };
  const layoutRow = (n: string) => h('div', { class: 'field lay' }, ...(renaming === n ? [
    textInput(n, (v) => commitRename(n, v), { placeholder: t('main.lay.renamePh'), onEnter: (v) => commitRename(n, v), attrs: { class: 'grow lrename' } }),
    // pointerdown comes before the field's blur, which would store the name
    iconButton('✕', t('common.cancel'), cancelRename, { small: true, attrs: { onpointerdown: (e: Event) => { e.preventDefault(); cancelRename(); } } }),
  ] : [
    // from the list a layout comes as it was saved; the tab row keeps what was changed since
    button(n, () => { applyLayout(all[n]); state.layoutName = n; save(); renderHeader(); layoutDialog.close(); },
      { title: savedAt(n), pressed: n === state.layoutName, attrs: { class: `lname${n === state.layoutName ? ' on' : ''}` } }),
    iconButton('✎', t('main.lay.rename'), () => { renaming = n; renderLayoutMenu(); }, { small: true }),
    iconButton('↻', t('main.lay.overwrite'), () => { const fresh = loadLayouts(); fresh[n] = currentLayout(); put(fresh); }, { small: true }),
    iconButton('🔗', t('main.ws.share'), () => { void shareWorkspace(n, all[n]); }, { small: true, attrs: { 'data-share': n } }),
    iconButton('✕', t('main.lay.delete'), () => removeLayout(n), { small: true }),
  ]));
  layoutDialog.setBody(
    hint(t('main.lay.hint')),
    kicker(t('main.lay.mine')),
    ...(names.length ? names.map(layoutRow) : [hint(t('main.lay.none'))]),
    row(name, saveBtn),
    kicker(t('main.lay.arrangements')),
    layoutSeg(),
    row(
      button(t('main.addPanelBtn'), () => { addScopePanel(); layoutDialog.close(); }, { title: t('main.addPanel') }),
      button(t('main.lay.import'), () => importLayouts(renderLayoutMenu)),
      button(t('main.lay.exportAll'), () => downloadJson(all, 'lz-scopes-layouts.json'))),
  );
  const edit = layoutDialog.body.querySelector<HTMLInputElement>('.lrename');
  edit?.focus(); edit?.select();
  // Esc ends the renaming, not the dialog around it
  edit?.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelRename(); } });
  renderWsTabs();
}

// ---------------------------------------------------------------- workspaces (#238, src/workspace.ts)
// The saved layouts are the workspaces: one tab each above the dock. Switching keeps the changes
// of the workspace left behind in its tab; a link opens a workspace on another device.

function renderWsTabs() {
  const nav = document.getElementById('ws-tabs');
  if (!nav) return;
  // whatever way a workspace became the current one – from here on it has its tab
  if (state.closedTabs?.includes(state.layoutName)) { state.closedTabs = state.closedTabs.filter((x) => x !== state.layoutName); save(); }
  const names = Object.keys(loadLayouts()).filter((n) => !state.closedTabs?.includes(n));
  const wasHidden = nav.hidden;
  nav.hidden = names.length === 0;
  if (wasHidden !== nav.hidden) needClear = true;
  if (nav.hidden) { nav.replaceChildren(); return; }
  nav.replaceChildren(
    tabs({ items: names.map((n) => ({ id: n, label: n, title: t('main.ws.tabTitle', { name: n }) })), current: state.layoutName, onSelect: switchWorkspace, label: t('main.ws.tabs'), cls: 'ws-list',
      onClose: closeWorkspace, closeLabel: (n) => t('main.ws.close', { name: n }) }),
    iconButton('＋', t('main.ws.new'), () => newWorkspace(), { small: true, attrs: { class: 'icon ws-new' } }),
    iconButton('🔗', t('main.ws.shareCurrent'), () => { void shareWorkspace(state.layoutName || t('main.ws.prefix'), currentLayout()); }, { small: true, attrs: { class: 'icon ws-share' } }),
  );
}

/** Keep the current state in the active workspace (when there is one). */
function keepActiveWorkspace(all: Record<string, LayoutConfig>) {
  if (state.layoutName && all[state.layoutName]) all[state.layoutName] = currentLayout();
}

function switchWorkspace(n: string) {
  if (n === state.layoutName) return;
  const all = loadLayouts();
  if (!all[n]) return;
  keepActiveWorkspace(all); storeLayouts(all);
  applyLayout(all[n]); state.layoutName = n; save(); renderHeader();
}

/** Close the tab, keep the workspace: it stays in the layout dialog, which opens or deletes it. */
function closeWorkspace(n: string) {
  const all = loadLayouts();
  keepActiveWorkspace(all); storeLayouts(all);
  const open = Object.keys(all).filter((x) => !state.closedTabs?.includes(x)), i = open.indexOf(n);
  state.closedTabs = [...(state.closedTabs ?? []).filter((x) => Object.hasOwn(all, x) && x !== n), n];
  if (n === state.layoutName) {
    // the neighbour takes over, as in a browser; after the last tab the view simply stays
    const next = open[i + 1] ?? open[i - 1];
    // first the name: applyLayout redraws the tabs, and the current workspace always has one
    state.layoutName = next ?? '';
    if (next) applyLayout(all[next]);
  }
  save(); renderHeader();
  alertHud(t('main.ws.closed', { name: n }));
}

function newWorkspace() {
  const all = loadLayouts();
  keepActiveWorkspace(all);
  const n = nextName(t('main.ws.prefix'), Object.keys(all));
  all[n] = currentLayout(); storeLayouts(all);
  state.layoutName = n; save(); renderHeader();
}

/** Page URL other devices can open: this page when served over http(s), else the bridge (it serves the app). */
const appBase = () => (/^https?:$/.test(location.protocol) ? `${location.origin}${location.pathname}` : `${bridgeUrl().replace(/^ws/, 'http')}/`);

/** A dialog with a link (and optional extra snippets) to copy. */
function linkDialog(title: string, items: [label: string, text: string][], note: string) {
  const copy = (text: string) => navigator.clipboard?.writeText(text).then(() => alertHud(t('main.ws.copied')), () => {});
  openModal({ title, size: 'md', cls: 'link-dlg', body: [
    hint(note),
    ...items.map(([label, text]) => field(label,
      h('textarea', { class: 'mono link-text', readonly: true, rows: text.length > 160 ? 4 : 2, onfocus: (e: Event) => (e.target as HTMLTextAreaElement).select() }, text),
      button(t('main.ws.copy'), () => { void copy(text); }, { small: true }))),
  ] });
}

/**
 * The configuration as it goes into a link: the panels without this computer's source ids, and the
 * sources that the bridge names (network inputs, DeckLink, NDI, files …) by name (#238). A stream
 * address (rtsp://user:pw@…) never goes along.
 */
function shareConfig(cfg: LayoutConfig): LayoutConfig {
  const link = linkSources(cfg.panels.map((p) => {
    if (p.follow !== undefined) return null; // goes along with its picture panel, there as well
    // a panel nobody gave a source shows the first one (panelSource) – the link says which that is
    const s = sources.find((x) => x.id === p.sourceId) ?? sources[0];
    return s ? { name: s.name, url: s.kind === 'pattern' ? `pattern:${s.pattern.id}` : s.url } : null;
  }));
  // Local output and reference names can contain private input names.
  const { ndi: _outputs, reference: _ref, ...portable } = cfg;
  return { ...portable, panels: cfg.panels.map((p) => ({ ...p, sourceId: '' })), ...(link.sources.length ? { link } : {}) };
}

async function shareWorkspace(name: string, cfg: LayoutConfig) {
  const shared = shareConfig(cfg);
  const url = shareUrl(appBase(), await encodeWorkspace(name, shared));
  linkDialog(t('main.ws.shareTitle', { name }), [[t('main.ws.link'), url]], shared.link ? t('main.ws.linkHintNames', { n: shared.link.sources.length }) : t('main.ws.linkHint'));
}

/**
 * Sources a link names: those this bridge knows are added (or reused) and given to the panels;
 * the others stay empty. Returns how many names were not known here.
 */
async function bindLinkSources(link: LinkSources | null): Promise<number> {
  if (!link?.sources.length) return 0;
  let known: Record<string, boolean> = {};
  try {
    const q = link.sources.filter(x => !x.url.startsWith('pattern:')).map((x) => `url=${encodeURIComponent(x.url)}`).join('&');
    if (q) {
      const r = await fetch(`${bridgeUrl().replace(/^ws/, 'http')}/api/known-sources?${q}`);
      if (r.ok) known = ((await r.json()) as { known: Record<string, boolean> }).known;
    }
  } catch { /* no bridge: nothing to name */ }
  const ids = link.sources.map((x) => {
    // A built-in pattern is reproducible locally, even before the bridge responds.
    const pattern = x.url.startsWith('pattern:') && PATTERNS.some(p => p.id === x.url.slice(8));
    if (!pattern && !known[x.url]) return '';
    const have = sources.find((s) => (s.kind === 'pattern' ? `pattern:${s.pattern.id}` : s.url) === x.url);
    if (have) return have.id;
    if (x.url.startsWith('pattern:')) { const s = addSource('pattern', x.name); s.pattern.id = x.url.slice(8); void startLocal(s); return s.id; }
    const s = addSource('stream', x.name, x.url);
    s.connectStream(x.url, bridgeUrl());
    return s.id;
  });
  link.panels.forEach((k, i) => { if (k >= 0 && ids[k] && state.panels[i]) { state.panels[i].sourceId = ids[k]; delete state.panels[i].follow; } });
  save(); renderPanels();
  return ids.filter((x) => !x).length;
}

/** Same arrangement and scopes (the save date does not count). */
const sameLayout = (a: LayoutConfig, b: LayoutConfig) => JSON.stringify({ ...a, saved: '' }) === JSON.stringify({ ...b, saved: '' });

/** `#ws=…` in the address: add that workspace (or find it again) and switch to it. */
async function openSharedWorkspace() {
  const enc = shareFromHash(location.hash);
  if (!enc) return;
  history.replaceState(null, '', `${location.pathname}${location.search}`);
  const got = await openWorkspaceLink(enc);
  if (got) alertHud(got.missing ? t('main.ws.openedMissing', { name: got.name, n: got.missing }) : t('main.ws.opened', { name: got.name }));
}

/**
 * A second screen that opens for the first time (#355) starts with what the computer shows – its
 * arrangement and the sources a link may name – instead of the test pattern of a fresh app. From
 * then on it keeps its own.
 */
async function takeOverWorkspace() {
  if (!freshWindow || !shareToken()) return;
  // A slow reply must not replace the operator's own work or a newly opened link.
  const loading = new AbortController();
  for (const event of ['pointerdown', 'keydown', 'hashchange', 'pagehide']) {
    window.addEventListener(event, () => loading.abort(), { signal: loading.signal, capture: true });
  }
  try {
    const enc = await tabletWorkspace(bridgeUrl().replace(/^ws/, 'http'), loading.signal);
    if (!enc) return;
    const fresh = [...sources];
    const got = await openWorkspaceLink(enc, loading.signal);
    if (!got) return;
    // the test pattern of a fresh start goes, unless it is all there is
    if (sources.length > fresh.length) for (const s of fresh) if (!state.panels.some((p) => p.sourceId === s.id)) removeSource(s);
    alertHud(got.unnamed ? t('tablet.tookOverPart', { overlay: t('tablet.mode.overlay') }) : t('tablet.tookOver'));
  } catch { /* the computer does not answer: the window starts like any other */ }
  finally { loading.abort(); }
}

/** Add the workspace of a link and switch to it; `unnamed` = some panel showed a source that a link cannot name (or that is unknown here). */
async function openWorkspaceLink(enc: string, signal?: AbortSignal): Promise<{ name: string; missing: number; unnamed: boolean } | null> {
  const got = await decodeWorkspace(enc);
  if (signal?.aborted) return null;
  if (!got) { alertHud(t('main.ws.badLink')); return null; }
  const cfg = got.config as unknown as LayoutConfig;
  cfg.saved ||= new Date().toISOString();
  // names of sources (not addresses) – read defensively, kept out of the stored workspace
  const link = readLinkSources(cfg.link);
  delete cfg.link;
  const all = loadLayouts();
  keepActiveWorkspace(all);
  const n = all[got.name] && sameLayout(all[got.name], cfg) ? got.name : freeName(got.name, Object.keys(all));
  all[n] = cfg; storeLayouts(all);
  applyLayout(cfg); state.layoutName = n; save(); renderHeader();
  const missing = await bindLinkSources(link);
  return { name: n, missing, unnamed: missing > 0 || !link || dock.openIdx().some((i) => (link.panels[i] ?? -1) < 0 && state.panels[i]?.follow === undefined) };
}

/** Link and iframe code that shows this panel's scope alone (src/widget.ts). */
function widgetDialog(p: PanelState) {
  const s = panelSource(p);
  const src = s?.kind === 'pattern' ? `pattern:${s.pattern.id}` : s?.kind === 'stream' && s.url ? s.url : '';
  if (!src) { alertHud(t('main.wg.noSource')); return; }
  const url = widgetUrl(appBase(), { scopes: [p.scope], src, unit: p.unit ?? state.unit, lang: lang(), ...(state.bridge.trim() && /^https?:$/.test(location.protocol) ? { bridge: bridgeUrl() } : {}) });
  linkDialog(t('main.wg.title', { scope: SCOPE_LABELS[p.scope] }), [[t('main.ws.link'), url], ['iframe', iframeSnippet(url, `LZ Scopes · ${SCOPE_LABELS[p.scope]}`)]], t('main.wg.hint'));
}

// ---------------------------------------------------------------- outputs

// The output windows read live sources and settings from here (same origin).
(window as unknown as { lzs: OutputHost }).lzs = {
  panels: state.panels,
  panelRects: () => {
    const g = grid.getBoundingClientRect();
    return openViews().map((v) => {
      const b = v.body.getBoundingClientRect();
      return { idx: v.idx, x: (b.left - g.left) / g.width, y: (b.top - g.top) / g.height, w: b.width / g.width, h: b.height / g.height };
    }).filter((r) => r.w > 0.001);
  },
  panelSource,
  source: (id) => sources.find((s) => s.id === id) ?? null,
  activeSource,
  sources: () => sources.map((s) => ({ id: s.id, name: s.name })),
  drawOptions,
  bridgeUrl,
  sceneFor: (name, fallbackId) => {
    const id = outWins.get(name)?.scene || fallbackId || state.activeScene;
    return state.scenes.find((s) => s.id === id) ?? state.scenes[0] ?? null;
  },
  sceneChanged: () => { clearTimeout(sceneSave); sceneSave = window.setTimeout(save, 300); },
};
let sceneSave = 0;

interface DesktopApi {
  checkUpdates?: () => Promise<void>;
  displays: () => Promise<{ id: number; label: string; bounds: { width: number; height: number }; primary: boolean }[]>;
  captureSources?: () => Promise<{ id: string; name: string; thumb: string }[]>;
  watchFolder?: () => Promise<{ name: string; url: string } | null>;
  mediaFile?: () => Promise<{ name: string; url: string; file: string } | null>;
}
const desktop = (window as unknown as { lzsDesktop?: DesktopApi }).lzsDesktop;
/** DaVinci Resolve during playback (#88), see src/resolvePlayback.ts */
const resolvePlayback = attachResolvePlayback({
  captureSources: desktop?.captureSources,
  localBridge: () => isLocalHost(bridgeUrl()),
  changed: () => renderSources(),
});

interface OutputOptions { ndi?:NdiPreset; name: string; view: string; idx: string; src: string; scene: string; bg: string; display: string; fs: boolean; stream: string; target: string; codec?: string; float?: boolean; opacity?: number; hidden?: boolean }
/** Open output windows by name (control API: output.close, scene.select, stream.*). */
const outWins = new Map<string, { win: Window; view: string; scene: string }>();
const liveOutputs = () => { for (const [n, o] of outWins) if (o.win.closed) outWins.delete(n); return outWins; };
const outApi = (w: Window) => { try { return (w as unknown as { lzsOut?: OutputWindowApi }).lzsOut ?? null; } catch { return null; } };
const activeSceneObj = () => state.scenes.find((s) => s.id === state.activeScene) ?? state.scenes[0];

function ndiPreset(slot: NdiSlot): NdiPreset {
  return state.ndi?.[slot] ?? { name:slot === 'clean' ? 'LZ Clean' : 'LZ Scopes',width:1280 };
}
function ndiAction(slot: NdiSlot, start: boolean) {
  const name = 'ndi-'+slot;
  if (!start) { liveOutputs().get(name)?.win.close(); outWins.delete(name); return name; }
  const ndi = ndiPreset(slot);
  if (!/^[\p{L}\p{N} _.-]{1,48}$/u.test(ndi.name.trim()) || ![640,960,1280,1920].includes(ndi.width)) throw Error(t('main.ndiInvalid'));
  const other = slot === 'clean' ? 'scopes' : 'clean';
  if (ndi.name.trim() === ndiPreset(other).name.trim()) throw Error(t('main.ndiInvalid'));
  const src = ndi.source ? sources.find(s => s.name === ndi.source) : sources[0];
  if (slot === 'clean' && !src || slot === 'scopes' && ndi.solo !== undefined && !state.panels[ndi.solo]) throw Error(t('output.noSignal'));
  return openOutputView({ name, ndi, view:slot === 'clean' ? 'clean' : ndi.solo === undefined ? 'grid' : 'panel',
    src:src?.id ?? '',idx:String(ndi.solo ?? 0),scene:'',bg:'black',display:'',fs:false,stream:'',target:'' });
}
function ndiOutputRow(slot:NdiSlot) {
  const o = { ...ndiPreset(slot) };
  const update = (patch: Partial<NdiPreset>) => {
    Object.assign(o,patch);
    (state.ndi ??= {})[slot] = o;
    save();
  };
  const running = liveOutputs().has('ndi-'+slot);
  const act = (start:boolean) => {
    try {
      if (start && slot === 'clean' && !o.source) update({source:sources[0]?.name});
      ndiAction(slot,start); void renderOutputMenu();
    } catch (e) { window.alert(String(e)); }
  };
  return field(slot === 'clean' ? t('main.out.clean') : t('main.out.grid'),
    textInput(o.name, name => update({name}), {live:true}),
    select(String(o.width),[640,960,1280,1920].map(w=>[String(w),w+'×'+(w*9/16)]),v=>update({width:Number(v)})),
    slot === 'clean' ? select(o.source ?? sources[0]?.name ?? '',sources.map(s=>[s.name,s.name]),v=>update({source:v}))
      : select(String(o.solo ?? ''),[['',t('main.out.grid')],...dock.openIdx().map((i):[string,string]=>[String(i),panelTitle(i)])],
        v=>update({solo:v === '' ? undefined : Number(v)})),
    button(running ? t('main.ndiReconnect') : t('main.ndiStart'),()=>act(true),{small:true}),
    running ? iconButton('✕',t('common.close'),()=>act(false),{small:true}) : null);
}

async function renderOutputMenu() {
  const out: OutputOptions = { name: '', view: 'grid', idx: String(dock.openIdx()[0] ?? 0), src: sources[0]?.id ?? '', scene: activeSceneObj()?.id ?? '', bg: 'picture', display: '', fs: true, stream: '', target: '' };
  const screens: [string, string][] = [['', t('main.out.newWindow')]];
  if (desktop) {
    for (const d of await desktop.displays()) screens.push([String(d.id), `${d.label || t('main.out.screen')} ${d.bounds.width}×${d.bounds.height}${d.primary ? t('main.out.main') : ''}`]);
  }
  const txt = (key: 'stream' | 'target' | 'name', ph: string) => textInput('', (v) => (out[key] = v.trim()), { placeholder: ph, live: true });
  const sceneName = textInput('', () => {}, { placeholder: t('main.out.sceneName') });
  const newScene = (copy: boolean) => {
    const base = copy ? state.scenes.find((s) => s.id === out.scene) : null;
    const sc: OverlayScene = base ? { ...structuredClone(base), id: newId(), name: sceneName.value.trim() || t('main.out.copyOf', { name: base.name }) } : defaultScene(sceneName.value.trim() || t('main.out.sceneN', { n: state.scenes.length + 1 }));
    state.scenes.push(sc); state.activeScene = sc.id; save(); renderOutputMenu();
  };
  const delScene = () => {
    if (state.scenes.length < 2) return;
    state.scenes.splice(state.scenes.findIndex((s) => s.id === out.scene), 1);
    if (!state.scenes.some((s) => s.id === state.activeScene)) state.activeScene = state.scenes[0].id;
    save(); renderOutputMenu();
  };
  // which ffmpeg pushes, and for srt:// whether it can (bridge /api/health)
  const pushHint = h('span', { class: 'hint', 'data-ffmpeg-push': '' }, '');
  const targetIn = txt('target', 'optional: rtmp:// srt:// rtsp:// udp://');
  const showPush = () => { pushHint.textContent = pushFfmpegText(out.target, bridgeHealth); pushHint.title = bridgeHealth?.ffmpegSrt?.path ?? bridgeHealth?.ffmpeg?.path ?? ''; };
  targetIn.addEventListener('input', showPush);
  refreshFfmpegInfo().then(showPush);
  const open = [...liveOutputs().entries()];
  const row = field;
  outputDialog.setBody(
    row(t('main.out.content'), select(out.view, [['grid', t('main.out.grid')], ['panel', t('main.out.panel')], ['clean', t('main.out.clean')], ['overlay', t('main.out.overlay')]], (v) => (out.view = v))),
    row(t('main.out.panelRow'), select(out.idx, dock.openIdx().map((i) => [String(i), panelTitle(i)]), (v) => (out.idx = v))),
    row(t('panel.source'), select(out.src, sources.map((s, i) => [s.id, `${i + 1} ${s.name}`]), (v) => (out.src = v))),
    row(t('main.out.scene'), select(out.scene, state.scenes.map((s) => [s.id, `${s.name} (${s.elements.length})`]), (v) => { out.scene = v; state.activeScene = v; save(); }, t('main.out.sceneTitle')),
      iconButton('✕', t('main.out.sceneDel'), delScene, { small: true })),
    row('', sceneName, button(t('main.out.sceneNew'), () => newScene(false), { small: true, title: t('main.out.sceneNewTitle') }), button(t('main.out.sceneCopy'), () => newScene(true), { small: true, title: t('main.out.sceneCopyTitle') })),
    row(t('main.out.bg'), select(out.bg, [['picture', t('main.out.bgPicture')], ['black', t('main.out.bgBlack')]], (v) => (out.bg = v))),
    row(t('main.out.target'), select('', screens, (v) => (out.display = v)), checkbox(true, t('main.full'), (v) => (out.fs = v))),
    ...(desktop ? [row(t('main.out.float'), checkbox(false, t('main.out.floatText'), (v) => (out.float = v), t('main.out.floatTitle')),
      numberInput(85, (v) => (out.opacity = v), { min: 20, max: 100, size: 's' }), '%')] : []),
    row(t('main.out.nameRow'), txt('name', t('main.out.name'))),
    row(t('main.out.streamName'), txt('stream', t('main.out.streamPh'))),
    row(t('main.out.push'), targetIn),
    row('', pushHint),
    row('', button(t('main.out.open'), () => openOutputView(out), { variant: 'primary' })),
    ...(desktop && isLocalHost(bridgeUrl()) ? [kicker('NDI · 25p'),ndiOutputRow('clean'),ndiOutputRow('scopes')] : []),
    ...(open.length ? [kicker(t('main.out.openList')), ...open.map(([n, o]) => row(n,
      h('span', { class: 'hint' }, `${o.view}${o.view === 'overlay' ? ` · ${state.scenes.find((s) => s.id === o.scene)?.name ?? ''}` : ''}${outApi(o.win)?.stream() ? ` · Stream ${outApi(o.win)!.stream()}` : ''}`),
      iconButton('✕', t('common.close'), () => { o.win.close(); outWins.delete(n); renderOutputMenu(); }, { small: true })))] : []),
    hint(`${desktop ? t('main.out.hintDesktop') : t('main.out.hintBrowser')} ${t('main.out.hintOverlay')}`),
  );
}

function openOutputView(o: OutputOptions): string {
  let name = o.name.replace(/[^\w-]/g, '').slice(0, 40);
  if (!name) { let n = 1; while (liveOutputs().has(`out${n}`)) n++; name = `out${n}`; }
  outWins.get(name)?.win.close();
  const q = new URLSearchParams({ view: o.view, name });
  if (o.view === 'panel') q.set('idx', o.idx);
  if (o.view === 'clean' || o.view === 'overlay') q.set('src', o.src);
  if (o.view === 'overlay') { q.set('scene', o.scene); q.set('bg', o.bg); }
  if (o.stream) { q.set('stream', o.stream.replace(/[^\w-]/g, '')); if (o.target) q.set('target', o.target); if (o.codec) q.set('codec', o.codec); }
  if (o.ndi) { q.set('ndi',o.ndi.name); q.set('width',String(o.ndi.width)); }
  if (o.display) q.set('display', o.display);
  if (o.hidden) q.set('hidden', '1');
  if (o.float && desktop) { q.set('float', '1'); q.set('op', String(Math.round(o.opacity ?? 85))); } else if (o.fs) q.set('fs', '1');
  const win = window.open(`${location.pathname}?${q}`, `lzs-out-${name}`, 'popup,width=1280,height=720');
  if (!win) throw new Error(t('main.out.blocked'));
  outWins.set(name, { win, view: o.view, scene: o.view === 'overlay' ? o.scene : '' });
  return name;
}

function snapshot() {
  const g = grid.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  const c = document.createElement('canvas');
  c.width = Math.round(g.width * dpr); c.height = Math.round(g.height * dpr);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0b0c0e'; ctx.fillRect(0, 0, c.width, c.height);
  for (const v of openViews()) {
    const b = v.body.getBoundingClientRect();
    if (b.width < 4) continue;
    ctx.drawImage(v.blit, (b.left - g.left) * dpr, (b.top - g.top) * dpr);
    ctx.drawImage(v.overlay, (b.left - g.left) * dpr, (b.top - g.top) * dpr);
  }
  c.toBlob((b) => { if (b) download(`lz-scopes-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.png`, b); }, 'image/png');
}

// ---------------------------------------------------------------- remote control (Companion, docs/control-api.md)

/** Source by 1-based number, id or name. */
function findSource(ref: unknown): Source | null {
  if (typeof ref === 'number') return sources[ref - 1] ?? null;
  const low = String(ref).toLowerCase();
  return sources.find((s) => s.id === ref) ?? sources.find((s) => s.name.toLowerCase() === low) ?? null;
}
function panelIndex(ref: unknown): number {
  const i = typeof ref === 'number' ? ref - 1 : Number(String(ref).replace(/^p/i, '')) - 1;
  if (!Number.isInteger(i) || i < 0 || i >= state.panels.length) throw new Error(`Panel ${ref} does not exist (1–${state.panels.length})`);
  return i;
}
/** Source shown by the most open panels. */
function activeSource(): Source | null {
  const count = new Map<Source, number>();
  for (const v of openViews()) { const s = panelSource(state.panels[v.idx]); if (s) count.set(s, (count.get(s) ?? 0) + 1); }
  return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? sources[0] ?? null;
}
// The last edited picture drives the scopes for this source. Other pictures retain their own marks.
const probeOwners = new WeakMap<Source, { panel: PanelState; points?: SavedProbe[]; w: number; h: number }>();
function projectProbes(p: PanelState, s: Source) {
  const owner = probeOwners.get(s);
  if (owner?.panel === p && owner.w === s.width && owner.h === s.height && owner.points === p.probes) return;
  const pts = pixelProbes(p.probes, s.width, s.height);
  s.probe = pts[0] ?? null;
  s.extraProbes = pts.slice(1);
  probeOwners.set(s, { panel:p, points:p.probes, w:s.width, h:s.height });
}
function setProbes(p: PanelState, s: Source, points: SavedProbe[]) {
  p.probes = points;
  projectProbes(p,s);
  save();
}
function clearMeasurements(s: Source, panel?: PanelState) {
  for (const p of state.panels) if (panel ? panel === p : panelSource(p) === s) delete p.probes;
  probeOwners.delete(s);
  s.probe = null; s.extraProbes = []; s.roi = null; s.qualifier = undefined;
  setTrackingMode(s, 'off');
}
function syncProbes() {
  for (const s of sources) {
    const owner = probeOwners.get(s)?.panel;
    const p = owner && owner.scope === 'picture' && panelSource(owner) === s && owner.probes?.length
      ? owner : state.panels.find(q => q.scope === 'picture' && q.probes?.length && panelSource(q) === s);
    if (p) projectProbes(p,s);
    else if (owner) { s.probe = null; s.extraProbes = []; probeOwners.delete(s); }
  }
}
const maximizedPanel = () => { const p = dock.api.panels.find((x) => x.api.isMaximized()); return p ? panelIdx(p.id) + 1 : null; };

// Control API (docs/control-api.md): errors are API answers for Companion and scripts, in English.
function execute(c: Command): unknown {
  const need = <T,>(v: T | null | undefined, msg: string): T => { if (v === null || v === undefined) throw new Error(msg); return v; };
  const mode = (cur: boolean) => (c.mode === 'toggle' ? !cur : c.mode === 'on');
  switch (c.cmd) {
    case 'state': return controlState();
    case 'source.select': {
      const s = need(findSource(c.source), `Source ${c.source} not found`);
      if (c.panel !== undefined) { const q = state.panels[panelIndex(c.panel)]; q.sourceId = s.id; delete q.follow; if (inGroup(q)) for (const m of state.panels) if (m.group === q.group) { m.sourceId = s.id; delete m.follow; } }
      else state.panels.forEach((p) => { p.sourceId = s.id; delete p.follow; });
      save(); renderPanels();
      return { source: s.name };
    }
    case 'source.split': {
      const s = need(findSource(c.source), `Source ${c.source} not found`);
      if (isDerived(s) || s.kind === 'audio') throw new Error(`${s.name} is not an input that can be split`);
      if (c.layout === 'none') { const n = tileCameras(s).length; for (const cam of tileCameras(s)) removeSource(cam); return { removed: n }; }
      const layout = need(isLayout(c.layout) ? c.layout : null, `Layout ${c.layout} unknown`);
      const cams = splitInput(s, { layout, inset: typeof c.inset === 'number' ? c.inset : 0.1, tiles: layoutTiles(layout).map((_, k) => ({ name: cameraName(s, k), on: true })) });
      return { cameras: cams.map((x) => ({ index: sources.indexOf(x) + 1, id: x.id, name: x.name, tile: x.tile })) };
    }
    case 'camera.select': {
      // a number counts among the cameras (as the keys 1 … 9), names and ids as usual
      const cams = allCameras();
      const cam = typeof c.camera === 'number' ? cams[c.camera - 1] : cams.find((x) => x.id === c.camera || x.name.toLowerCase() === String(c.camera).toLowerCase());
      const sel = need(cam, `Camera ${c.camera} not found (${cams.length} cameras)`);
      selectCamera(sel, 'api');
      return { camera: cams.indexOf(sel) + 1, name: sel.name };
    }
    case 'camera.next': {
      const sel = need(stepActiveCamera(Number(c.dir) || 1, 'api'), 'No cameras');
      return { camera: allCameras().indexOf(sel) + 1, name: sel.name };
    }
    case 'camera.view': { setCamView(c.view as CamView); return { view: camView() }; }
    case 'camera.follow': { setCamFollow(c.bus as FollowBus); return { follow: camFollow(), problem: camFollow() === 'off' ? '' : followProblem() }; }
    case 'sources.level': { setSourceLevel(c.level as SourceLevel); return { level: state.sourceLevel }; }
    case 'panel.split': {
      const i = panelIndex(c.panel), p = state.panels[i];
      if (p.scope !== 'picture') throw new Error(`Panel ${i + 1} is not a picture panel`);
      const b = c.source !== undefined ? need(findSource(c.source), `Source ${c.source} not found`) : undefined;
      if (typeof c.spread === 'boolean') p.ab = { ...(p.ab ?? { mode: 'off', b: 'stage:cst', pos: 0.5, gain: 4 }), spread: c.spread };
      setSplit(i, mode(splitOn(p)), b);
      return { panel: i + 1, split: splitOn(p), b: p.ab?.b };
    }
    case 'panel.captions': {
      const i = panelIndex(c.panel), p = state.panels[i];
      if (p.scope !== 'picture') throw new Error(`Panel ${i + 1} is not a picture panel`);
      const raw = String(c.captions), v = /^tt:/i.test(raw) ? `tt:${raw.slice(3).toUpperCase()}` : raw.toLowerCase();
      if (!isCaptionPick(v)) throw new Error(`Captions ${c.captions} unknown`);
      p.captions = v; save();
      return { panel: i + 1, captions: v };
    }
    case 'panel.follow': {
      const i = panelIndex(c.panel);
      if (c.follow === 0) { followPanel(state.panels[i], undefined); return { panel: i + 1, follow: null }; }
      const j = panelIndex(c.follow);
      if (state.panels[j].scope !== 'picture') throw new Error(`Panel ${j + 1} is not a picture panel`);
      followPanel(state.panels[i], j);
      return { panel: i + 1, follow: j + 1 };
    }
    case 'panel.group': {
      const i = panelIndex(c.panel);
      setGroup(state.panels[i], c.group === 'none' ? '' : String(c.group));
      return { panel: i + 1, group: state.panels[i].group ?? null };
    }
    case 'layout.preset': {
      const keys = Object.keys(PRESETS), r = c.preset;
      const low = String(r).toLowerCase().replace('x', '×');
      const key = typeof r === 'number' ? keys[r - 1] : keys.find((k) => k === r || PRESETS[k].label.toLowerCase() === low);
      setLayout(need(key, `Layout preset ${r} does not exist (1–${keys.length} or ${keys.map((k) => PRESETS[k].label).join(', ')})`));
      return { preset: state.layout };
    }
    case 'layout.load': {
      const all = loadLayouts(), low = String(c.name).toLowerCase();
      const n = need(Object.keys(all).find((k) => k.toLowerCase() === low), `Layout configuration ${c.name} is not saved`);
      applyLayout(all[n]); state.layoutName = n; save(); renderHeader();
      return { layout: n };
    }
    case 'workspace.link': {
      const name = state.layoutName || t('main.ws.prefix');
      return encodeWorkspace(name, shareConfig(currentLayout())).then((enc) => ({ name, link: `#${SHARE_KEY}=${enc}` }));
    }
    case 'panel.scope': {
      const i = panelIndex(c.panel), p = state.panels[i];
      p.scope = c.scope as ScopeType;
      p.view = undefined;
      if (p.scope === 'vector' || p.scope === 'vector3' || p.scope === 'hls' || p.scope === 'cie') p.colorize = true;
      save(); const v = views.get(i); if (v) fillHead(v); dock.setTitle(i); needClear = true;
      return { panel: i + 1, scope: p.scope };
    }
    case 'panel.maximize': {
      if (c.panel === undefined) { dock.exitMaximized(); return { maximized: null }; }
      const i = panelIndex(c.panel);
      const dp = need(dock.api.getPanel(panelId(i)), `Panel ${i + 1} is not in the layout`);
      if (mode(dp.api.isMaximized()) !== dp.api.isMaximized()) dock.toggleMaximize(i);
      return { maximized: maximizedPanel() };
    }
    case 'freeze':
      if (mode(frozen) !== frozen) toggleFreeze();
      return { frozen };
    case 'qc.clear':
      qcLog.clear();
      return { qc: 0 };
    case 'probe.list': case 'probe.set': case 'probe.delete': {
      const p = state.panels[panelIndex(c.panel)];
      if (p.scope !== 'picture') throw Error('Expected a picture panel');
      const s = need(panelSource(p), 'No picture source');
      const points = [...(p.probes ?? [])];
      const index = Number(c.point) - 1;
      if (c.cmd !== 'probe.list') {
        if (index > points.length || (c.cmd === 'probe.delete' && !points[index])) throw Error('No such point. Add points in order.');
        if (c.cmd === 'probe.delete') points.splice(index,1);
        else points[index] = { x:Number(c.x), y:Number(c.y), name:String(c.name ?? points[index]?.name ?? '') };
        setProbes(p,s,points);
      }
      const pixels = pixelProbes(points,s.width,s.height);
      return points.map((point,i) => {
        const q = pixels[i], rgb = s.ready && q ? s.readPixel(q.x,q.y) : null;
        return { point:i+1, ...point, rgb, alpha:rgb ? s.alphaAt(q.x,q.y) : null,
          yPrime:rgb ? probeYcbcr(...rgb,s.colorspace).y : null };
      });
    }
    case 'light.reference': case 'light.match': case 'light.stop':
      if (gesperrtFunktion('abgleich')) throw new Error(gesperrtText('abgleich'));
      return lampMatch().then((m) => m.lampCommand(lampHost, c.cmd, c.fixtures as string | undefined));
    case 'roi.clear':
      for (const s of c.source !== undefined ? [need(findSource(c.source), `Source ${c.source} not found`)] : sources) clearMeasurements(s);
      save();
      refreshHeads();
      return {};
    case 'pattern.select': case 'pattern.next': case 'pattern.prev': {
      const s = need(c.source !== undefined ? findSource(c.source) : sources.find((x) => x.kind === 'pattern'), 'No test pattern source');
      if (s.kind !== 'pattern') throw new Error(`${s.name} is not a test pattern source`);
      let i = PATTERNS.findIndex((p) => p.id === s.pattern.id);
      if (c.cmd === 'pattern.select') {
        const low = String(c.pattern).toLowerCase();
        i = typeof c.pattern === 'number' ? c.pattern - 1 : PATTERNS.findIndex((p) => p.id === c.pattern || p.name.toLowerCase() === low);
        if (!PATTERNS[i]) throw new Error(`Test pattern ${c.pattern} does not exist`);
      } else i = (i + (c.cmd === 'pattern.next' ? 1 : -1) + PATTERNS.length) % PATTERNS.length;
      // selecting the pattern that is already running changes nothing. Restarting it would
      // redraw the canvas, and the first readback of a new pattern canvas waits for the GPU –
      // under software WebGL for seconds. A client that repeats the command because the window
      // was busy then kept it busy for good.
      if (s.pattern.id !== PATTERNS[i].id || s.status !== 'live') { s.pattern.id = PATTERNS[i].id; save(); s.startPattern(); renderSources(); }
      return { pattern: PATTERNS[i].id, name: PATTERNS[i].name };
    }
    case 'ndi.start': case 'ndi.stop':
      return { output:ndiAction(c.slot as NdiSlot,c.cmd === 'ndi.start') };
    case 'output.open': {
      const src = c.source !== undefined ? need(findSource(c.source), `Source ${c.source} not found`) : activeSource();
      const sc = c.scene !== undefined ? need(findScene(state.scenes, c.scene as string | number), `Scene ${c.scene} does not exist`) : activeSceneObj();
      const name = openOutputView({
        name: String(c.name ?? ''), view: String(c.view), idx: String(c.panel !== undefined ? panelIndex(c.panel) : dock.openIdx()[0] ?? 0),
        // the picture for an iPad goes along when another source is selected here
        src: c.hidden === true && c.source === undefined ? '' : src?.id ?? '', scene: sc?.id ?? '', bg: String(c.bg), display: String(c.display ?? ''), fs: c.fullscreen !== false,
        stream: String(c.stream ?? ''), target: String(c.target ?? ''), codec: String(c.codec ?? ''), hidden: c.hidden === true,
      });
      // a browser cannot open a window out of sight: there it stands on the screen, and may be closed by hand
      return { output: name, hidden: c.hidden === true && !!desktop };
    }
    case 'output.close': {
      const list = [...liveOutputs().entries()].filter(([n]) => c.name === undefined || n === c.name);
      if (c.name !== undefined && !list.length) throw new Error(`Output ${c.name} is not open`);
      for (const [n, o] of list) { o.win.close(); outWins.delete(n); }
      return { closed: list.map(([n]) => n) };
    }
    case 'scene.select': {
      const sc = need(findScene(state.scenes, c.scene as string | number), `Scene ${c.scene} does not exist`);
      if (c.output !== undefined) need(liveOutputs().get(String(c.output)), `Output ${c.output} is not open`).scene = sc.id;
      else {
        state.activeScene = sc.id;
        for (const o of liveOutputs().values()) if (o.view === 'overlay') o.scene = sc.id;
        save();
      }
      return { scene: sc.name };
    }
    case 'stream.start': {
      const outs = liveOutputs();
      let name = c.output !== undefined ? String(c.output) : [...outs.keys()][0];
      if (c.output !== undefined && !outs.has(name)) throw new Error(`Output ${name} is not open`);
      if (!name) {
        // nothing open yet: open the overlay output with the stream running
        name = openOutputView({ name: '', view: 'overlay', idx: '0', src: activeSource()?.id ?? '', scene: activeSceneObj()?.id ?? '', bg: 'picture', display: '', fs: false, stream: String(c.stream), target: String(c.target ?? ''), codec: String(c.codec ?? '') });
        return { output: name, stream: c.stream };
      }
      need(outApi(outs.get(name)!.win), `Output ${name} is still loading`).startStream(String(c.stream), String(c.target ?? ''), String(c.codec ?? ''));
      return { output: name, stream: c.stream };
    }
    case 'stream.stop': {
      const stopped: string[] = [];
      for (const [n, o] of liveOutputs()) {
        const api = outApi(o.win);
        if (!api?.stream() || (c.output !== undefined && n !== c.output) || (c.stream !== undefined && api.stream() !== c.stream)) continue;
        stopped.push(api.stream()); api.stopStream();
      }
      return { stopped };
    }
    case 'transport': {
      // recordings (src/record/playback.ts) when no video file is meant
      if (c.source === undefined && !activeVideo() && playbackTransport(String(c.op))) return { playback: true };
      const s = need(c.source !== undefined ? findSource(c.source) : activeVideo(), 'No video file open');
      need(s.hasTransport ? s : null, `${s.name} is not a video file`);
      const playing = s.playing || !!s.reverseSpeed;
      switch (c.op) {
        case 'play': if (!playing) s.togglePlay(); break;
        case 'pause': case 'stop': s.shuttle(0); if (c.op === 'stop') s.seek(0); break;
        case 'toggle': s.togglePlay(); break;
        case 'next': s.step(1); break;
        case 'prev': s.step(-1); break;
        case 'forward': s.shuttle(1); break;
        case 'rewind': s.shuttle(-1); break;
        case 'start': s.seek(0); break;
        case 'end': s.seek(s.duration); break;
      }
      return { source: s.name };
    }
    case 'av.reset': {
      const list = c.source !== undefined ? [need(findSource(c.source), `Source ${c.source} not found`)] : sources.filter((x) => x.audio);
      const withAudio = list.filter((x) => x.audio);
      if (!withAudio.length) throw new Error(c.source !== undefined ? `${list[0].name} has no audio` : 'No source with audio');
      for (const x of withAudio) { x.audio!.av.reset(); x.audio!.av.history.reset(); }
      return { sources: withAudio.map((x) => ({ name: x.name })) };
    }
    case 'audio.reset': case 'audio.pause': {
      const list = c.source !== undefined ? [need(findSource(c.source), `Source ${c.source} not found`)] : sources.filter((x) => x.audio);
      const withAudio = list.filter((x) => x.audio);
      if (!withAudio.length) throw new Error(c.source !== undefined ? `${list[0].name} has no audio` : 'No source with audio');
      for (const x of withAudio) {
        if (c.cmd === 'audio.reset') x.audio!.reset(); else x.audio!.paused = mode(x.audio!.paused);
      }
      renderSources();
      return { sources: withAudio.map((x) => ({ name: x.name, paused: x.audio!.paused })) };
    }
    case 'record': {
      const list = c.source !== undefined ? [need(findSource(c.source), `Source ${c.source} not found`)] : sources;
      const on = c.mode === 'toggle' ? !list.some(isRecording) : c.mode === 'on';
      if (c.source !== undefined) { if (on) startRecording(list[0]); else stopRecording(list[0]); return recordingState(); }
      recordAll(on);
      return recordingState();
    }
    case 'ring': {
      const list = c.source !== undefined ? [need(findSource(c.source), `Source ${c.source} not found`)] : sources.filter((s) => s.kind === 'stream');
      const on = c.mode === 'toggle' ? !list.some(ringOn) : c.mode === 'on';
      for (const s of list) setRing(s, on);
      return recordingState();
    }
    case 'ring.save': {
      const n = saveRings({ pre: typeof c.pre === 'number' ? c.pre : undefined, post: typeof c.post === 'number' ? c.post : undefined });
      if (!n) throw new Error('No ring buffer running');
      return { saving: n };
    }
    case 'record.mark': {
      const list = c.source !== undefined ? [need(findSource(c.source), `Source ${c.source} not found`)] : undefined;
      return { marked: markAll(typeof c.label === 'string' ? c.label : '', list) };
    }
    case 'record.event': {
      const list = c.source !== undefined ? [need(findSource(c.source), `Source ${c.source} not found`)] : undefined;
      return { recorded: eventAll(String(c.kind), c.data, list) };
    }
    case 'setting': {
      const s = need(REMOTE_SETTINGS.find((x) => x.key === c.key), `Setting ${c.key} does not exist`);
      applySetting(s, c.value);
      refreshSettings(); refreshHeads(); needClear = true;
      return { key: s.key, value: s.get() };
    }
    case 'generator': {
      const patch: Partial<GenConfig> = {};
      if (c.signal !== undefined) patch.signal = c.signal as GenConfig['signal'];
      if (c.freq !== undefined) patch.freq = Number(c.freq);
      if (c.level !== undefined) patch.level = Number(c.level);
      patch.running = mode(generator.cfg.running);
      generator.update(patch).catch(() => {});
      state.gen = { ...generator.cfg, running: false }; save();
      return { running: patch.running, signal: generator.cfg.signal, level: generator.cfg.level, freq: generator.cfg.freq };
    }
  }
  throw new Error(`Command ${c.cmd} is not implemented`);
}

/** Loudness of the active source with sound (else the first one); values rounded to 0.1, null = unknown. */
function audioState() {
  const act = activeSource();
  const s = act?.audio ? act : sources.find((x) => x.audio);
  const a = s?.audio;
  if (!s || !a) return null;
  const r1 = (v: number | null) => (v === null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);
  const tp = 20 * Math.log10(Math.max(...a.level.maxTP));
  const av = a.av.result();
  const id = a.identReport();
  return {
    source: s.name, momentary: r1(a.loud.momentary), shortTerm: r1(a.loud.shortTerm), integrated: r1(a.loud.integrated),
    lra: r1(a.loud.lra), maxTP: r1(tp), paused: a.paused, seconds: Math.round(a.loud.measuredSeconds),
    avOffsetMs: r1(av.medianMs), ident: id.kind && id.kind !== 'tone' ? id.label : '',
    /** long-run A/V history (#236): mean, drift ms/h, pairs beyond the BT.1359 limits */
    ...(() => {
      const h = a.av.history.stats();
      return { avMeanMs: r1(h.meanMs), avMinMs: r1(h.minMs), avMaxMs: r1(h.maxMs), avDriftMsPerHour: r1(h.driftMsPerHour), avPairs: h.pairs, avBeyondDetect: h.beyondDetect, avBeyondAccept: h.beyondAccept, avSince: h.from };
    })(),
    /** ST 337 data in channel pairs (#234): pair 1 = channels 1/2 */
    nonPcm: a.s337.result(a.fs).map((b) => ({
      pair: b.pair + 1, type: b.name, dataType: b.dataType, bits: b.bits, stream: b.stream, codec: b.bsi ? burstName(b) : null, mode: b.bsi?.mode ?? null, dialnorm: b.bsi?.dialnorm ?? null,
      // E-AC-3 + JOC (Dolby Atmos): object count; Dolby E: program configuration (#234)
      objects: b.bsi?.objects ?? null,
      dolbyE: b.dolbyE ? { programs: b.dolbyE.programs, config: b.dolbyE.config, channels: b.dolbyE.channels, fps: b.dolbyE.fps, dialnorm: b.dolbyE.dialnorm } : null,
      sadm: b.sadm ?? null,
    })),
    /** S-ADM from 2110-41 of the same service (#234) */
    sadm: a.sadm,
    identProblems: id.findings.filter((f) => f.level === 'bad').map((f) => f.text),
  };
}

/** State for the control API: Companion feedbacks and variables. Percent values rounded to 0.1. */
function controlState() {
  const act = activeSource(), st = act?.stats ?? null;
  const pct = (v: number) => Math.round(v * 1000) / 10;
  const vid = activeVideo();
  const pat = sources.find((s) => s.kind === 'pattern');
  const sc = activeSceneObj();
  return {
    source: act ? { index: sources.indexOf(act) + 1, id: act.id, name: act.name, status: act.status } : null,
    sources: sources.map((s, i) => ({ index: i + 1, id: s.id, name: s.name, kind: s.kind, status: s.status })),
    /** cameras (#217): active one, view, following the switcher; per camera its tile picture */
    cameras: {
      active: activeCamera()?.id ?? null, view: camView(), follow: camFollow(), level: state.sourceLevel ?? 'all',
      list: allCameras().map((c, i) => ({ index: i + 1, id: c.id, name: c.name, input: c.parent.name, tile: c.tile, mixer: c.mixer || i + 1,
        width: c.width, height: c.height, bridge: c.viaBridge, light: strip?.lights.get(c.id) ?? null })),
    },
    frozen,
    clip: st ? pct(Math.max(...st.clipHigh, ...st.clipLow)) : null,
    clipHigh: st ? pct(Math.max(...st.clipHigh)) : null,
    clipLow: st ? pct(Math.max(...st.clipLow)) : null,
    yMin: st ? pct(st.yMin) : null,
    yMax: st ? pct(st.yMax) : null,
    // share of the active source outside the target gamut of an open CIE panel (#181)
    outside: (() => {
      const cie = state.panels.find((p) => p.scope === 'cie' && p.gamutShare !== false);
      // only what the CIE panel has already counted: the state is built four times a second and
      // after every command, and computing it here meant a pixel readback in the command path
      const g = act && cie ? act.gamutOutsideCached(cie.gamutTarget ?? '709') : null;
      return g ? { gamut: cie!.gamutTarget ?? '709', share: pct(g.share), far: pct(g.far) } : null;
    })(),
    layoutName: state.layoutName || PRESETS[state.layout]?.label || '',
    preset: state.layout,
    layouts: Object.keys(loadLayouts()).sort((a, b) => a.localeCompare(b)),
    presets: Object.entries(PRESETS).map(([key, l], i) => ({ index: i + 1, key, label: l.label })),
    panels: dock.openIdx().map((i) => ({ panel: i + 1, scope: state.panels[i].scope, source: panelSource(state.panels[i])?.name ?? '', ...(inGroup(state.panels[i]) ? { group: state.panels[i].group } : {}) })),
    maximized: maximizedPanel(),
    scene: sc ? { id: sc.id, name: sc.name } : null,
    scenes: state.scenes.map((s) => ({ id: s.id, name: s.name, elements: s.elements.length })),
    outputs: [...liveOutputs().entries()].map(([name, o]) => ({ name, view: o.view, scene: state.scenes.find((s) => s.id === o.scene)?.name ?? '', stream: outApi(o.win)?.stream() ?? '' })),
    pattern: pat ? { id: pat.pattern.id, name: patternById(pat.pattern.id).name } : null,
    patterns: PATTERNS.map((p) => ({ id: p.id, name: p.name })),
    playing: vid?.video ? !vid.video.paused || !!vid.reverseSpeed : null,
    // QC log (qclog.ts): active events, total, latest event text
    qc: (() => {
      const ev = qcLog.events, last = ev[ev.length - 1];
      return { active: ev.filter((e) => e.end === null).length, total: ev.length, last: last ? `${last.source}: ${QC_LABELS[last.type]}` : '' };
    })(),
    /** latency of stamped test pictures (scripts/latency-source.mjs), ms, last 2 s; null = no stamps */
    latency: act?.latency.summary() ?? null,
    /** how the bridge receives the stream (own RTP reception or ffmpeg, low-latency mode) */
    rtp: act?.rtpInfo ?? null, rtpStats: act?.rtpStats ?? null, ristStats:act?.ristStats ?? null,
    /** ST 2110 flows of the active source (counters, ST 2022-7, capture), null for other sources */
    st2110: act?.st2110 ?? null,
    /** where the statistics come from and their main-thread cost in ms */
    statsPerf: act ? { ...act.statsPerf } : null,
    audio: audioState(),
    generator: { running: generator.running, signal: generator.cfg.signal, level: generator.cfg.level, freq: generator.cfg.freq, channels: generator.cfg.channels ?? 2 },
    /** local recordings (src/record/record.ts) */
    recording: recordingState(),
    /** light measurement (#184, src/opple/target.ts): target, latest reading, distance to the target */
    light: lightControlState(lightStore()),
    /** lamp colour match (src/lightmatch), null until it was used */
    lampMatch: lampState?.() ?? null,
    /** global settings (command "setting"): key, kind, value, choices or range */
    settings: describeSettings(REMOTE_SETTINGS),
  };
}

// ---------------------------------------------------------------- keys & boot

document.addEventListener('keydown', (e) => {
  // an open dialog has the keys to itself, also while nothing in it has the focus (src/ui/modal.ts)
  if ((e.target as HTMLElement).closest('input, select, textarea') || document.querySelector('dialog.modal:modal')) return;
  const keys = Object.keys(PRESETS);
  // ⌥1 … ⌥9: all unpinned panels to source 1 … 9 (#256); e.code, because ⌥ changes e.key on a Mac
  const digit = /^Digit([1-9])$/.exec(e.code);
  if (e.altKey && !e.ctrlKey && !e.metaKey && digit) {
    const s = sources[Number(digit[1]) - 1];
    if (s) { e.preventDefault(); switchAll(s.id); alertHud(t('panel.allPanelsTo', { n: Number(digit[1]), name: s.name })); }
    return;
  }
  // camera strip (#217): 1 … 9 choose the camera, ⇧1 … ⇧6 the layout; without cameras 1 … 6 the layout
  const cams = strip?.shown ? allCameras() : [];
  if (cams.length && digit && !e.altKey && !e.ctrlKey && !e.metaKey) {
    if (e.shiftKey) { const k = keys[Number(digit[1]) - 1]; if (k) { e.preventDefault(); setLayout(k); } return; }
    const c = cams[Number(digit[1]) - 1];
    if (c) { e.preventDefault(); selectCamera(c, 'key'); }
    return;
  }
  if (/^[1-6]$/.test(e.key)) setLayout(keys[Number(e.key) - 1]);
  else if (e.key === ' ') { e.preventDefault(); const v = activeVideo(); if (v) v.togglePlay(); else if (!playbackTransport('toggle')) toggleFreeze(); }
  else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    const d = e.key === 'ArrowRight' ? 1 : -1;
    const v = activeVideo();
    if (!v) {
      if (playbackTransport(d > 0 ? (e.shiftKey ? 'forward' : 'next') : (e.shiftKey ? 'rewind' : 'prev'))) e.preventDefault();
      // no clip to step: ←/→ go through the cameras (#217)
      else if (cams.length && !e.shiftKey) { e.preventDefault(); stepActiveCamera(d, 'key'); }
      return;
    }
    e.preventDefault();
    if (e.shiftKey) v.seek((v.video?.currentTime ?? 0) + d); else v.step(d);
  }
  else if (e.key === 'j' || e.key === 'J') activeVideo()?.shuttle(-1);
  else if (e.key === 'k' || e.key === 'K') activeVideo()?.shuttle(0);
  else if (e.key === 'l' || e.key === 'L') activeVideo()?.shuttle(1);
  else if (e.key === 'Home') activeVideo()?.seek(0);
  else if (e.key === 'End') { const v = activeVideo(); v?.seek(v.duration); }
  else if (e.key === 'f' || e.key === 'F') toggleFullscreen();
  else if (e.key === 's' || e.key === 'S') snapshot();
  else if (e.key === 'b' || e.key === 'B') toggleSidebar();
  else if (e.key === 'r' || e.key === 'R') recordAll();
  else if (e.key === 'm' || e.key === 'M') markAll();
  else if (e.key === 'p' || e.key === 'P') saveRings();
  else if (e.key === 'c' || e.key === 'C') setStage(STAGES[(STAGES.indexOf(state.stage ?? 'signal') + 1) % STAGES.length]);
  else if (e.key === 'Escape') { if (narrowQuery.matches && drawerOpen) { toggleSidebar(false); $('#toggle-side').focus(); } else if (dock.api.hasMaximizedGroup()) dock.exitMaximized(); else { sources.forEach(s => clearMeasurements(s)); save(); refreshHeads(); } }
});

// LUTs referenced by saved chains come back from the browser's LUT store
lutListeners.add(() => { renderSources(); refreshHeads(); needClear = true; });
refreshRecent().then(() => renderSources());
// restored[k] = the source of saved entry k (cameras name their input by that index, #217)
// Free/Pro (src/lizenz.ts): the preview switch acts at once, before saved sources start; the
// page's and the bridge's licence follow. A change redraws marks, cards and panels.
void initLizenz(() => bridgeUrl().replace(/^ws/, 'http'), undefined, { web: !(window as unknown as { lzsDesktop?: unknown }).lzsDesktop });
beobachte(() => { renderAddMenu(); renderSources(); renderPanels(); panelSigs.clear(); refreshMenu(); });
const restored: (Source | null)[] = [];
const laterCameras: { cam: SavedCamera; name: string }[] = [];
for (const saved of state.sources) {
  if (saved.kind === 'camera') {
    const cam = sanitizeCamera(saved.camera), parent = cam ? restored[cam.parent] : null;
    if (cam && parent && !isDerived(parent)) restored.push(addCamera(parent, cam.crop, cam.inset, saved.name, cam.tile ?? '', cam));
    else { restored.push(null); if (cam) laterCameras.push({ cam, name: saved.name }); }
    continue;
  }
  [saved.settings.chain?.lut1, saved.settings.chain?.lut2].forEach((n) => { if (n) ensureLut(n); });
  const s = addSource(saved.kind, saved.name, saved.url, saved.settings);
  srcOpen.delete(s.id); // restored cards start folded: one row each
  restored.push(s);
  if (saved.pattern) Object.assign(s.pattern, saved.pattern);
  if (saved.audioIn) Object.assign(s.audioIn, saved.audioIn);
  // own images (img:…) and logo patterns come from IndexedDB: started once that is read
  if (s.kind === 'pattern' && !/^(img:|logo$|testcard-logo$)/.test(s.pattern.id)) s.startPattern();
  if (s.kind === 'audio' && s.audioIn.mode === 'generator') s.startAudio();
  if (s.kind === 'audio' && s.audioIn.mode === 'bridge' && s.audioIn.bridgeUrl) s.startAudio(undefined, bridgeUrl());
}
// a camera re-hung to an input further down the list
for (const { cam, name } of laterCameras) { const parent = restored[cam.parent]; if (parent && !isDerived(parent)) addCamera(parent, cam.crop, cam.inset, name, cam.tile ?? '', cam); }
if (laterCameras.length || restored.some((x) => x instanceof CameraSource)) { renderSources(); renderPanels(); save(); camerasChanged(); }
// own images and logo from IndexedDB (#52); the change listener starts their pattern sources
loadUserPatterns();
mountOpple($('#opple'), {
  bridgeWs: () => bridgeUrl(),
  /** light scopes as their own layout (top: diagram, vectorscope, channels; bottom: time course, grid) */
  openScopes: () => {
    const idxs = LIGHT_SCOPES.map((scope) => {
      const i = state.panels.findIndex((p) => p.scope === scope);
      if (i >= 0) return i;
      state.panels.push(panel(scope));
      return state.panels.length - 1;
    });
    state.layoutName = ''; save(); renderHeader();
    dock.showGrid(idxs, 3);
  },
});
mountGenerator($('#gen'), state.gen, state.genSink ?? '', (cfg, sink) => { state.gen = cfg; state.genSink = sink; save(); }, () => addAudioSource('generator'), () => {
  // A/V offset measured at a bridge source (median), for the calibration of the outputs
  for (const s of sources) {
    const r = s.audio?.av.result();
    if (r && r.medianMs !== null && r.pairs.length >= 3) return { ms: r.medianMs, source: s.name };
  }
  return null;
});
applySidebar();
renderHeader();
// Touch Shading (#54): gestures on the scopes → lz-camera-bridge or the simulator
const shading = new ShadingControl({
  sources: () => sources,
  scopesHttp: () => bridgeUrl().replace(/^ws/, 'http'),
  simSource: () => {
    let s = sources.find((x) => x.url === SIM_URL);
    if (!s) { s = addSource('file', SHADING_T.simName, SIM_URL, { colorspace: '709' }); if (state.panels[0]) switchSource(state.panels[0], s.id); }
    return s;
  },
  panelSource,
  hud: alertHud,
  redraw: () => panelSigs.clear(),
  // closed loop: reference camera against the target (simulator, else the most shown source that is not the reference)
  loopPair: () => {
    const ref = state.ref?.sourceId ? sources.find((x) => x.id === state.ref!.sourceId) : undefined;
    if (!ref) return null;
    let cam = shading.target === 'sim' ? sources.find((x) => x.url === SIM_URL) : undefined;
    if (!cam) {
      const count = new Map<Source, number>();
      for (const v of openViews()) { const s = panelSource(state.panels[v.idx]); if (s && s !== ref) count.set(s, (count.get(s) ?? 0) + 1); }
      cam = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    }
    return cam && cam !== ref ? { cam, ref } : null;
  },
  recordEvent: (kind, data) => { eventAll(kind, data); },
}, app);
registerMenuCommand('scopes', { id: 'shading', label: SHADING_T.menu, title: SHADING_T.buttonTitle }, () => shading.toggleBar());
strip = new CameraStrip({
  cameras: allCameras,
  active: activeCamera,
  select: (c, why) => selectCamera(c, why),
  step: (d, why) => { stepActiveCamera(d, why); },
  reference: () => sources.find((x) => x.id === refState().sourceId) ?? null,
  view: camView,
  setView: (v) => setCamView(v),
  follow: camFollow,
  setFollow: (b) => setCamFollow(b),
  tally: (c) => shading.link.data.get(c.mixer || allCameras().indexOf(c) + 1)?.tally,
  followProblem,
}, $('#cam-strip'), $('#cam-overview'));
setInterval(followTick, 250);
// tile pictures follow what is shown; the tile crops need the input's size, known after it connects
setInterval(syncTiles, 1000);
if (camFollow() !== 'off') ensureFollowLink();
registerMenuCommand('output', { id: 'tonegen', label: `${t('main.toneGen')} …` }, () => genDialog.open());
// lamp colour match (src/lightmatch): Output → Match lamps …, and the control commands light.*
const lampHost = { sources: () => sources, active: () => activeSource() ?? undefined, bridgeHttp: () => bridgeUrl().replace(/^ws/, 'http') };
let lampState: (() => LampMatchState) | null = null, lampSource: (() => string | null) | null = null;
const lampMatch = () => import('./lightmatch/ui').then((m) => { lampState = m.lampMatchState; lampSource = m.lampMatchSource; return m; });
registerMenuCommand('output', { id: 'lampmatch', label: t('lm.menu') }, () => {
  if (gesperrtFunktion('abgleich')) return alertHud(gesperrtText('abgleich'));
  void lampMatch().then((m) => m.openLampMatch(lampHost));
});
registerMenuCommand('scopes', { id: 'lightmeter', label: `${t('main.lightMeter')} …` }, () => oppleDialog.open());
registerMenuCommand('scopes', { id: 'avclip', label: t('avclip.menu'), title: t('avclip.menuTitle') }, openAvClip);
registerMenuCommand('scopes', { id: 'cameras', label: SHADING_T.camMenu, title: SHADING_T.camMenuTitle }, () => { void shading.openCameras(); });
// share with an iPad over Wi-Fi (#355, src/tablet.ts): second screen, picture mirror or remote control
setupTabletShare(() => bridgeUrl().replace(/^ws/, 'http'), (run) => registerMenuCommand('output', { id: 'tablet', label: t('tablet.menu') }, run));
// event log of the bridge and explanation cards per measured value (#239, src/opsUi.ts)
registerMenuCommand('sources', { id: 'eventlog', label: t('ops.ev.menu') }, () => openEventLog(() => bridgeUrl().replace(/^ws/, 'http')));
if (desktop?.checkUpdates) registerMenuCommand('help', { id: 'updates', label: t('main.updates') }, () => { void desktop.checkUpdates?.(); });
registerMenuCommand('help', { id: 'lizenz', label: t('lizenz.menu') }, () => openLizenzDialog(() => bridgeUrl().replace(/^ws/, 'http')));
registerMenuCommand('help', { id: 'valuecards', label: t('ops.vc.menu') }, () => openValueCards(() => {
  const s = activeSource();
  if (!s) return null;
  const { kr, kb } = LUMA[s.colorspace];
  const a = s.audio && !s.audio.stale ? s.audio : null;
  const sig = s.signal && performance.now() - s.signal.at < 2000 ? s.signal : null;
  const values: ValueInput = {
    stats: s.stats, kr, kb, matrix: s.colorspace,
    r103: s.yuv ? s.r103Stats() : null,
    light: s.transfer === 'pq' ? s.lightLevel : null,
    loud: a ? { integrated: a.loud.integrated, lra: a.loud.lra, maxTpDb: 20 * Math.log10(Math.max(...a.level.maxTP)), seconds: a.loud.measuredSeconds } : null,
    signal: sig,
  };
  return { name: s.name, values };
}));
const dock = createDock($('#dock'), {
  element: panelElement,
  head: (idx) => { panelElement(idx); return views.get(idx)!.head; },
  title: panelTitle,
  tabTitle: t('panel.tabDrag'),
  onLayout: () => {
    needClear = true;
    clearTimeout(layoutSave);
    layoutSave = window.setTimeout(() => {
      state.dock = dock.layoutJSON();
      // changed by hand: the header stops claiming the preset – and claims it again when it is put back
      const was = layoutDirty;
      checkArrangement();
      save();
      if (was !== layoutDirty) renderHeader();
    }, 300);
  },
});
let layoutSave = 0;
if (!(state.dock && dock.restore(state.dock))) applyPreset();
else { checkArrangement(); if (layoutDirty) renderHeader(); }
// a shared workspace link (#238): #ws=… opens that workspace as a tab
if (shareFromHash(location.hash)) void openSharedWorkspace(); else void takeOverWorkspace();
addEventListener('hashchange', () => { void openSharedWorkspace(); });
// narrow windows and phones: the panels as tabs of one group (dragging stays on wide screens)
const compactQuery = matchMedia('(max-width: 640px), (max-width: 900px) and (max-height: 500px)');
const applyCompact = () => { dock.setCompact(compactQuery.matches); needClear = true; };
compactQuery.addEventListener('change', applyCompact);
applyCompact();
if (!state.scenes.some((sc) => sc.id === state.activeScene)) state.activeScene = state.scenes[0].id;
// application menu (#53): native in the desktop app, menu bar in the header in the browser
const menuState = (): MenuState => ({
  simulatorLaptop,
  sidebar: state.sidebar, frozen, layout: state.layoutName || layoutDirty ? '' : state.layout,
  layouts: Object.entries(PRESETS).map(([k, l]) => [k, l.label]),
  stage: state.stage ?? 'signal', stages: STAGES.map((st) => [st, STAGE_LABELS[st]]),
  scopes: (Object.entries(SCOPE_LABELS) as [string, string][]),
  hasPattern: sources.some((x) => x.kind === 'pattern'),
  help: helpOn(),
});
const menuActions: MenuActions = {
  manual: (lang) => openManual(lang),
  settings: (page) => openSettings(page),
  layouts: () => openToolDialog('laymenu'),
  layoutsExport: () => downloadJson(loadLayouts(), 'lz-scopes-layouts.json'),
  layoutsImport: () => importLayouts(() => { if ($<HTMLDialogElement>('#laymenu').open) renderLayoutMenu(); }),
  snapshot: () => snapshot(),
  sidebar: () => toggleSidebar(),
  layout: (k) => { if (k in PRESETS) setLayout(k); },
  addPanel: (scope) => addScopePanel(scope && scope in SCOPE_LABELS ? scope as ScopeType : undefined),
  exitSolo: () => { if (dock.api.hasMaximizedGroup()) dock.exitMaximized(); },
  freeze: () => toggleFreeze(),
  stageNext: () => setStage(STAGES[(STAGES.indexOf(state.stage ?? 'signal') + 1) % STAGES.length]),
  stage: (id) => { if ((STAGES as string[]).includes(id)) setStage(id as Stage); },
  fullscreen: () => toggleFullscreen(),
  addSource: (kind) => { if (SOURCE_ITEMS.some(([k]) => k === kind)) addSourceOfKind(kind); },
  output: () => openToolDialog('outmenu'),
  outputPattern: () => { const p = sources.find((x) => x.kind === 'pattern'); if (p) openOutput(p.pattern); },
  led: () => openLed(),
  calibration: () => openCalibrationDialog(),
  colorMatch: () => { if (gesperrtFunktion('abgleich')) return alertHud(gesperrtText('abgleich')); void import('./colormatch/ui').then((m) => m.openColorMatch({ sources: () => sources, link: shading.link })); },
  help: () => { setHelpOn(!helpOn()); for (const v of views.values()) fillHead(v); refreshMenu(); },
  perfTest: () => openPerfTest({
    version: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '',
    panels: () => dock.openIdx().map((i) => state.panels[i].scope),
    // names are the user's own labels; the report is only shown and copied, not sent by itself
    sources: () => sources.map((s, i) => ({ name: `${i + 1} ${s.kind}`, fps: s.fps, dropped: s.dropped, width: s.width, height: s.height,
      latency: s.settings.latency === 'fixed' ? `fixed ${s.settings.latencyMs ?? 200} ms` : 'fastest' })),
    bridgeHttp: () => bridgeUrl().replace(/^ws/, 'http'),
  }),
  feedback: () => openFeedback({
    version: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '',
    displayFps: () => displayFps,
    panels: () => dock.openIdx().map((i) => state.panels[i].scope),
    // no names or URLs: they can hold addresses and credentials; the codec text of NDI/DeckLink carries the device name
    sources: () => sources.map((s) => ({
      kind: s.kind, status: s.status, width: s.width, height: s.height, depth: s.depth, fps: s.fps, dropped: s.dropped, gateStalls: s.gateStalls,
      codec: s.info?.codec?.split(' · ')[0], pixFmt: s.info?.pixFmt,
      sourceSize: s.info?.sourceWidth ? `${s.info.sourceWidth}×${s.info.sourceHeight}` : undefined,
      stats: s.ready ? `${s.statsPerf.path} ${s.statsPerf.ms.toFixed(2)} ms` : undefined,
      message: s.status === 'error' ? s.message : undefined,
    })),
    bridge: async () => { await refreshFfmpegInfo(); return bridgeHealth ? (bridgeHealth.ffmpeg ? `${bridgeHealth.ffmpeg.version ?? '?'} · ${bridgeHealth.ffmpeg.origin}` : '') : false; },
  }),
};
mountMenu($('#menubar'), menuState, menuActions);
renderAddMenu();
watchDevices(() => bridgeUrl().replace(/^ws/, 'http'), () => sources.map((x) => x.url), renderFound);
requestAnimationFrame(frame);
// Control API: the bridge forwards Companion/HTTP commands to this window.
// On the laptop of the shading simulator the game takes that place (src/simFeed.ts).
if (simulatorLaptop) attachSimulator({ state, contentRect, visiblePanels: () => dock.openIdx(), measureControls: $('#sim-measure'), addSource, setLayout, execute, refresh: () => { renderSources(); renderPanels(); refreshHeads(); needClear = true; } });
else connectRemote(bridgeUrl, execute, controlState);
// Auto-connect saved network sources (bridge must be running).
sources.forEach((s) => { if (s.kind === 'stream' && s.url) s.connectStream(s.url, bridgeUrl()); });

// Resolve playback (#88): live window capture while the timeline plays
Source.onResolve = (s, msg) => resolvePlayback.onResolve(s, msg);
Source.onStop = (s) => { resolvePlayback.onStop(s); sourceStopped(s); sourceGone(s); };
Source.onRecord = (s, msg) => (msg.type === 'playback' ? onPlaybackMessage(s, msg) : onBridgeRecord(s, msg));
initPlayback({ sources: () => sources, bridgeUrl, changed: () => renderSources(), hud: alertHud, addStream: (url, name) => { const s = addSource('stream', name, url); s.connectStream(url, bridgeUrl()); return s; } });
initRecording({ sources: () => sources, bridgeUrl, changed: () => renderSources(), hud: alertHud, latencyOf: (s) => s.latency.summary()?.total.mean ?? null, save });

// running DaVinci Resolve on the bridge machine: one click to connect
mountResolveLive($('#resolve-live'), {
  http: () => bridgeUrl().replace(/^ws/, 'http'),
  connect: () => { if (!sources.some((x) => x.url === 'resolve:' && x.status !== 'idle')) addResolve(); },
  connected: () => sources.some((x) => x.url === 'resolve:' && (x.status === 'live' || x.status === 'connecting')),
});

