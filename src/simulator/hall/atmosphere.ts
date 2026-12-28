import { AdditiveBlending, Color, Group, Mesh, PlaneGeometry, ShaderMaterial } from 'three';
import { FLOOR } from '../contract';
import { DECK } from './layout';

// The local cylinder runs from +.5 at the lens to -.5 at the beam's end.
// Fade towards the tangent using the chord length, instead of a hard transparent shell.
export function haze(color: number) {
  return new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { tint: {value:new Color(color)}, phase: {value:0} },
    vertexShader: `
      varying vec3 normalEye, eye, p;
      void main(){
        p=position;
        normalEye=normalMatrix*normal;
        vec4 mv=modelViewMatrix*vec4(position,1.);
        eye=-mv.xyz;
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader: `
      uniform vec3 tint;
      uniform float phase;
      varying vec3 normalEye, eye, p;
      void main(){
        float z=.5-p.y;
        float chord=max(0.,dot(normalize(normalEye),normalize(eye)));
        float dust=.93+.05*sin(phase+p.x*.09+z*13.)+.02*sin(phase*.4+p.z*.15-z*17.);
        float scatter=dust*chord*chord*(1.-smoothstep(.59,1.,z))/(1.+z*6.);
        gl_FragColor=vec4(tint*scatter*1.35,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

// Soft contact under the performers, reflected pixel bars in the lacquered stage
// and grazing reflections of the apron on the concrete. Local metres are scaled by 100.
export function stageLight(root: Group) {
  const phase = {value:0}, singer = {value:0};
  const vertexShader = `varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`;
  function surface(width:number, depth:number, y:number, z:number, code:string) {
    const m=new ShaderMaterial({vertexShader, uniforms:{phase,singer},transparent:true,depthWrite:false,
      fragmentShader:`
        uniform float phase, singer;
        varying vec2 v;
        float grain(vec2 p) { return fract(sin(dot(floor(p),vec2(12.9898,78.233)))*43758.54); }
        float shadow(vec2 d){return exp(-dot(d,d));}
        void main(){
          ${code}
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`});
    const mesh=new Mesh(new PlaneGeometry(width,depth),m);
    mesh.rotation.x=-Math.PI/2; mesh.position.set(0,y+.32,z);
    mesh.raycast=()=>{};root.add(mesh);return mesh;
  }
  const deck=surface(1144,520,DECK,-840,`
    vec2 p=(v-.5)*vec2(1144.,-520.);
    float occlusion=shadow((p-vec2(singer,135.))/vec2(47.,26.))
       +shadow((p-vec2(-249.,14.))/vec2(90.,47.))+shadow((p-vec2(248.,-17.))/vec2(97.,69.));
    float n=grain(v*vec2(180.,850.));
    float bar=(abs(p.x)-342.+(n-.5)*12.)/38.;
    float glow=exp(-pow(abs(fract(bar+.5)-.5)*4.,2.))*smoothstep(-.8,0.,bar)*(1.-smoothstep(5.,6.,bar));
    glow*=smoothstep(.06,.68,v.y)*(1.-smoothstep(.74,.87,v.y))*(.33+.67*n);
    vec3 col=mix(vec3(.015,.43,.82),vec3(.86,.018,.22),mod(floor(bar+.5),2.));
    gl_FragColor=vec4(col*glow,clamp(.8*occlusion+.44*glow,0.,.9));`);
  const apron=surface(1300,520,FLOOR,-320,`
    float n=grain(v*vec2(130.,860.));
    float x=abs(v.x-.5);
    float a=pow(v.y,3.)*(1.-smoothstep(.38,.47,x))*(.22+.25*n);
    float glint=exp(-abs(x-.32+.025*sin(phase))*26.);
    gl_FragColor=vec4(mix(vec3(.01,.12,.25),vec3(.09,.53,.85),glint),a);`);
  return {
    update(t:number, localX:number){phase.value=t*.7;singer.value=localX;},
    dispose(){for(const m of [deck,apron]){m.removeFromParent();m.geometry.dispose();m.material.dispose();}},
  };
}
