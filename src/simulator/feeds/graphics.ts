// Shading simulator: pictures from the graphics computer – caption, station logo and colour bars.
// All coordinates for a picture of 1920 × 1080. No real station and no real person.

import { t } from '../../i18n';
const FONT = "'Public Sans', system-ui, sans-serif";

/** Lower third: name and line, inside the safe area (EBU R 95: 3.5 % from the edge for action, 5 % for text). */
export function drawCaption(c: CanvasRenderingContext2D) {
  const name = t('shplay.gfx.name'), line = t('shplay.gfx.line');
  c.textBaseline = 'middle'; c.font = `700 58px ${FONT}`; const w1 = c.measureText(name).width; c.font = `500 38px ${FONT}`; const w2 = c.measureText(line).width, w = Math.max(w1, w2) + 110;
  c.fillStyle = 'rgba(16,18,22,.86)'; c.beginPath(); c.roundRect(150, 812, w, 142, 14); c.fill();
  c.fillStyle = '#d42a1c'; c.beginPath(); c.roundRect(150, 812, 14, 142, [14, 0, 0, 14]); c.fill();
  c.fillStyle = '#f0f2f4'; c.font = `700 58px ${FONT}`; c.fillText(name, 200, 862); c.fillStyle = '#c9ced4'; c.font = `500 38px ${FONT}`; c.fillText(line, 200, 919);
}
/** Station logo in the corner: a plain figure of this simulator. */
export function drawLogo(c: CanvasRenderingContext2D) {
  c.globalAlpha = 0.82; c.fillStyle = '#ebebeb'; c.beginPath(); c.arc(1748, 112, 34, 0, 2 * Math.PI); c.fill(); c.globalCompositeOperation = 'destination-out'; c.globalAlpha = 1; c.beginPath(); c.arc(1748, 112, 15, 0, 2 * Math.PI); c.fill();
  c.globalCompositeOperation = 'source-over'; c.globalAlpha = 0.82; c.font = `800 46px ${FONT}`; c.textAlign = 'right'; c.textBaseline = 'middle'; c.fillText('eins', 1700, 112);
}
/** 75 % colour bars with a grey ramp and black steps below: R′G′B′ codes of a full range signal. */
export function drawBars(c: CanvasRenderingContext2D) {
  const w = 1920, v = 191; // 75 % of 255
  [[v, v, v], [v, v, 0], [0, v, v], [0, v, 0], [v, 0, v], [v, 0, 0], [0, 0, v]].forEach(([r, g, b], i) => { c.fillStyle = `rgb(${r},${g},${b})`; c.fillRect(Math.round((i * w) / 7), 0, Math.ceil(w / 7), 760); });
  for (let x = 0; x < w; x++) { const g = Math.round((x / (w - 1)) * 255); c.fillStyle = `rgb(${g},${g},${g})`; c.fillRect(x, 760, 1, 140); }
  [0, 5, 10, 0, 64, 128, 255].forEach((g, i) => { c.fillStyle = `rgb(${g},${g},${g})`; c.fillRect(Math.round((i * w) / 7), 900, Math.ceil(w / 7), 180); });
}

/** Standalone simulated lyrics-player feed; original fictional rehearsal copy, no song recording. */
export function drawLyrics(c: CanvasRenderingContext2D, verse: number) {
  c.fillStyle = '#0a101d'; c.fillRect(0, 0, 1920, 1080);
  c.fillStyle = '#7089b4'; c.font = `600 36px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText('LYRICS · REHEARSAL', 960, 92);
  const lines = [['Light up the room', 'Keep the rhythm going'], ['Follow the next cue', 'One more time together']][verse % 2];
  c.fillStyle = '#f8fafc'; c.font = `700 90px ${FONT}`;
  lines.forEach((line, i) => c.fillText(line, 960, 470 + i * 124));
}


/** Quiet, original abstract studio graphic; cycles continuously without film or external media. */
export function drawStudioBackground(c: CanvasRenderingContext2D, now: number) {
  const { width: w, height: h } = c.canvas, a = (now % 24) / 24 * Math.PI * 2;
  const base = c.createLinearGradient(0, 0, w, h); base.addColorStop(0, '#162d40'); base.addColorStop(.52, '#223d54'); base.addColorStop(1, '#11283b');
  c.fillStyle = base; c.fillRect(0, 0, w, h);
  // Broad, restrained diagonal bands moving slowly instead of distracting from the talent.
  for (let n = 0; n < 4; n++) {
    const offset = w * (.18 + .24 * n + .035 * Math.sin(a + n * .7));
    const grad = c.createLinearGradient(offset - w*.13, h, offset + w*.35, 0);
    grad.addColorStop(0, 'rgba(27,65,83,0)'); grad.addColorStop(.55, `rgba(92,144,157,${.16 + n*.025})`); grad.addColorStop(1, 'rgba(27,65,83,0)');
    c.fillStyle = grad; c.beginPath(); c.moveTo(offset-w*.24,h); c.lineTo(offset-w*.05,h); c.lineTo(offset+w*.38,0); c.lineTo(offset+w*.2,0); c.closePath(); c.fill();
  }
  const glow = c.createRadialGradient(w*(.48+.12*Math.sin(a)),h*.42,0,w*(.48+.12*Math.sin(a)),h*.42,w*.56);
  glow.addColorStop(0,'rgba(78,123,155,.26)'); glow.addColorStop(1,'rgba(28,48,74,0)');c.fillStyle=glow;c.fillRect(0,0,w,h);
}
