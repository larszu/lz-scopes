// Display-only viewfinder. Draw the existing coded camera texture once
// after the player view; guides and readouts never enter the signal chain.
import { CanvasTexture, LinearFilter, ShaderMaterial, Vector2, Vector4, type WebGLRenderer } from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { lang, t } from '../../i18n';
import type { CamId, Feeds, GameState, Hit, StudioCam, Touchable } from '../contract';
import { fNumber, stopOf } from '../devices';
import { focusRange, frameAt } from './optics';

export interface Demand extends Touchable {
  optics(): { id: CamId; lens: StudioCam['lens']; distance: number };
}

export function asDemand(hit: Hit | null): Demand | null {
  return hit?.part.id === 'cameraDemand' && 'optics' in hit.part ? hit.part as Demand : null;
}

const W = 896, H = W * 9 / 16, BAR = 64;
export function finderBounds(width: number, height: number, operating = false) {
  if (operating) {
    // The operator sees the actual signal between two touch-control strips.
    const w = Math.max(1, Math.floor(Math.min(width, (height - 124) * W / (H + 2 * BAR))));
    const h = Math.round(w * (H + 2 * BAR) / W);
    return { x: Math.floor((width - w) / 2), y: Math.floor((height - h) / 2), w, h };
  }
  const w = Math.floor(Math.min(480, width * (width < 700 ? .8 : .43), height * .64));
  const h = Math.round(w * (H + 2 * BAR) / W);
  return { x: width < 700 ? Math.floor((width - w) / 2) : width - w - 24, y: Math.floor((height - h) / 2), w, h };
}

/** A green in-range mark, or the wheel direction to bring the subject back
 * into focus. A crew fault needs the operator, not a compensation at the desk. */
export function readout({ id, lens, distance }: ReturnType<Demand['optics']>, iris: number) {
  const { mm, focus } = lens, stop = stopOf(iris);
  const frame = frameAt(mm, distance), range = focusRange(mm, stop, focus);
  const decimal = (n: number, digits = 1) => Number.isFinite(n) ? n.toFixed(digits).replace('.', lang() === 'de' ? ',' : '.') : '∞';
  const m = (cm: number) => decimal(cm / 100, 2);
  const correction = lens.trainingFocusFault ? '!' : distance < range.near ? '−' : distance > range.far ? '+' : '✓';
  return {
    id, correction, camera: 'CAM ' + id.slice(3),
    lens: decimal(mm) + ' mm   ' + fNumber(iris).replace('.', lang() === 'de' ? ',' : '.'),
    angles: '↔ ' + decimal(frame.horizontal) + '°   ↕ ' + decimal(frame.vertical) + '°',
    field: m(frame.width) + ' × ' + m(frame.height) + ' m',
    focus: lens.trainingFocusFault ? t('shplay.crew.intercom') : t('shplay.demand.focus', { m: m(focus) }),
    limits: m(range.near) + '–' + m(range.far) + ' m',
  };
}

export function createFinder(renderer: WebGLRenderer, feeds: Pick<Feeds, 'texture'>) {
  const strip = document.createElement('canvas');
  strip.width = W; strip.height = BAR * 2;
  const g = strip.getContext('2d')!, data = new CanvasTexture(strip);
  data.minFilter = LinearFilter; data.generateMipmaps = false;
  const material = new ShaderMaterial({
    uniforms: { picture: { value: null }, labels: { value: data }, band: { value: BAR / (H + BAR * 2) } },
    vertexShader: 'varying vec2 v; void main(){v=uv; gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: `
      varying vec2 v;
      uniform sampler2D picture, labels;
      uniform float band;
      void main() {
        if (v.y < band || v.y > 1. - band) {
          float y = v.y < band ? v.y/(2.*band) : 1.-(1.-v.y)/(2.*band);
          gl_FragColor = texture2D(labels, vec2(v.x,y));
          return;
        }
        vec2 uv = vec2(v.x,(v.y-band)/(1.-2.*band));
        vec3 rgb = texture2D(picture, uv).rgb;
        vec2 unit = max(fwidth(uv), vec2(.0001));
        vec2 d = abs(abs(uv - .5) - 1./6.) / unit;
        float grid = 1. - smoothstep(.1,.95,min(d.x,d.y));
        vec2 side = min(uv, 1.-uv);
        vec2 safe = abs(side-.05)/unit;
        float corners = step(.049,min(side.x,side.y)) * step(max(side.x,side.y),.10)
          * (1.-smoothstep(.45,1.35,min(safe.x,safe.y)));
        gl_FragColor = vec4(mix(rgb,vec3(.97),max(grid*.35,corners*.9)),1.);
      }
    `,
    toneMapped: false, depthWrite: false, depthTest: false,
  });
  const quad = new FullScreenQuad(material), size = new Vector2(), viewport = new Vector4();
  let refreshed = -1, last: CamId | null = null, wasOperating = false;
  function paint(row: ReturnType<typeof readout>, operating: boolean) {
    g.fillStyle = '#091219'; g.fillRect(0, 0, W, 2 * BAR);
    g.font = '600 27px system-ui, sans-serif'; g.textBaseline = 'middle';
    g.textAlign = 'left'; g.fillStyle = '#69d3ef'; g.fillText(row.camera, 18, 32);
    g.fillStyle = '#f1f6fc'; g.fillText(row.lens, 187, 32, 327);
    g.textAlign = 'right'; g.fillText(row.angles, W - 18, 32, 343);
    g.textAlign = 'left'; g.fillText(row.field, 18, 96, 238);
    g.textAlign = 'right'; g.fillText(row.limits, W - 18, 96, 270);
    g.textAlign = 'center'; g.fillStyle = operating || row.correction === '✓' ? '#80ecc6' : '#ffc870';
    g.fillText(operating ? row.focus : row.correction + '  ' + row.focus, 432, 96, 296);
    data.needsUpdate = true;
  }
  return {
    draw(demand: Demand | null, s: Readonly<GameState>, now: number, operating = false) {
      if (!demand) { last = null; return; }
      const info = demand.optics();
      if (last !== info.id || wasOperating !== operating || now - refreshed >= .08) {
        // The automatic operator's subject may be outside the manually framed shot.
        // Show the field size at the selected focus plane instead.
        paint(readout(operating ? { ...info, distance: info.lens.focus } : info, s.ccu[info.id].controls.iris), operating);
        wasOperating = operating;
        refreshed = now; last = info.id;
      }
      material.uniforms.picture.value = feeds.texture(info.id);
      renderer.getSize(size); renderer.getViewport(viewport);
      const { x, y, w, h } = finderBounds(size.x, size.y, operating), auto = renderer.autoClear;
      try {
        renderer.autoClear = false;
        renderer.setViewport(x, y, w, h);
        quad.render(renderer);
      } finally {
        renderer.setViewport(viewport); renderer.autoClear = auto;
      }
    },
    dispose() { quad.dispose(); material.dispose(); data.dispose(); },
  };
}
