// One camera link for the shading bar, picked by the address (#222, #274):
//   ws://host:9700     the bridge's own WebSocket (CameraBridgeLink)
//   http://host:8640   an NMOS node – IS-04 Node API, then IS-12 (Is12Link)
//   companion:         Companion modules in the LZ Scopes server (CompanionLink)
import { CameraBridgeLink, type ShadingLink } from './bridge';
import { CompanionLink } from './companionLink';
import { COMPANION_URL } from './connect';
import { Is12Link } from './is12';

export const isNmosAddress = (url: string) => /^https?:\/\//i.test(url.trim());
export const isCompanionAddress = (url: string) => url.trim() === COMPANION_URL;

type Kind = 'bridge' | 'nmos' | 'companion';
const kindOf = (url: string): Kind => (isCompanionAddress(url) ? 'companion' : isNmosAddress(url) ? 'nmos' : 'bridge');

export class AutoLink implements ShadingLink {
  private inner: CameraBridgeLink | Is12Link | CompanionLink;
  /** `scopesHttp`: http base of the LZ Scopes server, which the Companion route asks */
  constructor(private url: () => string, private changed: () => void, private scopesHttp: () => string = () => location.origin) {
    this.inner = this.make();
  }
  private make() {
    const k = kindOf(this.url());
    return k === 'companion' ? new CompanionLink(this.scopesHttp, this.changed) : k === 'nmos' ? new Is12Link(this.url, this.changed) : new CameraBridgeLink(this.url, this.changed);
  }
  /** which protocol is in use */
  get kind(): Kind { return this.inner instanceof Is12Link ? 'nmos' : this.inner instanceof CompanionLink ? 'companion' : 'bridge'; }
  /** the Companion link while that route is chosen */
  get companion(): CompanionLink | null { return this.inner instanceof CompanionLink ? this.inner : null; }
  get cameras() { return this.inner.cameras; }
  get configs() { return this.inner.configs; }
  get cameraErrors() { return this.inner.cameraErrors; }
  get states() { return this.inner.states; }
  get data() { return this.inner.data; }
  get status() { return this.inner.status; }
  get lastError() { return this.inner.lastError; }
  /** what the bridge reported about itself (bridge route only) */
  get info() { return this.inner instanceof CameraBridgeLink ? this.inner.info : null; }
  subscribe(f: () => void) { return this.inner.subscribe(f); }
  request(msg: Record<string, unknown>) { return this.inner.request(msg); }
  connect() {
    // address changed to another protocol: start over with the right link
    if (kindOf(this.url()) !== this.kind) { this.inner.disconnect(); this.inner = this.make(); }
    void this.inner.connect();
  }
  disconnect() { this.inner.disconnect(); }
  send(cameraNumber: number, cmd: string, params: Record<string, number>) { return this.inner.send(cameraNumber, cmd, params); }
}
