// Private link for the local stdio process. No image or paint commands on the public Control API.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { randomUUID, randomBytes } = require('node:crypto');
const http = require('node:http');

function setupShadingMcp({ win, ipcMain, origin }) {
  const dir = process.env.LZS_USER_DATA || path.join(os.homedir(), '.lz-scopes');
  const file = path.join(dir, 'shading.json');
  const trusted = e => !win.isDestroyed() && e.sender === win.webContents &&
    e.senderFrame === win.webContents.mainFrame && new URL(e.senderFrame.url).origin === origin;
  let server, pending, key;
  function stop() {
    pending?.finish({ error: 'Sharing stopped' });
    server?.close();
    server?.closeAllConnections();
    server = null;
    try { if (JSON.parse(fs.readFileSync(file, 'utf8')).key === key) fs.unlinkSync(file); } catch {}
    key = null;
  }
  ipcMain.on('lzs:ai-result', (e, id, result) => {
    if (trusted(e) && pending?.id === id) pending.finish(result);
  });
  ipcMain.handle('lzs:ai-share', async (e, enabled) => {
    if (!trusted(e)) throw Error('Invalid window');
    stop();
    if (enabled !== true) return;
    key = randomBytes(32).toString('hex');
    const srv = http.createServer(async (req, res) => {
      const reply = (data, status = 200) => {
        res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', Connection: 'close' });
        res.end(JSON.stringify(data));
      };
      if (server !== srv || req.method !== 'POST' || req.url !== '/' || req.headers.origin ||
          req.headers.authorization !== 'Bearer ' + key) return reply({ error: 'Not authorised' }, 403);
      try {
        let body = '';
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 2048) return reply({ error: 'Request too large' }, 413);
        }
        const msg = JSON.parse(body);
        if (server !== srv || pending) return reply({ error: 'Busy or disabled' }, 409);
        const id = randomUUID();
        const timer = setTimeout(() => pending?.finish({ error: 'Renderer timed out' }), 12000);
        pending = { id, finish(result) { clearTimeout(timer); pending = null; reply(result); } };
        win.webContents.send('lzs:ai', id, msg);
      } catch {
        if (pending && win.isDestroyed()) stop();
        else reply({ error: 'Invalid request' }, 400);
      }
    });
    server = srv;
    try {
      await new Promise((ok, fail) => srv.once('error', fail).listen(0, '127.0.0.1', ok));
      if (server !== srv) { srv.close(); return; }
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const tmp = file + '.' + randomUUID();
      fs.writeFileSync(tmp, JSON.stringify({ port: srv.address().port, key }), { mode: 0o600, flag: 'wx' });
      fs.renameSync(tmp, file);
    } catch (err) { if (server === srv) stop(); throw err; }
  });
  win.webContents.on('did-start-navigation', (_event, _url, inPlace, main) => {
    if (main && !inPlace) stop();
  });
  win.webContents.on('render-process-gone', stop);
  win.on('closed', stop);
}
module.exports = { setupShadingMcp };
