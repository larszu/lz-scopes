import { afterEach, expect, it } from 'vitest';
import { generateKeyPairSync, sign } from 'node:crypto';
import { OFFICIAL_PAID_BUILD } from '../server/officialPaidBuild.mjs';
import * as L from '../server/lizenz.mjs';
import { ladeDatei, pflichtAusUmgebung } from '../server/lizenzDatei.mjs';
import { assertLicenceMode, paidExpected } from '../scripts/licence-build-mode.mjs';
import { initLizenz, pflichtVorschau } from '../src/lizenz';

const expected = paidExpected();
const storage = () => {
  const data = new Map<string, string>([['lzs.lizenzpflicht', '0']]);
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, removeItem: (k: string) => { data.delete(k); } };
};
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const key = { ephemeral: publicKey.export({ format: 'jwk' }).x! };
function makeLicense(updatesBis: string, produkt = L.PRODUKT as string) {
  const daten = Buffer.from(JSON.stringify({ v: 1, id: 'L-TESTPAID001', edition: 'pro', kaeufer: 'k_' + '0'.repeat(24), ausgestellt: '2025-01-01', produkt, updatesBis })).toString('base64url');
  return JSON.stringify({ format: 'lz-lizenz/1', schluessel: 'ephemeral', daten, signatur: sign(null, Buffer.from('lz-lizenz/1.' + daten), privateKey).toString('base64url') });
}
afterEach(() => { L.setzeLizenz(L.PRODUKT, undefined); L.setzePflicht(undefined); });

it('pins the exact build marker and rejects implicit or inconsistent packaging mode', () => {
  expect(OFFICIAL_PAID_BUILD).toBe(expected);
  expect(assertLicenceMode()).toBe(expected);
  expect(() => assertLicenceMode({}, true)).toThrow('mismatch');
  expect(() => assertLicenceMode({ LZS_DESKTOP_LICENCE_MODE: 'paid-candidate' }, false)).toThrow('mismatch');
  expect(() => paidExpected({ LZS_DESKTOP_LICENCE_MODE: 'invalid' })).toThrow();
});

it('Free features remain open; paid candidate cannot turn off the Pro gate through preview settings', async () => {
  L.setzePflicht(false);
  pflichtAusUmgebung({ LZ_LIZENZPFLICHT: '0' });
  expect(pflichtVorschau('?lizenzpflicht=0', storage())).toBe(expected);
  await initLizenz(undefined, storage(), { web: true });
  expect(L.pflicht()).toBe(expected);
  for (const f of ['rtsp', 'rtmp', 'waveform', 'parade', 'vektorskop', 'histogramm']) expect(L.darfFunktion(f)).toBe(true);
  for (const f of ['decklink', 'testbild', 'abgleich', 'aufnahme', 'camera-bridge']) expect(L.gesperrtFunktion(f)).toBe(expected);
});

it('only a genuine licence for this app and version opens Pro; an older covered version stays valid after update period', async () => {
  L.setzePflicht(true);
  const good = makeLicense(L.RELEASE_DATUM);
  const result = await L.pruefe(good, key);
  expect(result.gueltig).toBe(true);
  L.setzeLizenz(L.PRODUKT, result);
  expect(L.darfFunktion('decklink')).toBe(true);
  expect(L.darfFunktion('rtsp')).toBe(true);
  await ladeDatei(undefined); // A restarted bridge without a licence must not keep stale Pro state.
  expect(L.gesperrtFunktion('decklink')).toBe(true);
  const forged = JSON.parse(good); forged.signatur = 'A'.repeat(86);
  for (const bad of [await L.pruefe(good), await L.pruefe(JSON.stringify(forged), key), await L.pruefe(makeLicense(L.RELEASE_DATUM, 'lz-loops'), key), await L.pruefe(makeLicense('2026-01-01'), key)]) {
    expect(bad.gueltig).toBe(false); L.setzeLizenz(L.PRODUKT, bad);
    expect(L.gesperrtFunktion('decklink')).toBe(true);
    expect(L.darfFunktion('rtsp')).toBe(true);
  }
  // The actual signed-file checker looks at release date, not the current day.
  const { pruefeLizenz } = await import('../server/vendor/lz-lizenz/index.js');
  expect(await pruefeLizenz(makeLicense('2026-01-01'), { produkt: L.PRODUKT, releaseDatum: '2026-01-01', heute: '2099-01-01', schluessel: key })).toMatchObject({ gueltig: true, verlaengerungFuerNeuere: true });
});

it.runIf(expected)('commercial desktop bridge rejects unsigned Pro API even with legacy environment override', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  // @ts-expect-error Bridge entry is deliberately untyped JavaScript.
  const { startBridge } = await import('../server/index.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'lz-scopes-paid-'));
  const old = process.env.LZ_LIZENZPFLICHT;
  process.env.LZ_LIZENZPFLICHT = '0';
  let bridge: Awaited<ReturnType<typeof startBridge>> | undefined;
  try {
    bridge = await startBridge({ port: 0, configDir: dir });
    const base = `http://127.0.0.1:${bridge.port}`;
    expect(await (await fetch(`${base}/api/lizenz`)).json()).toMatchObject({ pflicht: true, pro: false });
    const r = await fetch(`${base}/api/companion`);
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ code: 'lizenz.pro' });
    const forged = await fetch(`${base}/api/lizenz`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: makeLicense(L.RELEASE_DATUM) });
    expect(await forged.json()).toMatchObject({ ok: false, status: { pflicht: true, pro: false } });
  } finally {
    bridge?.close();
    if (old === undefined) delete process.env.LZ_LIZENZPFLICHT; else process.env.LZ_LIZENZPFLICHT = old;
    rmSync(dir, { recursive: true, force: true });
  }
});

// Import through Node's CJS bridge, as the real Electron native updater does.
it('never queries public GitHub for a paid candidate, regardless of licence state', async () => {
  const { createRequire } = await import('node:module');
  const { findRelease, publicUpdatesAllowed } = createRequire(import.meta.url)('../electron/updater.cjs');
  expect(await publicUpdatesAllowed()).toBe(!expected);
  if (!expected) return; // the existing updateManifest suite exercises the legacy channel
  const old = globalThis.fetch; let requests = 0;
  globalThis.fetch = async (..._args) => { requests++; throw Error('unexpected network request'); };
  try {
    for (const until of [undefined, '2099-12-31'])
      await expect(findRelease('darwin/universal/dmg', () => until)).rejects.toThrow('protected update channel');
    expect(requests).toBe(0);
  } finally { globalThis.fetch = old; }
});
