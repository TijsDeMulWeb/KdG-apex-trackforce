import * as T from 'three'
import { deform } from './bodywork'
import type { Driver } from './simVehicle'

// Integrate light through a small, bounded volume behind each physical
// outlet. The varying cross-section and shock cells work at any view angle.
function plume() {
  return new T.ShaderMaterial({
    uniforms: { elapsed: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: `
      varying vec3 entry,eye;
      varying float seed;
      void main(){
        mat4 tube=modelMatrix*instanceMatrix;
        eye=(inverse(tube)*vec4(cameraPosition,1.)).xyz;
        entry=position;
        seed=instanceMatrix[3].x*41.;
        gl_Position=projectionMatrix*viewMatrix*tube*vec4(position,1.);
      }
    `,
    fragmentShader: `
      varying vec3 entry,eye;
      varying float seed;
      uniform float elapsed;
      void main(){
        vec3 ray=normalize(entry-eye);
        vec3 limit=mix(vec3(-.25,-.25,0.),vec3(.25,.25,1.8),step(vec3(0.),ray));
        vec3 reach=abs(limit-entry)/max(abs(ray),vec3(.00001));
        float dx=min(reach.x,min(reach.y,reach.z))/22.;
        float t=elapsed*34.+seed;
        vec3 radiance=vec3(0.);
        for(int i=0;i<22;i++){
          vec3 q=entry+ray*dx*(float(i)+.5);
          float z=q.z;
          float cell=sin(z*24.-t*.62);
          vec2 offset=vec2(sin(z*14.-t*.86),cos(z*11.-t))*.018*z;
          vec2 xy=q.xy-offset;
          float flicker=sin(z*18.-t*1.6+46.*xy.x)*cos(z*12.-t*.79+33.*xy.y);
          float width=.075+.034*sin(min(3.14,z*4.))+.014*cell+.024*flicker*z;
          float r=dot(xy,xy)/(width*width);
          float fade=1.-smoothstep(.12,1.64+.11*sin(t*.71),z*(1.+.2*flicker));
          float shock=.61+.31*cell+.08*flicker;
          float core=exp(-r*3.4)*fade*fade*shock;
          float flame=exp(-r*1.4)*fade*shock;
          float halo=exp(-r*.64)*fade;
          radiance+=vec3(.48,2.1,4.)*core+vec3(.004,.47,3.)*flame+vec3(0.,.042,.7)*halo;
        }
        gl_FragColor=vec4(radiance*dx*6.,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
}

export class Exhaust {
  private light = new T.PointLight(0x066dff, 0, 3.8, 1.8)
  private material = plume()
  private outlets: T.Vector3[] = []
  private jets: T.InstancedMesh
  constructor(shell: T.Group, car: number, hits: T.Vector4) {
    // Dimensions come from the beveled lips in art/cars.py.
    const spacing = car === 1 ? [0.432, 0.584] : [car === 2 ? 0.284 : 0.566]
    for (const side of [-1, 1])
      for (const x of spacing) {
        this.outlets.push(new T.Vector3(x * side, car === 1 ? 0.529 : 0.577, 2.388 - 0.192 * x ** 3.6))
      }
    const box = new T.BoxGeometry(0.5, 0.5, 1.8).translate(0, 0, 0.9)
    this.jets = new T.InstancedMesh(box, this.material, this.outlets.length)
    this.jets.visible = false
    this.jets.renderOrder = 5
    this.mount(hits)
    // Keep the light attached while off to avoid material recompilation
    // when the player starts or releases nitro.
    shell.add(this.light, this.jets)
  }
  mount(hits: T.Vector4) {
    const mount = new T.Object3D()
    if (this.outlets.length === 4) mount.scale.set(0.8, 0.8, 0.92)
    this.outlets.forEach(({ x, y, z }, i) => {
      deform(mount.position, x, y, z, 3, hits)
      mount.rotation.set(0.012 + hits.y * 0.08, Math.sign(x) * (0.02 + hits.y * 0.084), 0)
      mount.updateMatrix()
      this.jets.setMatrixAt(i, mount.matrix)
    })
    this.jets.instanceMatrix.needsUpdate = true
    this.jets.computeBoundingSphere()
    this.light.position.set(0, 0.49 - hits.y * 0.09, 2.86 - hits.y * 0.25)
  }
  update(d: Driver) {
    this.jets.visible = d.boosting
    const elapsed = d.nitroMax - d.nitro
    this.material.uniforms.elapsed.value = elapsed
    this.light.intensity = d.boosting ? 8.6 + 1.6 * Math.sin(elapsed * 55) : 0
  }
}
