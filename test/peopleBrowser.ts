// Manual offline browser acceptance page for #414. Run node test/peopleBrowser.mjs.
import { projects } from '../src/peopleProject';
import { Source } from '../src/sources';
import { faceStatus, trackFaces } from '../src/face';
import { production, setTrackingMode } from '../src/peopleTracking';
import { openPeople } from '../src/peopleUi';
import { t, type Key } from '../src/i18n';

const assets = window as unknown as { sprites: string[][] };
const report = document.querySelector('output')!;
const target = (condition: boolean, msg: string) => { if (!condition) throw Error(msg); };
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const dialog = () => document.querySelector<HTMLDialogElement>('#production-people')!;
const press = (key: Key, node: ParentNode = dialog()) => {
  const button = [...node.querySelectorAll('button')].find(x => x.textContent === t(key));
  if (!button || button.disabled) throw Error('unavailable ' + key);
  button.click();
};
async function until(done: () => boolean) {
  const end = performance.now() + 5000;
  while (!done()) {
    if (performance.now() > end) throw Error('timeout waiting for dialog');
    await wait(25);
  }
}
const close = async () => { dialog().close(); await until(() => !dialog()); };

async function run() {
  const cameras = [0, 1, 2, 3].map(i => {
    const s = new Source('stream', 'Synthetic ' + i);
    const canvas = document.createElement('canvas');
    canvas.width = s.width = i % 2 ? 1280 : 1920;
    canvas.height = s.height = i % 2 ? 720 : 1080;
    canvas.style.width = '48%'; document.getElementById('pictures')!.append(canvas);
    s.status = 'live'; s.element = canvas;
    setTrackingMode(s, i % 2 ? 'peopleAuto' : 'people');
    return s;
  });
  const sprites = await Promise.all(assets.sprites.map(row => Promise.all(row.map(async image => {
    const img = new Image(); img.src = 'data:image/png;base64,' + image; await img.decode(); return img;
  }))));
  async function sample(n: number) {
    const gap = n >= 12 && n < 16 || n >= 23 && n < 25;
    for (const [i, s] of cameras.entries()) {
      s.frameSeq++;
      const g = (s.element as HTMLCanvasElement).getContext('2d')!;
      g.setTransform(s.width / 1280, 0, 0, s.height / 720, 0, 0);
      g.fillStyle = '#283446'; g.fillRect(0, 0, 1280, 720);
      if (gap) continue;
      for (const k of [0, 1]) {
        const x = ((i + k) % 2 === Number(n >= 16) ? 370 : 910) + 22 * Math.sin(.5 * n + i + k);
        const j = n >= 29 && k === 0 ? 2 : k;
        g.fillStyle = ['#da2d22', '#2441cd', '#22ba31'][j];
        g.beginPath(); g.ellipse(x, 615, 220, 277, 0, 0, Math.PI * 2); g.fill();
        g.drawImage(sprites[i][j], x - 180, 62);
      }
    }
    const before = performance.now();
    await trackFaces(cameras, () => {});
    const rois = cameras.map(s => s.activeRois());
    const ms = performance.now() - before;
    target(!faceStatus.error, faceStatus.error);
    for (const [i, s] of cameras.entries()) {
      target(s.faces.length === (gap ? 0 : 2), 'detection ' + i + '/' + n + ': ' + s.faces.length);
      const shouldTrack = i < 2 && n > 0 && n < 12 || i === 0 && n > 16 && n < 23;
      if (shouldTrack) {
        const selected = rois[i][0];
        target(rois[i].length === 1 && selected[2] > 0 && ((selected[0] + selected[2]) < s.width) === (i % 2 === Number(n >= 16)), 'wrong ROI ' + i + '/' + n);
      } else target(rois[i][0][2] === 0, 'unexpected takeover ' + i + '/' + n);
    }
    return ms;
  }
  const open = (source = 0, index = 0) => {
    const s = cameras[source]; openPeople(s, cameras, () => {}, s.faces[index]?.id);
    target(dialog().open, 'dialog');
  };
  const entry = () => document.querySelector('[data-person-id="1"]')!;
  const times = [];
  // A cold model load may exceed the stale-frame deadline. It must not
  // promote such a frame. Start acceptance on the first new picture.
  await trackFaces(cameras, () => {});
  await sample(0);
  open(); press('panel.people.new');
  target(!production.people.get(1)?.trackingWanted, 'manual default');
  entry().querySelector('input')!.click(); await close();
  open(0, 1); press('panel.people.new'); await close();
  open(1, 1); press('panel.people.confirm', entry());
  press('panel.people.undo'); target(!cameras[1].faceSel.size, 'undo');
  press('panel.people.confirm', entry()); await close();
  for (let i = 1; i < 32; i++) {
    await wait(110);
    times.push(await sample(i));
    if (i === 16 || i === 25) {
      open(0, 1); press('panel.people.confirm', entry()); await close();
    }
    if (i === 24) { open(); press('panel.people.stop'); await close(); }
  }
  target(!production.people.get(1)?.trackingWanted && !production.people.get(2)?.trackingWanted, 'stop while absent');
  open();
  entry().querySelector('input')!.click();
  dialog().querySelector('details')!.open = true;
  const notice = () => dialog().querySelector('[role=status]')!.textContent;
  const password = dialog().querySelector<HTMLInputElement>('input[type=password]')!;
  const pass = crypto.randomUUID();
  const submit = async (action: 'open' | 'save', key: string) => {
    dialog().querySelector<HTMLInputElement>('details input[type=checkbox]')!.click();
    password.value = key;
    press(action === 'save' ? 'panel.people.save' : 'panel.people.open');
    await until(() => !!notice());
    target(!password.value, 'password not cleared');
  };
  password.value = pass;
  press('panel.people.save');
  target(notice() === t('panel.people.permission') && !projects(localStorage).length, 'consent');
  await submit('save', pass);
  const [id] = projects(localStorage);
  target(!!id && notice() === t('panel.people.written', { id }), 'save');
  window.confirm = msg => msg === t('panel.people.replace') || msg === t('panel.people.eraseConfirm', { id });
  press('panel.people.reset');
  target(!production.people.size && cameras.every(s => s.faceMode === 'off'), 'close');
  const select = dialog().querySelector('details select') as HTMLSelectElement;
  select.value = id; select.dispatchEvent(new Event('change'));
  await submit('open', crypto.randomUUID());
  target(notice() === t('panel.people.locked') && !production.people.size, 'wrong password');
  await submit('open', pass);
  target(notice() === t('panel.people.loaded') && !!production.people.get(1)?.trackingWanted &&
    !production.people.get(2)?.trackingWanted && production.people.size === 2 &&
    [...production.people.values()].every(p => !p.sources.size), 'restore unbound preferences');
  press('panel.people.erase');
  target(notice() === t('panel.people.erased') && !production.people.size && !projects(localStorage).length, 'erase');
  await close();
  times.sort((a, b) => a - b);
  report.textContent = JSON.stringify({ result: 'PASS', delegate: faceStatus.delegate, scans: times.length,
    medianMs: times[15], p95Ms: times[29], maxMs: times[30], project: 'PASS' });
}
run().catch(e => { report.textContent = 'FAIL ' + e.message; });
