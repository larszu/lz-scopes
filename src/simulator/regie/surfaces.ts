// Fixed indirect light for the control room. No render targets, live texture
// reads or per-frame updates. Centimetres, linear RGB, independent of display gamma.
import { CanvasTexture, DataTexture, Float32BufferAttribute, LinearFilter, LinearSRGBColorSpace, Mesh, MeshStandardMaterial, SRGBColorSpace, type Group } from 'three';
import { DESKS, FLOOR, LAYER, ROOMS } from '../contract';
import { dice } from '../kit';

const room = ROOMS.regie;
export const lamps = [[-204, -146], [92, -148], [204, -146], [-132, 66], [54, 64]] as const;
const regions = {
  foam: { x: room.x, y: [FLOOR, FLOOR + room.h], power: 29 },
  carpet: { x: room.x, y: room.z, power: 6 },
  ceiling: { x: room.x, y: room.z, power: 14 },
  top: { x: DESKS.front.x, y: DESKS.front.z, power: 3.2 },
  shadingTop: { x: DESKS.shading.x, y: DESKS.shading.z, power: 9 },
} as const;
type Surface = keyof typeof regions;
const sq = (n: number) => n * n;
const pool = (x: number, y: number) => Math.exp(-sq(x) - sq(y));
const line = (x: number, y: number, width: number, height: number, reach: number) =>
  pool(Math.max(0, Math.abs(x) - width / 2) / reach, Math.max(0, Math.abs(y) - height / 2) / reach);

function indirect(surface: Surface, x: number, y: number) {
  let warm = 0, cool = 0;
  if (surface === 'foam') {
    // Bias lighting hidden behind the monitor frames and timber reveals.
    cool = .86 * line(x, y - 62, 383, 106, 23) + .58 * line(x, y + 24, 202, 55, 17);
    warm = .95 * line(Math.abs(x) - 271, y - 50, 1, 150, 21);
  } else if (surface === 'ceiling') {
    warm = .7 * line(Math.abs(x) - 170, y - 40, 4, 412, 27);
    cool = .25 * line(x, y + 300, 385, 3, 80);
  } else if (surface === 'carpet') {
    cool = .78 * line(x, y + 278, 350, 16, 54) + .45 * line(x + 251, y + 54, 20, 200, 36);
    warm = .55 * line(x, y + 82, 420, 4, 26) + .68 * line(x, y - 129, 250, 4, 30)
      + .8 * pool((x - 318) / 78, (y - 250) / 60);
  } else {
    for (const [lx, lz] of lamps) {
      const px = lx - Math.sign(lx) * 15;
      warm += .94 * pool((x - px) / 28, (y - lz - 21) / 24);
    }
    cool = surface === 'top' ? .4 * line(x, y + 159, 288, 3, 26) : .93 * pool(x / 47, (y - 65) / 26);
  }
  return [warm + .17 * cool, .53 * warm + .57 * cool, .23 * warm + cool];
}

/** Apply only to the static meshes collected by the room kit. Keep its tiled UVs
 * intact for wood grain, acoustic fabric and carpet pile. */
export function bounceLight(root: Group) {
  const textures: DataTexture[] = [];
  for (const mesh of root.children) {
    if (!(mesh instanceof Mesh) || !Object.hasOwn(regions, mesh.name) || mesh.layers.mask !== 1 << LAYER.world) continue;
    const material = mesh.material;
    if (!(material instanceof MeshStandardMaterial)) continue;
    const surface = mesh.name as Surface;
    const { x, y, power } = regions[surface];
    const w = 192, h = Math.round(w * (y[1] - y[0]) / (x[1] - x[0]));
    const pixels = new Uint8Array(w * h * 4);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const rgb = indirect(surface, x[0] + (i + .5) / w * (x[1] - x[0]), y[0] + (j + .5) / h * (y[1] - y[0]));
      const at = (j * w + i) * 4;
      for (let c = 0; c < 3; c++) pixels[at + c] = Math.round(255 * Math.min(1, rgb[c]));
      pixels[at + 3] = 255;
    }
    const texture = new DataTexture(pixels, w, h);
    texture.minFilter = texture.magFilter = LinearFilter;
    texture.colorSpace = LinearSRGBColorSpace;
    texture.channel = 1;
    texture.needsUpdate = true;
    const pos = mesh.geometry.getAttribute('position'), uv = new Float32BufferAttribute(new Float32Array(pos.count * 2), 2);
    for (let i = 0; i < pos.count; i++) {
      // The window reveal and passage share the foam material, outside the monitor wall.
      if ((surface === 'foam' && pos.getZ(i) > room.z[0] + 8) || pos.getX(i) > room.x[1]) uv.setXY(i, 0, 0);
      else uv.setXY(i, (pos.getX(i) - x[0]) / (x[1] - x[0]), ((surface === 'foam' ? pos.getY(i) : pos.getZ(i)) - y[0]) / (y[1] - y[0]));
    }
    mesh.geometry.setAttribute('uv1', uv);
    material.lightMap = texture; material.lightMapIntensity = power;
    textures.push(texture);
  }
  return { dispose() { for (const texture of textures) texture.dispose(); } };
}

/** A printed A4 running order. Just a prop, so no programme data or live timings. */
export function rundown() {
  const paper = document.createElement('canvas'), ink = paper.getContext('2d')!, random = dice(718);
  paper.width = 420; paper.height = 594;
  ink.fillStyle = '#f6f7f4'; ink.fillRect(0, 0, 420, 594);
  ink.fillStyle = '#142d3b'; ink.fillRect(24, 27, 372, 46);
  ink.fillStyle = '#f4f6fb'; ink.font = 'bold 22px system-ui'; ink.fillText('LZ   /   01', 34, 57);
  ink.font = '16px monospace'; ink.fillText('19:30:00:00', 264, 56);
  ink.font = '13px monospace';
  for (let i = 0; i < 17; i++) {
    const y = 93 + 25 * i;
    ink.fillStyle = i === 6 || i === 14 ? '#ffdb68' : i % 2 ? '#dce4e8' : '#f6f7f4';
    ink.fillRect(24, y, 372, 24);
    ink.fillStyle = '#1a3041';
    ink.fillText('19:' + (30 + Math.floor(i / 2)) + (i % 2 ? ':30' : ':00'), 31, y + 16);
    ink.fillText('CAM ' + (1 + Math.floor(4 * random())), 326, y + 16);
    ink.fillRect(118, y + 7, 92 + random() * 94, 3); ink.fillRect(118, y + 14, 42 + random() * 80, 2);
  }
  ink.fillStyle = '#ca5948'; ink.fillRect(24, 536, 372, 4);
  const texture = new CanvasTexture(paper);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  // Kit projects each box before its rotation at 100 cm per UV unit.
  texture.repeat.set(100 / 21, -100 / 29.7); texture.offset.set(.5, .5);
  return texture;
}
