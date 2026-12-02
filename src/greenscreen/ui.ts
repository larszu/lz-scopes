// Settings of the Green Screen panel (#283) and of the safe-zone overlays (#284, phone page + QR).

import { button, checkbox, colour, field, h, hint, select, slider, type Kid } from '../ui';
import { t } from '../i18n';
import type { Source } from '../sources';
import { GS_VIEWS, gsImageName, gsScaleOf, setGsImage, type GsPanel, type GsView } from './panel';
import { DEFAULT_GS } from './core';
import { qrCanvas } from './qr';
import { SAFE_ZONES, ZONE_MODES } from './zones';
import type { PictureMode } from '../renderer';

export interface GsHost {
  /** change the panel's settings; `rebuild` redraws the settings form too */
  set: (patch: Partial<GsPanel>, rebuild?: boolean) => void;
  /** all video sources (the comparison picks from them) */
  sources: Source[];
  /** http base of the bridge */
  http: () => string;
}

const MAX_CAMS = 8;

export function gsSettingsRows(g: GsPanel | undefined, host: GsHost): HTMLElement[] {
  const view: GsView = g?.view ?? 'heat';
  const rows: HTMLElement[] = [];
  const row = (label: string, ...kids: Kid[]) => rows.push(field(label, ...kids));
  row(t('gs.view'), select(view, GS_VIEWS.map((v) => [v, t(`gs.view.${v}`)] as [string, string]), (v) => host.set({ view: v as GsView }, true)));
  row(t('gs.kind'), select(g?.kind ?? DEFAULT_GS.kind, [['green', t('gs.kind.green')], ['blue', t('gs.kind.blue')]], (v) => host.set({ kind: v as 'green' | 'blue' }, true)));
  row(t('gs.tol'), slider(g?.tol ?? DEFAULT_GS.tol, (v) => host.set({ tol: v }), { min: 0.05, max: 0.8, step: 0.01, reset: DEFAULT_GS.tol, number: true, title: t('gs.tolTitle') }));
  row(t('gs.soft'), slider(g?.soft ?? DEFAULT_GS.soft, (v) => host.set({ soft: v }), { min: 0.02, max: 0.8, step: 0.01, reset: DEFAULT_GS.soft, number: true, title: t('gs.softTitle') }));
  if (view === 'heat') {
    row(t('gs.basis'), select(g?.chroma ? 'chroma' : 'luma', [['luma', t('gs.basis.luma')], ['chroma', t('gs.basis.chroma')]], (v) => host.set({ chroma: v === 'chroma', scale: undefined }, true), t('gs.basisTitle')));
    const opts: [string, string][] = g?.chroma ? [['0.15', '±15 %'], ['0.3', '±30 %'], ['0.6', '±60 %']] : [['0.5', `±½ ${t('gs.stop')}`], ['1', `±1 ${t('gs.stop')}`], ['2', `±2 ${t('gs.stop')}`]];
    row(t('gs.scale'), select(String(gsScaleOf(g)), opts, (v) => host.set({ scale: Number(v) }), t('gs.scaleTitle')));
  }
  if (view === 'spill' || view === 'compare') row(t('gs.spill'), slider(g?.spill ?? DEFAULT_GS.spill, (v) => host.set({ spill: v }), { min: 0.01, max: 0.3, step: 0.01, reset: DEFAULT_GS.spill, number: true, title: t('gs.spillTitle') }));
  if (view === 'comp') {
    row(t('gs.despill'), checkbox(!!g?.despill, t('gs.despillText'), (v) => host.set({ despill: v }), t('gs.despillTitle')));
    const bg = g?.bg ?? 'colour';
    row(t('gs.bg'), select(bg, [['colour', t('gs.bg.colour')], ['checker', t('gs.bg.checker')], ['gradient', t('gs.bg.gradient')], ['image', t('gs.bg.image')]], (v) => host.set({ bg: v as GsPanel['bg'] }, true)));
    if (bg === 'colour') row(t('gs.bgColour'), colour(g?.bgColour ?? '#3b6ea8', (v) => host.set({ bgColour: v }), '', true));
    if (bg === 'image') {
      const file = h('input', { type: 'file', accept: 'image/*', 'data-gs-image': '' });
      file.onchange = async () => {
        const f = file.files?.[0]; if (!f) return;
        try { setGsImage(await createImageBitmap(f), f.name.slice(0, 60)); } catch { setGsImage(null); }
        host.set({}, true);
      };
      row(t('gs.bgFile'), file, h('span', { class: 'hint' }, gsImageName() || t('gs.bgNone')));
    }
  }
  if (view === 'compare') {
    const video = host.sources.filter((s) => s.kind !== 'audio');
    const chosen = new Set(g?.sources ?? []);
    row(t('tiles.sources'), ...video.map((s) => checkbox(chosen.has(s.id), `${host.sources.indexOf(s) + 1} ${s.name}`, (on) => {
      if (on) chosen.add(s.id); else chosen.delete(s.id);
      host.set({ sources: video.filter((x) => chosen.has(x.id)).map((x) => x.id).slice(0, MAX_CAMS) });
    })));
  }
  rows.push(hint(t(`gs.hint.${view}`)));
  return rows;
}

/** Phone preview: bridge answer → QR code of the phone page of the first interface. */
async function showPhone(box: HTMLElement, host: Pick<GsHost, 'http'>, fmt: string) {
  box.replaceChildren(h('span', { class: 'hint' }, '…'));
  try {
    const r = await fetch(`${host.http()}/api/phone?fmt=${encodeURIComponent(fmt)}`, { signal: AbortSignal.timeout(5000) });
    const info = await r.json() as { lan: boolean; outputs: string[]; urls: { name: string; url: string }[] };
    if (!info.lan) return box.replaceChildren(h('p', { class: 'hint warn' }, t('zone.phone.loopback')));
    if (!info.urls.length) return box.replaceChildren(h('p', { class: 'hint warn' }, t('zone.phone.noNet')));
    const draw = (i: number) => {
      const u = info.urls[i];
      const parts: (HTMLElement | null)[] = [
        info.urls.length > 1 ? select(String(i), info.urls.map((x, k) => [String(k), `${x.name} · ${x.url.replace(/^http:\/\//, '').split('/')[0]}`] as [string, string]), (v) => draw(Number(v))) : null,
        h('div', { class: 'qr', 'data-qr': u.url }, qrCanvas(u.url, 180)),
        h('a', { href: u.url, target: '_blank', rel: 'noopener', class: 'mono' }, u.url),
        h('p', { class: 'hint' }, info.outputs.length ? t('zone.phone.outputs', { names: info.outputs.join(', ') }) : t('zone.phone.noOutput')),
      ];
      box.replaceChildren(...parts.filter((n): n is HTMLElement => !!n));
    };
    draw(0);
  } catch { box.replaceChildren(h('p', { class: 'hint warn' }, t('zone.phone.failed'))); }
}

/** Settings of the safe-zone, thirds and letterbox overlays (picture panel). */
export function zoneSettingsRows(mode: PictureMode, ratio: number | undefined, setRatio: (r: number) => void, host: Pick<GsHost, 'http'>): HTMLElement[] {
  const rows: HTMLElement[] = [];
  const fmt = ZONE_MODES[mode];
  if (mode === 'letterbox') {
    rows.push(field(t('zone.ratio'), select(String(ratio ?? SAFE_ZONES.letterbox.ratios[0]), SAFE_ZONES.letterbox.ratios.map((r) => [String(r), `${r}:1`] as [string, string]), (v) => setRatio(Number(v)))));
  }
  if (fmt) {
    const box = h('div', { class: 'phone-box' });
    rows.push(field(t('zone.phone'), button(t('zone.phone.show'), () => { void showPhone(box, host, fmt); }, { small: true, title: t('zone.phone.title'), attrs: { 'data-phone-qr': '' } })), box, hint(t('zone.hint')));
  }
  return rows;
}
