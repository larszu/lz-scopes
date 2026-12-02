// ST 2110 test signal generators of the bridge in the UI (#237): list with start/stop/remove and a
// form for a new one. The generators run in the bridge (server/st2110/generator.mjs, HTTP
// /api/st2110/generators, control commands st2110.gen.*); this dialog only talks to that API.

import type { BridgeUi } from './bridgeInputs';
import { t } from './i18n';
import { button, field, h, hint, openModal, row, select } from './ui';

export interface GenView { id: string; label: string; kind: string; running: boolean; legs: { host: string; port: number }[]; status: { sent: number; late: number; lagUs?: { mean: number; max: number } | null } | null }
export interface GenSpec {
  kind: 'video' | 'audio' | 'anc' | 'sdi'; host: string; port: number; host2?: string; port2?: number;
  format?: string; sampling?: string; depth?: number; packing?: string; signal?: string; channels?: number; fps?: string;
}

const IPV4 = /^(\d{1,3}\.){3}\d{1,3}$/;

/** Form values → POST body (only the fields the kind uses). Throws a translated message when invalid. */
export function genSpec(v: Record<string, string>): GenSpec {
  const kind = (v.kind || 'video') as GenSpec['kind'];
  const [host, portText] = (v.dest ?? '').trim().split(':');
  const port = Number(portText);
  if (!IPV4.test(host ?? '') || !(port >= 1024 && port <= 65535)) throw new Error(t('gen2110.badDest'));
  const out: GenSpec = { kind, host, port };
  if (v.dest2?.trim()) {
    const [h2, p2] = v.dest2.trim().split(':');
    if (!IPV4.test(h2 ?? '')) throw new Error(t('gen2110.badDest'));
    out.host2 = h2; if (p2) out.port2 = Number(p2);
  }
  if (kind === 'video') Object.assign(out, { format: v.format || '1080p25', sampling: v.sampling || 'YCbCr-4:2:2', depth: Number(v.depth) || 10, packing: v.packing || 'row' });
  if (kind === 'audio') Object.assign(out, { signal: v.signal || 'tone', channels: Number(v.channels) || 2 });
  if (kind === 'anc') out.fps = v.fps || '25';
  if (kind === 'sdi') Object.assign(out, { format: v.sdiFormat || '1080p', fps: v.sdiFps || '25' });
  return out;
}

async function api(ui: BridgeUi, path: string, method = 'GET', body?: unknown) {
  const r = await fetch(`${ui.http()}/api/st2110${path}`, { method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }));
  if (!j.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
  return j;
}

/** Dialog "ST 2110 test signals". */
export function openSt2110GenDialog(ui: BridgeUi) {
  const list = h('div', { 'data-gen2110': 'list' });
  const err = h('p', { class: 'hint', 'data-gen2110': 'error' });
  const v: Record<string, string> = { kind: 'video', format: '1080p25', sampling: 'YCbCr-4:2:2', depth: '10', packing: 'row', signal: 'tone', channels: '2', fps: '25', sdiFormat: '1080p', sdiFps: '25' };
  const input = (key: string, placeholder: string, title: string) => h('input', { type: 'text', placeholder, title, 'data-gen2110': key, spellcheck: false, oninput: (e: Event) => { v[key] = (e.target as HTMLInputElement).value; } });
  const sel = (key: string, opts: [string, string][], title = '') => select(v[key], opts, (x) => { v[key] = x; showKind(); }, title, { 'data-gen2110': key });
  const only = (kinds: string[], el: HTMLElement) => { el.dataset.kinds = kinds.join(' '); return el; };
  const kindRows = [
    only(['video'], field(t('gen2110.format'),
      sel('format', ['1080p25', '1080p50', '1080p59.94', '1080i50', '1080i59.94', '720p50', '2160p25', '2160p50', '2160p59.94'].map((f) => [f, f])),
      sel('sampling', [['YCbCr-4:2:2', "Y′CbCr 4:2:2"], ['YCbCr-4:4:4', "Y′CbCr 4:4:4"], ['RGB', 'RGB']]),
      sel('depth', [['8', '8 bit'], ['10', '10 bit'], ['12', '12 bit']]),
      sel('packing', [['row', t('gen2110.packRow')], ['block', t('gen2110.packBlock')]], t('gen2110.packTitle')))),
    only(['audio'], field(t('gen2110.signal'),
      sel('signal', [['tone', t('gen2110.tone')], ['glits', 'GLITS'], ['blits', 'BLITS (5.1)']]),
      sel('channels', ['1', '2', '6', '8', '16', '64'].map((n) => [n, `${n} ch`])))),
    only(['anc'], field(t('gen2110.fps'), sel('fps', ['24', '25', '29.97', '30', '50', '59.94', '60'].map((f) => [f, f.includes('.') ? `${f} DF` : f])))),
    only(['sdi'], field(t('gen2110.format'), sel('sdiFormat', [['1080p', '1080p'], ['720p', '720p']]), sel('sdiFps', [['25', '25'], ['50', '50'], ['60', '60']]))),
  ];
  function showKind() { for (const r of kindRows) r.hidden = !(r.dataset.kinds ?? '').split(' ').includes(v.kind); }
  showKind();
  const refresh = async () => {
    try {
      const j = await api(ui, '/generators');
      const gens = j.generators as GenView[];
      list.replaceChildren(...(gens.length ? gens.map((g) => h('div', { class: 'row', 'data-gen2110-id': g.id },
        h('span', { style: 'flex: 1 1 auto' }, `${g.id} · ${g.label} → ${g.legs.map((l) => `${l.host}:${l.port}`).join(' + ')}`,
          g.status ? h('span', { class: 'hint' }, ` · ${t('gen2110.sent', { n: g.status.sent, late: g.status.late })}`) : ''),
        button(g.running ? t('gen2110.stop') : t('gen2110.start'), () => act(() => api(ui, `/generators/${g.id}`, 'PATCH', { running: !g.running })), { small: true, pressed: g.running, attrs: { 'data-gen2110': g.running ? 'stop' : 'start' } }),
        button(t('gen2110.sdp'), () => window.open(`${ui.http()}/api/st2110/generators/${g.id}.sdp`, '_blank'), { small: true }),
        button(t('gen2110.remove'), () => act(() => api(ui, `/generators/${g.id}`, 'DELETE')), { small: true }))) : [hint(t('gen2110.none'))]));
    } catch (e) { err.textContent = t('gen2110.failed', { reason: (e as Error).message }); }
  };
  const act = async (f: () => Promise<unknown>) => { err.textContent = ''; try { await f(); } catch (e) { err.textContent = t('gen2110.failed', { reason: (e as Error).message }); } await refresh(); };
  const add = () => act(async () => { await api(ui, '/generators', 'POST', genSpec(v)); });
  openModal({
    title: t('gen2110.title'), size: 'md',
    body: [
      hint(t('gen2110.intro')),
      list,
      field(t('gen2110.kind'), sel('kind', [['video', 'ST 2110-20'], ['audio', 'ST 2110-30'], ['anc', t('gen2110.anc')], ['sdi', 'ST 2022-6']])),
      field(t('gen2110.dest'), input('dest', '239.100.0.1:5004', t('gen2110.destTitle'))),
      field(t('gen2110.dest2'), input('dest2', t('st2110.optional'), t('gen2110.dest2Title'))),
      ...kindRows,
      row(button(t('gen2110.add'), add, { variant: 'primary', attrs: { 'data-gen2110': 'add' } })),
      err,
      hint(t('gen2110.pacing')),
    ],
  });
  void refresh();
}
