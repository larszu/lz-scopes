import { BufferGeometry, Float32BufferAttribute, Group, Points, RectAreaLight, ShaderMaterial } from 'three';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import { DESK, FLOOR, LAYER, ROOMS } from '../contract';
import { dice } from '../kit';

export const strips = [-170, 170];
const ceiling = FLOOR + ROOMS.regie.h - 8;

/** Match the luminous faces of the two existing ceiling fixtures, in centimetres.
 * World layer only: even a bright reflection must not change the scopes' render target. */
export function practicals(root: Group) {
  RectAreaLightUniformsLib.init();
  const group = new Group();
  root.add(group);
  const random = dice(294), positions: number[] = [];
  for (const x of strips) {
    const light = new RectAreaLight(0xdce9ff, 3.5, 4.4, 412);
    light.position.set(x, ceiling - 0.1, 40);
    light.rotation.x = -Math.PI / 2;
    light.layers.set(LAYER.world);
    group.add(light);
    for (let i = 0; i < 180; i++) positions.push(x + (random() - 0.5) * 112, random(), 40 + (random() - 0.5) * 412);
  }
  // One draw call. Slow settling, cross-draft and a soft fade before particles wrap.
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  const elapsed = { value: 0 };
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { elapsed, bottom: { value: DESK + 12 }, height: { value: ceiling - DESK - 14 } },
    vertexShader: `
      uniform float elapsed, bottom, height;
      varying float strength;
      void main() {
        float phase = position.y * 6.283185;
        float h = fract(position.y - elapsed * (0.008 + 0.004 * sin(phase)));
        vec3 p = vec3(position.x + 7.0 * sin(elapsed * 0.34 + phase + position.z * 0.02),
                      bottom + height * h, position.z + 3.0 * cos(elapsed * 0.41 + phase));
        vec4 eye = modelViewMatrix * vec4(p, 1.0);
        float lateral = abs(abs(p.x) - 170.0);
        strength = 0.27 * smoothstep(0.0, 0.35, h) * (1.0 - smoothstep(0.88, 1.0, h))
                 * smoothstep(22.0, 80.0, -eye.z) * (1.0 - smoothstep(230.0, 500.0, -eye.z))
                 * (1.0 - smoothstep(3.0, 12.0 + 60.0 * (1.0 - h), lateral));
        gl_Position = projectionMatrix * eye;
        gl_PointSize = clamp(280.0 / max(1.0, -eye.z), 1.5, 4.0);
      }`,
    fragmentShader: `
      varying float strength;
      void main() {
        float a = 1.0 - smoothstep(0.0, 0.5, length(gl_PointCoord - 0.5));
        gl_FragColor = vec4(0.75, 0.85, 1.0, a * strength);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const dust = new Points(geometry, material);
  dust.layers.set(LAYER.world);
  dust.raycast = () => {};
  dust.frustumCulled = false;
  group.add(dust);
  return {
    update(seconds: number) { elapsed.value = seconds; },
    dispose() { group.removeFromParent(); geometry.dispose(); material.dispose(); },
  };
}
