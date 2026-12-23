// Shading simulator without a graphics chip: the processor draws, and every lamp counts for every point. So
// surfaces are matt, nothing mirrors the room, and the lamps that only decorate stay dark (userData.decor).

import { ShaderChunk, type Object3D } from 'three';

const MARK = '// plain light';
/** Swaps the light model of all standard materials; before the first picture. */
export function plainLight() {
  if (ShaderChunk.lights_physical_pars_fragment.includes(MARK)) return;
  ShaderChunk.lights_physical_pars_fragment += /* glsl */`
${MARK}
#define PLAIN BRDF_Lambert( material.diffuseContribution + 0.5 * material.specularColor * material.metalness )
void RE_Direct_Plain( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  reflectedLight.directDiffuse += saturate( dot( geometryNormal, directLight.direction ) ) * directLight.color * PLAIN;
}
void RE_IndirectDiffuse_Plain( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  reflectedLight.indirectDiffuse += irradiance * PLAIN;
}
#undef RE_Direct
#undef RE_IndirectDiffuse
#undef RE_IndirectSpecular
#define RE_Direct RE_Direct_Plain
#define RE_IndirectDiffuse RE_IndirectDiffuse_Plain
`;
}
export function dimDecor(scene: Object3D) { scene.traverse((o) => { if (o.userData.decor) o.visible = false; }); }
