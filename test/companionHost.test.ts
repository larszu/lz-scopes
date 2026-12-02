// Module host for Bitfocus Companion modules (#274) against a self-written mini module that uses
// the real @companion-module/base 1.x (test/fixtures/companion-mini).
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { CompanionConnection, ejsonParse, ejsonStringify, readModule } from '../server/companionHost.mjs';
import { CompanionRegistry } from '../server/companionApi.mjs';

const MINI = fileURLToPath(new URL('./fixtures/companion-mini', import.meta.url));
const until = async (f: () => boolean, ms = 5000) => {
  const end = Date.now() + ms;
  while (!f()) { if (Date.now() > end) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 20)); }
};

describe('EJSON subset', () => {
  it('round-trips dates, buffers, NaN and plain objects', () => {
    const v = { d: new Date(5), b: Buffer.from([1, 2, 3]), n: NaN, i: -Infinity, o: { a: [1, 'x', null] } };
    const back = ejsonParse(ejsonStringify(v)) as typeof v;
    expect(back.d).toBeInstanceOf(Date);
    expect(back.d.getTime()).toBe(5);
    expect([...back.b]).toEqual([1, 2, 3]);
    expect(back.n).toBeNaN();
    expect(back.i).toBe(-Infinity);
    expect(back.o).toEqual({ a: [1, 'x', null] });
  });
  it('escapes an object that only looks like a special type', () => {
    expect(ejsonParse(ejsonStringify({ x: { $date: 'no' } }))).toEqual({ x: { $date: 'no' } });
  });
});

describe('readModule', () => {
  it('finds companion/manifest.json and the entrypoint', async () => {
    const m = await readModule(MINI);
    expect(m.id).toBe('lzs-mini-cam');
    expect(m.name).toBe('Mini Cam');
    expect(m.entry.endsWith('main.cjs')).toBe(true);
  });
  it('refuses base 2.x and missing builds with a reason', async () => {
    const d = mkdtempSync(join(tmpdir(), 'lzs-cm-'));
    mkdirSync(join(d, 'companion'));
    writeFileSync(join(d, 'companion', 'manifest.json'), JSON.stringify({ id: 'x', runtime: { api: 'nodejs-ipc', apiVersion: '2.1.0', entrypoint: '../main.js' } }));
    await expect(readModule(d)).rejects.toThrow(/2\.1\.0.*1\.x/);
    writeFileSync(join(d, 'companion', 'manifest.json'), JSON.stringify({ id: 'x', runtime: { api: 'nodejs-ipc', apiVersion: '1.10.0', entrypoint: '../dist/main.js' } }));
    await expect(readModule(d)).rejects.toThrow(/entrypoint .* missing/);
    await expect(readModule(tmpdir())).rejects.toThrow(/manifest/);
  });
});

describe('CompanionConnection with the mini module', () => {
  let c: CompanionConnection;
  afterAll(async () => { await c?.stop(); });

  it('starts, registers, inits with defaults and lists definitions', async () => {
    c = new CompanionConnection({ module: await readModule(MINI), label: 'Cam A' });
    await c.start();
    expect(c.state).toBe('running');
    // first init: defaults of the config fields come back as config
    expect(c.config).toMatchObject({ host: '', port: 52381 });
    expect(c.status.status).toBe('bad_config');
    const s = c.snapshot();
    expect(s.actions.map((a) => a.id)).toEqual(['setIris', 'setBlack', 'setGain', 'setDetail', 'autoWhite', 'fail']);
    expect(s.feedbacks.map((f) => f.id)).toEqual(['irisOpen']);
    expect(s.variables.find((v) => v.id === 'iris')?.value).toBe(128);
    // secrets never leave the server
    expect(s.configFields.map((f) => f.id)).toEqual(['host', 'port']);
  });

  it('sets the config, runs actions and sees the variables change', async () => {
    await c.setConfig({ host: '192.0.2.10' });
    await until(() => c.status.status === 'ok');
    await c.runAction('setIris', { value: 200 });
    await until(() => c.values.get('iris') === 200);
    await c.runAction('setGain', { r: 140, b: 110 });
    await until(() => c.values.get('gainR') === 140 && c.values.get('gainB') === 110);
    await c.runAction('setDetail', { level: '2' });
    await until(() => c.values.get('detail') === 2);
  });

  it('reports failing and unknown actions', async () => {
    await expect(c.runAction('fail')).rejects.toThrow(/mini cam says no/);
    await expect(c.runAction('nope')).rejects.toThrow(/not offered/);
  });

  it('runs a subscribed feedback and updates it', async () => {
    const id = c.subscribeFeedback('irisOpen', { above: 150 });
    await until(() => c.feedbackValues.get(id) === true);
    await c.runAction('setIris', { value: 100 });
    await until(() => c.feedbackValues.get(id) === false);
    c.unsubscribeFeedback(id);
  });

  it('stops the process', async () => {
    await c.stop();
    expect(c.state).toBe('stopped');
    await expect(c.runAction('setIris', { value: 1 })).rejects.toThrow(/not running/);
  });
});

describe('CompanionRegistry', () => {
  it('keeps folder, config and mapping across a restart of LZ Scopes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lzs-cr-'));
    const r1 = new CompanionRegistry({ configDir: dir });
    await r1.restore();
    const it1 = await r1.load({ path: MINI, label: 'Bühne', config: { host: '192.0.2.20', port: 1 } });
    it1.mapping = { template: 'x' };
    await it1.conn.setConfig({ port: 2 });
    await r1.unload(it1.conn.id).catch(() => {});
    // unload removes it; load again and stop without unloading to test the file
    const it2 = await r1.load({ path: MINI, label: 'Bühne', config: { host: '192.0.2.20', port: 3 }, mapping: { template: 'y' } });
    await it2.conn.stop();
    const r2 = new CompanionRegistry({ configDir: dir });
    await r2.restore();
    const [back] = [...r2.items.values()];
    expect(back.conn.label).toBe('Bühne');
    expect(back.conn.config).toMatchObject({ host: '192.0.2.20', port: 3 });
    expect(back.mapping).toEqual({ template: 'y' });
    expect(back.conn.state).toBe('running');
    await r2.stopAll();
  });

  it('npm name: looked up in the modules folder, with the install hint', async () => {
    const r = new CompanionRegistry({ modulesDir: join(tmpdir(), 'lzs-none') });
    await expect(r.load({ npm: 'companion-module-nope' })).rejects.toThrow(/npm install --prefix/);
    await expect(r.load({ npm: '../etc' })).rejects.toThrow(/invalid/);
  });
});
