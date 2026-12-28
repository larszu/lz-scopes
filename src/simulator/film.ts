// Display optics only. The camera, signal router and metering passes have already finished.
// The laptop uses a transparent cutout, so its entire seated view takes the direct path.
import { HalfFloatType, ShaderMaterial, Vector2, WebGLRenderTarget, type Camera, type Scene, type WebGLRenderer } from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

export function filmView(renderer: WebGLRenderer, enabled: boolean) {
  if (!enabled || !renderer.extensions.has('EXT_color_buffer_float')) return null;
  const size = new Vector2();
  const sceneRT = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 2 });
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
  const output = material(`
    vec4 sceneSample=texture2D(frame,v);
    vec3 c=sceneSample.rgb;
    vec3 a=diffuse(fine,v,1.);
    vec3 b=diffuse(wide,v,1.35);
    // Warm return on the darker side of a bright edge, never tint the source itself.
    float rim=max(0.,dot(a-c,vec3(.30,.59,.11)));
    c += .125*a+.18*b+vec3(.21,.043,.012)*rim;
    vec2 edge=v-.5;
    c*=1.-.24*dot(edge,edge);
    gl_FragColor=vec4(c,sceneSample.a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    gl_FragColor.rgb *= sceneSample.a;
  `);
  const quad = new FullScreenQuad(pick);
  return (scene: Scene, camera: Camera) => {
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
    quad.material=output; quad.render(renderer);
  };
}
