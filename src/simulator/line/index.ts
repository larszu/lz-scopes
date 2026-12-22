// Shading simulator: the two outside lines. Line 1 plays a short piece of film, line 2 is the concert
// stage of the follow-spot exercise, which is mixed from its pictures (stage.ts).

import { LinearFilter, NoColorSpace, VideoTexture } from 'three';
import type { Footage } from '../contract';
import type { Concert } from '../feeds';
import { PLATE_H as H, PLATE_W as W, type Scene } from '../scene';
import { STAGE_TIME, cutPoses, mixStage, type StagePictures } from '../stage';
import stagePano from '../assets/stage.webp?url';
import stageSpot from '../assets/stage-spot.webp?url';
import film from './assets/tears-of-steel.webm?url';

/** Shots of "Tears of Steel" without people, CC BY 3.0. The credit is shown in the game. */
export async function openFilm(): Promise<Footage | null> {
  const v = document.createElement('video'); v.src = film; v.muted = v.loop = v.playsInline = true; v.preload = 'auto';
  const ready = await new Promise<boolean>((ok) => { v.addEventListener('loadeddata', () => ok(true), { once: true }); v.addEventListener('error', () => ok(false), { once: true }); setTimeout(() => ok(v.readyState >= 2), 8000); });
  if (!ready) return null; // a browser without VP9: the line stays black
  const texture = new VideoTexture(v); texture.colorSpace = NoColorSpace; texture.minFilter = texture.magFilter = LinearFilter; texture.generateMipmaps = false;
  const play = (on: boolean) => { if (on) void v.play().catch(() => undefined); else v.pause(); }; play(true);
  return {
    // the camera model puts the BT.709 curve on its output, this power takes it off again
    id: 'line1', texture, range: 1, gamma: 1.9, credit: 'Tears of Steel, (CC) Blender Foundation | mango.blender.org, CC BY 3.0',
    update() { if (v.paused && !document.hidden) play(true); }, play, dispose() { v.pause(); v.removeAttribute('src'); v.load(); texture.dispose(); },
  };
}

const POSES = import.meta.glob<string>('../assets/stage-poses-*.webp', { query: '?url', import: 'default', eager: true });
async function pixels(url: string): Promise<ImageData> {
  const i = new Image(); i.src = url; await i.decode(); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight;
  const g = c.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' })!; g.drawImage(i, 0, 0); return g.getImageData(0, 0, c.width, c.height);
}
export async function openConcert(): Promise<Concert> {
  const pano = (await pixels(stagePano)).data, spot = (await pixels(stageSpot)).data, poses: StagePictures['poses'] = [];
  for (const [, url] of Object.entries(POSES).sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))) { const s = await pixels(url); poses.push(...cutPoses(s.data, s.width, poses.length)); }
  const all: StagePictures = { pano, spot, poses }, out: Scene = { id: 'stage', w: W, h: H, data: new Float32Array(W * H * 3) };
  return { w: W, h: H, frame(t) { mixStage(all, t % STAGE_TIME, out); return out.data; } };
}
