// Share the scopes with an iPad (#355): one switch in the app ("Output → Share with iPad") opens a
// second listener of this very bridge on the local network and hands out a pairing token. The iPad
// scans the QR code and picks one of three jobs:
//
//   screen   the app itself as a second window (/?window=ipad): own layout, live scopes, touch
//   overlay  the picture of an output window of the computer – the picture with overlays or its
//            scopes, as JPEG frames over /out/<name>; the page asks for the window
//   rcp      remote control panel: the control API (server/control.mjs) as a touch surface
//
// The page itself is server/tabletPage.mjs; this file is the state of the share.
//
// Why a second listener instead of `--host 0.0.0.0`: the app stays on 127.0.0.1 until someone
// really wants to share, no environment variable, no restart, and the share can be switched off
// again. Everything beyond the page itself needs the pairing token. No Bonjour announcement: only
// the iPad app looks for one, and it cannot pair – it would find an address that refuses it.

import { randomBytes, randomInt } from 'node:crypto';
import { lanAddresses } from './phone.mjs';

/** Window name of the second screen on the bridge (src/remote.ts windowName). */
export const TABLET_WINDOW = 'ipad';
/** Output windows the iPad asks for, by view (control API: output.open); window and stream share the name. */
export const TABLET_OUTPUTS = { overlay: 'ipad', grid: 'ipad-scopes' };
/** An output window that was opened for an iPad closes when nobody has watched it for this long. */
export const OUTPUT_IDLE_MS = 60000;
/** A device counts as gone when it has not said hello for this long (its page pings every 5 s). */
export const DEVICE_TIMEOUT_MS = 20000;
/** Wrong pairing codes the short address answers before it closes for this session (#355). */
export const MAX_CODE_TRIES = 10;
export const MODES = ['screen', 'overlay', 'rcp'];

/** Pairing token for the QR code: 32 hex characters. */
export const newToken = () => randomBytes(16).toString('hex');
/** Six digits to type by hand (http://<address>/t/<code> leads to the same page as the QR code). */
export const newCode = () => String(randomInt(0, 1000000)).padStart(6, '0');

const isToken = (t) => typeof t === 'string' && /^[a-f0-9]{32}$/.test(t);

/**
 * The share itself: state plus the listener, which the bridge opens and closes (`open` is injected
 * so this module stays free of http; `onChange` hears every switch, e.g. the desktop shell).
 *
 * @param {{ open: (port: number) => Promise<{ port: number, stop: () => void | Promise<void> }>, now?: () => number, onChange?: (on: boolean) => void }} io
 */
export class TabletShare {
  constructor({ open, now = Date.now, onChange = () => {} } = {}) {
    this.openListener = open;
    this.now = now;
    this.onChange = onChange;
    /** @type {null | { port: number, stop: () => void | Promise<void> }} */
    this.listener = null;
    this.token = '';
    this.code = '';
    this.since = 0;
    /** Wrong pairing codes since the share went on: the short address stops answering after MAX_CODE_TRIES. */
    this.codeTries = 0;
    /** The switch that is still at work; the next one waits for it. */
    this.queue = Promise.resolve();
    /** @type {Map<string, { ip: string, mode: string, agent: string, touch: boolean, at: number }>} */
    this.seenDevices = new Map();
  }

  get on() { return !!this.listener; }

  /**
   * Switching on and off happens strictly one after the other: two switch-ons at once (the dialog
   * and the auto-start) open one listener, and a switch-off during a switch-on closes what that
   * one opened. A switch that fails reports it to its own caller and does not hold up the next.
   */
  inTurn(job) {
    const run = this.queue.then(job);
    this.queue = run.catch(() => {});
    return run;
  }

  /**
   * Switch the share on (idempotent: an open listener keeps its token). `port` 0 = any free port.
   * `token`: the pairing of the last session, when the app is to share again by itself – the iPads
   * that were paired come back without a new code.
   */
  start(port = 0, { token = '' } = {}) {
    return this.inTurn(async () => {
      if (this.listener) return this.status();
      this.listener = await this.openListener(port);
      this.token = isToken(token) ? token : newToken();
      this.code = newCode();
      this.codeTries = 0;
      this.since = this.now();
      this.onChange(true);
      return this.status();
    });
  }

  /** Switch it off: the listener closes, the token becomes invalid, the device list is cleared. */
  stop() {
    return this.inTurn(async () => {
      const l = this.listener;
      this.listener = null;
      this.token = '';
      this.code = '';
      this.codeTries = 0;
      this.since = 0;
      this.seenDevices.clear();
      if (l) { this.onChange(false); await l.stop(); }
      return this.status();
    });
  }

  /** Is this the valid pairing token? (`presented` may be null.) */
  accepts(presented) {
    return !!this.token && isToken(presented) && presented === this.token;
  }

  /**
   * The token behind a typed pairing code, or '' (wrong code, or the share is off). Six digits are
   * a million tries for a patient stranger on the same network, so the short address stops
   * answering after a few wrong ones; the QR code keeps working, and switching the share off and
   * on again mints a fresh code.
   */
  tokenForCode(code) {
    if (!this.code || this.codeBurnt) return '';
    if (String(code) !== this.code) { this.codeTries++; return ''; }
    return this.token;
  }

  /** Is the short address still open, or were there too many wrong codes? (The dialog says so.) */
  get codeBurnt() { return this.codeTries >= MAX_CODE_TRIES; }

  /** A tablet says it is there. One entry per page (`id`): another job in the same page replaces it. */
  seen({ id = '', ip = '', mode = '', agent = '', touch = false } = {}) {
    if (!MODES.includes(mode)) return;
    this.seenDevices.set(`${ip}|${String(id).slice(0, 20)}`, { ip, mode, agent: String(agent).slice(0, 80), touch: !!touch, at: this.now() });
  }

  /** A page is gone (its window closed, or it is back at the choice): drop it without waiting for the timeout. */
  forget({ id = '', ip = '' } = {}) {
    this.seenDevices.delete(`${ip}|${String(id).slice(0, 20)}`);
  }

  /** The tablets seen just now, newest first. */
  devices() {
    const limit = this.now() - DEVICE_TIMEOUT_MS;
    for (const [k, d] of this.seenDevices) if (d.at < limit) this.seenDevices.delete(k);
    return [...this.seenDevices.values()].sort((a, b) => b.at - a.at);
  }

  status() {
    return { on: this.on, port: this.listener?.port ?? 0, code: this.codeBurnt ? '' : this.code, token: this.token, since: this.since, codeBurnt: this.codeBurnt };
  }
}

/**
 * Addresses the iPad can reach this share at. One URL per network interface; the token rides in
 * the query (`k`), so the QR code alone is enough. `short` is what a person types instead.
 * @param {{ port: number, token: string, code?: string, ifaces?: ReturnType<typeof lanAddresses> }} o
 */
export function tabletUrls({ port, token, code = '', ifaces = lanAddresses() }) {
  if (!port || !token) return [];
  return ifaces.map((i) => ({
    name: i.name,
    address: i.address,
    url: `http://${i.address}:${port}/tablet?k=${token}`,
    short: code ? `http://${i.address}:${port}/t/${code}` : '',
  }));
}

/** Answer of GET /api/tablet: everything the dialog of the app shows. */
export function tabletInfo(share, { ifaces = lanAddresses() } = {}) {
  const s = share.status();
  return {
    ...s,
    urls: tabletUrls({ port: s.port, token: s.token, code: s.code, ifaces }),
    devices: share.devices(),
    network: ifaces.length > 0,
  };
}
