// Companion modules (#274): load a module the user installed himself, set its config, see what it
// offers (actions, variables, feedbacks) and map the shading parameters onto it. Opened from the
// Touch Shading bar when the route "Companion modules" is chosen.

import { button, checkbox, disclosure, field, h, hint, numberInput, openModal, select, table, textInput, type Kid, type Modal } from '../ui';
import { t, type Key } from '../i18n';
import { SHADING_PARAMS, TEMPLATES, cleanMapping, isTrigger, staleActions, templateFor, type Mapping, type OptionDef, type ShadingParam } from './companion';
import { companionApi, type CompanionLink, type CompanionSnapshot } from './companionLink';

interface Desktop { companionFolder?: () => Promise<string | null> }
const desktop = () => (window as unknown as { lzsDesktop?: Desktop }).lzsDesktop;

export const paramLabel = (p: ShadingParam) => t(`companion.param.${p}` as Key);

/** Status sentence of a connection. */
function statusText(c: CompanionSnapshot): string {
  if (c.state === 'failed') return t('companion.failed', { error: c.error });
  if (c.state !== 'running') return t(`companion.state.${c.state}` as Key);
  const s = c.status.status;
  return `${t('companion.running')}${s && s !== 'unknown' ? ` · ${s}${c.status.message ? ` (${c.status.message})` : ''}` : ''}`;
}

/** Input for one config field of the module (the common types; others are shown, not edited). */
function configInput(f: OptionDef & { tooltip?: string }, value: unknown, set: (v: unknown) => void): Kid {
  const attrs = { 'data-cm-config': f.id };
  if (f.type === 'number') return numberInput(typeof value === 'number' ? value : '', set, { min: f.min, max: f.max, attrs });
  if (f.type === 'checkbox') return checkbox(!!value, '', set, f.tooltip ?? '', attrs);
  if (f.type === 'dropdown' && f.choices) return select(String(value ?? f.default ?? ''), f.choices.map((c) => [String(c.id), c.label] as [string, string]), (v) => set(f.choices!.find((c) => String(c.id) === v)?.id ?? v), f.tooltip ?? '', attrs);
  if (f.type === 'textinput') return textInput(String(value ?? ''), set, { live: true, mono: true, title: f.tooltip, attrs });
  return h('span', { class: 'hint' }, f.type === 'static-text' ? String((f as { value?: unknown }).value ?? '') : t('companion.fieldType', { type: f.type }));
}

export function openCompanionDialog(link: CompanionLink, base: string, onTarget?: (cameraNumber: number) => void): Modal {
  let path = '', npm = '', note = '', busy = false, modulesDir = '';
  let open: string | null = null;
  /** edits not yet sent: config and mapping of the open connection */
  let draftConfig: Record<string, unknown> = {};
  let draft: Mapping | null = null;
  let tplCamera = 1;
  const m = openModal({ title: t('companion.title'), id: 'companion', cls: 'companion', size: 'lg', sticky: true });

  const run = async (f: () => Promise<unknown>) => {
    busy = true; note = ''; render();
    try { await f(); } catch (e) { note = (e as Error).message; }
    busy = false;
    await link.poll();
    render();
  };

  const load = () => run(async () => {
    const r = await companionApi<{ connection: CompanionSnapshot }>(base, 'load', path.trim() ? { path: path.trim() } : { npm: npm.trim() });
    open = r.connection.id; draft = null; draftConfig = {};
    // a known camera module gets its template straight away (still editable, saved only on request)
    const tpl = templateFor(r.connection.module.id);
    if (tpl) draft = tpl.mapping(1);
  });

  const editor = (c: CompanionSnapshot, n: number): HTMLElement => {
    const mapping = draft ?? cleanMapping(c.mapping);
    draft = mapping;
    const cfg = { ...c.config, ...draftConfig };
    const cfgRows = c.configFields.map((f) => field(String(f.label ?? f.id), configInput(f, cfg[f.id], (v) => { draftConfig[f.id] = v; })));
    const actionChoices: [string, string][] = [['', '—'], ...c.actions.map((a) => [a.id, a.name] as [string, string])];
    const varChoices: [string, string][] = [['', '—'], ...c.variables.map((v) => [v.id, `${v.name} (${v.id})`] as [string, string])];
    const stale = staleActions(mapping, c.actions);
    const rows = SHADING_PARAMS.map((p) => {
      const pm = mapping.params[p] ?? {};
      const set = (patch: Partial<typeof pm>) => { mapping.params[p] = { ...mapping.params[p], ...patch }; render(); };
      const def = c.actions.find((a) => a.id === pm.action);
      const valueOptions = (def?.options ?? []).filter((o) => o.type === 'number' || o.type === 'dropdown' || o.type === 'checkbox');
      const actionSel = select(pm.action ?? '', actionChoices, (v) => set({ action: v || undefined, option: (c.actions.find((a) => a.id === v)?.options ?? []).find((o) => o.type === 'number' || o.type === 'dropdown')?.id }), '', { 'data-cm-map': `${p}-action` });
      const optionSel = isTrigger(p) ? h('span', { class: 'hint' }, t('companion.trigger'))
        : select(pm.option ?? '', [['', '—'], ...valueOptions.map((o) => [o.id, o.label ?? o.id] as [string, string])], (v) => set({ option: v || undefined }), '', { 'data-cm-map': `${p}-option` });
      const varSel = isTrigger(p) ? null : select(pm.variable ?? '', varChoices, (v) => set({ variable: v || undefined }), t('companion.readbackTitle'), { 'data-cm-map': `${p}-variable` });
      const val = pm.variable ? c.variables.find((v) => v.id === pm.variable)?.value : undefined;
      return [paramLabel(p), actionSel, optionSel, varSel ?? '', stale.includes(p) ? h('span', { class: 'cam-err' }, t('companion.stale')) : val !== undefined ? h('span', { class: 'hint' }, String(val)) : ''];
    });
    const tpl = templateFor(c.module.id);
    return h('div', { class: 'cam-editor', 'data-cm-editor': c.id },
      h('h3', {}, t('companion.config')),
      ...(cfgRows.length ? cfgRows : [hint(t('companion.noConfig'))]),
      h('div', { class: 'row' }, button(t('companion.applyConfig'), () => { const cfgNow = draftConfig; void run(async () => { await companionApi(base, 'config', { id: c.id, config: cfgNow }); draftConfig = {}; }); }, { variant: 'primary', disabled: busy, attrs: { 'data-cm-apply': '' } })),
      h('h3', {}, t('companion.mapping')),
      hint(t('companion.mappingHint')),
      h('div', { class: 'row' },
        select(mapping.template ?? '', [['', t('companion.noTemplate')], ...TEMPLATES.map((x) => [x.id, x.label] as [string, string])], (v) => {
          const x = TEMPLATES.find((y) => y.id === v);
          draft = x ? x.mapping(tplCamera) : { params: {} };
          render();
        }, t('companion.templateTitle'), { 'data-cm-template': '' }),
        field(t('companion.cameraNo'), numberInput(mapping.camera ?? tplCamera, (v) => { tplCamera = Math.max(1, Math.round(v)); mapping.camera = tplCamera; }, { min: 1, max: 99, size: 's' }))),
      tpl ? hint(t('companion.templateSource', { source: tpl.source })) : null,
      table(rows, { head: [t('companion.param'), t('companion.action'), t('companion.option'), t('companion.readback'), ''], cls: 'cm-map' }),
      h('div', { class: 'row' },
        button(t('companion.saveMapping'), () => { const mp = mapping; void run(async () => { await companionApi(base, 'mapping', { id: c.id, mapping: mp }); draft = null; }); }, { variant: 'primary', disabled: busy, attrs: { 'data-cm-save-map': '' } }),
        button(t('companion.sendNeutral'), () => { if (!link.sendNeutral(n)) note = link.lastError; else note = ''; render(); }, { title: t('companion.sendNeutralTitle'), disabled: busy || !!draft && JSON.stringify(draft) !== JSON.stringify(cleanMapping(c.mapping)), attrs: { 'data-cm-neutral': '' } }),
        onTarget ? button(t('shading.cam.useAsTarget'), () => { onTarget(n); m.close(); }, { title: t('shading.cam.useAsTargetTitle'), attrs: { 'data-cm-target': '' } }) : null),
      disclosure(t('companion.offers', { a: c.actions.length, v: c.variables.length, f: c.feedbacks.length }), [
        h('ul', { class: 'cm-offers' },
          ...c.actions.map((a) => h('li', {}, h('code', {}, a.id), ` ${a.name}`)),
          ...c.variables.map((v) => h('li', {}, h('code', {}, `$(${c.module.id}:${v.id})`), ` ${v.name}${v.value !== undefined ? ` = ${String(v.value)}` : ''}`)),
          ...c.feedbacks.map((f) => h('li', {}, h('code', {}, f.id), ` ${f.name} (${f.type})`))),
      ]),
      disclosure(t('companion.log'), [h('pre', { class: 'cm-log' }, c.log.map((l) => `${l.level}: ${l.message}`).join('\n'))]));
  };

  const render = () => {
    const rows: Kid[] = [hint(t('companion.intro'))];
    const list = link.connections;
    if (list.length) {
      rows.push(h('ul', { class: 'cam-list' }, ...list.map((c, i) => h('li', { class: 'cam-row', 'data-cm-row': c.id },
        h('span', { class: 'dot', 'data-status': c.state === 'running' ? 'live' : c.state === 'failed' ? 'error' : 'idle' }),
        h('span', { class: 'cam-name' }, `${i + 1} · ${c.label}`),
        h('span', { class: 'hint' }, `${c.module.name}${c.module.version ? ` ${c.module.version}` : ''} · ${statusText(c)}`),
        h('span', { class: 'cam-actions' },
          button(open === c.id ? t('companion.close') : t('companion.setup'), () => { open = open === c.id ? null : c.id; draft = null; draftConfig = {}; render(); }, { small: true, attrs: { 'data-cm-open': c.id } }),
          button(t('companion.restart'), () => { void run(() => companionApi(base, 'restart', { id: c.id })); }, { small: true, variant: 'ghost', disabled: busy }),
          button(t('shading.cam.remove'), () => { void run(async () => { await companionApi(base, 'unload', { id: c.id }); if (open === c.id) open = null; }); }, { small: true, variant: 'ghost', disabled: busy }))))));
      const i = list.findIndex((c) => c.id === open);
      if (i >= 0) rows.push(editor(list[i], i + 1));
    } else rows.push(hint(t('companion.empty')));
    const pick = desktop()?.companionFolder;
    rows.push(h('div', { class: 'cam-editor', 'data-cm-load-form': '' },
      h('h3', {}, t('companion.load')),
      field(t('companion.folder'), textInput(path, (v) => { path = v; }, { live: true, mono: true, placeholder: t('companion.folderPlaceholder'), attrs: { 'data-cm-path': '' } }),
        pick ? button(t('companion.pick'), () => { void pick().then((p) => { if (p) { path = p; render(); } }); }, { small: true }) : null),
      field(t('companion.npm'), textInput(npm, (v) => { npm = v; }, { live: true, mono: true, placeholder: 'companion-module-…', attrs: { 'data-cm-npm': '' } })),
      hint(t('companion.npmHint', { dir: modulesDir || '…' })),
      note ? h('p', { class: 'cam-err', role: 'alert', 'data-cm-note': '' }, note) : null,
      button(busy ? t('companion.busy') : t('companion.loadButton'), () => { void load(); }, { variant: 'primary', disabled: busy, attrs: { 'data-cm-load': '' } })));
    m.setBody(...rows);
  };

  // re-render on news from the server, but not while someone types into the open editor
  const off = link.subscribe(() => { if (!m.dlg.contains(document.activeElement) || document.activeElement === m.dlg || (document.activeElement as HTMLElement)?.tagName === 'BUTTON') render(); });
  m.dlg.addEventListener('close', off);
  void companionApi<{ modulesDir: string }>(base, '').then((j) => { modulesDir = j.modulesDir; render(); }, () => {});
  render();
  return m;
}
