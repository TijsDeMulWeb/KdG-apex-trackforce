import * as T from 'three'
import type { Course, Sample } from './course'
import { headroom } from './forge/checks'
import type { Placement } from './forge/pieces'
import type { Split } from './forge/split'
import { footprint } from './obstacles'
import type { Point, Prop, Track } from './types'

const colors = {
  next: 0xff631e,
  blocked: 0xff2d3d,
  ready: 0x48f8c5,
  unfinished: 0xb9cbe6,
  air: 0x68dcff,
  inside: 0xffd43b,
  outside: 0x3d9bff,
  divider: 0xffffff,
}

export function directionArrows(course: Course, hidden = -1) {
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
    if (end - knots[i] < 38 || i === hidden) continue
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
function strip(order: number, opacity = 0.62) {
  const geometry = new T.BufferGeometry()
  const material = new T.MeshBasicMaterial({
    side: T.DoubleSide,
    transparent: true,
    opacity,
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
  })
  const mesh = new T.Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.renderOrder = order
  const position = new T.BufferAttribute(new Float32Array(512 * 18), 3).setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('position', position)
  function draw(
    color: number,
    from: Point,
    to: Point,
    width: number,
    course?: Course,
    segment = 0,
    until = segment + 1,
    edges = (half: number) => [half, -half]
  ) {
    material.color.setHex(color)
    let count = 0
    const start = course?.knots[segment] ?? 0
    const end = course && (course.knots[until % course.knots.length] || course.length)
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
      const [a, b] = edges((sample?.width ?? width) * 0.5)
      const sideX = sample?.dz ?? dz / len,
        sideZ = sample?.dx ?? dx / len
      if (i) {
        position.setXYZ(count++, previous.x, previous.y, previous.z)
        position.setXYZ(count++, edge.x, edge.y, edge.z)
        position.setXYZ(count++, x - a * sideX, h, z + a * sideZ)
        position.setXYZ(count++, edge.x, edge.y, edge.z)
        position.setXYZ(count++, x - b * sideX, h, z + b * sideZ)
        position.setXYZ(count++, x - a * sideX, h, z + a * sideZ)
      }
      previous.set(x - a * sideX, h, z + a * sideZ)
      edge.set(x - b * sideX, h, z + b * sideZ)
    }
    position.needsUpdate = true
    geometry.setDrawRange(0, count)
    mesh.visible = true
  }
  return { mesh, draw }
}

function lines(name: string) {
  const object = new T.LineSegments(
    new T.BufferGeometry(),
    new T.LineBasicMaterial({
      transparent: true,
      opacity: 0.85,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    })
  )
  object.name = name
  object.frustumCulled = false
  object.renderOrder = 99
  function draw(color: number, ends: number[]) {
    object.material.color.setHex(color)
    object.geometry.dispose()
    object.geometry.setAttribute('position', new T.Float32BufferAttribute(ends, 3))
    object.visible = ends.length > 0
  }
  return { object, draw }
}

// Points along the road between two distances, including both.
function along(course: Course, start: number, end: number, spacing: number) {
  const n = Math.max(1, Math.ceil((end - start) / spacing))
  return Array.from({ length: n + 1 }, (_, i) => course.at(start + ((end - start) * i) / n))
}

const sides = (s: Sample) =>
  [-1, 1].map((f) => [s.x - (f * s.dz * s.width) / 2, s.z + (f * s.dx * s.width) / 2])

// Posts from the raised road down to ground level.
function postEnds(course: Course, from: number, to: number) {
  return along(course, course.knots[from], course.knots[to], 10)
    .filter((s) => s.loop === undefined && s.y > 0.5)
    .flatMap((s) => sides(s).flatMap(([x, z]) => [x, s.y, z, x, 0, z]))
}

// The air above a landing that has to stay clear.
function clearanceEnds(course: Course, landing: number) {
  const next = course.knots[(landing + 1) % course.knots.length] || course.length
  const frame = along(course, course.knots[landing], next, 20).map((s) => ({
    road: sides(s).map(([x, z]) => [x, s.y, z]),
    top: sides(s).map(([x, z]) => [x, s.y + headroom, z]),
  }))
  return frame.flatMap(({ road, top }, i) => [
    ...[0, 1].flatMap((side) => [...road[side], ...top[side]]),
    ...top.flat(),
    ...(i ? [0, 1].flatMap((side) => [...frame[i - 1].top[side], ...top[side]]) : []),
  ])
}

// The outline of an object seen from above.
function outline(prop: Prop, height = 1) {
  const { w, l } = footprint(prop)!
  const cos = Math.cos(prop.yaw),
    sin = Math.sin(prop.yaw)
  const corners = [
    [-w, -l],
    [w, -l],
    [w, l],
    [-w, l],
  ].map(([x, z]) => [prop.x + x * cos + z * sin, prop.h + height, prop.z - x * sin + z * cos])
  return corners.flatMap((corner, i) => [...corner, ...corners[(i + 1) % 4]])
}

export class ForgePreview extends T.Group {
  private incoming = strip(97)
  private outgoing = strip(96)
  private landing = strip(98)
  private inside = strip(98, 0.9)
  private outside = strip(98, 0.9)
  private divider = lines('divider')
  private heights = lines('heights')
  private clearance = lines('clearance')
  private cursor = new T.Mesh(
    new T.TorusGeometry(1, 0.16, 8, 24),
    new T.MeshBasicMaterial({ depthTest: false, depthWrite: false, transparent: true, toneMapped: false })
  )
  constructor() {
    super()
    this.landing.mesh.name = 'landing'
    this.inside.mesh.name = 'inside'
    this.outside.mesh.name = 'outside'
    this.add(this.cursor, this.incoming.mesh, this.outgoing.mesh)
    this.add(this.landing.mesh, this.heights.object, this.clearance.object)
    this.add(this.inside.mesh, this.outside.mesh, this.divider.object)
    this.hideDetails()
    this.cursor.renderOrder = 105
    this.visible = false
  }
  showCursor(p: Point, camera: T.PerspectiveCamera, color: number) {
    this.incoming.mesh.visible = this.outgoing.mesh.visible = false
    this.hideDetails()
    this.cursor.visible = true
    this.cursor.position.set(p.x, p.h, p.z)
    this.cursor.material.color.setHex(color)
    this.cursor.quaternion.copy(camera.quaternion)
    this.cursor.scale.setScalar((this.cursor.position.distanceTo(camera.position) * 11) / innerHeight)
    this.visible = true
  }
  showRoute(points: Point[], width: number, at: number, course?: Course) {
    if (at) this.incoming.draw(colors.next, points[at - 1], points[at], width, course, at - 1)
    if (points.length > 2)
      this.outgoing.draw(colors.ready, points[at], points[(at + 1) % points.length], width, course, at)
  }
  private hideDetails() {
    this.inside.mesh.visible = this.outside.mesh.visible = this.divider.object.visible = false
    this.landing.mesh.visible = this.heights.object.visible = this.clearance.object.visible = false
  }
  private showStunt({ track, course, from, to, landing, problem }: Placement) {
    if (!course) return
    this.heights.draw(problem ? colors.blocked : colors.next, postEnds(course, from, to))
    if (landing === undefined) return
    const color = problem ? colors.blocked : colors.air
    const end = track.points[(landing + 1) % track.points.length]
    this.landing.draw(color, track.points[landing], end, track.width, course, landing)
    this.clearance.draw(color, clearanceEnds(course, landing))
  }
  private showSplit({ track, course, problem }: Placement, { from, to, side, barriers }: Split) {
    const lane = (strip: typeof this.inside, color: number, direction: number) =>
      strip.draw(
        problem ? colors.blocked : color,
        track.points[from],
        track.points[to],
        track.width,
        course,
        from,
        to,
        (half) => [direction * half, direction * 0.8]
      )
    lane(this.inside, colors.inside, side)
    lane(this.outside, colors.outside, -side)
    this.divider.draw(
      colors.divider,
      barriers.flatMap((o) => outline(o))
    )
  }
  showPiece(placement: Placement) {
    const { track, course, from, to, problem, ready } = placement
    this.showReturn(track, course, ready, to)
    const color = problem ? colors.blocked : colors.next
    this.incoming.draw(color, track.points[from], track.points[to], track.width, course, from, to)
    this.incoming.mesh.visible = !!course
    if (problem) this.outgoing.mesh.visible = false
    this.showStunt(placement)
    if (placement.split) this.showSplit(placement, placement.split)
  }
  /** The return runs from node `from`, normally the last one, to node 1. */
  showReturn({ points, width }: Track, course: Course | undefined, ready: boolean, from = points.length - 1) {
    this.cursor.visible = this.incoming.mesh.visible = false
    this.hideDetails()
    const color = ready ? colors.ready : colors.unfinished
    this.outgoing.draw(color, points[from], points[0], width, course, from, points.length)
    this.outgoing.mesh.visible = !!course
    this.visible = true
  }
}
