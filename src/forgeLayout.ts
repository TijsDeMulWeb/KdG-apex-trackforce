import { Course, type Sample } from './course'
import { mod, type Point, type Prop, type Track } from './types'

export function coursePreview(t: Track) {
  const nodes = t.points
  if (nodes.length < 3) return
  let length = 0
  for (let i = 0; i < nodes.length; ++i) {
    const a = nodes[i],
      b = nodes[(i + 1) % nodes.length]
    length += Math.hypot(a.x - b.x, a.z - b.z)
  }
  // Invalid work in progress still needs to be editable, without building
  // a potentially huge mesh for a stray click far outside the layout.
  if (length > 1 && length < 11000) return new Course(t)
}

export function neighborError(nodes: Point[], at: number, p: Point, replacing = false) {
  if (nodes.length <= Number(replacing)) return ''
  const before = mod(at - 1, nodes.length)
  const after = mod(at + Number(replacing), nodes.length)
  for (const i of [before, after]) {
    const n = nodes[i]
    if (Math.hypot(p.x - n.x, p.z - n.z) < 9) return 'Keep 9 m from node ' + (i + 1) + '.'
  }
  return ''
}

export function withNode(t: Track, at: number, p: Point): Track {
  const points = t.points.slice()
  points.splice(at, 0, p)
  const start = t.points.length && at <= t.start ? t.start + 1 : t.start
  return { ...t, points, start }
}

export function gateAt(s: Sample) {
  return { x: s.x, z: s.z, h: s.y, yaw: Math.atan2(-s.dx, -s.dz) }
}

// Keep gates on the same section when a node is dragged, even if the
// reshaped road now passes closer to a different part of the track.
export function anchorGates(course: Course) {
  const { points, props } = course.track
  const anchors: { prop: Prop; i: number; fraction: number }[] = []
  for (const prop of props) {
    if (prop.kind !== 'checkpoint') continue
    const s = course.nearest(prop.x, prop.z, prop.h)
    const i = course.knots.findIndex((k, j) => {
      const end = course.knots[(j + 1) % points.length] || course.length
      return s.s >= k && s.s < end
    })
    if (i < 0) continue
    const span = mod(course.knots[(i + 1) % points.length] - course.knots[i], course.length)
    if (span > 0) anchors.push({ prop, i, fraction: (s.s - course.knots[i]) / span })
  }
  const last = points.length - 1
  return (next: Course) => {
    const count = next.track.points.length
    for (const anchor of anchors) {
      const { prop, fraction } = anchor
      // Gates on the return leg stay on it when nodes are added to the end.
      const i = anchor.i === last ? count - 1 : anchor.i
      const span = mod(next.knots[(i + 1) % count] - next.knots[i], next.length)
      const s = next.at(next.knots[i] + fraction * span)
      Object.assign(prop, gateAt(s))
    }
  }
}

// Inserting or removing nodes changes the section numbering.
export function resnapGates(course: Course) {
  for (const o of course.track.props)
    if (o.kind === 'checkpoint') Object.assign(o, gateAt(course.nearest(o.x, o.z, o.h)))
}
