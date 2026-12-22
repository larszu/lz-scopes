// Connection to lz-camera-bridge (larszu/lz-camera-bridge, packages/bridge/src/BridgeServer.ts):
// the WebSocket the web RCP and Companion use. LZ Scopes sends the bridge's own commands and
// reads its camera list and state – it does not talk to any camera itself.

import { capsKey, type Paint, type PaintField } from './model';
import { T } from './text';
import { cameraDataOf, tallyOf, type CameraData } from './guide';
import { gesperrtFunktion, gesperrtText } from '../lizenz';

export interface BridgeCamera {
  cameraNumber: number;
  label: string;
  /** bridge mode, with the firmware family where the capabilities depend on it (model.ts capsKey) */
  mode: string;
  connected: boolean;
}

export interface BridgeInfo { version: string; nmosPort: number | null }

export interface CameraPaintState {
  paint: Paint;
  /** per field: 'confirmed' (read from the camera) or 'commanded' (echo of a command) */
  origins: Partial<Record<PaintField, string>>;
}

const FIELDS_OF_STATE: PaintField[] = ['blackR', 'blackG', 'blackB', 'masterBlack', 'masterGamma', 'whiteR', 'whiteG', 'whiteB', 'saturation'];

export class CameraBridgeLink {
  cameras: BridgeCamera[] = [];
  /** full camera configs as the bridge holds them (camera dialog, src/shading/cameras.ts) */
  configs = new Map<number, Record<string, unknown>>();
  /** last error the bridge reported for a camera (connect failed …) */
  cameraErrors = new Map<number, string>();
  private listeners = new Set<() => void>();
  states = new Map<number, CameraPaintState>();
  /** iris, gain, ND, shutter, colour temperature and tally per camera (shading assistant, #151) */
  data = new Map<number, CameraData>();
  status: 'off' | 'connecting' | 'open' | 'closed' = 'off';
  lastError = '';
  /** what the bridge says about itself on connect (version, NMOS port) – lz-camera-bridge #291 */
  info: BridgeInfo | null = null;
  private ws: WebSocket | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private wanted = false;
  private delay = 2000;

  constructor(private url: () => string, private changed: () => void) {}

  private onChange() { this.changed(); for (const f of this.listeners) f(); }
  /** extra listener (the camera dialog); returns the unsubscribe */
  subscribe(f: () => void) { this.listeners.add(f); return () => { this.listeners.delete(f); }; }

  /** Any bridge command (camera setup); false while not connected. */
  request(msg: Record<string, unknown>): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  connect() {
    // Free/Pro: the LZ Camera Bridge functions are Pro; locked, the link stays off and says why
    if (gesperrtFunktion('camera-bridge')) { this.lastError = gesperrtText('camera-bridge'); this.status = 'closed'; this.onChange(); return; }
    this.wanted = true;
    if (this.ws) return;
    this.status = 'connecting';
    let ws: WebSocket;
    try { ws = new WebSocket(this.url()); } catch (e) { this.lastError = (e as Error).message; this.status = 'closed'; this.later(); return; }
    this.ws = ws;
    ws.onopen = () => { this.delay = 2000; this.status = 'open'; this.lastError = ''; ws.send(JSON.stringify({ type: 'listCameras' })); this.onChange(); };
    ws.onclose = () => { if (this.ws !== ws) return; this.ws = null; this.states.clear(); this.data.clear(); this.status = 'closed'; this.onChange(); this.later(); };
    ws.onerror = () => { this.lastError = T.unreachable; };
    ws.onmessage = (e) => {
      let m: Record<string, unknown>;
      try { m = JSON.parse(String(e.data)); } catch { return; }
      this.receive(m);
    };
    this.onChange();
  }

  disconnect() {
    this.wanted = false;
    this.states.clear(); this.data.clear();
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    this.ws?.close();
    this.ws = null;
    this.status = 'off';
  }

  private later() {
    if (!this.wanted || this.retry) return;
    this.retry = setTimeout(() => { this.retry = null; if (this.wanted) this.connect(); }, this.delay);
    this.delay = Math.min(30000, this.delay * 2);
  }

  /** Message from the bridge (exported for tests through `receive`). */
  receive(m: Record<string, unknown>) {
    if (m.type === 'cameras' && Array.isArray(m.cameras)) {
      this.configs.clear();
      this.cameras = (m.cameras as Record<string, unknown>[]).map((c) => {
        const cfg = (c.config ?? {}) as Record<string, unknown>;
        const n = Number(c.cameraNumber);
        this.configs.set(n, cfg);
        if (c.connected) this.cameraErrors.delete(n);
        else { this.states.delete(n); this.data.delete(n); }
        // the label only, never host or credentials
        return { cameraNumber: n, label: String(cfg.label ?? cfg.name ?? T.camN(n)), mode: capsKey(String(cfg.connectionMode ?? ''), cfg.cgiFamily ? String(cfg.cgiFamily) : undefined), connected: !!c.connected };
      });
    } else if (m.type === 'state') {
      const n = Number(m.cameraNumber), st = (m.state ?? {}) as Record<string, unknown>;
      const prev = this.states.get(n) ?? { paint: {}, origins: {} };
      const paint: Paint = { ...prev.paint };
      for (const f of FIELDS_OF_STATE) if (typeof st[f] === 'number') paint[f] = st[f] as number;
      this.states.set(n, { paint, origins: { ...prev.origins, ...((m.origins ?? {}) as CameraPaintState['origins']) } });
      this.data.set(n, { ...this.data.get(n), ...cameraDataOf(st) });
    } else if (m.type === 'cameraTally' && m.tally && typeof m.tally === 'object') {
      for (const [k, v] of Object.entries(m.tally as Record<string, unknown>)) {
        const n = Number(k), t = tallyOf(v);
        if (Number.isFinite(n) && t) this.data.set(n, { ...this.data.get(n), tally: t });
      }
    } else if (m.type === 'bridgeInfo') {
      const nmos = m.nmos as { port?: unknown } | null | undefined;
      this.info = { version: String(m.version ?? ''), nmosPort: typeof nmos?.port === 'number' ? nmos.port : null };
    } else if (m.type === 'error') {
      this.lastError = String(m.message ?? T.error);
      if (typeof m.cameraNumber === 'number') this.cameraErrors.set(m.cameraNumber, this.lastError);
    } else return;
    this.onChange();
  }

  send(cameraNumber: number, cmd: string, params: Record<string, number>): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify({ type: 'command', cameraNumber, cmd, params }));
    return true;
  }
}

/** What the shading bar, the camera dialog and colour matching need from a camera link. */
export interface ShadingLink {
  readonly cameras: BridgeCamera[];
  readonly configs: Map<number, Record<string, unknown>>;
  readonly cameraErrors: Map<number, string>;
  readonly states: Map<number, CameraPaintState>;
  readonly data: Map<number, CameraData>;
  readonly status: 'off' | 'connecting' | 'open' | 'closed';
  readonly lastError: string;
  subscribe(f: () => void): () => void;
  request(msg: Record<string, unknown>): boolean;
  connect(): void;
  disconnect(): void;
  send(cameraNumber: number, cmd: string, params: Record<string, number>): boolean;
}
