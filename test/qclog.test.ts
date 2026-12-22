import { describe, expect, it } from 'vitest';
import { DEFAULT_QC, QcLog, evaluate, frameFingerprint, toCsv, type QcInput } from '../src/qclog';
import { rgbDecoder } from '../src/ycbcr';

const stats = (o: Partial<{ yMin: number; yMax: number; clip: number }>) => ({
  hist: [], yMin: o.yMin ?? 0.1, yMax: o.yMax ?? 0.9, yAvg: 0.4, rgbAvg: [0.4, 0.4, 0.4] as [number, number, number],
  clipLow: [0, 0, 0], clipHigh: [o.clip ?? 0, 0, 0], samples: 100,
});
const input = (o: Partial<QcInput>): QcInput => ({
  signal: null, stats: stats({}), r103: null, peakDb: null, unchangedMs: 0, freezeApplies: true, ...o });

describe('QC conditions', () => {
  it('detects black frame, clipping, super-white, sub-black, silence and freeze by their thresholds', () => {
    const c = evaluate(input({ stats: stats({ yMax: 0.01 }) }), DEFAULT_QC);
    expect(c.black.on).toBe(true);
    expect(evaluate(input({ stats: stats({ clip: 0.02 }) }), DEFAULT_QC).clip.on).toBe(true);
    expect(evaluate(input({ stats: stats({ clip: 0.001 }) }), DEFAULT_QC).clip.on).toBe(false);
    expect(evaluate(input({ stats: stats({ yMax: 1.09 }) }), DEFAULT_QC).superwhite.on).toBe(true);
    expect(evaluate(input({ stats: stats({ yMin: -0.04 }) }), DEFAULT_QC).subblack.on).toBe(true);
    expect(evaluate(input({ peakDb: -70 }), DEFAULT_QC).silence.on).toBe(true);
    expect(evaluate(input({ peakDb: -20 }), DEFAULT_QC).silence.on).toBe(false);
    expect(evaluate(input({ peakDb: null }), DEFAULT_QC).silence.on).toBe(false); // no sound track: nothing to report
    expect(evaluate(input({ unchangedMs: 2500 }), DEFAULT_QC).freeze.on).toBe(true);
    expect(evaluate(input({ unchangedMs: 2500, freezeApplies: false }), DEFAULT_QC).freeze.on).toBe(false);
  });
});

describe('QC log', () => {
  it('opens an event when a condition starts, keeps the worst value, closes it with duration and time code', () => {
    const log = new QcLog();
    log.update('s1', 'Kamera 1', evaluate(input({ stats: stats({ yMax: 0.015 }) }), DEFAULT_QC), '10:00:00:00', 1000);
    log.update('s1', 'Kamera 1', evaluate(input({ stats: stats({ yMax: 0.005 }) }), DEFAULT_QC), '10:00:00:12', 1500);
    log.update('s1', 'Kamera 1', evaluate(input({}), DEFAULT_QC), '10:00:01:00', 2000);
    expect(log.events).toHaveLength(1);
    const e = log.events[0];
    expect(e.type).toBe('black'); expect(e.start).toBe(1000); expect(e.end).toBe(2000);
    expect(e.worst).toBeCloseTo(0.005, 9); expect(e.tcStart).toBe('10:00:00:00'); expect(e.tcEnd).toBe('10:00:01:00');
  });
  it('CSV export with the chosen types', () => {
    const log = new QcLog();
    log.update('s1', 'Cam "A"', evaluate(input({ stats: stats({ yMax: 0.01, clip: 0.5 }) }), DEFAULT_QC), null, 0);
    const csv = toCsv(log.events, ['black']);
    expect(csv.split('\n')).toHaveLength(2);
    expect(csv).toContain('"Cam ""A"""');
    expect(csv).toContain(';black;');
  });
  it('frame fingerprint changes with the picture', () => {
    const a = new Float32Array(32 * 32 * 4).fill(0.2), b = a.slice(); b[(17 * 32 + 17) * 4] = 0.9;
    const d = rgbDecoder(1);
    expect(frameFingerprint(a, 32, 32, d)).toBe(frameFingerprint(a.slice(), 32, 32, d));
    expect(frameFingerprint(a, 32, 32, d)).not.toBe(frameFingerprint(b, 32, 32, d));
  });
});

describe('QC metrics of the bridge (#202)', () => {
  it('TOUT, VREP and the broadcast range trip at their thresholds', () => {
    const under = evaluate(input({ signal: { tout: 0.0001, vrep: 0.001, brng: 0.001 } }), DEFAULT_QC);
    expect(under.tout.on).toBe(false);
    expect(under.vrep.on).toBe(false);
    expect(under.brng.on).toBe(false);
    const over = evaluate(input({ signal: { tout: 0.01, vrep: 0.2, brng: 0.3 } }), DEFAULT_QC);
    expect(over.tout.on).toBe(true);
    expect(over.vrep.on).toBe(true);
    expect(over.brng.on).toBe(true);
    expect(over.brng.detail).toContain('30');
  });

  it('without the metrics the conditions simply do not hold', () => {
    const c = evaluate(input({ signal: null }), DEFAULT_QC);
    for (const k of ['tout', 'vrep', 'brng'] as const) {
      expect(c[k].on).toBe(false);
      expect(c[k].detail).toBe('');
    }
  });
});

import { qcReportHtml, qcSummary, qcSqlitePayload } from '../src/qcreport';
import { buildQcDb } from '../server/qcdb.mjs';
import { DatabaseSync } from 'node:sqlite';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

describe('QC report and SQLite (#303)', () => {
  const ev = (id: number, type: 'clip' | 'black', start: number, end: number | null, worst: number) =>
    ({ id, type, source: 'cam <1>', sourceId: 's1', start, end, tcStart: '01:00:00:00', tcEnd: null, detail: `${worst}`, worst });
  const events = [ev(1, 'clip', 1_000, 3_000, 0.02), ev(2, 'clip', 5_000, 6_000, 0.05), ev(3, 'black', 8_000, null, 0.01)];
  const meta = { source: 'DeckLink', format: '1920×1080', transfer: 'PQ', matrix: 'rec2020', device: 'x', version: '1.0' };

  it('summarises count, duration and worst event per check', () => {
    const s = qcSummary(events, 10_000);
    expect(s.map((r) => [r.type, r.count])).toEqual([['clip', 2], ['black', 1]]);
    expect(s[0].totalS).toBeCloseTo(3);
    expect(s[0].worstEvent?.id).toBe(2);
    expect(s[1].totalS).toBeCloseTo(2);
  });
  it('writes an HTML page with escaped names and the events', () => {
    const h = qcReportHtml(events, meta, 10_000);
    expect(h).toContain('<!doctype html>');
    expect(h).toContain('DeckLink');
    expect((h.match(/<tr><td>[^<]*<\/td><td>01:00:00:00/g) ?? []).length).toBe(3);
  });
  it('stores a run and its events in SQLite with a foreign key', () => {
    const p = qcSqlitePayload(events, meta);
    const buf = buildQcDb(p.run, p.events);
    const f = join(mkdtempSync(join(tmpdir(), 'qct-')), 'a.db'); writeFileSync(f, buf);
    const db = new DatabaseSync(f);
    expect(db.prepare('SELECT event_count AS n, source FROM runs').get()).toMatchObject({ n: 3, source: 'DeckLink' });
    expect(db.prepare("SELECT count(*) AS n FROM events e JOIN runs r ON r.id = e.run_id WHERE e.type = 'clip'").get()).toMatchObject({ n: 2 });
    expect(db.prepare('SELECT duration_s AS d FROM events WHERE no = 1').get()).toMatchObject({ d: 2 });
    db.close();
  });
});

import { checkBlanking, measureEdges } from '../src/blanking';

describe('black bars (#310)', () => {
  const W = 100, H = 60;
  /** picture with a grey field and black bars of the given width (px) at each side */
  const pic = (l: number, t: number, r: number, b: number, level = 128) => {
    const px = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const inside = x >= l && x < W - r && y >= t && y < H - b, i = (y * W + x) * 4;
      px[i] = px[i + 1] = px[i + 2] = inside ? level : 0; px[i + 3] = 255;
    }
    return { px, w: W, h: H, decode: rgbDecoder(255) };
  };
  const ex = { l: 0, t: 0, r: 0, b: 0, tol: 0.005 };
  const check = (f: ReturnType<typeof pic>, e = ex) => checkBlanking({ edges: measureEdges(f), srcW: 1920, srcH: 1080 }, e);

  it('measures letterbox and pillarbox per side', () => {
    const e = measureEdges(pic(0, 6, 0, 6));
    expect(e.t).toBeCloseTo(0.1); expect(e.b).toBeCloseTo(0.1); expect(e.l).toBe(0); expect(e.full).toBe(false);
    const p = measureEdges(pic(10, 0, 20, 0));
    expect(p.l).toBeCloseTo(0.1); expect(p.r).toBeCloseTo(0.2);
  });
  it('reports unexpected bars with edge and source pixels', () => {
    const r = check(pic(0, 6, 0, 0));
    expect(r.on).toBe(true);
    expect(r.detail).toBe('T 108 px');
    expect(check(pic(10, 0, 20, 0)).detail).toBe('L 192 px · R 384 px');
  });
  it('an expected border plus tolerance does not alarm, a bigger one does', () => {
    expect(check(pic(0, 6, 0, 6), { ...ex, t: 0.1, b: 0.1 }).on).toBe(false);
    expect(check(pic(0, 9, 0, 6), { ...ex, t: 0.1, b: 0.1 }).on).toBe(true);
  });
  it('a clean picture and a complete black frame are no bars (the black check owns the latter)', () => {
    expect(check(pic(0, 0, 0, 0)).on).toBe(false);
    const full = measureEdges(pic(0, 0, 0, 0, 0));
    expect(full.full).toBe(true);
    expect(check(pic(0, 0, 0, 0, 0)).on).toBe(false);
  });
  it('does not turn a full-frame fade to black into four borders', () => {
    for (const level of [128,64,32,12,8,6,5,4,0]) expect(check(pic(0,0,0,0,level)).on).toBe(false);
  });
  it('feeds the QC log as its own event type', () => {
    const c = evaluate(input({ blanking: { edges: measureEdges(pic(0, 6, 0, 0)), srcW: 1920, srcH: 1080 } }), DEFAULT_QC);
    expect(c.bars.on).toBe(true);
    const log = new QcLog();
    log.update('s', 'cam', c, '10:00:00:00', 1000);
    log.update('s', 'cam', evaluate(input({}), DEFAULT_QC), '10:00:01:00', 3000);
    expect(log.events[0]).toMatchObject({ type: 'bars', detail: 'T 108 px', tcStart: '10:00:00:00', tcEnd: '10:00:01:00' });
  });
});

describe('QC event stills (#303, #310)', () => {
  it('takes one still when an event opens, not on every check', () => {
    const log = new QcLog();
    let n = 0;
    const on = evaluate(input({ stats: stats({ clip: 0.5 }) }), DEFAULT_QC);
    log.update('s', 'cam', on, null, 1000, () => { n++; return 'data:image/jpeg;base64,x'; });
    log.update('s', 'cam', on, null, 1250, () => { n++; return 'y'; });
    expect(n).toBe(1);
    expect(log.events[0].shot).toBe('data:image/jpeg;base64,x');
  });
});
