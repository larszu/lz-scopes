// Cameras from a multiviewer in the bridge (#217): crop before the scaler, one decoder per input.
//
//   &crop=x,y,w,h            (shares 0…1) the analysis picture is this part of the input, cut out
//                            at full resolution and then scaled to `width` – a 2×2 tile of a 1080p
//                            multiviewer arrives with its own 960 pixels instead of 480.
//   &tiles=x:y:w:h:W:R;…     further pictures from the same ffmpeg: the decoded picture goes through
//                            `split` into one `crop,scale[,fps]` chain per tile, each with its own
//                            width W (0 = the crop's own size) and rate R (0 = the input's). They
//                            arrive on the same socket as `LZT<k>` frames (k = tile index), after a
//                            `{type:'tiles'}` message with their sizes. `{type:'tiles', tiles:'…'}`
//                            from the page changes the list; ffmpeg restarts with the new graph.
//
// Pure helpers (test/tiles.test.ts); the process plumbing lives in server/index.mjs.

export const MAX_TILES = 16;
const MAX_WIDTH = 3840;

const num = (s) => (s !== '' && s !== undefined && Number.isFinite(Number(s)) ? Number(s) : NaN);

/** One crop as shares [x, y, w, h], inside the picture and at least 1 % big; null when unusable. */
function frac(x, y, w, h) {
  if (![x, y, w, h].every(Number.isFinite)) return null;
  const X = Math.max(0, Math.min(1, x)), Y = Math.max(0, Math.min(1, y));
  const W = Math.min(1 - X, w), H = Math.min(1 - Y, h);
  return W >= 0.01 && H >= 0.01 ? [X, Y, W, H] : null;
}

/** `x,y,w,h` (shares) → [x, y, w, h], or null (missing, malformed, the whole picture). */
export function parseCrop(s) {
  if (typeof s !== 'string' || !s) return null;
  const p = s.split(',').map(num);
  if (p.length !== 4) return null;
  const f = frac(...p);
  return f && !(f[0] === 0 && f[1] === 0 && f[2] === 1 && f[3] === 1) ? f : null;
}

/** `x:y:w:h:W:R;…` → [{ crop, width, fps }]; malformed entries are dropped, at most MAX_TILES. */
export function parseTiles(s) {
  if (typeof s !== 'string' || !s) return [];
  const out = [];
  for (const part of s.split(';')) {
    const p = part.split(':').map(num);
    if (p.length < 4) continue;
    const crop = frac(p[0], p[1], p[2], p[3]);
    if (!crop) continue;
    const width = Math.max(0, Math.min(MAX_WIDTH, Math.round(Number.isFinite(p[4]) ? p[4] : 0)));
    const fps = Math.max(0, Math.min(60, Number.isFinite(p[5]) ? p[5] : 0));
    out.push({ crop, width, fps });
    if (out.length >= MAX_TILES) break;
  }
  return out;
}

/** Crop in pixels of a `w × h` picture, on even pixels (4:2:0/4:2:2 chroma sits on pairs). */
export function cropPixels(crop, w, h) {
  const even = (v) => Math.max(0, Math.round(v / 2) * 2);
  const x = Math.min(w - 2, even(crop[0] * w)), y = Math.min(h - 2, even(crop[1] * h));
  const cw = Math.max(2, Math.min(w - x, even(crop[2] * w))), ch = Math.max(2, Math.min(h - y, even(crop[3] * h)));
  return { x, y, w: cw, h: ch };
}

/** ffmpeg crop filter for a pixel crop. */
export const cropFilter = (c) => `crop=${c.w}:${c.h}:${c.x}:${c.y}`;

/**
 * Size a picture of `w × h` is scaled to for at most `maxWidth` (0 = as it is): even pixels,
 * aspect kept. Same rule as outputSize in server/index.mjs.
 */
export function fitSize(w, h, maxWidth) {
  const width = maxWidth > 0 && w > maxWidth ? maxWidth : w;
  const height = Math.round((h * width) / w);
  return { width: Math.max(2, width & ~1), height: Math.max(2, height & ~1) };
}

/**
 * The tile chains for one ffmpeg: a filter_complex `[0:v]<pre>split=N[s0]…;[s0]crop,scale[,fps][t0];…`
 * and per tile the output size. `scale` is the main path's scale filter (options included) with
 * its size replaced per tile; `pre` the filters that must run on the whole picture first
 * (de-interlacing). The tile chains feed on the same decoded picture as the analysis output.
 */
export function tileGraph({ tiles, srcW, srcH, scale, pre = [], input = '0:v:0' }) {
  if (!tiles.length || !srcW || !srcH) return null;
  const n = tiles.length;
  const labels = tiles.map((_, k) => `[lzs${k}]`);
  const head = `[${input}]${[...pre, n > 1 ? `split=${n}` : 'null'].join(',')}${labels.join('')}`;
  const out = tiles.map((tl, k) => {
    const c = cropPixels(tl.crop, srcW, srcH);
    const size = fitSize(c.w, c.h, tl.width);
    const sc = scale.replace(/^scale=[^:]*:[^:]*/, `scale=${size.width}:${size.height}`);
    const chain = [cropFilter(c), sc, ...(tl.fps > 0 ? [`fps=${tl.fps}`] : [])].join(',');
    return { chain: `${labels[k]}${chain}[lzt${k}]`, label: `[lzt${k}]`, width: size.width, height: size.height, crop: c, fps: tl.fps };
  });
  return { graph: [head, ...out.map((o) => o.chain)].join(';'), outputs: out };
}

/**
 * Output arguments of the tile pictures, one raw pipe each, starting at file descriptor `fd`.
 * `frames` > 0: that many pictures, then the output ends (the one picture of a paused clip).
 */
export function tileOutputArgs(outputs, pixFmt, fd, frames = 0) {
  const n = frames > 0 ? ['-frames:v', String(frames)] : [];
  return outputs.flatMap((o, k) => ['-map', o.label, '-fps_mode', 'passthrough', '-pix_fmt', pixFmt, '-threads', '1', ...n, '-f', 'rawvideo', `pipe:${fd + k}`]);
}

/** Magic of tile frame `k` in the 16-byte frame header: 'LZT' + the tile index as one byte. */
export const tileMagic = (k) => `LZT${String.fromCharCode(k)}`;
