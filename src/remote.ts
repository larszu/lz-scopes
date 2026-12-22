// Main window side of the control API: connects to the bridge (/control?role=app),
// executes forwarded commands and reports its state whenever it changes.

import { validateCommand, type Command } from '../server/control.mjs';

/** Name of this window on the bridge (`?window=studio` in the page address); empty = the main window (#238). */
export function windowName(search = location.search): string {
  const n = new URLSearchParams(search).get('window') ?? '';
  return /^[\w-]{1,40}$/.test(n) ? n : '';
}

/**
 * Pairing token of a shared window (`?k=…`, from the QR code of "Share with iPad", #355). Only a
 * window on another device carries one; on this computer the bridge asks for none.
 */
export function shareToken(search = location.search): string {
  const k = new URLSearchParams(search).get('k') ?? '';
  return /^[a-f0-9]{32}$/.test(k) ? k : '';
}

export type Executor = (c: Command) => unknown | Promise<unknown>;

export function connectRemote(bridgeUrl: () => string, execute: Executor, state: () => unknown) {
  let ws: WebSocket | null = null, retry = 1000, last = '';
  const open = () => {
    // an iPad calls itself "Macintosh"; the touch screen tells it apart in the list of the computer
    const q = `role=app${windowName() ? `&window=${windowName()}` : ''}${shareToken() ? `&token=${shareToken()}&touch=${navigator.maxTouchPoints > 1 ? 1 : 0}` : ''}`;
    try { ws = new WebSocket(`${bridgeUrl()}/control?${q}`); } catch { return later(); }
    ws.onopen = () => { retry = 1000; last = ''; publish(); };
    ws.onclose = () => { ws = null; later(); };
    ws.onerror = () => { /* onclose follows */ };
    ws.onmessage = async (e) => {
      let m: { type?: string; id?: string; command?: unknown };
      try { m = JSON.parse(String(e.data)); } catch { return; }
      if (m.type !== 'command') return;
      const v = validateCommand(m.command);
      let reply: { ok: boolean; error?: string; result?: unknown };
      if (!v.ok) reply = { ok: false, error: v.error };
      else {
        try { reply = { ok: true, result: await execute(v.command) }; } catch (err) { reply = { ok: false, error: (err as Error).message }; }
      }
      publish(); // state first: the bridge answers the HTTP request with the new state
      ws?.send(JSON.stringify({ type: 'result', id: m.id, ...reply }));
    };
  };
  const later = () => { setTimeout(open, retry); retry = Math.min(15000, retry * 2); };
  const publish = () => {
    if (ws?.readyState !== WebSocket.OPEN) return;
    const s = JSON.stringify(state());
    if (s === last) return;
    last = s;
    ws.send(`{"type":"state","state":${s}}`);
  };
  open();
  setInterval(publish, 250);
  return { publish };
}
