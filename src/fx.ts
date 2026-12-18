import * as T from 'three'
import type { Driver } from './sim'
type Particle = { p: T.Vector3; v: T.Vector3; age: number; life: number; spark: boolean; soot?: boolean }
const vapor = new T.Color(0xffffff),
  soot = new T.Color(0x454954)
export class Effects {
  group = new T.Group()
  particles: Particle[] = []
  sparks = new T.InstancedMesh(
    new T.BoxGeometry(0.016, 0.017, 0.19),
    new T.MeshBasicMaterial({ color: new T.Color(8, 3, 0.18) }),
    96
  )
  smoke = new T.InstancedMesh(
    new T.IcosahedronGeometry(1, 1),
    new T.MeshStandardMaterial({ color: 0xbdb9b2, transparent: true, opacity: 0.105, depthWrite: false }),
    96
  )
  rain = new T.InstancedMesh(
    new T.CylinderGeometry(0.004, 0.006, 0.56, 3),
    new T.MeshBasicMaterial({ color: 0xd9e8ff, transparent: true, opacity: 0.32, depthWrite: false }),
    1100
  )
  drops = Array.from(
    { length: 1100 },
    () => new T.Vector3((Math.random() - 0.5) * 36, Math.random() * 18 - 2, (Math.random() - 0.5) * 36)
  )
  constructor() {
    this.smoke.setColorAt(0, vapor)
    this.group.add(this.smoke, this.sparks, this.rain)
    this.group.children.forEach((o) => (o.frustumCulled = false))
    this.reset()
  }
  reset() {
    this.particles = []
    this.smoke.count = this.sparks.count = 0
    this.rain.visible = false
  }
  weather(dt: number, rain: boolean, cam: T.Camera) {
    const t = new T.Object3D()
    if ((this.rain.visible = rain)) {
      t.rotation.z = 0.14
      this.drops.forEach((v, i) => {
        v.y -= dt * 26
        if (v.y < -4) v.y += 18
        t.position.copy(cam.position).add(v)
        t.updateMatrix()
        this.rain.setMatrixAt(i, t.matrix)
      })
      this.rain.instanceMatrix.needsUpdate = true
    }
  }
  update(dt: number, d: Driver, rain: boolean, cam: T.Camera) {
    this.weather(dt, rain, cam)
    const t = new T.Object3D()
    const a = d.yaw,
      c = Math.cos(a),
      s = Math.sin(a)
    // A failing engine vents smoke from its own bay, independently of tire slip.
    const leak = T.MathUtils.smoothstep(d.condition.engine, 0.35, 0.87)
    if (leak > 0 && d.section.loop === undefined && Math.random() < dt * leak * 28) {
      const side = d.condition.left > d.condition.right ? -0.49 : 0.49
      const back = d.car === 1 ? -1.56 : 1.55
      this.particles.push({
        p: new T.Vector3(
          d.x + c * side + s * back,
          d.y + (back > 0 ? 0.87 : 0.73) - Math.sin(d.pitch) * back,
          d.z - s * side + c * back
        ),
        v: new T.Vector3(
          0.26 * d.vx + Math.random() - 0.5,
          1.4 + Math.random(),
          0.26 * d.vz + Math.random() - 0.5
        ),
        age: 0,
        life: 0.66 + Math.random() * 0.54,
        spark: false,
        soot: true,
      })
    }
    for (const spark of [true, false]) {
      const f = spark
        ? d.impact
        : d.grounded && Math.abs(d.speed) > 6
          ? Math.max(d.slip, d.offroad ? 0.35 : rain ? 0.22 : 0)
          : 0
      if (f < 0.12) continue
      for (let i = 0; i < Math.min(16, Math.ceil(dt * (spark ? 400 : 100) * f)); i++) {
        const side = spark ? d.impactSide : (Math.random() < 0.5 ? -1 : 1) * 0.86,
          back = spark ? Math.random() * 3 - 1.5 : 1.55
        this.particles.push({
          p: new T.Vector3(d.x + c * side + s * back, d.y + 0.13, d.z - s * side + c * back),
          v: new T.Vector3(
            (Math.random() - 0.5) * 4,
            Math.random() * (spark ? 6 : 1.5),
            Math.random() * 3 - 1.5
          ),
          age: 0,
          life: spark ? 0.16 + Math.random() * 0.32 : 0.54 + Math.random() * 0.48,
          spark,
        })
      }
    }
    this.sparks.count = this.smoke.count = 0
    this.particles = this.particles.filter((p) => {
      p.age += dt
      const mesh = p.spark ? this.sparks : this.smoke
      if (p.age > p.life || mesh.count >= 96) return false
      p.p.addScaledVector(p.v, dt)
      t.position.copy(p.p)
      if (p.spark) {
        p.v.y -= dt * 14
        t.rotation.set(p.v.y, a + p.v.x * 0.08, 0)
        t.scale.setScalar(1 - p.age / p.life)
      } else {
        mesh.setColorAt(mesh.count, p.soot ? soot : vapor)
        t.rotation.set(p.age, p.v.x, p.age)
        const growth = Math.sin((p.age / p.life) * Math.PI)
        t.scale.setScalar(p.soot ? 0.062 + growth * 0.35 : 0.14 + growth * 0.52)
      }
      t.updateMatrix()
      mesh.setMatrixAt(mesh.count++, t.matrix)
      return true
    })
    this.smoke.instanceMatrix.needsUpdate = this.sparks.instanceMatrix.needsUpdate = true
    this.smoke.instanceColor!.needsUpdate = true
  }
}
