import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lanAddresses, phoneInfo, phonePage } from '../server/phone.mjs';
import { qrMatrix } from '../src/greenscreen/qr';
import { PICTURE_ENTRIES } from '../src/graticule';
import { SAFE_ZONES, ZONE_MODES, deliveryWindow, isZoneMode, letterboxBars, validateZones, zoneRectIn } from '../src/greenscreen/zones';

describe('safe zones (#284)', () => {
  it('the shared file is valid and has the three formats with their masks', () => {
    expect(validateZones(SAFE_ZONES)).toBe('');
    expect(Object.keys(SAFE_ZONES.formats)).toEqual(['9:16', '4:5', '1:1']);
    for (const f of Object.values(SAFE_ZONES.formats)) {
      const kinds = new Set(f.rects.map((r) => r.kind));
      expect(kinds).toEqual(new Set(['ui', 'margin', 'caption']));
      expect(f.rects.some((r) => r.id === 'top') && f.rects.some((r) => r.id === 'bottom') && f.rects.some((r) => r.id === 'rail')).toBe(true);
    }
  });
  it('the file the Resolve tool reads is the very same file the app imports', () => {
    const disk = JSON.parse(readFileSync(new URL('../public/safe-zones.json', import.meta.url), 'utf8'));
    expect(disk).toEqual(SAFE_ZONES);
  });
  it('captions sit clear of the platform controls', () => {
    for (const [k, f] of Object.entries(SAFE_ZONES.formats)) {
      const cap = f.rects.find((r) => r.kind === 'caption')!;
      for (const ui of f.rects.filter((r) => r.kind === 'ui')) {
        const hit = cap.x < ui.x + ui.w && cap.x + cap.w > ui.x && cap.y < ui.y + ui.h && cap.y + cap.h > ui.y;
        expect(hit, `${k}: captions overlap ${ui.id}`).toBe(false);
      }
    }
  });
  it('validation names the first problem', () => {
    expect(validateZones(null)).not.toBe('');
    expect(validateZones({ version: 1, formats: { '9:16': { aspect: [9, 0], rects: [] } } })).toContain('aspect');
    expect(validateZones({ version: 1, formats: { x: { aspect: [1, 1], rects: [{ id: 'a', kind: 'ui', x: 0.9, y: 0, w: 0.5, h: 0.1 }] } } })).toContain('box');
    expect(validateZones({ version: 1, formats: { x: { aspect: [1, 1], rects: [{ id: 'a', kind: 'nope', x: 0, y: 0, w: 0.5, h: 0.1 }] } } })).toContain('kind');
  });
  it('a 16:9 picture shows the centre crop for 9:16, a 4:3 one for 1:1', () => {
    const w = deliveryWindow({ x: 0, y: 0, w: 1920, h: 1080 }, SAFE_ZONES.formats['9:16']);
    expect(w.h).toBe(1080);
    expect(w.w).toBeCloseTo(607.5, 6);
    expect(w.x).toBeCloseTo((1920 - 607.5) / 2, 6);
    const sq = deliveryWindow({ x: 10, y: 20, w: 400, h: 300 }, SAFE_ZONES.formats['1:1']);
    expect(sq).toEqual({ x: 60, y: 20, w: 300, h: 300 });
    // a picture narrower than the format is cut top and bottom
    const t = deliveryWindow({ x: 0, y: 0, w: 900, h: 2000 }, SAFE_ZONES.formats['4:5']);
    expect(t.w).toBe(900);
    expect(t.h).toBeCloseTo(1125, 6);
    expect(t.y).toBeCloseTo((2000 - 1125) / 2, 6);
  });
  it('zone rects map into the window', () => {
    const win = { x: 100, y: 0, w: 200, h: 400 };
    expect(zoneRectIn(win, { id: 'a', kind: 'ui', x: 0.5, y: 0.25, w: 0.5, h: 0.5 })).toEqual({ x: 200, y: 100, w: 100, h: 200 });
  });
  it('letterbox bars: 16:9 for 2.39:1 gets top and bottom bars, 4:3-wide ratios side bars', () => {
    const [a, b] = letterboxBars({ x: 0, y: 0, w: 1920, h: 1080 }, 2.39);
    expect(a.h).toBeCloseTo((1080 - 1920 / 2.39) / 2, 6);
    expect(b.y + b.h).toBeCloseTo(1080, 6);
    expect(letterboxBars({ x: 0, y: 0, w: 1920, h: 1080 }, 1920 / 1080)).toEqual([]);
    const [l] = letterboxBars({ x: 0, y: 0, w: 1920, h: 1080 }, 1);
    expect(l.w).toBeCloseTo(420, 6);
  });
  it('the overlays are own entries under Picture', () => {
    for (const m of ['zone916', 'zone45', 'zone11', 'thirds', 'letterbox'] as const) {
      expect(PICTURE_ENTRIES).toContain(m);
      expect(isZoneMode(m)).toBe(true);
    }
    expect(ZONE_MODES.zone916).toBe('9:16');
    expect(isZoneMode('normal')).toBe(false);
  });
});

describe('QR code', () => {
  it('has the finder patterns in three corners and fits a phone URL in a small version', () => {
    const m = qrMatrix('http://192.0.2.10:4192/phone?fmt=9%3A16&out=scopes');
    const n = m.length;
    expect((n - 17) % 4).toBe(0);
    expect(n).toBeLessThanOrEqual(45);
    const finder = (r: number, c: number) => {
      for (let i = 0; i < 7; i++) for (let j = 0; j < 7; j++) {
        const ring = Math.max(Math.abs(i - 3), Math.abs(j - 3));
        expect(m[r + i][c + j], `finder ${r},${c} at ${i},${j}`).toBe(ring !== 2);
      }
    };
    finder(0, 0); finder(0, n - 7); finder(n - 7, 0);
  });
  it('different text, different code', () => {
    expect(qrMatrix('a')).not.toEqual(qrMatrix('b'));
  });
});

describe('phone page of the bridge', () => {
  const ifaces = [{ name: 'en0', address: '192.0.2.20' }, { name: 'en5', address: '198.51.100.7' }];
  it('names the network a phone is in before virtual switches, tunnels and addresses without DHCP', () => {
    const v4 = (address: string) => [{ family: 'IPv4', internal: false, address }];
    expect(lanAddresses({ utun4: v4('198.51.100.9'), en9: v4('169.254.7.7'), bridge100: v4('192.0.2.129'), en0: v4('192.0.2.10') } as never).map((x: { name: string }) => x.name))
      .toEqual(['en0', 'bridge100', 'utun4', 'en9']);
  });

  it('lists the addresses of non-internal IPv4 interfaces only', () => {
    expect(lanAddresses({
      lo0: [{ family: 'IPv4', internal: true, address: '127.0.0.1' }],
      en0: [{ family: 'IPv6', internal: false, address: 'fe80::1' }, { family: 'IPv4', internal: false, address: '192.0.2.20' }],
    })).toEqual([{ name: 'en0', address: '192.0.2.20' }]);
  });
  it('a bridge on loopback cannot be reached from a phone', () => {
    const i = phoneInfo({ port: 4192, host: '127.0.0.1', outputs: ['scopes'], ifaces });
    expect(i.lan).toBe(false);
    expect(i.urls).toEqual([]);
  });
  it('on 0.0.0.0 every interface gets a URL with format and the first output', () => {
    const i = phoneInfo({ port: 4192, host: '0.0.0.0', outputs: ['scopes', 'b'], fmt: '4:5', ifaces });
    expect(i.lan).toBe(true);
    expect(i.urls.map((u) => u.url)).toEqual(['http://192.0.2.20:4192/phone?fmt=4%3A5&out=scopes', 'http://198.51.100.7:4192/phone?fmt=4%3A5&out=scopes']);
    expect(phoneInfo({ port: 1, host: '198.51.100.7', outputs: [], ifaces }).urls).toHaveLength(1);
    expect(phoneInfo({ port: 1, host: '0.0.0.0', outputs: [], ifaces }).urls[0].url).toBe('http://192.0.2.20:1/phone?fmt=9%3A16');
  });
  it('the page is one document that reads the shared masks and the MJPEG output', () => {
    const html = phonePage('de');
    expect(html).toContain('/safe-zones.json');
    expect(html).toContain('/out/');
    expect(html).toContain('lang="de"');
    expect(phonePage('xx')).toContain('lang="en"');
    expect(html.length).toBeLessThan(12000);
  });
});
