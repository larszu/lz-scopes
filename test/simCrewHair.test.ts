import { readFileSync } from 'node:fs';
import { FrontSide, MeshStandardMaterial, SkinnedMesh, Texture, TextureLoader, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { createPeople } from '../src/simulator/people';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

// Exercise the original geometry, skin and clips without loading a browser image.
it.each(['operator2', 'operator3'] as const)('uses the authored reverse hair faces on %s and keeps them paired during motion', async role => {
  const blob = readFileSync('src/simulator/people/assets/people.bin');
  vi.stubGlobal('fetch', async () => new Response(new Uint8Array(blob)));
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({
    createRadialGradient: () => ({ addColorStop() {} }), fillRect() {},
  }) }) });
  vi.spyOn(TextureLoader.prototype, 'load').mockImplementation(url => {
    const texture = new Texture<HTMLImageElement>();
    texture.name = url;
    return texture;
  });
  const people = await createPeople();
  const figure = people.spawn(role);
  try {
    const mesh = figure.root.children[0] as SkinnedMesh;
    const geometry = mesh.geometry;
    const mats = mesh.material as MeshStandardMaterial[];
    const index = mats.findIndex(m => m.map?.name.includes(role + '-opacity-color.webp'));
    expect(index).toBeGreaterThan(0);
    expect(mats[index].side).toBe(FrontSide);
    expect(mats[index].alphaTest).toBeGreaterThan(0);
    expect(mats[index].depthWrite).toBe(true);
    expect(mats[index].alphaToCoverage).toBe(true);
    expect(mats[index].roughness).toBeGreaterThan(.9);
    expect(mats[index].envMapIntensity).toBeLessThan(.2);
    const group = geometry.groups[index], vertices = geometry.getAttribute('position');
    const uv = geometry.getAttribute('uv'), normals = geometry.getAttribute('normal');
    // Match position AND UV. Reversed faces use separate indices and normals.
    const corners = new Map<string, number>();
    const faces = new Set<string>();
    const pairs = new Map<number, number>();
    const key = (i: number) => {
      const n = new Vector3().fromBufferAttribute(normals, i);
      expect(Math.abs(n.length() - 1)).toBeLessThan(.02);
      const k = [vertices.getX(i), vertices.getY(i), vertices.getZ(i), uv.getX(i), uv.getY(i)].join('/');
      if (!corners.has(k)) corners.set(k, i);
      const first = corners.get(k)!;
      if (first !== i) pairs.set(i, first);
      return first;
    };
    let degenerate = 0;
    for (let i = group.start; i < group.start + group.count; i += 3) {
      const tri = [i, i + 1, i + 2].map(j => key(geometry.index!.getX(j)));
      // One operator3 triangle pair collapses to a line after quantisation.
      if (new Set(tri).size < 3) { degenerate++; continue; }
      while (tri[0] !== Math.min(...tri)) tri.push(tri.shift()!);
      faces.add(tri.join('/'));
    }
    expect(degenerate).toBe(role === 'operator3' ? 2 : 0);
    expect(faces.size).toBe(group.count / 3 - degenerate);
    for (const face of faces) {
      const [a, b, c] = face.split('/');
      expect(faces.has([a, c, b].join('/'))).toBe(true);
    }
    expect(pairs.size).toBeGreaterThan(150);
    if (role === 'operator3') {
      let difference = 0;
      for (const [i, j] of pairs) {
        const a = new Vector3().fromBufferAttribute(normals, i);
        const b = new Vector3().fromBufferAttribute(normals, j);
        difference = Math.max(difference, a.distanceTo(b));
      }
      expect(difference).toBeLessThan(.02);
    }
    const skin = (i: number) => mesh.applyBoneTransform(i, new Vector3().fromBufferAttribute(vertices, i));
    for (const speed of [-30, 0, 30]) {
      figure.pose(speed ? 'walk' : 'stand', speed);
      figure.lookAt([speed, 90, -70]);
      figure.update(.5);
      let gap = 0;
      for (const [i, j] of pairs) gap = Math.max(gap, skin(i).distanceTo(skin(j)));
      expect(gap).toBeLessThan(.01);
    }
  } finally { figure.dispose(); people.dispose(); }
});
