// Shading simulator: the picture ways as shaders. CCU is camera.ts (renderCamera) for the graphics chip,
// MIX what the vision mixer does with two pictures and its keys (devices/mixer.ts, picture()).
// Pictures are R′G′B′ codes 0 … 1 at every place after the CCU, as in a cable.

export const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

export const CCU = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uScene; uniform vec2 uCode; // x = range, y = gamma of a filmed scene; x = 0: light as it is
uniform mat3 uFilter; uniform vec3 uLight, uLift, uGain; uniform float uExp, uIris, uKnee, uNoise, uSeed, uCap, uTrainingBlur; uniform vec2 uChroma, uSize;
const float KR = 0.2126, KB = 0.0722, KG = 0.7152;
vec3 oetf(vec3 l) { return mix(1.099 * pow(max(l, 0.0), vec3(0.45)) - 0.099, 4.5 * l, step(l, vec3(0.018))); }
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  vec3 lin = texture2D(uScene, vUv).rgb;
  // Low-graphics mode bypasses the normal lens pass. Approximate a training defocus
  // only for the affected camera. Normal CCU pictures still take one sample.
  if (uTrainingBlur > 0.0) {
    vec2 d = vec2(uTrainingBlur) / uSize;
    lin *= 4.0;
    lin += 2.0 * (texture2D(uScene,vUv+vec2(d.x,0.0)).rgb + texture2D(uScene,vUv-vec2(d.x,0.0)).rgb + texture2D(uScene,vUv+vec2(0.0,d.y)).rgb + texture2D(uScene,vUv-vec2(0.0,d.y)).rgb);
    lin += texture2D(uScene,vUv+d).rgb + texture2D(uScene,vUv-d).rgb + texture2D(uScene,vUv+vec2(d.x,-d.y)).rgb + texture2D(uScene,vUv+vec2(-d.x,d.y)).rgb;
    lin /= 16.0;
  }
  if (uCode.x > 0.0) lin = uCode.x * pow(lin, vec3(uCode.y));
  lin = min(max(lin * uLight, 0.0) * uCap * uFilter, vec3(2.5));
  vec3 v = oetf(max(lin, 0.0) * uIris);
  v = uGain * v + uLift * (1.0 - v);
  v = mix(pow(max(v, 1e-6), vec3(uExp)), v, step(v, vec3(0.0)));
  v = mix(v, 0.92 + (v - 0.92) * (1.0 - 0.0095 * uKnee), step(vec3(0.92), v));
  float l = KR * v.r + KG * v.g + KB * v.b, cb = (v.b - l) / (2.0 * (1.0 - KB)), cr = (v.r - l) / (2.0 * (1.0 - KR));
  float r = l + 2.0 * (1.0 - KR) * (cb * uChroma.y + cr * uChroma.x), b = l + 2.0 * (1.0 - KB) * (cb * uChroma.x - cr * uChroma.y);
  v = vec3(r, (l - KR * r - KB * b) / KG, b);
  gl_FragColor = vec4(v + (hash(floor(vUv * uSize) + uSeed) - 0.5) * uNoise / 255.0, 1.0);
}`;

export const MIX = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uA, uB, uKey, uLogo; uniform float uPos, uStyle, uKeyOn, uLogoOn, uBlack;
void main() {
  vec3 a = texture2D(uA, vUv).rgb, b = texture2D(uB, vUv).rgb, v;
  if (uStyle < 0.5) v = mix(a, b, uPos);
  else if (uStyle < 1.5) v = mix(a, b, smoothstep(-0.02, 0.02, uPos * 1.04 - 0.02 - vUv.x)); // from the left, soft edge
  else v = uPos < 0.5 ? a * (1.0 - 2.0 * uPos) : b * (2.0 * uPos - 1.0);
  vec4 k = texture2D(uKey, vUv); v = mix(v, k.rgb, k.a * uKeyOn);
  vec4 g = texture2D(uLogo, vUv); v = mix(v, g.rgb, g.a * uLogoOn);
  gl_FragColor = vec4(v * (1.0 - uBlack), 1.0);
}`;

/** Two pictures side by side, the line at uAt; or one picture, upside down for reading its rows from the top. */
export const SPLIT = 'precision highp float; varying vec2 vUv; uniform sampler2D uA, uB; uniform float uAt; void main() { gl_FragColor = vec4(vUv.x < uAt ? texture2D(uA, vUv).rgb : texture2D(uB, vUv).rgb, 1.0); }';
export const COPY = 'precision highp float; varying vec2 vUv; uniform sampler2D uA; uniform float uFlip; void main() { gl_FragColor = vec4(texture2D(uA, vec2(vUv.x, mix(vUv.y, 1.0 - vUv.y, uFlip))).rgb, 1.0); }';
/** A tile of the multiviewer: picture, lettering over it, frame in the colour of the lamp. */
export const TILE = `
precision highp float; varying vec2 vUv; uniform sampler2D uA, uText; uniform vec3 uFrame; uniform vec2 uPx; uniform vec4 uPicture;
void main() {
  // Place the 16:9 video above the UMD without stretching the image to the tile.
  vec2 uv = (vUv - uPicture.xy) / uPicture.zw;
  vec3 base = vec3(0.025, 0.03, 0.04);
  if (all(greaterThanEqual(uv, vec2(0.0))) && all(lessThanEqual(uv, vec2(1.0)))) base = texture2D(uA, uv).rgb;
  vec4 t = texture2D(uText, vUv); vec3 v = mix(base, t.rgb, t.a);
  vec2 d = min(vUv, 1.0 - vUv) * uPx; float edge = step(min(d.x, d.y), uFrame.r + uFrame.g > 0.3 ? min(6.0, uPx.x / 80.0) : 1.5);
  gl_FragColor = vec4(mix(v, uFrame, edge), 1.0);
}`;

/**
 * Depth of field of a lens: uLens = focal length and distance in focus in cm, f-number, pixels per cm on the
 * chip. Works on light, before the camera, as a lens does; a disc of 28 points, what is in front stays in front.
 */
export const LENS = `
precision highp float; varying vec2 vUv; uniform sampler2D uA; uniform highp sampler2D uDepth; uniform vec4 uLens; uniform vec2 uClip, uSize;
float dist(vec2 u) { float z = texture2D(uDepth, u).r; return uClip.x * uClip.y / (uClip.y - z * (uClip.y - uClip.x)); }
/** Radius of the circle of confusion in pixels, positive = behind what is in focus. */
float coc(float d) { return clamp(0.5 * uLens.w * uLens.x * uLens.x / uLens.z * (d - uLens.y) / (d * (uLens.y - uLens.x)), -14.0, 14.0); }
void main() {
  float d0 = dist(vUv), c0 = coc(d0), big = max(abs(c0), 1.0); vec3 sum = texture2D(uA, vUv).rgb; float n = 1.0;
  // what lies in front and is out of focus spreads over this point too
  for (int i = 0; i < 8; i++) { float a = float(i) * 0.7854; big = max(big, -coc(dist(vUv + vec2(cos(a), sin(a)) * 9.0 / uSize))); }
  if (big > 1.05) for (int i = 1; i < 29; i++) {
    float r = sqrt(float(i) / 28.0) * big, a = float(i) * 2.39996; vec2 u = vUv + vec2(cos(a), sin(a)) * r / uSize; float d = dist(u), c = coc(d);
    float reach = d > d0 ? min(abs(c), abs(c0)) : abs(c), w = smoothstep(r - 1.0, r + 0.5, reach + 0.5); sum += min(texture2D(uA, u).rgb, vec3(8.0)) * w; n += w;
  }
  gl_FragColor = vec4(sum / n, 1.0);
}`;
