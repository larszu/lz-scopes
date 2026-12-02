// /api/companion – Companion modules the user loaded into LZ Scopes (#274). The list (folder,
// label, config, shading mapping) lives in <configDir>/companion-modules.json; the modules start
// again on the first request after a restart, as Companion starts its enabled connections.
//
//   GET  /api/companion                     { ok, modulesDir, connections: [snapshot …] }
//   POST /api/companion/load      { path | npm, label?, config? }   → snapshot
//   POST /api/companion/config    { id, config, secrets?, label? }  → snapshot
//   POST /api/companion/action    { id, actionId, options }         → { ok }
//   POST /api/companion/feedback  { id, feedbackId, options }       → { ok, instance }
//   POST /api/companion/mapping   { id, mapping }                   → snapshot (stored only)
//   POST /api/companion/restart   { id }                            → snapshot
//   POST /api/companion/unload    { id }                            → { ok }
//
// An npm name is looked up in <modulesDir>/node_modules – LZ Scopes installs nothing itself.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { CompanionConnection, readModule } from './companionHost.mjs';

const NPM_NAME = /^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/i;

export class CompanionRegistry {
  /** @param {{ configDir?: string, modulesDir?: string }} o */
  constructor(o = {}) {
    this.file = o.configDir ? join(o.configDir, 'companion-modules.json') : null;
    this.modulesDir = o.modulesDir ?? (o.configDir ? join(o.configDir, 'companion-modules') : join(homedir(), '.lz-scopes', 'companion-modules'));
    /** id → { conn, path, mapping } */
    this.items = new Map();
    this.restored = null;
  }

  /** Folder of a module given as path or npm name. */
  where(spec) {
    if (spec.path) return String(spec.path);
    const name = String(spec.npm ?? '').trim();
    if (!NPM_NAME.test(name)) throw new Error('npm name invalid');
    return join(this.modulesDir, 'node_modules', ...name.split('/'));
  }

  async restore() {
    this.restored ??= (async () => {
      if (!this.file) return;
      let list = [];
      try { list = JSON.parse(await readFile(this.file, 'utf8')); } catch { return; }
      for (const e of Array.isArray(list) ? list : []) {
        // one that does not start any more stays in the list with its error, so its mapping survives
        await this.load({ path: e.path, id: e.id, label: e.label, config: e.config ?? null, secrets: e.secrets ?? null, mapping: e.mapping ?? null }, false).catch(() => {});
      }
    })();
    return this.restored;
  }

  async save() {
    if (!this.file) return;
    const list = [...this.items.values()].map(({ conn, path, mapping }) => ({ id: conn.id, path, label: conn.label, config: conn.config, secrets: conn.secrets, mapping }));
    try { await mkdir(join(this.file, '..'), { recursive: true }); await writeFile(this.file, JSON.stringify(list, null, 2)); } catch { /* read-only profile */ }
  }

  get(id) {
    const it = this.items.get(String(id));
    if (!it) throw Object.assign(new Error(`no module connection "${id}"`), { status: 404 });
    return it;
  }

  snapshot(it) { return { ...it.conn.snapshot(), mapping: it.mapping ?? null }; }

  async load(spec, persist = true) {
    const path = this.where(spec);
    let module;
    try { module = await readModule(path); } catch (e) {
      if (spec.npm) throw new Error(`${e.message} – install it first: npm install --prefix "${this.modulesDir}" ${spec.npm}`);
      throw e;
    }
    const conn = new CompanionConnection({ module, id: spec.id, label: spec.label || module.name, config: spec.config ?? null, secrets: spec.secrets ?? null });
    const it = { conn, path, mapping: spec.mapping ?? null };
    this.items.set(conn.id, it);
    conn.on('saveConfig', () => { void this.save(); });
    try { await conn.start(); } finally { if (persist) await this.save(); }
    return it;
  }

  async unload(id) {
    const it = this.get(id);
    this.items.delete(it.conn.id);
    await it.conn.stop();
    await this.save();
  }

  async stopAll() { await Promise.all([...this.items.values()].map((it) => it.conn.stop())); }
}

/** HTTP handler; `access(req)` is the control API's check (local or token). */
export function companionHttp(registry, access) {
  return (req, res, path) => {
    const send = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    const problem = access(req);
    if (problem) return send(problem.status, { ok: false, error: problem.error });
    if (req.method === 'GET' && path === '/api/companion') {
      return registry.restore().then(() => send(200, { ok: true, modulesDir: registry.modulesDir, connections: [...registry.items.values()].map((it) => registry.snapshot(it)) }));
    }
    if (req.method !== 'POST') return send(405, { ok: false, error: 'GET or POST' });
    // JSON only: a foreign page cannot send it without a preflight we never allow (as /api/control)
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return send(415, { ok: false, error: 'Content-Type: application/json' });
    let body = '';
    req.on('data', (d) => { body += d; if (body.length > 256 * 1024) req.destroy(); });
    req.on('end', async () => {
      let m;
      try { m = JSON.parse(body || '{}'); } catch { return send(400, { ok: false, error: 'Invalid JSON' }); }
      try {
        await registry.restore();
        const op = path.slice('/api/companion/'.length);
        if (op === 'load') {
          if (!m.path && !m.npm) return send(400, { ok: false, error: 'path or npm' });
          const it = await registry.load({ path: m.path, npm: m.npm, label: m.label, config: m.config ?? null });
          return send(200, { ok: true, connection: registry.snapshot(it) });
        }
        const it = registry.get(m.id);
        if (op === 'config') {
          if (m.secrets && typeof m.secrets === 'object') it.conn.secrets = { ...(it.conn.secrets ?? {}), ...m.secrets };
          await it.conn.setConfig(m.config ?? {}, typeof m.label === 'string' && m.label ? m.label : it.conn.label);
          await registry.save();
          return send(200, { ok: true, connection: registry.snapshot(it) });
        }
        if (op === 'action') { await it.conn.runAction(String(m.actionId), m.options ?? {}); return send(200, { ok: true }); }
        if (op === 'feedback') return send(200, { ok: true, instance: it.conn.subscribeFeedback(String(m.feedbackId), m.options ?? {}) });
        if (op === 'mapping') { it.mapping = m.mapping ?? null; await registry.save(); return send(200, { ok: true, connection: registry.snapshot(it) }); }
        if (op === 'restart') { await it.conn.stop(); await it.conn.start(); return send(200, { ok: true, connection: registry.snapshot(it) }); }
        if (op === 'unload') { await registry.unload(m.id); return send(200, { ok: true }); }
        return send(404, { ok: false, error: 'unknown' });
      } catch (e) {
        send(e.status ?? 422, { ok: false, error: e.message });
      }
    });
  };
}
