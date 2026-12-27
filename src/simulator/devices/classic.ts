// Restore the independently animated, baked original RCP meshes; preserve the current panel's four live controls.
// Source/provenance: assets/README.md. Neither the old three-panel housing nor its static labels are reused.
import { BufferAttribute, BufferGeometry, Mesh, MeshBasicMaterial, MeshStandardMaterial, SRGBColorSpace, TextureLoader, type Texture } from 'three';
import modelUrl from './assets/historic-parts.bin?url';
import atlasUrl from './assets/historic-parts.webp?url';
import shellUrl from './assets/historic-shell.glb?url';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Group, Object3D } from 'three';

/** Genuine original single-panel shell; clone only the mesh, never its original inactive buttons. */
export async function loadClassicShell(env: Texture | null): Promise<{ clone(): Group; dispose(): void } | null> {
  try {
    const model = (await new GLTFLoader().parseAsync(await modelBytes(shellUrl), '')).scene;
    model.traverse(o => { if (o instanceof Mesh && o.material instanceof MeshStandardMaterial) { o.material.envMap = env; o.material.envMapIntensity = 0.75; if (o.material.name === 'RCP Anthrazit') { o.material.emissive.copy(o.material.color); o.material.emissiveIntensity = 0.055; } } });
    const clone = () => { const g = model.clone(true); g.name = 'historic-rcp-shell'; return g; };
    return { clone, dispose() { model.traverse((o: Object3D) => { if (o instanceof Mesh) { o.geometry.dispose(); const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach(m => m.dispose()); } }); } };
  } catch { return null; }
}

type Vec = [number, number, number];
interface PartData { name: string; n: number; lo: Vec; span: Vec; pos: number; idx: number; ni: number; uv: number }
const KNOB_NAMES: Record<string, string> = { masterGamma: 'gamma', knee: 'knee', saturation: 'sat', hue: 'hue', whiteR: 'whiteR', whiteB: 'whiteB', blackR: 'blackR', blackB: 'blackB' };
async function modelBytes(url: string) {
  const b = url.startsWith('data:') ? Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), c => c.charCodeAt(0)) : new Uint8Array(await (await fetch(url)).arrayBuffer());
  return b[0] === 31 && b[1] === 139 ? new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : b.buffer;
}
function geometry(data: ArrayBuffer, base: number, m: PartData) {
  const p = new Float32Array(m.n * 3), q = new Uint16Array(data, base + m.pos, p.length);
  for (let i = 0; i < p.length; i++) p[i] = m.lo[i % 3] + q[i] / 65535 * m.span[i % 3];
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(p, 3));
  g.setAttribute('uv', new BufferAttribute(new Uint16Array(data, base + m.uv, m.n * 2), 2, true));
  g.setIndex(new BufferAttribute(new Uint32Array(data, base + m.idx, m.ni), 1));
  // Bottom on current deck, centre axis stays on current hit area. Fit proportions, not the old room coordinates.
  g.translate(0, -m.lo[1], 0);
  if (m.name === 'lever') g.scale(3.2 / m.span[0], 4.95 / m.span[1], 3.2 / m.span[2]);
  else g.scale(2 / m.span[0], 1.37 / m.span[1], 2 / m.span[2]);
  g.computeBoundingSphere(); return g;
}
export interface ClassicParts {
  knob(control: string): Mesh | undefined;
  lever(): Mesh;
  dispose(): void;
}
export async function loadClassicParts(): Promise<ClassicParts | null> {
  let atlas: Texture | undefined; const parts = new Map<string, BufferGeometry>();
  try {
    const data = await modelBytes(modelUrl), len = new DataView(data).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, len))) as { meshes: PartData[] };
    for (const m of head.meshes) parts.set(m.name, geometry(data, 4 + len, m));
    if (!parts.has('lever') || Object.values(KNOB_NAMES).some(n => !parts.has(`knob_${n}`))) throw new Error('incomplete historic RCP parts');
    atlas = await new TextureLoader().loadAsync(atlasUrl); atlas.colorSpace = SRGBColorSpace; atlas.anisotropy = 8;
    const material = new MeshBasicMaterial({ map: atlas, toneMapped: false });
    const mesh = (name: string) => { const m = new Mesh(parts.get(name)!, material); m.name = `historic-rcp:${name}`; return m; };
    return { knob(control) { const n = KNOB_NAMES[control]; return n && parts.has(`knob_${n}`) ? mesh(`knob_${n}`) : undefined; }, lever: () => mesh('lever'), dispose() { for (const g of parts.values()) g.dispose(); material.dispose(); atlas?.dispose(); } };
  } catch { for (const g of parts.values()) g.dispose(); atlas?.dispose(); return null; } // the working procedural controls remain as fallback
}
