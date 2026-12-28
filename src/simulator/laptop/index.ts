// Shading simulator: the laptop on the shading desk. Its screen is a hole in the picture of the room; behind
// it lies a frame with the real LZ Scopes, put into the perspective of the player's camera (matrix3d). So it
// is the app itself from everywhere in the room, and at the laptop the mouse works in it.

import { CanvasTexture, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, NoBlending, PlaneGeometry, SRGBColorSpace, Vector3, Vector4, type Camera, type Raycaster, type Texture } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { ScopeType } from '../../graticule';
import { SIM_QUERY, type AppToSim, type SimToApp, type LaptopGuide, type LaptopMeasureScope } from '../../simFeed';
import { t } from '../../i18n';
import { h } from '../../ui/dom';
import { DEVICE_AT, type Hit, type LaptopPart, type Touchable } from '../contract';

/** Size of the app's window in CSS pixels, 16 : 10 like the screen. */
export const APP_W = 1280, APP_H = 800;
const L = DEVICE_AT.laptop, LID = { w: 34.4, h: 21.5, lean: 0.3 }, HINGE = -L.d / 2 + 0.7;
const SCOPE: Record<'waveform' | 'parade' | 'vectorscope' | 'histogram', ScopeType> = { waveform: 'wf-luma', parade: 'parade', vectorscope: 'vector', histogram: 'hist' };

/** Where a rectangle of the page has to go so that it covers the screen: page pixels → world → window pixels. */
export function screenMatrix(plane: Matrix4, camera: Camera, width: number, height: number, out = new Matrix4()): Matrix4 {
  const view = new Matrix4().set(width / 2, 0, 0, width / 2, 0, -height / 2, 0, height / 2, 0, 0, 1, 0, 0, 0, 0, 1);
  return out.copy(view).multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse).multiply(plane);
}
/** CSS notation; the depth row is not wanted: the frame lies flat behind the canvas. */
export function cssMatrix(m: Matrix4): string | null {
  const e = m.elements, w = e[15];
  if (!(Math.abs(w) > 1e-6)) return null;
  const n = (v: number) => (Math.abs(v / w) < 1e-10 ? 0 : v / w);
  return `matrix3d(${[e[0], e[1], 0, e[3], e[4], e[5], 0, e[7], 0, 0, 1, 0, e[12], e[13], 0, e[15]].map((v, i) => (i === 10 ? 1 : n(v))).join(',')})`;
}

function keyboard(): { mesh: InstancedMesh; legend: Mesh } {
  const rows: number[][] = [Array(14).fill(1), [...Array(13).fill(1), 1.6], [1.5, ...Array(12).fill(1), 1.1], [1.8, ...Array(11).fill(1), 1.8], [1.3, ...Array(10).fill(1), 2.3], [1, 1, 1, 1.25, 5.3, 1.25, 1, 1, 1, 1]];
  // lang-ok: the letters printed on the keys
  const names = ['esc F1 F2 F3 F4 F5 F6 F7 F8 F9 F10 F11 F12 ⏻', '^ 1 2 3 4 5 6 7 8 9 0 ß ´ ⌫', '⇥ Q W E R T Z U I O P Ü + ⏎', '⇪ A S D F G H J K L Ö Ä #', '⇧ < Y X C V B N M , . -', 'fn ⌃ ⌥ ⌘   ⌘ ⌥ ← ↕ →'].map((r) => r.split(' '));
  const W = 28.6, D = 10.2, gap = 0.22, cv = document.createElement('canvas'), px = 40, count = rows.reduce((a, r) => a + r.length, 0);
  cv.width = W * px; cv.height = D * px;
  const c = cv.getContext('2d')!, mesh = new InstancedMesh(new RoundedBoxGeometry(1, 0.22, 1, 2, 0.07), new MeshStandardMaterial({ color: 0x141517, roughness: 0.6 }), count), m = new Matrix4();
  c.scale(px, px); c.fillStyle = '#cfd4d9'; c.textAlign = 'center'; c.textBaseline = 'middle';
  let i = 0, z = 0;
  rows.forEach((r, n) => {
    const d = n === 0 ? 1.1 : (D - 1.1 - gap * 5) / 5, unit = (W - gap * (r.length - 1)) / r.reduce((a, b) => a + b, 0);
    let x = 0;
    r.forEach((k, j) => {
      const w = k * unit;
      mesh.setMatrixAt(i++, m.makeScale(w, 1, d).setPosition(x + w / 2 - W / 2, 0, z + d / 2 - D / 2));
      c.font = `500 ${n === 0 ? 0.42 : 0.62}px 'Public Sans', system-ui, sans-serif`; c.fillText(names[n][j] ?? '', x + w / 2, z + d / 2);
      x += w + gap;
    });
    z += d + gap;
  });
  const tex = new CanvasTexture(cv); tex.colorSpace = SRGBColorSpace; tex.anisotropy = 8;
  const legend = new Mesh(new PlaneGeometry(W, D).rotateX(-Math.PI / 2), new MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.75 }));
  legend.position.y = 0.115;
  return { mesh, legend };
}

export interface LaptopOptions { /** address of LZ Scopes next to this page, or its whole page as text (single file) */ app: { url: string } | { html: () => Promise<string> }; env?: Texture | null }

export function createLaptop({ app, env = null }: LaptopOptions): LaptopPart {
  const root = new Group(), alu = new MeshStandardMaterial({ color: 0x8e9398, roughness: 0.42, metalness: 0.85, envMap: env }), black = new MeshStandardMaterial({ color: 0x08090a, roughness: 0.22, envMap: env });
  root.position.set(...(L.p as [number, number, number])); root.rotation.y = L.yaw;
  const base = new Mesh(new RoundedBoxGeometry(L.w - 1.2, 1.5, L.d - 0.6, 4, 0.5), alu), well = new Mesh(new RoundedBoxGeometry(29.4, 0.12, 10.9, 2, 0.05), black), pad = new Mesh(new RoundedBoxGeometry(12.6, 0.1, 7.8, 2, 0.05), new MeshStandardMaterial({ color: 0x7c8186, roughness: 0.5, metalness: 0.7, envMap: env })), keys = keyboard();
  base.position.y = 0.75; well.position.set(0, 1.47, -3.6); pad.position.set(0, 1.49, 7); keys.mesh.position.set(0, 1.62, -3.6); keys.legend.position.add(keys.mesh.position);
  const lid = new Group(), back = new Mesh(new RoundedBoxGeometry(LID.w + 0.4, LID.h + 0.9, 0.55, 4, 0.26), alu), bezel = new Mesh(new RoundedBoxGeometry(LID.w, LID.h + 0.5, 0.1, 2, 0.05), black);
  // NoBlending and alpha 0: the canvas is transparent here and shows the frame below it
  const W = LID.w - 0.9, H = (W * APP_H) / APP_W, hole = new Mesh(new PlaneGeometry(W, H), new MeshBasicMaterial({ color: 0, transparent: true, opacity: 0, blending: NoBlending, toneMapped: false, fog: false }));
  back.position.set(0, LID.h / 2 + 0.3, -0.3); bezel.position.set(0, LID.h / 2 + 0.3, 0); hole.position.set(0, LID.h / 2 + 0.42, 0.07);
  lid.add(back, bezel, hole); lid.position.set(0, 1.3, HINGE); lid.rotation.x = -LID.lean; root.add(base, well, pad, keys.mesh, keys.legend, lid);
  hole.renderOrder = 10;

  const frame = h('iframe', { title: 'LZ Scopes', class: 'lap-app', tabindex: -1 }) as HTMLIFrameElement, layer = h('div', { class: 'lap-layer' }, frame);
  layer.style.cssText = 'position:absolute;inset:0;overflow:hidden;contain:strict;background:#000';
  frame.style.cssText = `position:absolute;left:0;top:0;width:${APP_W}px;height:${APP_H}px;border:0;transform-origin:0 0;background:#0b0c0e;visibility:hidden;color-scheme:dark`;
  let state: LaptopPart['state'] = 'loading', busy = false, busyAt = 0, sitting = false, want: SimToApp | null = null, guideWant: LaptopGuide | null = null, last = '';
  const send = (m: SimToApp, move: Transferable[] = []) => frame.contentWindow?.postMessage(m, '*', move);
  let miniAllowed = false, miniPlaying = false;
  const syncMini = () => {
    if (!miniAllowed) miniPlaying = false;
    if (state === 'ready') send({ lz: 'practice', allowed: miniAllowed });
  };
  const listen = (e: MessageEvent<AppToSim>) => {
    if (e.source !== frame.contentWindow || !e.data) return;
    if (e.data.lz === 'ready') { state = 'ready'; busy = miniPlaying = false; syncMini(); if (want) send(want); if(guideWant)send({lz:'guide',guide:guideWant}); }
    else if (e.data.lz === 'mini') miniPlaying = miniAllowed && e.data.open === true;
    else if (e.data.lz === 'taken') busy = false;
    else if (e.data.lz === 'leave' && sitting) part.onLeave?.();
  };
  window.addEventListener('message', listen);
  const failed = window.setTimeout(() => { if (state === 'loading') state = 'failed'; }, 60000);
  if ('url' in app) frame.src = app.url + SIM_QUERY;
  else void app.html().then((html) => { frame.srcdoc = html; }).catch(() => { state = 'failed'; });

  const plane = new Matrix4(), m = new Matrix4(), corner = new Vector4(), px = new Matrix4().makeScale(W / APP_W, -H / APP_H, 1).setPosition(-W / 2, H / 2, 0), at = new Vector3();
  const touch: Touchable = {
    id: 'laptop', root, station: 'laptop',
    pick(ray: Raycaster): Hit | null { const hit = ray.intersectObjects([base, back, hole], false)[0]; return hit ? { part: touch, key: 'laptop', dist: hit.distance } : null; },
    label: () => (state === 'failed' ? t('shlap.failed') : state === 'loading' ? t('shlap.loading') : 'LZ Scopes'), kind: () => 'use',
    down() {}, drag() {}, up() {}, step() {}, hover() {},
  };
  const part: LaptopPart = {
    root, blocks: [], touch: [touch], layer, onLeave: null,
    get state() { return state; },
    place(camera, width, height) {
      plane.copy(hole.matrixWorld).multiply(px); screenMatrix(plane, camera, width, height, m);
      // behind the camera, or seen from the back: nothing to show
      let ahead = true; for (const [x, y] of [[0, 0], [APP_W, 0], [0, APP_H], [APP_W, APP_H]]) { corner.set(x, y, 0, 1).applyMatrix4(m); if (corner.w < 1) ahead = false; }
      at.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(plane.invert());
      const css = ahead && at.z > 0 ? cssMatrix(m) : null, vis = css ? 'visible' : 'hidden';
      if (frame.style.visibility !== vis) frame.style.visibility = vis;
      if (css && css !== last) { frame.style.transform = css; last = css; }
    },
    get miniPlaying() { return miniPlaying; },
    focus(on, freePractice = false) { sitting = on; miniAllowed = on && freePractice; syncMini(); frame.tabIndex = on ? 0 : -1; if (on) frame.focus({ preventScroll: true }); else if (document.activeElement === frame) frame.blur(); },
    measure(scope: LaptopMeasureScope) { if (state === 'ready' && sitting) send({ lz: 'measure', scope }); },
    guide(p) { guideWant = p; if(state==='ready')send({lz:'guide',guide:p}); },
    preset({ scopes, area = null }) {
      want = { lz: 'view', scopes: scopes.filter((s) => s !== 'falsecolor').map((s) => SCOPE[s as keyof typeof SCOPE]), falseColor: scopes.includes('falsecolor'), roi: area };
      if (state === 'ready') send(want);
    },
    feed(rgba, w, hh, name) {
      // the app may be throttled: rather a lost picture than a queue. A lost answer blocks for a second only
      if (state !== 'ready' || (busy && performance.now() - busyAt < 1000)) return;
      busy = true; busyAt = performance.now(); send({ lz: 'frame', w, h: hh, name, buf: rgba }, [rgba]);
    },
    update() { /* nothing moves */ },
    dispose() {
      window.removeEventListener('message', listen); clearTimeout(failed); layer.remove(); root.removeFromParent();
      root.traverse((o) => { if (o instanceof Mesh) { o.geometry.dispose(); const mat = o.material as MeshBasicMaterial; mat.map?.dispose(); mat.dispose(); } });
    },
  };
  return part;
}
