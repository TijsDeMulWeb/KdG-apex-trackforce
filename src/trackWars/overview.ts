import * as T from 'three'
import { Course } from '../course'
import { dispose, type Engine } from '../engine'
import { directionArrows, ForgePreview } from '../forgePreview'
import type { Track } from '../types'
import type { Extension } from './circuit'

const portrait = () => innerWidth / innerHeight < 7 / 6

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
    this.root.add(surround, this.preview, this.marker)
    window.addEventListener('resize', () => {
      if (this.active) this.frame()
    })
  }
  get active() {
    return this.e.mode === 'editor' && !!this.root.parent
  }
  open(track: Track, offers: Extension[]) {
    const { e } = this
    e.reset('editor')
    // Scenery would stand in the way of the road that is still being chosen.
    e.track(new Course({ ...track, scenery: 0 }), true)
    e.scene.fog = null
    e.scene.add(this.root)
    Object.assign(e.camera, { fov: 47, near: 0.3, far: 6500 })
    // One frame for every offer, so the road stays put while the player compares them.
    this.area.makeEmpty()
    for (const { placement } of offers)
      for (const p of placement.track.points.slice(Math.max(0, placement.from - 2), placement.to + 1))
        this.area.expandByPoint(new T.Vector3(p.x, p.h, p.z))
    this.frame()
  }
  show({ placement }: Extension) {
    const { course, track, from } = placement
    if (!course) return
    this.e.road(course, true)
    this.preview.showPiece(placement)
    if (this.arrows) dispose(this.arrows)
    this.arrows = directionArrows(course)
    this.root.add(this.arrows)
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
    const distance = Math.max(260, size.z / (view * down), size.x / (view * c.aspect * across))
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
