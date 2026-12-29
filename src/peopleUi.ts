// #414. The assignment dialog never talks to a camera. Confirmation selects
// measurement boxes. Anonymous detector tracks are not production IDs.
import { t } from './i18n';
import { button, checkbox, field, h, hint, openModal, row, select, type Option } from './ui';
import { applyPeople, isPeople, production, resetPeople, setTrackingMode, validPeopleFrame } from './peopleTracking';
import { eraseProject, loadProject, projectRevision, projects, saveProject } from './peopleProject';
import type { Source } from './sources';
import type { TrackingState } from './productionPeople';

const personName = (id: number) => t('panel.people.person', { id });
const stateName = (state: TrackingState) => t(`panel.people.${state}`);
let activeProject: ReturnType<typeof projectRevision> | undefined;

/** Remove expired ciphertext on startup and while this page is open. The
 * production data in memory are never implicitly saved. */
export function initPeople(sources: Source[], refresh: () => void) {
  const clean = () => {
    try {
      const saved = projects(localStorage);
      if (!activeProject || (saved.includes(activeProject.id) && activeProject.current())) return;
    } catch { if (!activeProject) return; }
    // Never keep a deleted, replaced or inaccessible project unlocked.
    activeProject = undefined;
    resetPeople(sources);
    document.querySelector<HTMLDialogElement>('#production-people')?.close();
    refresh();
  };
  clean();
  let timer = setInterval(clean, 60_000);
  window.addEventListener('storage', () => { if (activeProject) clean(); });
  window.addEventListener('pageshow', e => {
    if (e.persisted) { clean(); refresh(); timer = setInterval(clean, 60_000); }
  });
  window.addEventListener('pagehide', () => {
    clearInterval(timer);
    activeProject = undefined;
    resetPeople(sources);
    document.querySelector<HTMLDialogElement>('#production-people')?.close();
  });
}

export function stopPeople(sources: Source[], refresh: () => void) {
  production.stop();
  sources.forEach(applyPeople);
  refresh();
}

export function openPeople(s: Source, sources: Source[], refresh: () => void, track?: number) {
  if (document.getElementById('production-people')) return;
  const notice = h('p', { class: 'hint', role: 'status' });
  const list = h('div', { class: 'stack', 'data-people-list': '' });
  const assignment = h('div', { class: 'stack' });
  const password = h('input', { type: 'password', autocomplete: 'off', minlength: 12, maxlength: 256, 'aria-label': t('panel.people.pass') });
  const ids = h('div', {});
  let selected = activeProject?.id ?? '';
  let consent = false, busy = false, last = '', edits = 0;
  const allow = checkbox(false, t('panel.people.consent'), value => { consent = value; edits++; });
  const showProjects = () => {
    let names: string[] = [];
    try { names = projects(localStorage); } catch { /* session only */ }
    if (!names.includes(selected)) selected = '';
    const options: Option[] = [['', t('panel.people.choose')], ...names.map(id => [id, id] as const)];
    ids.replaceChildren(field(t('panel.people.saved'), select(selected, options, value => {
      edits++;
      selected = value;
      password.value = '';
      consent = false;
      allow.querySelector('input')!.checked = false;
    })));
  };
  const sync = () => {
    edits++;
    sources.forEach(applyPeople);
    refresh();
    render(true);
  };
  const run = async (action: 'save' | 'open' | 'erase') => {
    if (busy) return;
    if (action !== 'erase' && (!consent || password.value.length < 12)) {
      notice.textContent = t('panel.people.permission'); return;
    }
    const id = selected;
    if (action !== 'save' && !id) { notice.textContent = t('panel.people.choose'); return; }
    if (action === 'erase' && !window.confirm(t('panel.people.eraseConfirm', { id }))) return;
    if (action === 'open' && production.people.size && !window.confirm(t('panel.people.replace'))) return;
    const revision = edits;
    busy = true;
    const pass = password.value;
    password.value = '';
    notice.textContent = '';
    try {
      if (action === 'save') {
        // Never overwrite an unrelated project selected in the picker.
        const project = activeProject;
        const current = () => dialog.dlg.open && edits === revision && activeProject === project && (!project || project.current());
        const saved = await saveProject(localStorage, production.preferences(), pass, undefined, project?.id, current);
        if (!dialog.dlg.open) return;
        activeProject = projectRevision(localStorage, saved);
        selected = saved;
        notice.textContent = t('panel.people.written', { id: saved });
      } else if (action === 'open') {
        const project = projectRevision(localStorage, id);
        const saved = await loadProject(localStorage, id, pass);
        if (!dialog.dlg.open || edits !== revision || !project.current()) return;
        resetPeople(sources, saved);
        activeProject = project;
        selected = id;
        track = undefined;
        notice.textContent = t('panel.people.loaded');
      } else {
        eraseProject(localStorage, id);
        if (id === activeProject?.id) {
          resetPeople(sources);
          activeProject = undefined;
          track = undefined;
        }
        selected = '';
        notice.textContent = t('panel.people.erased');
      }
      showProjects();
      sync();
    } catch { notice.textContent = t(edits === revision ? 'panel.people.locked' : 'panel.people.changed'); }
    finally { busy = false; consent = false; allow.querySelector('input')!.checked = false; }
  };

  const undo = button(t('panel.people.undo'), () => { production.undo(); sync(); });
  const stop = button(t('panel.people.stop'), () => { edits++; stopPeople(sources, refresh); render(true); }, { variant: 'danger' });
  const reset = button(t('panel.people.reset'), () => {
    if (busy || (production.people.size && !window.confirm(t('panel.people.replace')))) return;
    resetPeople(sources);
    activeProject = undefined;
    selected = '';
    track = undefined;
    password.value = '';
    consent = false; allow.querySelector('input')!.checked = false;
    notice.textContent = t('panel.people.closed');
    showProjects();
    sync();
  });
  const current = h('strong', {});
  const enable = button(t('panel.people.manual'), () => {
    if (!sources.includes(s)) return;
    setTrackingMode(s, 'people');
    refresh();
    dialog.close();
  });
  const dialog = openModal({
    id: 'production-people', size: 'lg', title: t('panel.people.title'),
    body: [
      row(current, enable), hint(t('panel.people.help')), assignment, list, notice,
      h('details', { class: 'disclosure' }, h('summary', {}, t('panel.people.storage')),
        hint(t('panel.people.privacy')), allow, field(t('panel.people.pass'), password), ids,
        row(button(t('panel.people.save'), () => void run('save')),
          button(t('panel.people.open'), () => void run('open')),
          button(t('panel.people.erase'), () => void run('erase'), { variant: 'danger' }))),
    ],
    actions: [undo, stop, reset, button(t('common.close'), () => dialog.close())],
    onClose: () => { clearInterval(timer); password.value = ''; },
  });
  const token = track === undefined ? undefined : production.candidate(s.id, track)?.continuity;
  const assign = (id?: number) => {
    if (track === undefined || token === undefined || !sources.includes(s) || !isPeople(s)) return;
    const assigned = validPeopleFrame(s) ? production.confirm(s.id, track, Date.now(), id, token) : undefined;
    if (assigned === undefined) { notice.textContent = t('panel.people.stale'); return; }
    notice.textContent = t('panel.people.assigned', { id: assigned });
    sync();
  };
  function render(force = false) {
    const people = [...production.people.values()];
    const cams = sources.filter(isPeople);
    const candidate = track === undefined ? undefined : production.candidate(s.id, track);
    const bound = track === undefined ? undefined : production.bound(s.id, track);
    const signature = JSON.stringify([activeProject?.id, production.canUndo, cams.map(c => [c.id, c.name]),
      candidate?.continuity, candidate?.suggestion, !!candidate?.ambiguous, !!candidate?.uncertain, bound?.id,
      people.map(p => [p.id, p.trackingWanted, cams.map(c => production.state(p.id, c.id))])]);
    if (!force && last === signature) return;
    last = signature;
    undo.disabled = !production.canUndo;
    enable.hidden = isPeople(s) || !sources.includes(s);
    current.textContent = s.name + ' · ' + (activeProject?.id || t('panel.people.temporary'));
    assignment.replaceChildren();
    if (track !== undefined && (!candidate || candidate.ambiguous || candidate.continuity !== token)) {
      assignment.append(hint(t('panel.people.stale')));
    } else if (track !== undefined && candidate && !bound) {
      assignment.append(row(h('strong', {}, track < 0 ? t('panel.people.manual') : t('panel.people.assign', { track })),
        button(t('panel.people.new'), () => assign(), { small: true })));
      if (candidate.uncertain) assignment.append(hint(t('panel.people.check')));
      if (candidate.suggestion) assignment.append(hint(t('panel.people.suggest', { id: candidate.suggestion })));
    }
    list.replaceChildren(...people.map(person => {
      const id = person.id;
      const visible = person.sources.get(s.id)?.visible;
      const link = track !== undefined && candidate && token === candidate.continuity && !candidate.ambiguous && !bound && !visible;
      const states = cams.map(c => {
        const seen = person.sources.get(c.id);
        const at = seen && !seen.visible ? ' · ' + new Date(seen.lastSeen).toLocaleTimeString() : '';
        return c.name + ' · ' + stateName(production.state(id, c.id)) + at;
      });
      return h('div', { class: 'stack', 'data-person-id': id },
        row(h('strong', {}, (bound?.id === id ? '✓ ' : '') + personName(id)),
          checkbox(person.trackingWanted, t('panel.people.wanted'), on => { production.want(id, on); sync(); }),
          link ? button(t('panel.people.confirm'), () => assign(id), { small: true }) : '',
          visible ? button(t('panel.people.unlink'), () => { production.unlink(id, s.id); sync(); }, { small: true }) : '',
          button(t('panel.people.remove'), () => {
            if (!window.confirm(t('panel.people.removeConfirm', { id }))) return;
            production.remove(id);
            if (activeProject) notice.textContent = t('panel.people.saveDeletion');
            sync();
          }, { small: true })),
        hint(states.join('  /  ') || t('panel.people.loaded')));
    }));
    if (!people.length) list.append(hint(t('panel.people.click')));
  }
  showProjects();
  render(true);
  const timer = setInterval(() => render(), 250);
}
