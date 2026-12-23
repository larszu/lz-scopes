import { movable } from '../ui/movable';
import { t, type Key } from '../i18n';
import { listShots, loadPng, removeShot, saveShot, screenshotPng, preview, type Screenshot } from './screenshots';
import type { BridgeCamera as LinkedCamera } from '../shading/bridge';
import { button, h, hint, openModal, select, checkbox, download, segmented, textInput } from '../ui';
import { grabFrame } from '../led/ui';
import type { Pt } from '../led/analysis';
import { openChartCorners } from '../match/chartUi';
import { toPixels, toFractions } from '../match/chart';
import { convertSignal, type Rgb } from '../match/core';
import { spaceOf } from '../match/panel';
import { BridgeCamera } from './adapters';
import { chartDef } from './chartImport';
import { detectChart } from './detect';
import { measureChart, type Patches } from './measure';
import { blackmagicTips } from './tips';
import { runMatch } from './engine';
import type { ColorMatchHost } from './ui';
import type { Source } from '../sources';
import { newId } from '../scene';

const chart = chartDef('classic24');
const signature = (s: string) => (/ursa/i.test(s) ? 'ursa' : /\bf[ -]?5\b/i.test(s) ? 'f5' : '');
const paired = new WeakMap<Source, string>();
export function validClassic(p: Patches) {
  if (p.length !== 24 || p.some((x) => !x || !x.every(Number.isFinite))) return false;
  const gray = p.slice(18).map((c) => c!.reduce((a, b) => a + b) / 3);
  return (
    gray[0] - gray[5] > 0.22 &&
    gray.slice(1).every((v, i) => v < gray[i] + 0.012) &&
    p.slice(0, 18).filter((c) => Math.max(...c!) - Math.min(...c!) > 0.06).length >= 5
  );
}

export function quickMatch(host: ColorMatchHost, preferred?: number, pair?: { ref: Source; cam: Source } | null) {
  const { link } = host;
  const sources = () => host.sources().filter((s) => !s.url?.startsWith('sim:shading'));
  const source = (id: string) => sources().find((s) => s.id === id);
  const cams = () => link.cameras.filter((c) => c.connected);
  const byName = (s?: Source) => {
    if (!s) return;
    const name = signature(s.name);
    const hits = cams().filter((c) =>
      name ? name === signature(c.label) : !!c.label && paired.get(s) === c.label,
    );
    return hits.length === 1 ? hits[0] : undefined;
  };
  const pref = cams().find((c) => c.cameraNumber === preferred);
  const inferred = pref && sources().find((s) => byName(s) === pref);
  let target = inferred?.id ?? pair?.cam.id ?? sources()[1]?.id ?? '';
  let ref =
    pair?.ref.id !== target && pair?.ref ? pair.ref.id : (sources().find((s) => s.id !== target)?.id ?? '');
  let control = String(pref?.cameraNumber ?? byName(source(target))?.cameraNumber ?? '');
  let controller: AbortController | null = null,
    undo: (() => Promise<void>) | null = null;
  const manual = new Map<string, Pt[]>();
  const grid = h('div', { class: 'qm-grid' });
  const status = h('div', { class: 'qm-status', role: 'status' });
  const bar = h('progress', { max: 1, value: 0, hidden: true, class: 'cm-progress' });
  const actions = h('div', { class: 'cm-actions' });
  const result = h('div', { class: 'qm-out' });
  let single = sources().length === 1,
    shots: Screenshot[] = [],
    shot: Screenshot | undefined;
  let input = sources()[0]?.id ?? '',
    refCam = '',
    customName = '',
    note = '',
    confirmed = '',
    busy = false,
    closed = false;
  let pngUrl = '',
    png: Blob | undefined;
  const history = new Map<string, Map<string, string>>();
  const cameraLabel = (c: LinkedCamera) => 'Bridge #' + c.cameraNumber + ' · ' + (c.label || c.mode);
  const inputLabel = (s: Source) => {
    const device = /^decklink:\d+$/.test(s.url) ? s.url : '';
    return [s.name, device].filter(Boolean).join(' · ');
  };
  const label = (s: Screenshot) =>
    [s.camera, s.note, s.input, new Date(s.time).toLocaleString()].filter(Boolean).join(' · ');
  const mode = h('div', { class: 'qm-mode' });
  const recent = h('div', { class: 'qm-history' });
  const screen = h('canvas', { 'aria-label': t('cm.now') });
  const liveBadge = h('strong', { class: 'qm-live' });
  let seq = -1,
    seen = 0;
  function paint() {
    if (!single || !screen.isConnected) return;
    const s = source(input);
    if (s && seq !== s.frameSeq) {
      seen = performance.now();
      seq = s.frameSeq;
    }
    let live = false;
    try {
      live = !!s && !s.frozen && performance.now() - seen < 1500 && preview(screen, s);
    } catch {}
    screen.hidden = !live;
    liveBadge.textContent = live ? t('cm.now') : t('cm.noFeed');
    if (!live && !controller && confirmed) {
      confirmed = '';
      render();
    }
  }
  const timer = setInterval(paint, 350);
  function resetTarget() {
    control = '';
    confirmed = '';
    manual.clear();
    clear();
  }
  function changeShot(next?: Screenshot, blob?: Blob) {
    resetTarget();
    if (pngUrl) URL.revokeObjectURL(pngUrl);
    shot = next;
    png = blob;
    pngUrl = blob ? URL.createObjectURL(blob) : '';
    refCam = '';
    customName = '';
    note = '';
  }
  function isReference(item: Screenshot, c: LinkedCamera) {
    return (
      item.camera === cameraLabel(c) ||
      item.camera === c.label ||
      (!!c.label && item.cameraMode === c.mode && item.camera.endsWith(' · ' + c.label))
    );
  }
  function binding() {
    const c = cams().find((c) => String(c.cameraNumber) === control),
      s = source(input);
    return c && s && shot ? JSON.stringify([shot.id, s.id, s.name, c.cameraNumber, c.label, c.mode]) : '';
  }
  async function work(fn: () => Promise<void>) {
    if (controller || busy) return;
    busy = true;
    render();
    try {
      await fn();
    } catch (e) {
      message((e as Error).message || t('cm.diskError'));
    } finally {
      busy = false;
      if (!closed) render();
      else if (pngUrl) URL.revokeObjectURL(pngUrl);
    }
  }
  function capture() {
    const s = source(input),
      c = cams().find((c) => String(c.cameraNumber) === refCam);
    const camera = c ? cameraLabel(c) : refCam === 'other' ? customName.trim() : '';
    if (!s || !camera) return;
    void work(async () => {
      const frame = grabFrame(s);
      if (!frame || s.frozen) throw Error(t('cm.live'));
      const time = Date.now(),
        first = s.frameSeq;
      const pts = manual.get(input);
      const points = pts
        ? toPixels(pts, frame.width, frame.height)
        : detectChart(frame, { aspect: chart.aspect })?.corners;
      const patches = points ? measureChart(frame, points, chart) : [];
      if (!validClassic(patches)) throw Error(t('cm.detectFail', { name: s.name }));
      const next: Screenshot = {
        id: newId(),
        time,
        camera,
        cameraMode: c?.mode,
        cameraNumber: c?.cameraNumber,
        input: inputLabel(s),
        inputId: s.id,
        note: note.trim(),
        width: frame.width,
        height: frame.height,
        bits: s.pack === 'v210' ? 10 : (s.info?.bits ?? s.depth ?? 8),
        space: spaceOf(s),
        patches,
      };
      message(t('cm.saveBusy'));
      const [blob] = await Promise.all([screenshotPng(frame), new Promise((r) => setTimeout(r, 220))]);
      if (s.frameSeq === first || s.frozen || s !== source(input)) throw Error(t('cm.live'));
      if (closed) return;
      await saveShot(next, blob);
      shots.unshift(next);
      changeShot(next, blob);
    });
  }
  const field = (title: string, el: HTMLElement) => h('label', { class: 'field' }, title, el);
  function singleView() {
    const s = source(input),
      c = cams().find((c) => String(c.cameraNumber) === control);
    const selected = shot;
    const cameras = cams().map((c) => [String(c.cameraNumber), cameraLabel(c)] as [string, string]);
    const pickInput = field(
      t('cm.feed'),
      select(
        input,
        [['', t('cm.pick')], ...sources().map((s) => [s.id, inputLabel(s)] as [string, string])],
        (v) => {
          input = v;
          seq = -1;
          resetTarget();
          render();
        },
        '',
        { 'data-input': '' },
      ),
    );
    const corners = button(
      (manual.has(input) ? '✓ ' : '') + t('cm.corners'),
      () => {
        if (s)
          openChartCorners(
            s,
            manual.get(input),
            (pts) => {
              clear();
              confirmed = '';
              if (pts) manual.set(input, pts);
              else manual.delete(input);
              render();
            },
            chart,
          );
      },
      { variant: 'ghost', disabled: !s?.ready },
    );
    const live = h('div', { class: 'qm-video' }, screen, liveBadge);
    const choose = field(
      t('cm.library'),
      select(
        selected?.id ?? '',
        [['', t('cm.newShot')], ...shots.map((s) => [s.id, label(s)] as [string, string])],
        (id) => {
          const item = shots.find((x) => x.id === id);
          void work(async () => {
            const blob = item ? await loadPng(item.id) : undefined;
            if (item && !blob) throw Error(t('cm.diskError'));
            changeShot(item, blob);
          });
        },
        '',
        { 'data-library': '' },
      ),
    );
    const left = h('section', { class: 'cm-card qm-reference' }, choose);
    let right: HTMLElement;
    if (!selected) {
      left.append(
        hint(t('cm.captureHelp')),
        pickInput,
        field(
          t('cm.refcam'),
          select(
            refCam,
            [['', t('cm.pick')], ...cameras, ['other', t('cm.manualName')]],
            (v) => {
              refCam = v;
              clear();
              render();
            },
            '',
            { 'data-refcam': '' },
          ),
        ),
      );
      if (refCam === 'other')
        left.append(
          field(
            t('cm.name'),
            textInput(
              customName,
              (v) => {
                customName = v;
                const save = actions.querySelector<HTMLButtonElement>('[data-capture]');
                if (save) save.disabled = !s || !v.trim() || busy;
                if (s) message(v.trim() ? '' : t('cm.needShot'));
              },
              { live: true, attrs: { maxlength: 90 } },
            ),
          ),
        );
      left.append(
        field(
          t('cm.lighting'),
          textInput(
            note,
            (v) => {
              note = v;
            },
            { live: true, attrs: { maxlength: 100 } },
          ),
        ),
      );
      right = h(
        'section',
        { class: 'cm-card' },
        live,
        h('strong', {}, s ? inputLabel(s) : t('cm.needSource')),
        corners,
      );
    } else {
      left.append(
        h(
          'div',
          { class: 'qm-video' },
          h('img', { src: pngUrl, alt: t('cm.shot') + ' · ' + label(selected) }),
          h('strong', { class: 'qm-still' }, t('cm.shot')),
        ),
        h('strong', {}, selected.camera),
        hint(
          [selected.note, selected.input, new Date(selected.time).toLocaleString()].filter(Boolean).join(' · '),
        ),
        hint(
          [
            selected.width + ' × ' + selected.height,
            selected.bits + ' bit',
            selected.space.gamut,
            selected.space.transfer,
          ].join(' · '),
        ),
        hint(t('cm.shotNote')),
        h(
          'div',
          { class: 'cm-actions' },
          button(
            t('cm.downloadShot'),
            () => {
              if (png) download('ColorChecker-' + selected.time + '.png', png);
            },
            { variant: 'ghost' },
          ),
          button(
            t('cm.deleteShot'),
            () => {
              if (window.confirm(t('cm.reallyDelete')))
                void work(async () => {
                  await removeShot(selected.id);
                  shots = shots.filter((x) => x !== selected);
                  history.delete(selected.id);
                  changeShot();
                });
            },
            { variant: 'ghost' },
          ),
        ),
      );
      right = h(
        'section',
        { class: 'cm-card' },
        pickInput,
        live,
        hint(t('cm.route')),
        field(
          t('cm.chooseCam'),
          select(
            control,
            [['', t('cm.pick')], ...cameras],
            (v) => {
              resetTarget();
              control = v;
              render();
            },
            '',
            { 'data-target-camera': '' },
          ),
        ),
        c ? h('strong', { class: 'qm-dest' }, t('cm.controls', { cam: cameraLabel(c) })) : null,
        c && s
          ? checkbox(
              !!confirmed && confirmed === binding(),
              t('cm.confirmFeed', { cam: cameraLabel(c), input: inputLabel(s) }),
              (yes) => {
                confirmed = yes ? binding() : '';
                render();
              },
              '',
              { 'data-confirm-feed': '' },
            )
          : null,
        corners,
      );
    }
    const rows = selected && history.get(selected.id);
    recent.replaceChildren(
      ...(rows?.size
        ? [
            h('strong', {}, t('cm.history')),
            ...Array.from(rows, ([name, val]) => h('div', {}, name + ' · ' + val)),
          ]
        : []),
    );
    grid.replaceChildren(left, right);
    paint();
    if (!s) return t('cm.needSource');
    if (!selected)
      return refCam !== 'other'
        ? cameras.some(([v]) => v === refCam)
          ? ''
          : t('cm.needShot')
        : customName.trim()
          ? ''
          : t('cm.needShot');
    if (link.status !== 'open' || !cameras.length) return t('cm.connect');
    if (!c) return t('cm.pickControl');
    if (isReference(selected, c)) return t('cm.sameCam');
    if (!confirmed || confirmed !== binding()) return t('cm.verifyFeed');
    return '';
  }
  let off = () => {};
  const modal = openModal({
    title: t('cm.quick'),
    cls: 'colormatch quick-match',
    size: 'lg',
    sticky: true,
    body: [
      mode,
      hint(t('cm.quickIntro')),
      blackmagicTips(),
      grid,
      result,
      bar,
      status,
      recent,
      button(
        t('cm.advanced'),
        async () => {
          if (controller || busy) return;
          modal.close();
          (await import('./ui')).openColorMatch(host);
        },
        { variant: 'ghost' },
      ),
    ],
    actions: [actions],
    onClose: () => {
      closed = true;
      clearInterval(timer);
      if (pngUrl) URL.revokeObjectURL(pngUrl);
      controller?.abort();
      off();
    },
  });
  movable(modal.dlg, '.modal-head', 'match');
  function clear() {
    undo = null;
    bar.hidden = true;
    result.replaceChildren();
    status.textContent = '';
  }
  function options() {
    return [['', t('cm.pick')], ...sources().map((s) => [s.id, s.name])] as [string, string][];
  }
  function render() {
    const row = (isRef: boolean) => {
      const id = isRef ? ref : target,
        s = source(id);
      return h(
        'section',
        { class: 'cm-card' },
        h('strong', {}, isRef ? t('cm.reference') : t('cm.target')),
        h(
          'label',
          { class: 'field' },
          t('cm.source'),
          select(id, options(), (v) => {
            clear();
            if (isRef) ref = v;
            else {
              target = v;
              control = String(byName(source(v))?.cameraNumber ?? '');
            }
            render();
          }),
        ),
        isRef
          ? hint(t('cm.readOnly'))
          : h(
              'label',
              { class: 'field' },
              t('cm.control'),
              select(
                control,
                [
                  ['', t('cm.pick')],
                  ...cams().map(
                    (c) => [String(c.cameraNumber), c.label || String(c.cameraNumber)] as [string, string],
                  ),
                ],
                (v) => {
                  clear();
                  control = v;
                  render();
                },
              ),
            ),
        button(
          (manual.has(id) ? '✓ ' : '') + t('cm.corners'),
          () => {
            if (s)
              openChartCorners(
                s,
                manual.get(id),
                (pts) => {
                  clear();
                  if (pts) manual.set(id, pts);
                  else manual.delete(id);
                  render();
                },
                chart,
              );
          },
          { variant: 'ghost', disabled: !s?.ready },
        ),
      );
    };
    mode.replaceChildren(
      segmented(
        single ? 'one' : 'dual',
        [
          ['one', t('cm.one')],
          ['dual', t('cm.dual')],
        ],
        (v) => {
          if (controller || busy) return;
          single = v === 'one';
          confirmed = '';
          manual.clear();
          clear();
          control = single ? '' : String(byName(source(target))?.cameraNumber ?? '');
          render();
        },
        t('cm.shotMode'),
      ),
    );
    mode.inert = busy || !!controller;
    grid.classList.toggle('qm-single', single);
    recent.hidden = !single;
    if (!single)
      grid.replaceChildren(
        row(true),
        button(
          '⇄',
          () => {
            [ref, target] = [target, ref];
            control = String(byName(source(target))?.cameraNumber ?? '');
            clear();
            render();
          },
          { title: t('cm.swap'), attrs: { 'aria-label': t('cm.swap'), class: 'btn qm-swap' } },
        ),
        row(false),
      );
    grid.inert = !!controller || busy;
    const why = single
      ? singleView()
      : sources().length < 2
        ? t('cm.two')
        : !ref || !target || ref === target
          ? t('cm.different')
          : link.status !== 'open' || !cams().length
            ? t('cm.connect')
            : !cams().some((c) => String(c.cameraNumber) === control)
              ? t('cm.pickControl')
              : '';
    if (!status.textContent || status.dataset.prompt === '1') {
      status.textContent = why;
      status.dataset.prompt = '1';
    }
    if (single && !shot) {
      actions.replaceChildren(
        button(t('cm.capture'), capture, {
          variant: 'primary',
          disabled: !!why || busy,
          attrs: { 'data-capture': '' },
        }),
      );
      return;
    }
    actions.replaceChildren(
      ...(controller
        ? [button(t('cm.cancel'), () => controller?.abort())]
        : [
            ...(undo
              ? [
                  button(t('cm.restore'), async () => {
                    try {
                      await undo?.();
                      clear();
                      message(t('cm.reset'));
                      render();
                    } catch (e) {
                      message(String(e));
                    }
                  }),
                ]
              : []),
            ...(single && undo
              ? [
                  button(t('cm.nextCam'), () => {
                    resetTarget();
                    render();
                  }),
                ]
              : []),
            button(t('cm.auto'), () => void start(), { variant: 'primary', disabled: !!why || busy }),
          ]),
    );
  }
  function message(text: string) {
    status.dataset.prompt = '0';
    status.textContent = text;
  }
  async function start() {
    if (controller || busy) return;
    const saved = single ? shot : undefined;
    const liveId = single ? input : target;
    if (single && (!saved || !confirmed || confirmed !== binding())) return;
    const a = source(ref),
      b = source(liveId),
      n = Number(control),
      c = cams().find((x) => x.cameraNumber === n);
    if ((!saved && (!a || a === b)) || !b || !c || (saved && isReference(saved, c))) return;
    clear();
    controller = new AbortController();
    const signal = controller.signal;
    render();
    let changed = false;
    try {
      const check = (restore = false) => {
        if (
          link.status !== 'open' ||
          !cams().some((x) => x.cameraNumber === n && x.label === c.label && x.mode === c.mode)
        )
          throw Error(t('cm.connect'));
        if (saved && !restore && (!confirmed || confirmed !== binding())) throw Error(t('cm.changed'));
        if (link.data.get(n)?.tally === 'program') throw Error(t('cm.onAir'));
        if (!restore && link.cameraErrors.get(n)) throw Error(link.cameraErrors.get(n));
      };
      check();
      if (
        !saved &&
        (byName(a)?.cameraNumber === n ||
          (signature(b.name) && signature(c.label) && signature(b.name) !== signature(c.label)))
      )
        throw Error(t('cm.mismatch'));
      const cam = new BridgeCamera(link, n, c.mode);
      const before = await cam.read();
      if (!['whiteR', 'whiteG', 'whiteB', 'blackR', 'blackG', 'blackB'].every((k) => Number.isFinite(before[k])))
        throw Error(t('cm.noPaint'));
      const corners = new Map(manual);
      const read = (s: Source) => {
        const f = grabFrame(s);
        if (!f) throw Error(t('cm.noPicture', { name: s.name }));
        let pts = corners.get(s.id);
        if (!pts) {
          const d = detectChart(f, { aspect: chart.aspect });
          if (d) {
            pts = toFractions(d.corners, f.width, f.height);
            corners.set(s.id, pts);
          }
        }
        const patches = pts ? measureChart(f, toPixels(pts, f.width, f.height), chart) : [];
        if (!validClassic(patches)) throw Error(t('cm.detectFail', { name: s.name }));
        return patches;
      };
      const space = spaceOf(b),
        from = saved?.space ?? spaceOf(a!);
      const aim = (saved?.patches ?? read(a!)).map((p) => convertSignal(p!, from, space) as Rgb);
      read(b);
      message(t('cm.checking'));
      const seq = b.frameSeq;
      await new Promise((r) => setTimeout(r, 200));
      if (signal.aborted) throw Error(t('cm.interrupt'));
      if (b.frozen || seq === b.frameSeq) throw Error(t('cm.live'));
      if (!saved && c.label) paired.set(b, c.label);
      // Keep each optimisation within a limited span of the values read at start.
      for (const p of cam.params) {
        p.min = Math.max(p.min, before[p.id] - 24);
        p.max = Math.min(p.max, before[p.id] + 24);
      }
      const write = cam.write.bind(cam);
      const restore = async () => {
        check(true);
        await write(before);
        if (saved) history.get(saved.id)?.delete(cameraLabel(c));
      };
      cam.write = async (v) => {
        check();
        if (signal.aborted || source(liveId) !== b || b.frozen) throw Error(t('cm.interrupt'));
        changed = true;
        undo = restore;
        await write(v);
      };
      bar.hidden = false;
      bar.value = 0;
      let last = b.frameSeq,
        time = performance.now();
      const r = await runMatch({
        camera: cam,
        signal,
        chart,
        target: aim,
        space,
        latencyMs: 550,
        measure: async () => {
          check();
          if (b.frameSeq !== last) {
            last = b.frameSeq;
            time = performance.now();
          }
          if (source(liveId) !== b || b.frozen || performance.now() - time > 1200) throw Error(t('cm.live'));
          return read(b);
        },
        onEvent: (e) => {
          if (e.kind === 'measure') {
            bar.value = e.progress;
            result.textContent = 'ΔE · ' + e.mean.toFixed(2);
          } else if (e.kind === 'stage') message(t('cm.running', { stage: t(('cm.stage.' + e.stage) as Key) }));
        },
      });
      if (r.aborted || signal.aborted) throw Error(t('cm.interrupt'));
      if (!Number.isFinite(r.endDe) || r.endDe > r.startDe) throw Error(t('cm.worse'));
      if (saved) {
        const rows = history.get(saved.id) ?? new Map<string, string>();
        rows.set(cameraLabel(c), 'ΔE ' + r.startDe.toFixed(2) + ' → ' + r.endDe.toFixed(2));
        history.set(saved.id, rows);
      }
      bar.value = 1;
      message(t('cm.success', { from: r.startDe.toFixed(2), to: r.endDe.toFixed(2) }));
    } catch (e) {
      let msg = signal.aborted ? t('cm.interrupt') : (e as Error).message;
      if (changed && undo) {
        try {
          await (undo as () => Promise<void>)();
          undo = null;
          msg += ' ' + t('cm.reset');
        } catch {
          msg += ' ' + t('cm.failedReset');
        }
      }
      message(msg);
    } finally {
      if (single) confirmed = '';
      controller = null;
      render();
    }
  }
  let key = JSON.stringify([link.status, cams()]);
  off = link.subscribe(() => {
    const k = JSON.stringify([link.status, cams()]);
    if (k !== key && !controller) {
      key = k;
      if (single) confirmed = '';
      if (!single && !control) control = String(byName(source(target))?.cameraNumber ?? '');
      render();
    }
  });
  render();
  void listShots()
    .then((items) => {
      if (closed) return;
      shots = items;
      if (single && !controller && !busy) render();
    })
    .catch(() => {
      if (single) message(t('cm.diskError'));
    });
}
