// Free/Pro (lz-lizenz): catalogue default, the Free/Pro border with the licence duty on, real
// Ed25519 licences with a throw-away key, the licence file of the bridge, the release lock, and
// that every function of the catalogue is asked somewhere in the code.
import { afterEach, describe, expect, it } from 'vitest';
import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import * as L from '../server/lizenz.mjs';
import { ladeDatei, einspielen, status, DATEI } from '../server/lizenzDatei.mjs';
import { pruefeSchluessel, TESTSCHLUESSEL } from '../scripts/lizenz-schluessel.mjs';
import { einspielen as einspielenSeite, pflichtVorschau } from '../src/lizenz';
import { Source } from '../src/sources';

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const KEY = { 'k-test': publicKey.export({ format: 'jwk' }).x as string };

function lizenz(inhalt: Record<string, unknown>, key: KeyObject = privateKey) {
  const daten = Buffer.from(JSON.stringify({ v: 1, id: 'L-TEST0001', edition: 'pro', kaeufer: 'k_' + '0'.repeat(24), ausgestellt: '2026-12-01', produkt: 'lz-scopes', updatesBis: '2099-12-31', ...inhalt })).toString('base64url');
  const signatur = sign(null, Buffer.from('lz-lizenz/1.' + daten), key).toString('base64url');
  return JSON.stringify({ format: 'lz-lizenz/1', schluessel: 'k-test', daten, signatur });
}

const FREE = ['waveform', 'parade', 'vektorskop', 'histogramm', 'rtsp', 'rtmp'];
const PRO = ['kamera', 'bildschirm', 'datei-8bit', 'datei-16bit', 'srt', 'testbild', 'sdi', 'ndi', 'decklink', 'aja', 'st2110', 'hdr', 'cie', 'log-lut', 'abgleich', 'qc-log', 'aufnahme', 'companion', 'camera-bridge'];

afterEach(() => { L.setzePflicht(undefined); L.setzeLizenz(L.PRODUKT, undefined); });

describe('Free/Pro of LZ Scopes (lz-lizenz)', () => {
  it('the catalogue of the vendor copy is the one decided on 17.12.2026', () => {
    expect([...L.FUNKTIONEN].sort()).toEqual([...FREE, ...PRO].sort());
    for (const f of FREE) expect(L.proFunktion(f), f).toBe(false);
    for (const f of PRO) expect(L.proFunktion(f), f).toBe(true);
  });

  it('catalogue default (duty off until sales start): nothing is locked, Pro only labelled', () => {
    expect(L.pflicht()).toBe(false);
    for (const f of L.FUNKTIONEN) { expect(L.darfFunktion(f), f).toBe(true); expect(L.gesperrtFunktion(f), f).toBe(false); }
    expect(L.sperre('decklink')).toBeNull();
  });

  it('duty on, no licence: only RTSP, RTMP and the four basic scopes', () => {
    L.setzePflicht(true);
    for (const f of FREE) expect(L.darfFunktion(f), f).toBe(true);
    for (const f of PRO) expect(L.gesperrtFunktion(f), f).toBe(true);
    expect(L.sperre('srt')).toMatchObject({ code: 'lizenz.pro', params: { funktion: 'srt' } });
  });

  it('a locked input does not start: the source and its URL stay, the card says why', async () => {
    L.setzePflicht(true);
    const s = new Source('stream', 'SRT');
    s.connectStream('srt://host:9000', 'ws://127.0.0.1:1');
    expect(s.status).toBe('error');
    expect(s.url).toBe('srt://host:9000');
    expect(s.message).toMatch(/Pro/);
    const p = new Source('pattern', 'T');
    await p.startPattern();
    expect(p.status).toBe('error');
  });

  it('typos in function names throw', () => {
    expect(() => L.darfFunktion('decklnk')).toThrow();
  });

  it('inputs: RTSP and RTMP are Free, every other input of the bridge is Pro', () => {
    const map: Record<string, string> = {
      'rtsp://cam/1': 'rtsp', 'rtsps://cam/1': 'rtsp', 'RTMP://srv/live': 'rtmp', 'rtmps://srv/live': 'rtmp',
      'srt://host:9000': 'srt', 'udp://239.1.1.1:5000': 'srt', 'https://x/hls.m3u8': 'srt',
      'decklink:0': 'decklink', 'aja:1': 'aja', 'ndi:STUDIO (Cam 1)': 'ndi', 'st2110:in1': 'st2110',
      'device:avfoundation:FaceTime': 'kamera', 'audio:alsa:hw0': 'kamera', 'wincap:1': 'bildschirm', 'resolve:': 'bildschirm',
      'file:clip.mov': 'datei-16bit', 'folder:stills': 'datei-16bit', 'rec:take/a.mkv': 'aufnahme', 'dolbye:p1:20': 'sdi',
      'test:smpte': 'testbild',
    };
    for (const [u, f] of Object.entries(map)) expect(L.funktionFuerUrl(u), u).toBe(f);
    expect(L.funktionFuerUrl('')).toBeNull();
    L.setzePflicht(true);
    expect(L.sperre(L.funktionFuerUrl('rtsp://cam/1'))).toBeNull();
    expect(L.sperre(L.funktionFuerUrl('rtmp://srv/live'))).toBeNull();
    expect(L.sperre(L.funktionFuerUrl('srt://host:9000'))).not.toBeNull();
  });

  it('sources of the page: kind and route decide', () => {
    expect(L.funktionFuerQuelle({ kind: 'webcam' })).toBe('kamera');
    expect(L.funktionFuerQuelle({ kind: 'screen' })).toBe('bildschirm');
    expect(L.funktionFuerQuelle({ kind: 'file' })).toBe('datei-8bit');
    expect(L.funktionFuerQuelle({ kind: 'file', url: 'file:a.mov' })).toBe('datei-16bit');
    expect(L.funktionFuerQuelle({ kind: 'pattern' })).toBe('testbild');
    expect(L.funktionFuerQuelle({ kind: 'audio', audioMode: 'generator' })).toBe('testbild');
    expect(L.funktionFuerQuelle({ kind: 'stream', url: 'rtsp://x' })).toBe('rtsp');
    expect(L.funktionFuerQuelle({ kind: 'camera' })).toBeNull();
  });

  it('panels: CIE, QC log, matching, SDI and ST 2110 are Pro, the basic scopes stay Free', () => {
    expect(L.funktionFuerScope('cie')).toBe('cie');
    expect(L.funktionFuerScope('qclog')).toBe('qc-log');
    expect(L.funktionFuerScope('match')).toBe('abgleich');
    expect(L.funktionFuerScope('sdi')).toBe('sdi');
    expect(L.funktionFuerScope('ipnet')).toBe('st2110');
    for (const s of ['wf-luma', 'parade', 'vector', 'hist', 'picture']) expect(L.funktionFuerScope(s), s).toBeNull();
  });

  it('a valid licence unlocks Pro; an expired update period or another product does not', async () => {
    L.setzePflicht(true);
    const ok = await L.pruefe(lizenz({}), KEY);
    expect(ok.gueltig).toBe(true);
    L.setzeLizenz(L.PRODUKT, ok);
    for (const f of PRO) expect(L.darfFunktion(f), f).toBe(true);

    const alt = await L.pruefe(lizenz({ ausgestellt: '2019-01-01', updatesBis: '2020-01-01' }), KEY);
    expect(alt.grund).toBe('updates-abgelaufen');
    L.setzeLizenz(L.PRODUKT, alt);
    expect(L.gesperrtFunktion('decklink')).toBe(true);
    expect(L.text(alt, 'de')).toMatch(/verlängere/);

    const fremd = await L.pruefe(lizenz({ produkt: 'lz-loops' }), KEY);
    expect(fremd.grund).toBe('produkt');
    const echtKey = await L.pruefe(lizenz({}));
    expect(echtKey.grund).toBe('schluessel-unbekannt');
  });

  it('licence file of the bridge: stored only when genuine, earlier file kept, read again at start', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lzs-lizenz-'));
    try {
      const kaputt = await einspielen('{"format":"lz-lizenz/1"}', dir, KEY);
      expect(kaputt.gueltig).toBe(false);
      expect(readdirSync(dir)).toEqual([]);
      const a = lizenz({ id: 'L-AAAA0001' }), b = lizenz({ id: 'L-BBBB0002' });
      expect((await einspielen(a, dir, KEY)).gueltig).toBe(true);
      expect((await einspielen(b, dir, KEY)).gueltig).toBe(true);
      expect(readFileSync(join(dir, DATEI), 'utf8').trim()).toBe(b);
      expect(readFileSync(join(dir, 'lizenz-alt-1.lzlizenz'), 'utf8').trim()).toBe(a);
      L.setzeLizenz(L.PRODUKT, undefined);
      const e = await ladeDatei(dir, KEY);
      expect(e?.gueltig).toBe(true);
      expect(status()).toMatchObject({ produkt: 'lz-scopes', pro: true, lizenz: { id: 'L-BBBB0002', updatesBis: '2099-12-31' } });
      // a file the shipped keys do not know stays where it is
      writeFileSync(join(dir, DATEI), lizenz({}));
      expect((await ladeDatei(dir))?.grund).toBe('schluessel-unbekannt');
      expect(statSync(join(dir, DATEI)).size).toBeGreaterThan(0);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('an older licence never replaces a newer one, neither in the bridge nor in the page', async () => {
    L.setzePflicht(true);
    const neu = lizenz({ id: 'L-NEU00001', updatesBis: '2098-12-01' }), laenger = lizenz({ id: 'L-NEU00002', updatesBis: '2099-12-01' });
    // update period over; still valid, but shorter
    const alte = ['2026-01-01', '2097-12-01'].map((updatesBis) => lizenz({ id: 'L-ALT00001', ausgestellt: '2025-01-01', updatesBis }));
    const dir = mkdtempSync(join(tmpdir(), 'lzs-lizenz-'));
    const m = new Map<string, string>();
    const s = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
    try {
      for (const [ort, spiele, gespeichert, kaputt] of [
        ['bridge', (t: string) => einspielen(t, dir, KEY), () => readFileSync(join(dir, DATEI), 'utf8').trim(), () => writeFileSync(join(dir, DATEI), 'broken')],
        ['page', (t: string) => einspielenSeite(t, undefined, s, KEY), () => m.get('lzs.lizenz'), () => m.set('lzs.lizenz', 'broken')],
      ] as const) {
        await spiele(neu);
        for (const alt of alte) {
          const e = await spiele(alt);
          expect(e.lizenz?.id, ort).toBe('L-NEU00001');
          expect(e.behalten, ort).toBe(true);
          expect(L.pro(), ort).toBe(true);
          expect(gespeichert(), ort).toBe(neu);
        }
        // a renewal still replaces it, and an unreadable stored file is not in the way
        expect((await spiele(laenger)).behalten, ort).toBeUndefined();
        expect(gespeichert(), ort).toBe(laenger);
        kaputt();
        expect((await spiele(neu)).gueltig, ort).toBe(true);
        expect(gespeichert(), ort).toBe(neu);
        L.setzeLizenz(L.PRODUKT, undefined);
      }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('LZ_LIZENZPFLICHT and ?lizenzpflicht=1 preview the later behaviour', async () => {
    const old = process.env.LZ_LIZENZPFLICHT;
    process.env.LZ_LIZENZPFLICHT = '1';
    try { await ladeDatei(undefined); expect(L.pflicht()).toBe(true); } finally { if (old === undefined) delete process.env.LZ_LIZENZPFLICHT; else process.env.LZ_LIZENZPFLICHT = old; }
    const mem = new Map<string, string>();
    const s = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
    expect(pflichtVorschau('?lizenzpflicht=1', s)).toBe(true);
    expect(pflichtVorschau('', s)).toBeUndefined();
    s.setItem('lzs.lizenzpflicht', '1');
    expect(pflichtVorschau('', s)).toBe(true);
    expect(pflichtVorschau('?lizenzpflicht=0', s)).toBe(false);
  });

  it('release lock: production key in, test key out, real release date', () => {
    expect(pruefeSchluessel()).toEqual([]);
    expect(L.SCHLUESSEL).not.toHaveProperty('test-1');
    expect(pruefeSchluessel({})).not.toEqual([]);
    expect(pruefeSchluessel({ ...L.SCHLUESSEL, ...TESTSCHLUESSEL })).not.toEqual([]);
    expect(pruefeSchluessel(L.SCHLUESSEL, 'JJJJ-MM-TT')).not.toEqual([]);
  });

  it('every function of the catalogue is asked in the code (or listed here on purpose)', () => {
    // the four basic scopes are Free and never locked: nothing to ask
    const NICHT_ABGEFRAGT = new Set(['waveform', 'parade', 'vektorskop', 'histogramm']);
    const code: string[] = [];
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (n === 'vendor' || n === 'i18n' || n === 'node_modules') continue;
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|mjs|cjs)$/.test(n) && !/\.d\.mts$/.test(n)) code.push(readFileSync(p, 'utf8'));
      }
    };
    for (const d of ['src', 'server', 'electron']) walk(join(__dirname, '..', d));
    const all = code.join('\n');
    const fehlt = L.FUNKTIONEN.filter((f) => !NICHT_ABGEFRAGT.has(f) && !all.includes(`'${f}'`));
    expect(fehlt).toEqual([]);
  });
});
