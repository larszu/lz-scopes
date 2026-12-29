import { afterEach, expect, it, vi } from 'vitest';
import { DataTexture, Group, Light, Mesh, MeshStandardMaterial, Raycaster, Texture, Vector3 } from 'three';
import { LAYER, SCREENS_AT, type Person } from '../src/simulator/contract';
import { newGame } from '../src/simulator/missions';
import { createRegie } from '../src/simulator/regie';

afterEach(() => vi.unstubAllGlobals());

function room(env: Texture | null) {
  const ctx = {
    createRadialGradient: () => ({ addColorStop() {} }), setTransform() {}, fillRect() {}, fillText() {}, putImageData() {},
    beginPath() {}, arc() {}, fill() {}, roundRect() {},
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  };
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
  const people = { spawn: () => ({ root: new Group(), pose() {}, update() {}, lookAt() {}, dispose() {} } as unknown as Person), dispose() {} };
  return createRegie({ people, env, sign: { air: 'AIR', off: 'OFF' } });
}

it('keeps the clock and the entire monitor pictures in front of their housings and plinth', () => {
  const r = room(null);
  try {
    r.root.updateMatrixWorld(true);
    for (const id of ['clock', 'pgm', 'pvw', 'wallL', 'wallR'] as const) {
      const { p, w, h } = SCREENS_AT[id];
      for (const col of [-.49, 0, .49]) for (const row of [-.49, 0, .49]) {
        const ray = new Raycaster(new Vector3(p[0] + col * w, p[1] + row * h, -230), new Vector3(0, 0, -1));
        expect(ray.intersectObjects(r.root.children, false)[0]?.object.name, id).toBe(id);
      }
    }
  } finally { r.dispose(); }
});

it.each([false, true])('bakes light only into static room surfaces and frees it with the room (full=%s)', full => {
  const env = full ? new Texture() : null, r = room(env);
  const maps = new Map<string, DataTexture>(), release = vi.fn();
  let lights = 0, shadows = 0, bytes = 0;
  try {
    r.root.traverse(node => {
      if (node instanceof Light) {
        expect(node.layers.mask).toBe(1 << LAYER.world);
        lights++;
        if (node.castShadow) shadows++;
      }
      if (!(node instanceof Mesh) || !(node.material instanceof MeshStandardMaterial)) return;
      const map = node.material.lightMap;
      if (!(map instanceof DataTexture)) return;
      expect(node.layers.isEnabled(LAYER.studio)).toBe(false);
      expect(node.layers.isEnabled(LAYER.hall)).toBe(false);
      expect(map.channel).toBe(1);
      expect(node.geometry.attributes.uv1.count).toBe(node.geometry.attributes.position.count);
      maps.set(node.name, map);
      bytes += map.image.data!.byteLength;
      map.addEventListener('dispose', release);
    });
    expect(lights).toBe(full ? 9 : 7);
    expect(shadows).toBe(1);
    expect([...maps.keys()].sort()).toEqual(['carpet', 'ceiling', 'foam', 'shadingTop', 'top']);
    expect(bytes).toBeLessThan(512 * 1024);
    const wall = maps.get('foam')!.image, data = wall.data!;
    const at = (u: number) => (Math.floor(wall.height / 2) * wall.width + Math.floor(u * wall.width)) * 4;
    expect(data[at(.5) + 2]).toBeGreaterThan(data[at(.5)]);
    expect(data[at(.91)]).toBeGreaterThan(data[at(.91) + 2]);
    const versions = [...maps.values()].map(m => m.version);
    const s = newGame(), original = JSON.stringify(s);
    r.update(.1, s); r.update(.1, s);
    expect([...maps.values()].map(m => m.version)).toEqual(versions);
    expect(JSON.stringify(s)).toBe(original);
  } finally { r.dispose(); env?.dispose(); }
  expect(release).toHaveBeenCalledTimes(5);
});
