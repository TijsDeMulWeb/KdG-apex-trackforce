import type { Course } from '../course'
import { distanceTo, footprint } from '../obstacles'
import { limits } from '../save'
import { mod, type Prop } from '../types'

export const splitWidth = 24
const maxProps = 350
const scale = 1.5

/** The divider runs from node `from` to node `to`. */
export type Split = { from: number; to: number; side: 1 | -1; barriers: Prop[] }

/** Barriers end to end along the middle of the road, so no car fits between two of them. */
export function dividerBarriers(course: Course, from: number, to: number): Prop[] {
  const start = course.knots[from]
  const span = mod(course.knots[to] - start, course.length)
  const count = Math.ceil(span / (2 * footprint({ kind: 'barrier', scale })!.w - 0.1))
  return Array.from({ length: count }, (_, i) => {
    const s = course.at(start + ((i + 0.5) * span) / count)
    // A barrier's long side is its local x axis.
    const yaw = Math.atan2(-s.dx, -s.dz) + Math.PI / 2
    return { kind: 'barrier', x: s.x, z: s.z, h: s.y, yaw, scale }
  })
}

/** Why both lanes between nodes `from` and `to` would not stay clear. */
export function splitProblem(course: Course, props: Prop[], split: Split, from: number, to: number) {
  if (props.length + split.barriers.length > maxProps)
    return `The divider needs ${split.barriers.length} barriers. The limit is ${maxProps} objects.`
  const isNew = (index: number) => index >= from && index < to
  const road = course.samples.filter((s) => isNew(s.index))
  for (const prop of props) {
    if (prop.kind === 'checkpoint') {
      const s = course.nearest(prop.x, prop.z, prop.h)
      if (isNew(s.index) && Math.hypot(s.x - prop.x, s.z - prop.z) < s.width / 2)
        return 'A checkpoint would land on this split. Move or delete it.'
    } else if (
      road.some((s) => Math.abs(prop.h - s.y) < limits.crossing && distanceTo(prop, s.x, s.z) < s.width / 2)
    )
      return 'An object blocks a lane of this split. Move or delete it.'
  }
}
