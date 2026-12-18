import * as T from 'three'
import { clamp, type Track } from './types'
export class Daylight {
  sun = new T.DirectionalLight()
  fill = new T.HemisphereLight()
  bounce = new T.DirectionalLight()
  dir = new T.Vector3()
  sky: T.Mesh<T.SphereGeometry, T.ShaderMaterial>
  fog = new T.FogExp2(0xe4c6a9, 0.0019)
  constructor(public scene: T.Scene) {
    const sky = new T.ShaderMaterial({
      depthWrite: false,
      side: T.BackSide,
      uniforms: {
        sun: { value: this.dir },
        haze: { value: this.fog.color },
        day: { value: 1 },
        gold: { value: 1 },
        cloud: { value: 0 },
      },
      vertexShader: `varying vec3 vDir;
      void main(){
        vDir=position;
        gl_Position=(projectionMatrix*vec4(mat3(viewMatrix)*position,1.)).xyww;
      }`,
      fragmentShader: `varying vec3 vDir; uniform vec3 sun,haze; uniform float day,gold,cloud;
      float rnd(vec2 p){vec3 a=fract(vec3(p.xyx)*.1031);a+=dot(a,a.yzx+33.33);return fract((a.x+a.y)*a.z);}
      float n(vec2 p){
        vec2 i=floor(p),u=fract(p);u*=u*(3.-2.*u);
        return mix(mix(rnd(i),rnd(i+vec2(1.,0.)),u.x),mix(rnd(i+vec2(0.,1.)),rnd(i+1.),u.x),u.y);
      }
      float fbm(vec2 p){
        float v=0.;float w=.53;
        for(int i=0;i<6;i++){v+=w*n(p);p=mat2(1.7,-1.23,1.23,1.7)*p+5.31;w*=.49;}
        return v;
      }
      void main(){
        vec3 ray=normalize(vDir);
        float h=max(.001,ray.y);
        float d=distance(sun,ray);
        vec3 upper=mix(vec3(.12,.38,.76),vec3(.044,.124,.234),gold);
        upper=mix(upper,vec3(.28,.34,.39),cloud);
        upper=mix(vec3(.006,.011,.036),upper,day);
        vec3 col=mix(haze*(1.15-.35*gold),upper,1.-exp(-5.4*h));
        vec2 p=ray.xz/(h+.045)*vec2(1.7,3.8);
        float f=fbm(p*.67+fbm(p*.9)*.81);
        float cirrus=smoothstep(.35,.68,f)*smoothstep(.012,.22,h);
        vec3 c=mix(vec3(.41,.44,.53),vec3(1.58,1.51,1.34),smoothstep(.8,.3,f));
        c=mix(c,c*vec3(1.4,.84,.59),gold*.85);
        col=mix(col,c*(.055+day),cirrus*(.78+cloud*.2));
        vec3 rays=mix(vec3(1.,.89,.7),vec3(1.,.295,.055),gold);
        col+=rays*(1.-cloud*.95)*day*(.035/(.04+d*d*1.32)+1.5*exp(-d*17.)+12.*(1.-smoothstep(.013,.015,d)));
        gl_FragColor=vec4(col,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    })
    this.sky = new T.Mesh(new T.SphereGeometry(1, 32, 20), sky)
    this.sky.frustumCulled = false
    this.sky.renderOrder = 500
    this.scene.fog = this.fog
    scene.add(this.fill, this.sun, this.sun.target, this.bounce, this.sky)
    const s = this.sun.shadow
    s.mapSize.set(2048, 2048)
    s.camera.near = 0.2
    s.camera.far = 290
    s.bias = -0.00019
    s.normalBias = 0.018
    s.radius = 2
    this.sun.castShadow = true
  }
  setup(track: Track, menu = false, hour = track.hour) {
    const u = this.sky.material.uniforms
    const elevation = menu ? 0.104 : Math.cos(((hour - 12) * Math.PI) / 12) * 1.12
    const day = clamp((elevation + 0.3) * 3.1, 0, 1),
      gold = 1 - clamp((elevation - 0.08) * 2.7, 0, 1)
    const rain = track.weather === 'rain' ? 1 : track.weather === 'mist' ? 0.54 : 0
    const az = menu ? 0.91 : (hour - 12) * 0.165
    this.dir
      .set(-Math.sin(az) * Math.cos(elevation), Math.sin(elevation), -Math.cos(az) * Math.cos(elevation))
      .normalize()
    u.day.value = day
    u.gold.value = gold
    u.cloud.value = rain
    this.fog.color
      .set(0xb9d8ef)
      .lerp(new T.Color(0xffb877), gold)
      .lerp(new T.Color(0x99acba), rain)
      .lerp(new T.Color(0x273652), 1 - day)
    this.fog.density =
      track.weather === 'mist' ? 0.008 : track.weather === 'rain' ? 0.0034 : menu ? 0.00245 : 0.00155
    this.fill.color.set(0xc8dcff).lerp(new T.Color(0x6894dc), 1 - day)
    this.fill.groundColor.set(0xd0b7a3).lerp(new T.Color(0x707480), 1 - day)
    this.fill.intensity = menu ? 1.19 : 1.03 + day * 0.68
    this.sun.color
      .set(0xfff0d7)
      .lerp(new T.Color(0xffac69), gold)
      .lerp(new T.Color(0xa6c8ff), 1 - day)
    this.sun.intensity = menu ? 5.45 : (1.03 + day * 3.1) * (1 - rain * 0.8)
    this.bounce.position.set(6, 5, 4)
    this.bounce.color.set(menu ? 0xffe6d3 : 0xbad2ff)
    this.bounce.intensity = menu ? 1.198 : 0.41
    const size = menu ? 14 : 48
    Object.assign(this.sun.shadow.camera, { left: -size, right: size, top: size, bottom: -size })
    this.sun.shadow.camera.updateProjectionMatrix()
    this.follow(0, 0, 0)
  }
  follow(x: number, y: number, z: number) {
    this.sun.target.position.set(x, y, z)
    this.sun.position.copy(this.dir).multiplyScalar(118)
    this.sun.position.y = Math.max(21, Math.abs(this.sun.position.y))
    this.sun.position.add(this.sun.target.position)
  }
}
