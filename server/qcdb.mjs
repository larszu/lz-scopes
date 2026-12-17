// QC events as a SQLite file (#303): one row per run in `runs`, the events in `events` with a foreign key.
// Several recordings are evaluated together by ATTACH + INSERT ... SELECT or by querying each file.
// node:sqlite ships with Node 22.13+ (the app runs on Node 24).

import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const QC_DB_SCHEMA = `
CREATE TABLE runs (
  id INTEGER PRIMARY KEY, created TEXT NOT NULL, app_version TEXT, source TEXT, format TEXT, transfer TEXT,
  matrix TEXT, device TEXT, first_event TEXT, last_event TEXT, event_count INTEGER NOT NULL
);
CREATE TABLE events (
  id INTEGER PRIMARY KEY, run_id INTEGER NOT NULL REFERENCES runs(id), no INTEGER, type TEXT NOT NULL, label TEXT,
  source TEXT, start TEXT NOT NULL, end TEXT, duration_s REAL, tc_start TEXT, tc_end TEXT, worst REAL, detail TEXT
);
CREATE INDEX events_run ON events(run_id, type);
PRAGMA user_version = 1;`;

const text = (v, n = 500) => (v == null ? null : String(v).slice(0, n));
const num = (v) => (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);

/** The database file as bytes. `run`: header fields; `events`: times in ms since 1970. */
export function buildQcDb(run, events) {
  const dir = mkdtempSync(join(tmpdir(), 'lzs-qc-'));
  const file = join(dir, 'qc.db');
  try {
    const db = new DatabaseSync(file);
    db.exec(QC_DB_SCHEMA);
    const list = events.slice(0, 100000).filter((e) => Number.isFinite(e.start));
    const iso = (ms) => new Date(ms).toISOString();
    const ends = list.map((e) => (Number.isFinite(e.end) ? e.end : e.start));
    db.prepare('INSERT INTO runs (id, created, app_version, source, format, transfer, matrix, device, first_event, last_event, event_count) VALUES (1,?,?,?,?,?,?,?,?,?,?)')
      .run(text(run.created) ?? new Date().toISOString(), text(run.appVersion, 40), text(run.source), text(run.format), text(run.transfer, 40), text(run.matrix, 40), text(run.device),
        list.length ? iso(Math.min(...list.map((e) => e.start))) : null, list.length ? iso(Math.max(...ends)) : null, list.length);
    const ins = db.prepare('INSERT INTO events (run_id, no, type, label, source, start, end, duration_s, tc_start, tc_end, worst, detail) VALUES (1,?,?,?,?,?,?,?,?,?,?,?)');
    db.exec('BEGIN');
    for (const e of list) {
      const closed = Number.isFinite(e.end);
      ins.run(num(e.id), text(e.type, 20) ?? '', text(e.label), text(e.source, 200), iso(e.start), closed ? iso(e.end) : null,
        closed ? Math.round((e.end - e.start) / 10) / 100 : null, text(e.tcStart, 20), text(e.tcEnd, 20), num(e.worst), text(e.detail));
    }
    db.exec('COMMIT');
    db.close();
    return readFileSync(file);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
