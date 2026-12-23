// One peer must never end the bridge. An address that cannot be parsed ("GET // HTTP/1.1"), a
// client that hangs up in the middle of an upgrade and a broken WebSocket frame each ended in an
// exception nobody caught, and with it the process – from the network on the share port (#355),
// from any web page on the local one. Every listener of the bridge goes through these wrappers.

/** Can this address be parsed? The handlers do it themselves, each for the part they need. */
const parseable = (req) => { try { new URL(req.url ?? '/', 'http://x'); return true; } catch { return false; } };

/** Request handler that answers what it cannot read (400) and what goes wrong (500) and carries on. */
export const guardRequest = (handler, log = console.warn) => (req, res) => {
  const failed = (e) => {
    log(`request failed: ${e?.stack ?? e}`);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  };
  if (!parseable(req)) { res.writeHead(400); return res.end(); }
  try { Promise.resolve(handler(req, res)).catch(failed); } catch (e) { failed(e); }
};

/**
 * The same for an upgrade. Node hands over the bare socket and listens to it no longer: without a
 * listener for its errors, a peer that hangs up before the answer ends the process.
 */
export const guardUpgrade = (handler, log = console.warn) => (req, socket, head) => {
  socket.on('error', () => socket.destroy());
  if (!parseable(req)) return socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
  try { handler(req, socket, head); } catch (e) { log(`upgrade failed: ${e?.stack ?? e}`); socket.destroy(); }
};

/** Finish an upgrade. After a broken or oversized frame `ws` closes this one connection by itself ('close' follows). */
export const acceptSocket = (wss, req, socket, head, run) => wss.handleUpgrade(req, socket, head, (ws) => { ws.on('error', () => {}); run(ws); });
