import * as T from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'

// Linear scene color stays in HDR until the final exposure. The blurred pyramid
// is generated entirely from this frame, including the sun and vehicle lamps.
const vertexShader = `
  varying vec2 st;
  void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}
`
export class Lens {
  private hdr = new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, samples: 4 })
  private glow = Array.from(
    { length: 5 },
    () => new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, depthBuffer: false })
  )
  private reduce = new T.ShaderMaterial({
    vertexShader,
    uniforms: { source: { value: this.hdr.texture }, delta: { value: new T.Vector2() }, cut: { value: 0 } },
    fragmentShader: `
    varying vec2 st;uniform sampler2D source;uniform vec2 delta;uniform float cut;
    vec3 tap(vec2 p){
      vec3 c=texture2D(source,p).rgb;
      float bright=max(c.r,max(c.b,c.g));
      return c*min(1.,12./max(bright,.01))*mix(1.,smoothstep(.85,1.98,bright),cut);
    }
    void main(){
      vec2 d=delta, r=vec2(d.x,-d.y);
      vec3 total=tap(st)*4.+tap(st+d)+tap(st-d)+tap(st+r)+tap(st-r);
      gl_FragColor=vec4(total*.125,1.);
    }`,
  })
  private finish = new T.ShaderMaterial({
    vertexShader,
    uniforms: {
      frame: { value: this.hdr.texture },
      a: { value: this.glow[0].texture },
      b: { value: this.glow[1].texture },
      c: { value: this.glow[2].texture },
      d: { value: this.glow[3].texture },
      e: { value: this.glow[4].texture },
      velocity: { value: 0 },
      gain: { value: 0.16 },
    },
    fragmentShader: `
    varying vec2 st;
    uniform sampler2D frame,a,b,c,d,e;
    uniform float velocity,gain;
    void main(){
      vec2 delta=st-vec2(.5,.53);
      float edge=dot(delta,delta);
      vec3 rgb=texture2D(frame,st).rgb;
      if(velocity>.01){
        vec2 stretch=delta*edge*velocity*.016;
        rgb=(rgb*2.+texture2D(frame,st-stretch).rgb+texture2D(frame,st-stretch*2.).rgb+
          texture2D(frame,st-stretch*3.).rgb+texture2D(frame,st-stretch*4.).rgb)/6.;
      }
      vec3 bloom=texture2D(a,st).rgb*.09+texture2D(b,st).rgb*.23+texture2D(c,st).rgb*.31+
        texture2D(d,st).rgb*.42+texture2D(e,st).rgb*.49;
      rgb+=bloom*gain;
      rgb*=1.025-edge*.47;
      gl_FragColor=vec4(rgb,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  })
  private quad = new FullScreenQuad(this.finish)
  render(renderer: T.WebGLRenderer, scene: T.Scene, camera: T.Camera, speed: number, garage: boolean) {
    const { width: w, height: h } = renderer.domElement
    this.hdr.setSize(w, h)
    renderer.setRenderTarget(this.hdr)
    renderer.render(scene, camera)
    this.quad.material = this.reduce
    let prev = this.hdr
    for (const level of this.glow) {
      level.setSize(Math.max(1, prev.width >> 1), Math.max(1, prev.height >> 1))
      this.reduce.uniforms.source.value = prev.texture
      this.reduce.uniforms.delta.value.set(1.05 / prev.width, 1.05 / prev.height)
      this.reduce.uniforms.cut.value = prev === this.hdr ? 1 : 0
      renderer.setRenderTarget(level)
      this.quad.render(renderer)
      prev = level
    }
    this.quad.material = this.finish
    this.finish.uniforms.velocity.value = Math.max(0, (speed - 29) / 52)
    this.finish.uniforms.gain.value = garage ? 0.073 : 0.123
    renderer.setRenderTarget(null)
    this.quad.render(renderer)
  }
  release() {
    for (const rt of [this.hdr, ...this.glow]) rt.dispose()
  }
}
