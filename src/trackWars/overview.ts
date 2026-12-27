import * as T from 'three'
import { Course } from '../course'
import { dispose, type Engine } from '../engine'
import { directionArrows, ForgePreview } from '../forgePreview'
import { footprint } from '../obstacles'
import type { Prop, Track } from '../types'
import type { Circuit, Extension } from './circuit'
import type { Hazard } from './hazards'

const portrait = () => innerWidth / innerHeight < 7 / 6
const colors = { standing: 0xffd43b, legal: 0x48f8c5, rejected: 0xff2d3d }

/** A barrier is only a few pixels from up here, so a wider plate marks it. */
function plate(barrier: Prop, color: number) {
  const { w } = footprint(barrier)!
  const mesh = new T.Mesh(
    new T.PlaneGeometry(2 * w + 1, 5).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({
      color,
      depthTest: false,
      transparent: true,
      opacity: 0.9,
      side: T.DoubleSide,
      toneMapped: false,
    })
  )
  mesh.position.set(barrier.x, barrier.h + 1, barrier.z)
  mesh.rotation.y = barrier.yaw
  mesh.renderOrder = 101
  return mesh
}

/** The view from above on the marked build section. */
export class Overview {
  private root = new T.Group()
  private preview = new ForgePreview()
  private marker = new T.Mesh(
    new T.RingGeometry(9, 12, 40),
    new T.MeshBasicMaterial({ depthTest: false, transparent: true, side: T.DoubleSide, toneMapped: false })
  )
  private arrows?: T.InstancedMesh
  private area = new T.Box3()
  private closest = 260
  private plates = new T.Group()
  private circuit?: Circuit

  constructor(private e: Engine) {
    this.marker.name = 'join'
    this.marker.rotation.x = -Math.PI / 2
    this.marker.renderOrder = 100
    const surround = new T.Mesh(
      new T.PlaneGeometry(16000, 16000),
      new T.MeshBasicMaterial({ color: 0x1e2b34 })
    )
    surround.rotation.x = -Math.PI / 2
    surround.position.y = -13
    this.plates.name = 'barriers'
    this.root.add(surround, this.preview, this.marker, this.plates)
    window.addEventListener('resize', () => {
      if (this.active) this.frame()
    })
  }
  get active() {
    return this.e.mode === 'editor' && !!this.root.parent
  }
  open(track: Track, offers: Extension[]) {
    // One frame for every offer, so the road stays put while the player compares them.
    this.build(
      track,
      offers.flatMap(({ placement }) =>
        placement.track.points.slice(Math.max(0, placement.from - 2), placement.to + 1)
      ),
      260
    )
    this.mark(track.props)
  }
  /** A closer view on the piece that was just built and the places for a barrier on it. */
  openBarriers(circuit: Circuit, hazards: Hazard[]) {
    const spots = hazards.map(({ barrier }) => barrier)
    this.build(circuit.track, spots, 150)
    this.circuit = circuit
  }
  showBarrier({ barrier, problem }: Hazard) {
    this.standing(this.circuit!, barrier)
    this.plates.add(plate(barrier, problem ? colors.rejected : colors.legal))
  }
  /** The road with the barriers that were placed, and the proposed one while it is being chosen. */
  standing({ track }: Circuit, proposed?: Prop) {
    const props = proposed ? [...track.props, proposed] : track.props
    this.e.road(new Course({ ...track, scenery: 0, props }), true)
    this.mark(track.props)
  }
  private build(track: Track, area: { x: number; z: number; h: number }[], closest: number) {
    const { e } = this
    e.reset('editor')
    // Scenery would stand in the way of the road that is still being chosen.
    e.track(new Course({ ...track, scenery: 0 }), true)
    e.scene.fog = null
    e.scene.add(this.root)
    Object.assign(e.camera, { fov: 47, near: 0.3, far: 6500 })
    this.preview.visible = this.marker.visible = false
    if (this.arrows) dispose(this.arrows)
    this.arrows = undefined
    this.area.makeEmpty()
    for (const p of area) this.area.expandByPoint(new T.Vector3(p.x, p.h, p.z))
    this.closest = closest
    this.frame()
  }
  private mark(barriers: Prop[]) {
    for (const old of [...this.plates.children]) dispose(old)
    for (const barrier of barriers) this.plates.add(plate(barrier, colors.standing))
  }
  show({ placement }: Extension) {
    const { course, track, from } = placement
    if (!course) return
    this.e.road(course, true)
    this.preview.showPiece(placement)
    if (this.arrows) dispose(this.arrows)
    this.arrows = directionArrows(course)
    this.root.add(this.arrows)
    this.marker.visible = true
    const join = track.points[from]
    this.marker.position.set(join.x, join.h, join.z)
  }
  close() {
    this.root.removeFromParent()
    this.e.camera.clearViewOffset()
    this.e.camera.near = 0.055
    this.e.camera.far = 3600
  }
  private frame() {
    const c = this.e.camera
    const tall = portrait()
    const center = this.area.getCenter(new T.Vector3()),
      size = this.area.getSize(new T.Vector3())
    const view = 2 * Math.tan((c.fov * Math.PI) / 360)
    const [across, down] = tall ? [0.72, 0.28] : [0.46, 0.62]
    const distance = Math.max(this.closest, size.z / (view * down), size.x / (view * c.aspect * across))
    c.position.set(center.x, center.y + distance * 0.95, center.z + distance * 0.31)
    c.lookAt(center)
    c.setViewOffset(
      innerWidth,
      innerHeight,
      tall ? 0 : -innerWidth * 0.18,
      tall ? innerHeight * 0.22 : 0,
      innerWidth,
      innerHeight
    )
    c.updateProjectionMatrix()
    this.e.light.follow(center.x, center.y, center.z)
  }
}
