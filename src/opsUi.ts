// Operation dialogs (#239): the bridge's event log (server/eventlog.mjs, GET /api/events) and
// the explanation cards per measured value (src/valueCards.ts). Both refresh while they are open.

import { button, checkbox, download, field, h, hint, numberInput, openModal, row, select, table, textInput } from './ui';
import { hasKey, t, type Key } from './i18n';
import { valueCards, type ValueInput } from './valueCards';

interface EventEntry { id: number; t: number; kind: string; source: string; item: string; from: string | null; to: string }

const KINDS = ['flow', 'format', 'audio', 'ptp', 'lock', 'rtp', 'capture'] as const;
/** event types that can start an automatic pcap save (server/autocapture.mjs) */
const TRIGGERS = ['loss', 'gm', 'lock', 'flow', 'format'] as const;

/** GET/PUT /api/events/settings (server/opsConfig.mjs) */
export interface OpsSettings {
  ptpMonitor: boolean; rtpWatch: string;
  snmp: { enabled: boolean; target: string; community: string; oid: string; kinds: string[] };
  autoCapture: { enabled: boolean; triggers: string[]; preS: number; postS: number; minGapS: number };
}
interface OpsStatus { trapsSent: number; trapError: string; autoSaved: number; ptpRunning: boolean; rtpRunning: boolean }
const label = (prefix: string, v: string) => (hasKey(`${prefix}.${v}`) ? t(`${prefix}.${v}` as Key) : v);
const stamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');

/** Settings block of the event log: permanent monitor, SNMP traps, automatic pcap save (#239, #232). */
function settingsSection(http: () => string) {
  const msg = hint('');
  const box = h('div', { class: 'ops-settings' });
  let cur: OpsSettings | null = null;
  const show = (s: OpsSettings, st: OpsStatus | null) => {
    cur = s;
    const ac = s.autoCapture, sn = s.snmp;
    const save = async (patch: Record<string, unknown>) => {
      try {
        const r = await fetch(`${http()}/api/events/settings`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(patch) });
        const j = (await r.json()) as { ok: boolean; error?: string; settings?: OpsSettings; status?: OpsStatus };
        if (j.settings) show(j.settings, j.status ?? null);
        msg.textContent = j.ok ? t('ops.set.saved') : t('ops.set.refused', { error: j.error ?? String(r.status) });
      } catch { msg.textContent = t('ops.ev.noBridge'); }
    };
    box.replaceChildren(
      checkbox(s.ptpMonitor, t('ops.set.ptp'), (v) => void save({ ptpMonitor: v }), t('ops.set.ptpHint'), { 'data-ops': 'ptpMonitor' }),
      field(t('ops.set.rtp'), textInput(s.rtpWatch, (v) => void save({ rtpWatch: v }), { placeholder: '239.0.0.1:5004', mono: true, title: t('ops.set.rtpHint'), attrs: { 'data-ops': 'rtpWatch' } })),
      h('h4', {}, t('ops.set.autoTitle')),
      hint(t('ops.set.autoHint')),
      checkbox(ac.enabled, t('ops.set.autoOn'), (v) => void save({ autoCapture: { enabled: v } }), '', { 'data-ops': 'autoOn' }),
      row(...TRIGGERS.map((k) => checkbox(ac.triggers.includes(k), t(`ops.set.trig.${k}` as Key), (v) => void save({ autoCapture: { triggers: TRIGGERS.filter((x) => (x === k ? v : ac.triggers.includes(x))) } }), '', { 'data-ops': `trig-${k}` }))),
      row(
        field(t('ops.set.pre'), numberInput(ac.preS, (v) => void save({ autoCapture: { preS: v } }), { min: 0, max: 600, clamp: true, attrs: { 'data-ops': 'preS' } })),
        field(t('ops.set.post'), numberInput(ac.postS, (v) => void save({ autoCapture: { postS: v } }), { min: 0, max: 600, clamp: true, attrs: { 'data-ops': 'postS' } })),
        field(t('ops.set.gap'), numberInput(ac.minGapS, (v) => void save({ autoCapture: { minGapS: v } }), { min: 0, max: 3600, clamp: true, attrs: { 'data-ops': 'gapS' } })),
      ),
      h('h4', {}, t('ops.set.snmpTitle')),
      hint(t('ops.set.snmpHint')),
      checkbox(sn.enabled, t('ops.set.snmpOn'), (v) => void save({ snmp: { enabled: v } }), '', { 'data-ops': 'snmpOn' }),
      row(
        field(t('ops.set.snmpTarget'), textInput(sn.target, (v) => void save({ snmp: { target: v } }), { placeholder: '192.0.2.10:162', mono: true, attrs: { 'data-ops': 'snmpTarget' } })),
        field(t('ops.set.snmpCommunity'), textInput(sn.community, (v) => void save({ snmp: { community: v } }), { mono: true, attrs: { 'data-ops': 'snmpCommunity' } })),
      ),
      field(t('ops.set.snmpOid'), textInput(sn.oid, (v) => void save({ snmp: { oid: v } }), { mono: true, attrs: { 'data-ops': 'snmpOid' } })),
      ...(st ? [hint(t('ops.set.status', { traps: st.trapsSent, saved: st.autoSaved, ptp: st.ptpRunning ? t('ops.val.yes') : t('ops.val.no') }) + (st.trapError ? ` · ${st.trapError}` : ''))] : []),
      msg,
    );
  };
  const load = async () => {
    try {
      const r = await fetch(`${http()}/api/events/settings`);
      if (r.ok) { const j = (await r.json()) as { settings: OpsSettings; status: OpsStatus }; show(j.settings, j.status); }
    } catch { /* the list reports a missing bridge */ }
  };
  void load();
  return { el: h('details', { class: 'ops-settings-wrap' }, h('summary', {}, t('ops.set.title')), box), reload: () => (cur ? load() : undefined) };
}

/** Sources → Event log …: everything the bridge noticed, newest first, export as CSV or JSON. */
export function openEventLog(http: () => string) {
  let events: EventEntry[] = [];
  let kind = '';
  let problem = '';
  const status = hint('');
  const list = h('div', { class: 'table-wrap ops-events' });
  const render = () => {
    const shown = events.filter((e) => !kind || e.kind === kind).slice().reverse();
    status.textContent = problem || t('ops.ev.count', { n: shown.length, all: events.length });
    list.replaceChildren(shown.length ? table(shown.map((e) => [
      new Date(e.t).toLocaleTimeString(), label('ops.kind', e.kind), e.source, label('ops.item', e.item),
      e.from === null ? t('ops.ev.first', { to: label('ops.val', e.to) }) : t('ops.ev.change', { from: label('ops.val', e.from), to: label('ops.val', e.to) }),
    ]), { head: [t('ops.ev.time'), t('ops.ev.kind'), t('ops.ev.source'), t('ops.ev.item'), t('ops.ev.value')] }) : hint(problem ? '' : t('ops.ev.empty')));
  };
  const load = async () => {
    try {
      const r = await fetch(`${http()}/api/events`);
      if (!r.ok) { problem = t('ops.ev.denied', { status: r.status }); render(); return; }
      events = ((await r.json()) as { events: EventEntry[] }).events;
      problem = '';
    } catch { problem = t('ops.ev.noBridge'); }
    render();
  };
  const kinds = select('', [['', t('ops.ev.all')], ...KINDS.map((k): [string, string] => [k, label('ops.kind', k)])], (v) => { kind = v; render(); }, t('ops.ev.kind'));
  const timer = window.setInterval(() => void load(), 2000);
  const settings = settingsSection(http);
  openModal({
    title: t('ops.ev.title'), size: 'lg', cls: 'ops',
    body: [hint(t('ops.ev.intro')), row(kinds, status), list, settings.el],
    actions: [
      button(t('ops.ev.csv'), () => { void fetch(`${http()}/api/events?format=csv`).then((r) => r.text()).then((x) => download(`lz-scopes-events-${stamp()}.csv`, x, 'text/csv;charset=utf-8')).catch(() => {}); }),
      button(t('ops.ev.json'), () => download(`lz-scopes-events-${stamp()}.json`, JSON.stringify(events, null, 2), 'application/json')),
      button(t('ops.ev.clear'), () => { void fetch(`${http()}/api/events`, { method: 'DELETE' }).then(() => load()).catch(() => {}); }),
    ],
    onClose: () => clearInterval(timer),
  });
  void load();
}

/** Help → Measured values explained …: one card per value of the current source. */
export function openValueCards(input: () => { name: string; values: ValueInput } | null) {
  const body = h('div', { class: 'ops-cards' });
  const head = hint('');
  const render = () => {
    const cur = input();
    if (!cur) { head.textContent = t('ops.vc.noSource'); body.replaceChildren(); return; }
    head.textContent = t('ops.vc.for', { name: cur.name });
    const cards = valueCards(cur.values);
    // details that are open stay open across refreshes
    const open = new Set([...body.querySelectorAll<HTMLDetailsElement>('details[open]')].map((d) => d.dataset.id));
    body.replaceChildren(...(cards.length ? cards.map((c) => h('details', { class: 'ops-card', 'data-id': c.id, open: open.has(c.id) },
      h('summary', {}, h('strong', {}, c.name), ' ', h('span', { class: 'ops-value' }, c.value)),
      h('p', {}, c.what),
      h('p', { class: 'ops-formula' }, c.formula),
      h('p', { class: 'hint' }, t('ops.vc.source', { source: c.source })))) : [hint(t('ops.vc.none'))]));
  };
  const timer = window.setInterval(render, 500);
  openModal({ title: t('ops.vc.title'), size: 'md', cls: 'ops', body: [hint(t('ops.vc.intro')), head, body], onClose: () => clearInterval(timer) });
  render();
}
