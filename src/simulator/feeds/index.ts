// Shading simulator: every picture in the building. The studio cameras look at the set in 3D, their control
// units turn the light into a picture as camera.ts does, mixer and router pass it on, and what arrives at
// the laptop is read back bit by bit for LZ Scopes. Pictures nobody looks at are drawn less often.

import {
  CanvasTexture, Color, DataTexture, DepthTexture, FloatType, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, NearestFilter, Matrix3, Mesh, MeshBasicMaterial, NoBlending, OrthographicCamera, PerspectiveCamera, PlaneGeometry, RGBAFormat, Scene, ShaderMaterial, UnsignedByteType,
  Vector2, Vector3, Vector4, WebGLRenderTarget, type IUniform, type Texture, type WebGLRenderer,
} from 'three';
import { channelPaint } from '../../shading/model';
import { MATRIX, NEUTRAL, REF_BLACK, effectivePaint, exposure } from '../camera';
import { CAMS, CHIP_W, FEED_H, FEED_W, type BusId, type CamId, type Ccu, type Feeds, type Footage, type GameState, type InputId, type SourceId, type StudioCam } from '../contract';
import { stopOf } from '../devices';
import { picture } from '../devices/mixer';
import { drawBars, drawCaption, drawLogo, drawLyrics, drawStudioBackground } from './graphics';
import { CCU, COPY, LENS, MIX, SPLIT, TILE, VERT } from './shaders';
import type { Production } from '../hall/production';
import { WALL, WALL_WIDTH, WALL_HEIGHT, wallLamp, wallPicture, type WallId, type WallTile } from './multiview';

/** A picture that is worked out on the processor: linear light, w × h, three values per pixel from the top. */
export interface Concert { readonly w: number; readonly h: number; frame(t: number): Float32Array | null }
export interface FeedsOptions {
  renderer: WebGLRenderer; scene: Scene; cams: Record<CamId, StudioCam>;
  footage?: Footage | null; concert?: Concert | null;
  /** 0 = no noise, for the comparison with camera.ts */
  noise?: number;
  /** for a computer without a graphics chip: smaller camera pictures, fewer of them, depth of field only on a manually controlled camera */
  light?: boolean;
}
type Uniforms = Record<string, IUniform>;
/** Picture rate of the signals and the slower one of pictures that are only small on a wall. */
const RATE = 1 / 25, SLOW = 1 / 12.5, JUDGE_W = 320, JUDGE_H = 180;

/** Uniforms of the CCU shader for a camera (see renderCamera). */
export function ccuUniforms(u: Pick<Ccu, 'controls' | 'bias' | 'make' | 'cap'>, out: Uniforms) {
  const paint = effectivePaint(u.controls, u.bias), ch = (['r', 'g', 'b'] as const).map((c) => channelPaint(paint, c)), sat = (paint.saturation ?? 128) / 128, hue = ((paint.hue ?? 0) * Math.PI) / 180;
  (out.uLift.value as Vector3).set(ch[0].lift, ch[1].lift, ch[2].lift); (out.uGain.value as Vector3).set(ch[0].gain, ch[1].gain, ch[2].gain); out.uExp.value = ch[0].exp;
  // the shader multiplies the light as a row from the left, so the matrix goes in turned over
  const m = MATRIX[u.make]; (out.uFilter.value as Matrix3).set(m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]);
  out.uIris.value = exposure(u.controls.iris); out.uKnee.value = u.controls.knee; out.uCap.value = u.cap ? 0 : 1; (out.uChroma.value as Vector2).set(Math.cos(hue) * sat, Math.sin(hue) * sat);
}
const CLEAN: Ccu = { controls: { ...NEUTRAL }, bias: { masterBlack: REF_BLACK }, make: 'A', cap: false, dead: false };

export function createFeeds({ renderer, scene, cams, footage = null, concert = null, noise = 1.6, light = false }: FeedsOptions): Feeds & { selectProduction(name: Production, cameras: Record<CamId, StudioCam>): void; /** for tests: the picture of a source, rows from the top */ read(id: SourceId | BusId | InputId | WallId): Promise<Uint8Array>; hdr(cam: CamId): WebGLRenderTarget } {
  const flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new Mesh(new PlaneGeometry(2, 2)), stage = new Scene(); quad.frustumCulled = false; stage.add(quad);
  const make = (fragmentShader: string, uniforms: Uniforms) => new ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: NoBlending, toneMapped: false });
  const coded = (w = FEED_W, h = FEED_H, mips = true) => { const t = new WebGLRenderTarget(w, h, { type: UnsignedByteType, format: RGBAFormat, depthBuffer: false, generateMipmaps: mips, minFilter: mips ? LinearMipmapLinearFilter : LinearFilter, magFilter: LinearFilter }); t.texture.anisotropy = mips ? 4 : 1; return t; };
  const val = (value: unknown): IUniform => ({ value });
  const ccuMat = make(CCU, { uScene: val(null), uCode: val(new Vector2()), uFilter: val(new Matrix3()), uLight: val(new Vector3(1, 1, 1)), uLift: val(new Vector3()), uGain: val(new Vector3()), uExp: val(1), uIris: val(1), uKnee: val(0), uNoise: val(noise), uTrainingBlur: val(0), uSeed: val(0), uCap: val(1), uChroma: val(new Vector2(1, 0)), uSize: val(new Vector2(FEED_W, FEED_H)) });
  const mixMat = make(MIX, { uA: val(null), uB: val(null), uKey: val(null), uLogo: val(null), uPos: val(0), uStyle: val(0), uKeyOn: val(0), uLogoOn: val(0), uBlack: val(0) });
  const splitMat = make(SPLIT, { uA: val(null), uB: val(null), uAt: val(0.5) }), copyMat = make(COPY, { uA: val(null), uFlip: val(0) }), lensMat = make(LENS, { uA: val(null), uDepth: val(null), uLens: val(new Vector4()), uClip: val(new Vector2()), uSize: val(new Vector2(FEED_W, FEED_H)) }), tileMat = make(TILE, { uA: val(null), uText: val(null), uFrame: val(new Vector3()), uPx: val(new Vector2()), uPicture: val(new Vector4()) });
  const film = light ? new WebGLRenderTarget(FEED_W / 2, FEED_H / 2, { type: HalfFloatType, depthTexture: new DepthTexture(FEED_W / 2, FEED_H / 2, FloatType) }) : new WebGLRenderTarget(FEED_W, FEED_H, { type: HalfFloatType, samples: 4, depthTexture: new DepthTexture(FEED_W, FEED_H, FloatType) }), soft = new WebGLRenderTarget(FEED_W, FEED_H, { type: HalfFloatType, depthBuffer: false }), hdr = {} as Record<CamId, WebGLRenderTarget>, out = new Map<string, WebGLRenderTarget>();
  for (const c of CAMS) { hdr[c] = film; out.set(c, coded()); }
  for (const b of ['line1', 'line2', 'pgm', 'pvw', 'clean', 'split', 'gfxOnly'] as const) out.set(b, coded());
  const canvas = (draw: (c: CanvasRenderingContext2D) => void, w = FEED_W * 2, h = FEED_H * 2) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const x = cv.getContext('2d')!; draw(x); const t = new CanvasTexture(cv); t.premultiplyAlpha = false; t.anisotropy = 4; return t; };
  const black = canvas((c) => { c.fillStyle = '#000'; c.fillRect(0, 0, 8, 8); }, 8, 8), bars = canvas(drawBars), key = canvas(drawCaption), logo = canvas(drawLogo), none = canvas(() => undefined, 8, 8);
  const studioBg = canvas((c) => drawStudioBackground(c, 0), 960, 540), studioContext = (studioBg.image as HTMLCanvasElement).getContext('2d')!;
  const lyrics = canvas((c) => drawLyrics(c, 0)), lyricsContext = (lyrics.image as HTMLCanvasElement).getContext('2d')!; let lyricPage = 0;
  const hall = concert ? new DataTexture(new Float32Array(concert.w * concert.h * 4).fill(1), concert.w, concert.h, RGBAFormat, FloatType) : null;
  if (hall) { hall.flipY = false; hall.minFilter = hall.magFilter = renderer.extensions.has('OES_texture_float_linear') ? LinearFilter : NearestFilter; }
  let hallAt = -1;

  function pass(mat: ShaderMaterial, to: WebGLRenderTarget) { quad.material = mat; renderer.setRenderTarget(to); renderer.render(stage, flat); }
  function ccu(u: Ccu, from: Texture, to: WebGLRenderTarget, code: readonly [number, number] = [0, 1], trainingBlur = 0) {
    if (u.dead) { copyMat.uniforms.uA.value = black; copyMat.uniforms.uFlip.value = 0; return pass(copyMat, to); }
    const n = ccuMat.uniforms; ccuUniforms(u, n); n.uScene.value = from; n.uTrainingBlur.value = trainingBlur; (n.uCode.value as Vector2).set(code[0], code[1]); n.uSeed.value = Math.floor(Math.random() * 512); pass(ccuMat, to);
  }
  function filmCode(): readonly [number, number] { return footage ? [footage.range, footage.gamma] : [0, 1]; }
  function hallNow(now: number): Texture | null {
    if (!hall || !concert) return null;
    if (now - hallAt >= SLOW) {
      const f = concert.frame(now), d = hall.image.data as Float32Array;
      if (!f) return null;
      hallAt = now;
      // rows from the top → textures count from the bottom
      for (let y = 0, i = 0; y < concert.h; y++) for (let x = 0, o = (concert.h - 1 - y) * concert.w * 4; x < concert.w; x++, i += 3, o += 4) { d[o] = f[i]; d[o + 1] = f[i + 1]; d[o + 2] = f[i + 2]; }
      hall.needsUpdate = true;
    }
    return hallAt < 0 ? null : hall;
  }
  const lens = new PerspectiveCamera(), sky = new Color(0, 0, 0);
  /** One camera: the light in front of its lens, then its control unit. */
  function shoot(id: CamId, s: Readonly<GameState>, now: number) {
    const to = out.get(id)!, u = s.ccu[id], view = s.view[id];
    if (view === 'film' && footage) return ccu(u, footage.texture, to, filmCode());
    if (view === 'concert') { const h = hallNow(now); return h ? ccu(u, h, to) : ccu({ ...u, cap: true }, black, to); }
    if (u.cap || u.dead) return ccu(u, black, to);
    const c = cams[id].camera as PerspectiveCamera, was = scene.background;
    lens.copy(c, false); lens.matrixWorld.copy(c.matrixWorld); lens.matrixWorldInverse.copy(c.matrixWorldInverse); lens.matrixAutoUpdate = lens.matrixWorldAutoUpdate = false; lens.layers.mask = c.layers.mask;
    scene.background = sky; renderer.setRenderTarget(film); renderer.clear(); renderer.render(scene, lens); scene.background = was;
    if (light && !cams[id].manual) return ccu(u, film.texture, to, [0, 1], cams[id].lens.trainingFocusFault ? 9 : 0);
    // a lens draws only one distance sharp: the longer it is and the wider its iris, the more so
    const n = lensMat.uniforms, { mm, focus } = cams[id].lens; n.uA.value = film.texture; n.uDepth.value = film.depthTexture; (n.uLens.value as Vector4).set(mm / 10, focus, stopOf(u.controls.iris), FEED_W / (CHIP_W / 10)); (n.uClip.value as Vector2).set(c.near, c.far); pass(lensMat, soft);
    ccu(u, soft.texture, to);
  }
  function mixed(bus: 'pgm' | 'pvw' | 'clean', s: Readonly<GameState>) {
    const p = picture(s.mixer, bus), n = mixMat.uniforms;
    n.uA.value = source(p.a); n.uB.value = source(p.b); n.uPos.value = p.pos; n.uStyle.value = p.style === 'mix' ? 0 : p.style === 'wipe' ? 1 : 2;
    n.uKey.value = key; n.uLogo.value = logo; n.uKeyOn.value = p.key; n.uLogoOn.value = p.logo; n.uBlack.value = p.black; pass(mixMat, out.get(bus)!);
  }
  const source = (id: SourceId): Texture => (id === 'bars' ? bars : id === 'lyrics' ? lyrics : id === 'studioBg' ? studioBg : id === 'black' ? black : id === 'gfx' ? out.get('gfxOnly')!.texture : out.get(id)!.texture);
  let aux: SourceId = 'cam3';
  const signal = (id: SourceId | BusId | InputId): Texture => (id === 'aux' ? source(aux) : id === 'pgm' || id === 'pvw' || id === 'clean' || id === 'split' ? out.get(id)!.texture : source(id as SourceId));

  // ---------------------------------------------------------------- multiviewers
  const walls = { multi1: coded(WALL_WIDTH, WALL_HEIGHT), multi2: coded(WALL_WIDTH, WALL_HEIGHT) }, tiles = new Map<string, CanvasTexture>();
  let production: Production = 'studio', generation = 0, switched = false;
  const lettering = (t: WallTile, dead: boolean) => {
    const name = `${production} ${t.id} ${dead} ${t.w} ${t.h}`; let x = tiles.get(name); if (x) return x;
    x = canvas((c) => {
      c.fillStyle = '#08090b'; c.fillRect(0, t.h - t.umd, t.w, t.umd); c.fillStyle = '#e7eaed';
      c.font = `700 ${t.w === 640 ? 24 : 16}px 'Public Sans', system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; const label = production === 'hall' && /^(cam[1-4]|pvw|pgm)$/.test(t.id) ? 'HALL · ' + t.label : t.label;
      c.fillText(label, t.w / 2, t.h - t.umd / 2);
      if (dead) { c.fillStyle = '#1b2430'; c.fillRect(0, 0, t.w, t.h - t.umd); c.fillStyle = '#e7eaed'; c.fillText('NO SIGNAL', t.w / 2, (t.h - t.umd) / 2); }
    }, t.w, t.h);
    tiles.set(name, x); return x;
  };
  function wall(which: WallId, s: Readonly<GameState>) {
    const to = walls[which]; renderer.autoClear = false;
    for (const t of WALL[which]) {
      const lamp = wallLamp(t.id, s.mixer, s.router), n = tileMat.uniforms;
      n.uA.value = signal(t.id); n.uText.value = lettering(t, (CAMS as readonly string[]).includes(t.id) && s.ccu[t.id as CamId].dead);
      (n.uFrame.value as Vector3).set(...(lamp === 'air' ? [1, 0.12, 0.08] : lamp === 'preview' ? [0.1, 0.85, 0.3] : [0.12, 0.13, 0.15]) as [number, number, number]);
      (n.uPx.value as Vector2).set(t.w, t.h); (n.uPicture.value as Vector4).set(...wallPicture(t));
      to.viewport.set(t.x, t.y, t.w, t.h); pass(tileMat, to);
    }
    to.viewport.set(0, 0, WALL_WIDTH, WALL_HEIGHT);
  }

  // ---------------------------------------------------------------- reading back
  const reader = coded(FEED_W, FEED_H, false), small = Object.fromEntries(CAMS.map((c) => [c, coded(JUDGE_W, JUDGE_H, false)])) as Record<CamId, WebGLRenderTarget>;
  const judged = new Map<CamId, { data: Uint8ClampedArray; w: number; h: number }>(), pending = new Set<string>(); let watched: readonly CamId[] = [], next = 0, scopeAt = -1, judgeAt = -1, closed = false;
  function fetchFrom(from: Texture, to: WebGLRenderTarget, name: string, done: (d: Uint8Array) => void) {
    if (pending.has(name)) return;
    const issued = generation;
    copyMat.uniforms.uA.value = from; copyMat.uniforms.uFlip.value = 1; pass(copyMat, to); pending.add(name);
    renderer.readRenderTargetPixelsAsync(to, 0, 0, to.width, to.height, new Uint8Array(to.width * to.height * 4)).then((d) => { pending.delete(name); if (!closed && issued === generation) done(d as Uint8Array); }).catch(() => pending.delete(name));
  }
  /** The caption alone: it is keyed over black. */
  { const n = mixMat.uniforms; n.uA.value = n.uB.value = black; n.uKey.value = key; n.uLogo.value = none; n.uKeyOn.value = 1; n.uLogoOn.value = 0; pass(mixMat, out.get('gfxOnly')!); renderer.setRenderTarget(null); }

  const drawn = new Map<string, number>();
  const due = (id: string, now: number, every: number) => { const last = drawn.get(id) ?? -1; if (now - last < every - 0.004) return false; drawn.set(id, now); return true; };
  const feeds: ReturnType<typeof createFeeds> = {
    onScope: null,
    selectProduction(name, cameras) {
      // Reuse the GPU targets. Invalidate outstanding readbacks and refresh
      // every camera and both walls before presenting the new production.
      if (cams === cameras && production === name) return;
      production = name; cams = cameras; generation++; switched = true;
      drawn.clear(); judged.clear(); judgeAt = scopeAt = -1;
    },
    update(now, s, seen) {
      const keep = { target: renderer.getRenderTarget(), clear: renderer.autoClear, tone: renderer.toneMapping, shadows: renderer.shadowMap.autoUpdate };
      renderer.toneMapping = 0; aux = s.mixer.aux;
      // An LED wall may itself show a return feed. Erase the previous
      // production before the first shot can sample that return.
      if (switched) {
        copyMat.uniforms.uA.value = black; copyMat.uniforms.uFlip.value = 0;
        for (const id of [...CAMS, 'pgm', 'pvw', 'clean', 'split']) pass(copyMat, out.get(id)!);
      }
      // which sources are needed: on air, in the router, looked at directly
      const need = new Set<string>([...seen, 'clean', 'split', 'aux']), pull = (id: string) => need.add(id);
      for (const o of Object.values(s.router.out)) pull(o);
      for (const w of watched) pull(w);
      for (const bus of ['pgm', 'pvw', 'clean'] as const) if (need.has(bus)) { const p = picture(s.mixer, bus); pull(p.a); if (p.pos > 0) pull(p.b); }
      if (need.has('aux')) pull(aux);
      if (need.has('split')) { pull(s.split.a); pull(s.split.b); }
      // at most one or two cameras per frame, the one that has waited longest first
      const waiting = CAMS.map((c) => {
        // Keep the operated view responsive without starving the other inputs.
        const interval = cams[c].manual ? RATE : (need.has(c) ? RATE : SLOW * 1.5) * (light ? 6 : 1);
        return { c, late: now - (drawn.get(c) ?? -1) - interval };
      }).filter((x) => switched || x.late > -0.004).sort((a, b) => b.late - a.late);
      waiting.slice(0, switched ? CAMS.length : light ? 1 : 2).forEach(({ c }, i) => { drawn.set(c, now); renderer.shadowMap.autoUpdate = i === 0 && keep.shadows; shoot(c, s, now); });
      renderer.shadowMap.autoUpdate = keep.shadows;
      const verse = Math.floor(now / 8) % 2; if (verse !== lyricPage) { lyricPage = verse; drawLyrics(lyricsContext, verse); lyrics.needsUpdate = true; }
      if (due('studioBg', now, light ? .35 : .12)) { drawStudioBackground(studioContext, now); studioBg.needsUpdate = true; }
      // the wall shows both lines all the time, only slower while they are not switched anywhere
      if (footage && due('line1', now, need.has('line1') ? RATE : 0.2)) { footage.update(now); ccu(CLEAN, footage.texture, out.get('line1')!, filmCode()); }
      if (due('line2', now, need.has('line2') ? SLOW : 0.24)) { const h = hallNow(now); if (h) ccu(CLEAN, h, out.get('line2')!); }
      if (due('mix', now, 1 / 50)) {
        for (const bus of ['pgm', 'pvw', 'clean'] as const) if (need.has(bus)) mixed(bus, s);
        if (need.has('split')) { const n = splitMat.uniforms; n.uA.value = source(s.split.a); n.uB.value = source(s.split.b); n.uAt.value = s.split.at; pass(splitMat, out.get('split')!); }
      }
      if (switched) {
        wall('multi1', s); wall('multi2', s); switched = false; drawn.set('walls', now);
      } else if (due('walls', now, SLOW)) { const w = (next = 1 - next) ? 'multi1' : 'multi2'; wall(w, s); }
      if (feeds.onScope && now - scopeAt >= RATE - 0.004 && !pending.has('scope')) { scopeAt = now; fetchFrom(signal(s.router.out.scope), reader, 'scope', (d) => feeds.onScope?.(d.buffer as ArrayBuffer, FEED_W, FEED_H)); }
      if (watched.length && now - judgeAt > 0.1) { judgeAt = now; for (const c of watched) fetchFrom(out.get(c)!.texture, small[c], c, (d) => judged.set(c, { data: new Uint8ClampedArray(d.buffer), w: JUDGE_W, h: JUDGE_H })); }
      renderer.autoClear = keep.clear; renderer.toneMapping = keep.tone; renderer.setRenderTarget(keep.target);
    },
    texture: (id) => (id === 'multi1' || id === 'multi2' ? walls[id].texture : signal(id)),
    pixels: (c) => judged.get(c) ?? null,
    watch(list) { watched = [...list]; for (const c of [...judged.keys()]) if (!list.includes(c)) judged.delete(c); },
    hdr: () => film,
    async read(id) { const t = renderer.getRenderTarget(); copyMat.uniforms.uA.value = id === 'multi1' || id === 'multi2' ? walls[id].texture : signal(id); copyMat.uniforms.uFlip.value = 1; pass(copyMat, reader); const d = new Uint8Array(FEED_W * FEED_H * 4); renderer.readRenderTargetPixels(reader, 0, 0, FEED_W, FEED_H, d); renderer.setRenderTarget(t); return d; },
    dispose() {
      closed = true; for (const t of [film, soft, reader, ...out.values(), ...Object.values(walls), ...Object.values(small)]) t.dispose();
      for (const t of [black, bars, key, logo, none, lyrics, studioBg, hall, ...tiles.values()]) t?.dispose(); for (const m of [ccuMat, mixMat, splitMat, copyMat, tileMat, lensMat]) m.dispose(); quad.geometry.dispose();
    },
  };
  return feeds;
}

/** Material of a screen: shows the codes of a picture as a monitor does. `level` = light of 100 % against the room. */
export function screenMaterial(map: Texture | null, level = 1): MeshBasicMaterial {
  const m = new MeshBasicMaterial({ map, toneMapped: false, color: new Color().setScalar(level), fog: false });
  m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', 'vec3 code = texture2D(map, vMapUv).rgb; diffuseColor.rgb *= mix(pow((code + 0.055) / 1.055, vec3(2.4)), code / 12.92, step(code, vec3(0.04045)));'); };
  return m;
}
