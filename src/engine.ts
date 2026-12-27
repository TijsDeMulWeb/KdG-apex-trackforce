import * as T from 'three'
import { Course } from './course'
import { Daylight } from './light'
import { loadCars, Vehicle } from './vehicle'
import { tracks } from './tracks'
import { clamp, type Track } from './types'
import { profile } from './save'
import { buildWorld, loadWorld, makeProp } from './world'
import { align, badge, gantry, roadModel } from './road'
import type { Simulation } from './sim'
import { Effects } from './fx'
import { Lens } from './lens'

const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
const reducedMotion =
  typeof matchMedia === 'undefined' ? null : matchMedia('(prefers-reduced-motion: reduce)')
export function dispose(group: T.Object3D) {
  group.traverse((o) => {
    if (o instanceof T.Mesh || o instanceof T.Line || o instanceof T.Points) {
      if (!o.geometry.userData.shared) o.geometry.dispose()
      if (o instanceof T.InstancedMesh) o.dispose()
      for (const m of Array.isArray(o.material) ? o.material : [o.material])
        if (!m.userData.shared) m.dispose()
    }
  })
  group.removeFromParent()
}
function studio() {
  const group = new T.Group()
  const back = new T.MeshStandardMaterial({
    color: 0x242932,
    roughness: 0.5,
    metalness: 0.3,
    side: T.DoubleSide,
  })
  const glow = new T.MeshBasicMaterial({ color: new T.Color(4, 4.7, 5.5) })
  const strip = new T.MeshBasicMaterial({ color: new T.Color(2, 0.22, 0.02) })
  const wall = new T.Mesh(new T.CylinderGeometry(11, 11, 8, 64, 1, true), back)
  wall.position.y = 3
  group.add(wall)
  for (const [h, r, mat] of [
    [-0.12, 14, back],
    [-0.018, 3.8, back],
    [5.3, 14, back],
    [5.22, 5, glow],
  ] as const) {
    const floor = new T.Mesh(new T.CylinderGeometry(r, r, 0.035, 96), mat)
    floor.receiveShadow = true
    floor.position.y = h
    group.add(floor)
  }
  for (const r of [3.65, 4.2, 9]) {
    const ring = new T.Mesh(new T.TorusGeometry(r, 0.024, 8, 100), r === 3.65 ? strip : glow)
    ring.rotation.x = Math.PI / 2
    ring.position.y = r === 3.65 ? 0 : -0.094
    group.add(ring)
  }
  for (let i = 0; i < 48; i++) {
    const a = (2 * Math.PI * i) / 48,
      light = new T.Mesh(new T.BoxGeometry(0.14, 5.4, 0.15), i % 4 ? back : glow)
    light.position.set(Math.sin(a) * 10.78, 2.52, Math.cos(a) * 10.78)
    group.add(light)
  }
  const logo = badge(5.5)
  logo.position.set(0, 2.9, -9.6)
  group.add(logo)
  return group
}

export class Engine {
  canvas = document.querySelector<HTMLCanvasElement>('#view')!
  renderer = new T.WebGLRenderer({
    canvas: this.canvas,
    antialias: true,
    powerPreference: 'high-performance',
  })
  scene = new T.Scene()
  camera = new T.PerspectiveCamera(54, innerWidth / innerHeight, 0.055, 3600)
  light = new Daylight(this.scene)
  course = new Course(tracks[0])
  terrain = new T.Group()
  ribbon = new T.Group()
  props = new T.Group()
  vehicles: Vehicle[] = []
  driveLights = new T.Group()
  fx = new Effects()
  private post = new Lens()
  private timingPosts: T.MeshStandardMaterial[] = []
  private speed = 0
  private reviewAt = 0
  mode: 'menu' | 'race' | 'editor' | 'garage' | 'preview' = 'menu'
  clock = 0
  orbit = 0.92
  lens = 0
  cameraYaw = 0
  snap = true
  lastCapture = -99
  private target = new T.WebGLCubeRenderTarget(128, {
    type: T.HalfFloatType,
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
  })
  private cube = new T.CubeCamera(0.4, 1700, this.target)
  constructor() {
    const assets = (window as any).APEX_MODELS
    if (assets) {
      const urls: Record<string, string> = {}
      T.DefaultLoadingManager.setURLModifier((url) => {
        const file = url.split('/').pop()!
        if (!assets[file]) return url
        if (!urls[file]) {
          const str = atob(assets[file]),
            bytes = new Uint8Array(str.length)
          for (let i = 0; i < str.length; i++) bytes[i] = str.charCodeAt(i)
          urls[file] = URL.createObjectURL(new Blob([bytes], { type: 'model/gltf-binary' }))
          delete assets[file]
        }
        return urls[file]
      })
    }
    const r = this.renderer
    r.toneMapping = T.ACESFilmicToneMapping
    r.toneMappingExposure = 1.08
    r.shadowMap.type = T.PCFShadowMap
    this.cube.children.forEach((c) => (c.userData.capture = true))
    window.addEventListener('resize', () => this.resize())
    this.resize()
  }
  async load() {
    await Promise.all([loadWorld(), loadCars()])
    this.home()
  }
  resize() {
    const r = this.renderer
    r.shadowMap.enabled = profile.quality > 0
    if (profile.quality < 2) this.post.release()
    r.setPixelRatio(
      Math.min(
        window.devicePixelRatio,
        [0.78, 1, 1.65][profile.quality],
        (profile.quality === 2 ? 2560 : 1920) / innerWidth
      )
    )
    r.setSize(innerWidth, innerHeight, false)
    this.camera.aspect = innerWidth / innerHeight
    this.camera.updateProjectionMatrix()
    if (this.mode === 'menu' || this.mode === 'garage') this.showcase()
  }
  reset(mode: Engine['mode']) {
    this.speed = 0
    this.scene.fog = this.light.fog
    this.mode = mode
    this.snap = true
    this.lastCapture = -99
    this.clock = 0
    this.camera.clearViewOffset()
    for (const obj of [
      this.ribbon,
      this.props,
      this.terrain,
      this.driveLights,
      ...this.vehicles.map((o) => o.root),
    ])
      dispose(obj)
    this.vehicles = []
    this.driveLights = new T.Group()
    this.fx.reset()
    this.fx.group.removeFromParent()
    this.scene.environment = null
    this.light.sky.visible = true
  }
  capture(pos: T.Vector3) {
    const r = this.renderer
    this.cube.position.copy(pos)
    this.cube.position.y += 1.25
    this.vehicles.forEach((o) => (o.root.visible = false))
    this.fx.group.visible = false
    this.scene.environment = null
    r.shadowMap.autoUpdate = false
    this.cube.update(r, this.scene)
    r.shadowMap.autoUpdate = true
    this.vehicles.forEach((o) => (o.root.visible = true))
    this.fx.group.visible = true
    this.scene.environment = this.target.texture
    this.scene.environmentIntensity = this.mode === 'garage' ? 0.82 : 0.61
    this.lastCapture = this.clock
  }
  track(course: Course, editor = false, hidden = -1) {
    this.course = course
    dispose(this.terrain)
    this.terrain = buildWorld(course.track, course, editor)
    this.scene.add(this.terrain)
    this.light.setup(course.track, this.mode === 'menu')
    this.road(course, false, hidden)
  }
  road(c: Course | null, dragging = false, hidden = -1) {
    dispose(this.ribbon)
    dispose(this.props)
    this.ribbon = new T.Group()
    this.props = new T.Group()
    this.scene.add(this.ribbon, this.props)
    if (!c) return
    this.course = c
    this.ribbon.add(
      roadModel(
        c,
        dragging ? 'drag' : this.mode === 'preview' ? 'race' : this.mode === 'garage' ? 'menu' : this.mode,
        hidden
      )
    )
    this.objects(c.track)
  }
  objects(t: Track) {
    dispose(this.props)
    this.props = new T.Group()
    this.scene.add(this.props)
    for (const o of t.props) {
      const obj =
        o.kind === 'checkpoint' ? gantry(this.course.nearest(o.x, o.z, o.h).width, false) : makeProp(o.kind)
      obj.position.set(o.x, o.h, o.z)
      obj.rotation.y = o.yaw
      obj.scale.setScalar(o.scale)
      this.props.add(obj)
    }
  }
  home(garage = false) {
    this.reset(garage ? 'garage' : 'menu')
    this.orbit = garage ? 2.36 : 0.765
    if (!garage) this.track(new Course(tracks[0]))
    else {
      this.terrain = studio()
      this.scene.add(this.terrain)
      this.light.setup({ ...tracks[0], hour: 13.6 }, true)
      this.light.sky.visible = false
      this.light.sun.position.set(-4, 8, -2)
      this.light.sun.color.set(0xfffaf7)
      this.light.bounce.intensity = 2.1
      this.light.fill.intensity = 1.42
    }
    this.capture(v())
    this.displayCar(profile.car)
    this.showcase()
  }
  displayCar(car: number) {
    this.vehicles.forEach((o) => dispose(o.root))
    const model = new Vehicle(car, profile.colors[car], profile.wheels[car])
    model.setDamage(profile.damage[car])
    this.vehicles = [model]
    model.root.position.y = 0.006
    this.scene.add(model.root)
    if (this.mode === 'preview') {
      const point = this.course.at(this.reviewAt)
      align(model.root, point)
      model.root.rotation.set(Math.atan(point.grade), model.root.rotation.y, 0, 'YXZ')
      model.root.position.y += 0.008
    }
  }
  preview(track: Track) {
    this.reset('preview')
    const course = new Course(track)
    this.track(course)
    this.reviewAt = Math.min(32, course.length * 0.18)
    const p = course.at(this.reviewAt)
    this.light.follow(p.x, p.y, p.z)
    this.capture(v(p.x, p.y, p.z))
    this.displayCar(profile.car)
    this.scene.add(this.fx.group)
    this.reviewCamera(0)
  }
  private reviewCamera(dt: number) {
    const c = this.camera,
      w = innerWidth,
      h = innerHeight
    const p = this.course.at(this.reviewAt),
      q = this.course.at(this.reviewAt - 8.5)
    const lateral = 3 + Math.sin(this.clock * 0.23) * 1.48
    c.position.set(
      q.x - q.dz * lateral,
      q.y + 2.25 + 0.34 * Math.cos(this.clock * 0.26),
      q.z + q.dx * lateral
    )
    c.lookAt(p.x, p.y + 0.88, p.z)
    c.fov = Math.max(32, 52 / (w / h))
    c.setViewOffset(w, h, -w * 0.197, -h * 0.065, w, h)
    c.updateProjectionMatrix()
    this.fx.weather(dt, this.course.track.weather === 'rain', c)
  }
  showcase() {
    const garage = this.mode === 'garage',
      aspect = innerWidth / innerHeight,
      small = aspect < 1.17
    const sway = garage && reducedMotion?.matches ? 0 : Math.sin(this.clock * 0.16) * 0.027
    const a = this.orbit + sway
    const radius = garage ? 7.95 : 7.24
    const cam = this.camera,
      sw = innerWidth,
      sh = innerHeight
    cam.position.set(
      Math.sin(a) * radius,
      garage ? 1.68 : 1.54 + 0.06 * Math.cos(this.clock * 0.19),
      Math.cos(a) * radius
    )
    cam.lookAt(0, 0.63, 0)
    const width = small ? 6.28 : Math.max(7.45, Math.min(11.25, aspect * 4.33)) * (garage ? 1.13 : 1)
    cam.fov = (2 * Math.atan(width / (2 * radius * aspect)) * 180) / Math.PI
    cam.setViewOffset(
      sw,
      sh,
      -sw * (small ? 0 : garage ? 0.16 : 0.161),
      sh * (small ? (garage ? 0.207 : 0.178) : garage ? -0.01 : -0.048),
      sw,
      sh
    )
    cam.updateProjectionMatrix()
  }
  race(sim: Simulation) {
    this.reset('race')
    this.track(sim.course)
    sim.terrainHeight = this.terrain.userData.height
    sim.scenery = this.terrain.userData.collisions
    for (const d of sim.drivers) {
      const model = new Vehicle(
        d.car,
        d.index ? (d.index + 2) % 8 : profile.colors[d.car],
        d.index ? 1 : profile.wheels[d.car]
      )
      this.vehicles.push(model)
      this.scene.add(model.root)
      model.update(d)
    }
    this.timingPosts = []
    if (sim.options.laps > 0)
      for (const distance of sim.checkpoints) {
        const p = sim.course.at(distance)
        const sensor = new T.MeshStandardMaterial({
          color: 0x101822,
          emissive: 0x111823,
          emissiveIntensity: 1.55,
        })
        this.timingPosts.push(sensor)
        if (
          p.type === 'loop' ||
          p.type === 'tunnel' ||
          sim.course.track.props.some((o) => o.kind === 'checkpoint' && Math.hypot(o.x - p.x, o.z - p.z) < 4)
        ) {
          sensor.dispose()
          continue
        }
        for (const side of [-1, 1]) {
          const post = new T.Group()
          const frame = new T.Mesh(
            new T.BoxGeometry(0.23, 2.52, 0.23),
            new T.MeshStandardMaterial({ color: 0x202126, metalness: 0.4 })
          )
          frame.position.y = 1.26
          post.add(frame)
          const beam = new T.Mesh(new T.BoxGeometry(0.26, 1.18, 0.27), sensor)
          beam.position.y = 1.86
          post.add(beam)
          this.ribbon.add(align(post, p, side * (p.width * 0.5 + 1.43)))
        }
      }
    const light = new T.SpotLight(0xfff5dd, 375, 65, 0.525, 0.67, 1.25)
    light.position.set(0, 0.77, -1.92)
    light.target.position.set(0, 0.12, -13)
    this.driveLights.add(light, light.target)
    this.scene.add(this.driveLights, this.fx.group)
    this.follow(sim, 0)
    this.capture(this.vehicles[0].root.position)
  }
  follow(sim: Simulation, dt: number, count = 0) {
    this.timingPosts.forEach((mat, i) =>
      mat.emissive.set(i < sim.nextCheckpoint ? 0x0aea93 : i === sim.nextCheckpoint ? 0xff561a : 0x141920)
    )
    const player = sim.player,
      cam = this.camera,
      mode = profile.camera,
      t = this.course.track
    sim.drivers.forEach((d, i) => this.vehicles[i].update(d, i === 0 && mode === 3))
    const factor = (k: number) => (this.snap ? 1 : 1 - Math.exp(-k * dt))
    // Let the chase camera look part-way down the actual path during a slide.
    const slide = mode < 2 ? clamp(player.sideslip, -0.55, 0.55) * player.slip * 0.6 : 0
    const delta = player.yaw - slide - this.cameraYaw
    this.cameraYaw += Math.atan2(Math.sin(delta), Math.cos(delta)) * factor(mode > 1 ? 200 : 8.6)
    this.speed = Math.abs(player.speed)
    const speed = clamp(this.speed / 80, 0, 1)
    const pos = this.vehicles[0].root.position
    const heading = this.cameraYaw
    const sin = Math.sin(heading),
      cos = Math.cos(heading)
    const grade = clamp(player.section.grade, -0.35, 0.35)
    const close = mode === 1
    const phase = clamp((count - 0.35) / 2.65, 0, 1),
      intro = phase * phase * (3 - 2 * phase)
    const distance = (close ? 5.25 : 7.9) + speed * 0.67 - intro * (close ? 0.95 : 3.34)
    const shake = player.impact * 0.148
    if (player.section.loop !== undefined) {
      const onCar = this.vehicles[0].root
      const eyeY = [1.005, 1.077, 0.989][player.car]
      const eye =
        mode === 3
          ? v(-0.355, eyeY, 0.177)
          : mode === 2
            ? v(0, 1.035, -1.04)
            : v(0, close ? 1.95 : 3.24, close ? 5.25 : 7.7)
      const aim = mode === 3 ? v(-0.355, eyeY + 0.17, -3) : mode === 2 ? v(0, 1.54, -6) : v(0, 1.15, -6)
      cam.up.set(0, 1, 0).applyQuaternion(onCar.quaternion)
      cam.position.copy(onCar.localToWorld(eye))
      cam.lookAt(onCar.localToWorld(aim))
      cam.up.set(0, 1, 0)
    } else if (mode < 2) {
      const eye = v(
        pos.x + sin * distance + cos * intro * 1.52,
        pos.y + (close ? 1.73 : 3.06) + speed * 0.3 - grade * distance - intro * (close ? 0.38 : 1.71),
        pos.z + cos * distance - sin * intro * 1.52
      )
      if (!t.walls && sim.terrainHeight) eye.y = Math.max(eye.y, sim.terrainHeight(eye.x, eye.z) + 1.2)
      if (t.walls || player.section.type === 'tunnel' || player.y > 0.35) {
        const s = this.course.nearest(eye.x, eye.z, eye.y - 2)
        const off = (eye.z - s.z) * s.dx - (eye.x - s.x) * s.dz
        const fix = off - clamp(off, -s.width / 2 + 0.24, s.width / 2 - 0.24)
        eye.x += s.dz * fix
        eye.z -= s.dx * fix
        eye.y = Math.max(eye.y, s.y + 1.23)
      }
      cam.position.copy(eye)
      cam.position.y += Math.sin(this.clock * 145) * shake
      const ahead = (close ? 5 : 6.35) * (1 - intro * 0.87)
      cam.lookAt(pos.x - sin * ahead, pos.y + (close ? 0.78 : 0.84) + grade * ahead, pos.z - cos * ahead)
      cam.rotateZ(-player.roll * 0.41)
    } else {
      const dash = mode === 3,
        eyeY = [1.005, 1.077, 0.989][player.car]
      const obj = this.vehicles[0].mesh
      cam.position.copy(obj.localToWorld(dash ? v(-0.355, eyeY, 0.177) : v(0, 1.035, -1.04)))
      cam.lookAt(obj.localToWorld(dash ? v(-0.355, eyeY - 0.12, -3) : v(0, 0.95, -6.5)))
      cam.rotateZ(player.roll * 0.7)
    }
    const boostFov = player.boosting ? (mode >= 2 ? 3 : 6) : 0
    this.lens +=
      ((mode === 3 ? 56 : mode === 2 ? 68 : close ? 62 : 56) + speed * 10 + boostFov - this.lens) * factor(4)
    cam.fov = this.lens + (innerWidth < innerHeight ? 19 : 0)
    cam.updateProjectionMatrix()
    const hour = (t.hour + (profile.cycle ? sim.time / 30 : 0)) % 24
    if (profile.cycle) this.light.setup(t, false, hour)
    this.light.follow(pos.x, pos.y, pos.z)
    this.driveLights.position.copy(pos)
    this.driveLights.rotation.copy(this.vehicles[0].root.rotation)
    this.driveLights.visible =
      hour < 7 || hour > 17 || player.section.type === 'tunnel' || t.weather !== 'clear'
    this.fx.update(dt, player, t.weather === 'rain', cam)
    if (profile.quality === 2 && this.clock - this.lastCapture > 5 && dt > 0 && this.clock > 1)
      this.capture(pos)
    this.snap = false
  }
  render(dt: number) {
    this.clock += dt
    if (this.mode === 'menu' || this.mode === 'garage') this.showcase()
    if (this.mode === 'preview') this.reviewCamera(dt)
    if (
      profile.quality === 2 &&
      this.mode !== 'editor' &&
      this.renderer.extensions.has('EXT_color_buffer_float')
    ) {
      this.post.render(this.renderer, this.scene, this.camera, this.speed, this.mode === 'garage')
    } else this.renderer.render(this.scene, this.camera)
  }
}
