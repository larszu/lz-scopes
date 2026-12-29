// Display optics only. The camera, signal router and metering passes have already finished.
// The laptop uses a transparent cutout, so its entire seated view takes the direct path.
import type { Engine } from '@babylonjs/core/Engines/engine';
import { EffectRenderer, EffectWrapper } from '@babylonjs/core/Materials/effectRenderer';
import { DepthTexture, type Texture, HalfFloatType, ShaderMaterial, Vector2, WebGLRenderTarget, type PerspectiveCamera, type Scene, type WebGLRenderer } from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

export function filmView(engine: Engine, renderer: WebGLRenderer, enabled: boolean) {
  if (!enabled || !renderer.extensions.has('EXT_color_buffer_float')) return null;
  const size = new Vector2();
  const sceneRT = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 2, depthTexture: new DepthTexture(1,1) });
  const small = () => new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  const near = small(), far = small();
  const material = (shader: string) => new ShaderMaterial({
    uniforms: { frame: {value: sceneRT.texture}, fine: {value: near.texture}, wide: {value: far.texture} },
    depthWrite: false, depthTest: false,
    vertexShader: 'varying vec2 v; void main(){v=uv; gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: `
      varying vec2 v;
      uniform sampler2D frame, fine, wide;
      vec3 highlights(vec2 p) {
        vec3 c = clamp(texture2D(frame,p).rgb,0.,6.);
        return c * smoothstep(.54,1.55,max(c.r,max(c.g,c.b)));
      }
      vec3 diffuse(sampler2D tex,vec2 p,float width) {
        vec2 d = width/vec2(textureSize(tex,0));
        return .25*texture2D(tex,p).rgb + .1875*(
          texture2D(tex,p+d).rgb+texture2D(tex,p-d).rgb+
          texture2D(tex,p+vec2(d.x,-d.y)).rgb+texture2D(tex,p+vec2(-d.x,d.y)).rgb);
      }
      void main(){ ${shader} }
    `,
  });
  const pick = material(`
    vec2 d=1./vec2(textureSize(frame,0));
    vec2 e=vec2(d.x,-d.y);
    gl_FragColor=vec4(.25*(highlights(v+d)+highlights(v-d)+highlights(v+e)+highlights(v-e)),1.);
  `);
  const spread = material('gl_FragColor=vec4(diffuse(fine,v,1.25),1.);');
  // The G-buffer stays on the GPU. Three owns the texture handles, including
  // replacements on adaptive resolution changes. Cache only the current frame set.
  const post = new EffectRenderer(engine);
  const output = new EffectWrapper({
    engine, name: 'Studio composite',
    vertexShader: `attribute vec2 position;
      varying vec2 v;
      void main(){ v=position*.5+.5; gl_Position=vec4(position,0.,1.); }`,
    samplerNames: ['frame','fine','wide','depthMap'], uniformNames: ['lens'],
    fragmentShader: `
      precision highp float;
      varying vec2 v;
      uniform sampler2D frame, fine, wide, depthMap;
      uniform vec3 lens;
      // Camera units are centimetres. Project a fixed physical proximity
      // radius. Opposed samples cancel the slope on uninterrupted flat walls.
      float distanceAt(vec2 uv) {
        float z=texture2D(depthMap,uv).r;
        return lens.x*lens.y / (lens.y - z*(lens.y-lens.x));
      }
      float horizon(vec2 uv,float z,float r) {
        float dz=z-distanceAt(uv);
        return (1.-smoothstep(6.,24.,abs(dz))) * dz * inversesqrt(dz*dz+r*r);
      }
      float contact(vec2 uv) {
        float z=distanceAt(uv);
        if(z>1500.) return 1.;
        vec2 px=1./vec2(textureSize(depthMap,0));
        float unit=clamp(lens.z/z,.25,6.);
        float shade=0.;
        vec2 dir=vec2(.924,.383);
        for(int i=0;i<8;i++){
          float r=1.5+float(i)*1.45;
          vec2 offset=dir*px*max(1.5,r*unit);
          shade+=clamp(horizon(uv+offset,z,r)+horizon(uv-offset,z,r)-.055,0.,1.);
          dir=mat2(-.737,.676,-.676,-.737)*dir;
        }
        return 1.-.081*shade;
      }
      vec3 diffuse(sampler2D tex,vec2 p,float width) {
        vec2 d=width/vec2(textureSize(tex,0)), e=vec2(d.x,-d.y);
        return .25*texture2D(tex,p).rgb+.1875*(texture2D(tex,p+d).rgb+
          texture2D(tex,p-d).rgb+texture2D(tex,p+e).rgb+texture2D(tex,p-e).rgb);
      }
      vec3 display(vec3 c) {
        // Smooth highlight shoulder and progressive desaturation, then sRGB.
        float peak=max(max(c.r,c.g),c.b);
        float excess=max(0.,peak-.72);
        float roll=.72+.28*excess/(excess+.28);
        c=mix(c,vec3(peak),excess/(excess+5.))*min(1.,roll/max(.001,peak));
        return mix(12.92*c,1.055*pow(c,vec3(1./2.4))-.055,step(vec3(.0031308),c));
      }
      void main(){
        vec4 sceneSample=texture2D(frame,v);
        vec3 c=max(vec3(0.),sceneSample.rgb);
        float key=dot(c,vec3(.2126,.7152,.0722));
        c*=mix(contact(v),1.,smoothstep(.15,.85,key));
        vec3 a=diffuse(fine,v,1.), b=diffuse(wide,v,1.35);
        float rim=max(0.,dot(a-c,vec3(.30,.59,.11)));
        c+=.125*a+.18*b+vec3(.21,.043,.012)*rim;
        vec2 edge=v-.5;
        c*=1.-.28*dot(edge,edge);
        gl_FragColor=vec4(display(c)*sceneSample.a,sceneSample.a);
      }`,
  });
  const cache = new Map<string,{ raw: WebGLTexture; wrapped: ReturnType<Engine['wrapWebGLTexture']> }>();
  function bind(name: string, tex: Texture, nearest = false) {
    const raw = (renderer.properties.get(tex) as { __webglTexture: WebGLTexture }).__webglTexture;
    let entry = cache.get(name);
    if (!entry || entry.raw !== raw) {
      entry = { raw, wrapped: engine.wrapWebGLTexture(raw, false, nearest ? 1 : 2, (tex.image as {width:number}).width, (tex.image as {height:number}).height) };
      cache.set(name, entry);
    }
    output.effect._bindTexture(name, entry.wrapped);
  }
  let lens: PerspectiveCamera;
  output.onApplyObservable.add(() => {
    bind('frame',sceneRT.texture); bind('fine',near.texture); bind('wide',far.texture);
    bind('depthMap',sceneRT.depthTexture!,true);
    output.effect.setFloat3('lens',lens.near,lens.far,size.y*lens.projectionMatrix.elements[5]/2);
  });
  const quad = new FullScreenQuad(pick);
  return (scene: Scene, camera: PerspectiveCamera) => {
    renderer.getDrawingBufferSize(size);
    const {x,y}=size;
    sceneRT.setSize(x,y);
    near.setSize(Math.ceil(x/4),Math.ceil(y/4));
    far.setSize(Math.ceil(x/16),Math.ceil(y/16));
    try {
      renderer.setRenderTarget(sceneRT);
      renderer.render(scene,camera);
      renderer.setRenderTarget(near); quad.material=pick; quad.render(renderer);
      renderer.setRenderTarget(far); quad.material=spread; quad.render(renderer);
    } finally { renderer.setRenderTarget(null); }
    if (!output.effect.isReady()) { renderer.render(scene,camera); return; }
    lens=camera;
    renderer.resetState();
    try {
      engine.wipeCaches(true);
      post.render(output);
    } finally { renderer.resetState(); }
  };
}
