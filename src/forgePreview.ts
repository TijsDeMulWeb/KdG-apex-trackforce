import * as T from 'three'
import type { Course } from './course'
import type { Point } from './types'

export function directionArrows(course: Course) {
  const { knots, length } = course
  const geometry = new T.BufferGeometry()
  geometry.setAttribute(
    'position',
    new T.Float32BufferAttribute([-1, 0, 0.9, 0, 0, -0.85, 0, 0, 0.06, 0, 0, 0.06, 0, 0, -0.85, 1, 0, 0.9], 3)
  )
  const material = new T.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.84,
    toneMapped: false,
    depthWrite: false,
    depthTest: false,
    side: T.DoubleSide,
  })
  const arrows = new T.InstancedMesh(geometry, material, knots.length)
  const basis = new T.Object3D()
  arrows.count = 0
  arrows.renderOrder = 94
  for (let i = 0; i < knots.length; ++i) {
    const end = knots[(i + 1) % knots.length] || length
    if (end - knots[i] < 38) continue
    const s = course.at(0.5 * (end + knots[i]))
    if (s.loop !== undefined) continue
    basis.position.set(s.x, s.y, s.z)
    basis.rotation.set(Math.atan(s.grade), Math.atan2(-s.dx, -s.dz), 0, 'YXZ')
    basis.scale.setScalar(Math.min(s.width * 0.35, 5))
    basis.updateMatrix()
    arrows.setMatrixAt(arrows.count++, basis.matrix)
  }
  return arrows
}

// Two translucent road strips outline the proposed route and return leg.
// The preview uses the same spline samples as the actual road.
function strip(color: number) {
  const geometry = new T.BufferGeometry()
  const mesh = new T.Mesh(
    geometry,
    new T.MeshBasicMaterial({
      color,
      side: T.DoubleSide,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      depthTest: false,
      toneMapped: false,
    })
  )
  mesh.frustumCulled = false
  mesh.renderOrder = 96
  const position = new T.BufferAttribute(new Float32Array(512 * 18), 3).setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('position', position)
  function draw(from: Point, to: Point, width: number, course?: Course, segment = 0) {
    let count = 0
    const start = course?.knots[segment] ?? 0
    const end = course && (course.knots[(segment + 1) % course.knots.length] || course.length)
    const n = end ? Math.min(512, Math.max(12, Math.ceil((end - start) / 2))) : 1
    const dx = to.x - from.x,
      dz = to.z - from.z,
      len = Math.hypot(dx, dz) || 1
    const previous = new T.Vector3(),
      edge = new T.Vector3()
    for (let i = 0; i <= n; i++) {
      const sample = course && end ? course.at(start + ((end - start) * i) / n) : undefined
      const p = i ? to : from
      const x = sample?.x ?? p.x,
        h = sample?.y ?? p.h,
        z = sample?.z ?? p.z
      const radius = (sample?.width ?? width) * 0.5
      const sideX = radius * (sample?.dz ?? dz / len),
        sideZ = radius * (sample?.dx ?? dx / len)
      if (i) {
        position.setXYZ(count++, previous.x, previous.y, previous.z)
        position.setXYZ(count++, edge.x, edge.y, edge.z)
        position.setXYZ(count++, x - sideX, h, z + sideZ)
        position.setXYZ(count++, edge.x, edge.y, edge.z)
        position.setXYZ(count++, x + sideX, h, z - sideZ)
        position.setXYZ(count++, x - sideX, h, z + sideZ)
      }
      previous.set(x - sideX, h, z + sideZ)
      edge.set(x + sideX, h, z - sideZ)
    }
    position.needsUpdate = true
    geometry.setDrawRange(0, count)
    mesh.visible = true
  }
  return { mesh, draw }
}

export class ForgePreview extends T.Group {
  private incoming = strip(0xff631e)
  private outgoing = strip(0x48f8c5)
  private cursor = new T.Mesh(
    new T.TorusGeometry(1, 0.16, 8, 24),
    new T.MeshBasicMaterial({ depthTest: false, depthWrite: false, transparent: true, toneMapped: false })
  )
  constructor() {
    super()
    this.add(this.cursor, this.incoming.mesh, this.outgoing.mesh)
    this.cursor.renderOrder = 105
    this.visible = false
  }
  showCursor(p: Point, camera: T.PerspectiveCamera, color: number) {
    this.incoming.mesh.visible = this.outgoing.mesh.visible = false
    this.cursor.position.set(p.x, p.h, p.z)
    this.cursor.material.color.setHex(color)
    this.cursor.quaternion.copy(camera.quaternion)
    this.cursor.scale.setScalar((this.cursor.position.distanceTo(camera.position) * 11) / innerHeight)
    this.visible = true
  }
  showRoute(points: Point[], width: number, at: number, course?: Course) {
    if (at) this.incoming.draw(points[at - 1], points[at], width, course, at - 1)
    if (points.length > 2) this.outgoing.draw(points[at], points[(at + 1) % points.length], width, course, at)
  }
}
