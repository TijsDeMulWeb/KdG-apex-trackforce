import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { paint, rims } from './types'
import type { Driver } from './simVehicle'
import type { Damage } from './parts'
import { Bodywork } from './bodywork'
import { Exhaust } from './exhaust'
const pool: T.Group[] = []
export async function loadCars() {
  await Promise.all(
    [0, 1, 2].map(async (i) => {
      const g = await new GLTFLoader().loadAsync(import.meta.env.BASE_URL + 'models/car' + i + '.glb')
      pool[i] = g.scene
      g.scene.traverse((obj) => {
        if (obj instanceof T.Mesh) {
          obj.geometry.userData.shared = true
          obj.castShadow = obj.receiveShadow = true
        }
      })
    })
  )
}
export class Vehicle {
  root = new T.Group()
  mesh: T.Group
  wheels: T.Object3D[] = []
  mats = new Map<string, T.MeshStandardMaterial>()
  shadow: T.Mesh
  private bodywork: Bodywork
  private exhaust?: Exhaust
  constructor(
    public car: number,
    body: number,
    rim: number
  ) {
    this.mesh = pool[car].clone()
    this.root.add(this.mesh)
    this.mesh.traverse((o) => {
      if (o instanceof T.Mesh) {
        const copy = (m: T.MeshStandardMaterial) => {
          const key = m.name
          if (this.mats.has(key)) return this.mats.get(key)!
          let fresh: T.MeshStandardMaterial
          if (key === 'Paint') {
            fresh = new T.MeshPhysicalMaterial({
              color: paint[body],
              metalness: 0.39,
              roughness: 0.245,
              clearcoat: 1,
              clearcoatRoughness: 0.085,
              envMapIntensity: 1.04,
            })
          } else if (key === 'Glass') {
            fresh = new T.MeshPhysicalMaterial({
              color: 0x0d1822,
              roughness: 0.088,
              metalness: 0.31,
              clearcoat: 1,
              clearcoatRoughness: 0.065,
            })
          } else {
            fresh = m.clone()
            if (key === 'Rim') {
              fresh.color.set(rims[rim])
              fresh.metalness = 0.73
              fresh.roughness = 0.29
            } else if (key === 'Tail') {
              fresh.toneMapped = false
              fresh.emissive.set(0xff210b)
              fresh.emissiveIntensity = 1.5
            }
          }
          fresh.name = key
          this.mats.set(key, fresh)
          return fresh
        }
        o.material = Array.isArray(o.material) ? o.material.map(copy) : copy(o.material)
      }
    })
    this.wheels = ['FL', 'FR', 'RL', 'RR'].map((n) => this.mesh.getObjectByName('Wheel' + n)!).filter(Boolean)
    // Keep the wheels on their contact plane while the sprung body rolls.
    this.root.add(...this.wheels)
    this.bodywork = new Bodywork(this.mesh, this.wheels, this.mats)
    const shadow = new T.Mesh(
      new T.PlaneGeometry(3.2, 6.1),
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        vertexShader:
          'varying vec2 p;void main(){p=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader:
          'varying vec2 p;void main(){vec2 v=abs(p*2.-1.);float r=pow(pow(v.x,5.)+pow(v.y,5.),.2);gl_FragColor=vec4(.003,.002,.006,.88*(1.-smoothstep(.43,.88,r)));}',
      })
    )
    shadow.rotation.x = -Math.PI * 0.5
    shadow.position.y = 0.018
    this.root.add(shadow)
    this.shadow = shadow
  }
  setDamage(d: Damage) {
    if (this.bodywork.apply(d)) this.exhaust?.mount(this.bodywork.hits)
  }
  update(d: Driver, cockpit = false) {
    this.root.position.set(d.x, d.y + 0.008, d.z)
    this.root.rotation.set(d.section.loop ?? Math.atan(d.section.grade), d.yaw, 0, 'YXZ')
    this.setDamage(d.condition)
    this.bodywork.pose(d.pitch - this.root.rotation.x, d.roll, d.heave, d.wheelSpin, d.steer)
    if (d.index === 0 || d.boosting) this.exhaust ??= new Exhaust(this.mesh, this.car, this.bodywork.hits)
    this.exhaust?.update(d)
    this.shadow.visible = d.grounded
    const needle = this.mesh.getObjectByName('Tach')
    if (needle) needle.rotation.z = -Math.min(1, d.rpm / 9000) * Math.PI * 0.89
    const steering = this.mesh.getObjectByName('Steering')
    if (steering) steering.rotation.z = d.steer * 3
    const glass = this.mats.get('Glass'),
      tail = this.mats.get('Tail')
    if (glass) glass.visible = !cockpit
    if (tail) tail.emissiveIntensity = d.braking ? 6 : 1.7
  }
}
