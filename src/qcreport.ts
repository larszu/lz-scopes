// QC report from the log (#303): a self-contained HTML page (print → PDF, same way as the display
// report in src/calib/report.ts) with header, a summary per check and the table of events.

import { QC_LABELS, QC_TYPES, type QcEvent, type QcType } from './qclog';
import { lang, t } from './i18n';

export interface QcReportMeta {
  source: string; format: string; transfer: string; matrix: string; device: string; version: string;
  /** frame grabs by event id (data URLs), where the app has them */
  shots?: Record<number, string>;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
const worstLow = (ty: QcType) => ty === 'subblack' || ty === 'black' || ty === 'silence';

export interface QcSummaryRow { type: QcType; count: number; totalS: number; worstEvent: QcEvent | null }

/** Count, total duration and worst event per check; checks without events are left out. */
export function qcSummary(events: QcEvent[], now = Date.now()): QcSummaryRow[] {
  return QC_TYPES.map((type) => {
    const list = events.filter((e) => e.type === type);
    let worst: QcEvent | null = null;
    for (const e of list) if (!worst || (worstLow(type) ? e.worst < worst.worst : e.worst > worst.worst)) worst = e;
    return { type, count: list.length, totalS: list.reduce((a, e) => a + ((e.end ?? now) - e.start) / 1000, 0), worstEvent: worst };
  }).filter((r) => r.count > 0);
}

export function qcReportHtml(events: QcEvent[], meta: QcReportMeta, now = Date.now()): string {
  const loc = lang() === 'de' ? 'de-DE' : 'en-GB';
  const when = (ms: number) => new Date(ms).toLocaleString(loc);
  const starts = events.map((e) => e.start), ends = events.map((e) => e.end ?? now);
  const range = events.length ? `${when(Math.min(...starts))} – ${when(Math.max(...ends))}` : '–';
  const sum = qcSummary(events, now);
  const head = [['qcr.source', meta.source], ['qcr.format', meta.format], ['qcr.transfer', meta.transfer], ['qcr.matrix', meta.matrix], ['qcr.range', range], ['qcr.device', meta.device]] as const;
  return `<!doctype html><html lang="${lang()}"><head><meta charset="utf-8"><title>${esc(t('qcr.title'))}</title><style>
body{font:14px system-ui,sans-serif;margin:24px;color:#111}table{border-collapse:collapse;margin:8px 0}td,th{border:1px solid #bbb;padding:3px 8px;text-align:left}
h1{font-size:20px}h2{font-size:16px;margin-top:20px}.bad{color:#b00020}img{max-width:160px;display:block}@media print{button{display:none}}</style></head><body>
<h1>${esc(t('qcr.title'))}</h1>
<table>${head.map(([k, v]) => `<tr><th>${esc(t(k))}</th><td>${esc(v || '–')}</td></tr>`).join('')}<tr><th>LZ Scopes</th><td>${esc(meta.version || '–')}</td></tr></table>
<p><button onclick="print()">${esc(t('qcr.print'))}</button></p>
<h2>${esc(t('qcr.summary'))}</h2>
${sum.length ? `<table><tr><th>${esc(t('qcr.check'))}</th><th>${esc(t('qcr.count'))}</th><th>${esc(t('qcr.total'))}</th><th>${esc(t('qcr.worst'))}</th></tr>${sum.map((r) => `<tr><td>${esc(QC_LABELS[r.type])}</td><td class="bad">${r.count}</td><td>${r.totalS.toFixed(1)} s</td><td>${esc(r.worstEvent?.detail ?? '')}</td></tr>`).join('')}</table>` : `<p>${esc(t('qcr.clean'))}</p>`}
<h2>${esc(t('qcr.events'))}</h2>
<table><tr><th>${esc(t('qcr.time'))}</th><th>TC</th><th>${esc(t('qcr.check'))}</th><th>${esc(t('qcr.duration'))}</th><th>${esc(t('qcr.worst'))}</th><th>${esc(t('qcr.still'))}</th></tr>
${events.map((e) => `<tr><td>${esc(when(e.start))}</td><td>${esc(e.tcStart ?? '–')}</td><td>${esc(QC_LABELS[e.type])}</td><td>${e.end ? `${((e.end - e.start) / 1000).toFixed(2)} s` : esc(t('qcr.active'))}</td><td>${esc(e.detail)}</td><td>${(e.shot ?? meta.shots?.[e.id]) ? `<img alt="" src="${esc((e.shot ?? meta.shots?.[e.id]) as string)}">` : ''}</td></tr>`).join('')}</table>
</body></html>`;
}

/** Body for the bridge's /api/qc/sqlite (server/qcdb.mjs). */
export function qcSqlitePayload(events: QcEvent[], meta: QcReportMeta) {
  return {
    run: { created: new Date().toISOString(), appVersion: meta.version, source: meta.source, format: meta.format, transfer: meta.transfer, matrix: meta.matrix, device: meta.device },
    events: events.map((e) => ({ id: e.id, type: e.type, label: QC_LABELS[e.type], source: e.source, start: e.start, end: e.end, tcStart: e.tcStart, tcEnd: e.tcEnd, worst: e.worst, detail: e.detail })),
  };
}
