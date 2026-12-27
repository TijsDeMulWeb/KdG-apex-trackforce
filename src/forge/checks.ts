import type { Course, Sample } from '../course'
import { limits, trackLength } from '../save'
import { mod, type Point, type Track } from '../types'

/** A car leaving a ramp rises a few meters, so a landing needs more room than a crossing. */
export const headroom = 2 * limits.crossing

export const headingTo = (a: Point, b: Point) => Math.atan2(a.x - b.x, a.z - b.z)
export const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z)
const turnBetween = (a: number, b: number) => Math.abs(mod(a - b + Math.PI, Math.PI * 2) - Math.PI)

/** Whether the road from the last node runs on into node 1 without turning back. */
export function returnsStraight(points: Point[]) {
  const last = points.at(-1)!,
    approach = headingTo(points.at(-2)!, last),
    departure = headingTo(points[0], points[1]),
    distance = gap(last, points[0])
  if (distance >= 30) return false
  const direct = distance < limits.spacing ? departure : headingTo(last, points[0])
  return turnBetween(approach, direct) < Math.PI / 4 && turnBetween(direct, departure) < Math.PI / 4
}

/** A road that passes high over node 1 has not closed the circuit yet. */
function isClosed(points: Point[]) {
  const last = points.at(-1)!
  return returnsStraight(points) && Math.abs(last.h - points[0].h) <= gap(last, points[0]) * limits.slope
}

/**
 * First sample of `road` that `added` runs into, or that hangs less than `above` over it.
 * Neighboring sections of one road are ignored.
 */
export function overlap(
  course: Course,
  added: Sample[],
  road: Sample[],
  joinsStart: boolean,
  clearance: (a: Sample, b: Sample) => number,
  above = limits.crossing
) {
  const distance = (s: Sample) => mod(s.s - course.knots[0], course.length)
  for (const a of added)
    for (const b of road) {
      const limit = clearance(a, b),
        rise = b.y - a.y
      if (rise <= -limits.crossing || rise >= above || Math.hypot(a.x - b.x, a.z - b.z) >= limit) continue
      const along = Math.abs(distance(a) - distance(b))
      const near = Math.max(25, limit * 1.5)
      if (along > near && !(joinsStart && course.length - along <= near)) return b
    }
}

const widths = (a: Sample, b: Sample) => (a.width + b.width) / 2

/** The slope, elevation and loop rules of `inspectTrack`, applied to the new sections only. */
function sectionProblem(points: Point[], from: number, until: number) {
  for (let i = from; i < until; i++) {
    const next = (i + 1) % points.length
    const a = points[i],
      b = points[next],
      span = gap(a, b),
      at = next ? from : 0
    if (b.h > limits.height) return { problem: `This piece rises above ${limits.height} m.`, at }
    if (b.h < 0) return { problem: 'This piece drops below ground level.', at }
    if (a.type === 'loop' && (span < limits.loopSpan || a.h !== b.h))
      return { problem: `The loop needs a level section of at least ${limits.loopSpan} m.`, at }
    if (Math.abs(a.h - b.h) > span * limits.slope)
      return {
        problem: next ? 'This piece is too steep.' : 'Too steep where it meets node 1. Match its height.',
        at,
      }
  }
}

/** Keeps road and objects out of the air above every section that follows a jump. */
function landingProblem({ points, props }: Track, course: Course, from: number, until: number) {
  const isNew = (index: number) => index >= from && index < until
  for (let jump = 0; jump < until; jump++) {
    if (points[jump].type !== 'jump') continue
    const landing = (jump + 1) % points.length
    const zone = course.samples.filter((s) => s.index === landing)
    const road = course.samples.filter(
      (s) => s.index < until && s.index !== jump && s.index !== landing && (isNew(landing) || isNew(s.index))
    )
    const hit = overlap(course, zone, road, returnsStraight(points), widths, headroom)
    if (hit) {
      const node = (isNew(landing) ? hit.index : landing) + 1
      return `The landing needs ${headroom} m of clear air near node ${node}.`
    }
    const occupied = props.some(
      (o) =>
        o.kind !== 'checkpoint' &&
        zone.some(
          (s) =>
            Math.hypot(s.x - o.x, s.z - o.z) < s.width / 2 &&
            o.h - s.y > -limits.crossing &&
            o.h - s.y < headroom
        )
    )
    if (isNew(landing) && occupied) return 'An object is in the landing zone. Move or delete it.'
  }
}

/** Why the sections from node `from` up to `until` cannot be built, and where to say so. */
export function placementProblem(
  before: Track,
  track: Track,
  course: Course | undefined,
  from: number,
  until: number
) {
  const { points } = track
  const blocked = (problem: string) => ({ problem, at: from })
  const outside = (p: { x: number; z: number }) => Math.max(Math.abs(p.x), Math.abs(p.z)) > limits.edge
  if (isClosed(before.points)) return blocked('The circuit is closed. Undo a piece or reshape it in Move.')
  if (points.length > limits.nodes) return blocked(`Maximum of ${limits.nodes} nodes reached.`)
  const section = sectionProblem(points, from, until)
  if (section) return section
  const added = course?.samples.filter((s) => s.index >= from && s.index < until) ?? []
  const landing = added.filter((s) => points[mod(s.index - 1, points.length)].type === 'jump')
  if (landing.some(outside)) return blocked('The landing leaves the map.')
  if (points.some(outside) || added.some(outside)) return blocked('This piece leaves the map.')
  if (!course || trackLength(points) > limits.length)
    return blocked(`This piece makes the circuit longer than ${limits.length / 1000} km.`)
  const road = course.samples.filter((s) => s.index < from)
  const hit = overlap(
    course,
    course.samples.filter((s) => s.index >= from && s.index < points.length - 1),
    road,
    returnsStraight(points),
    widths
  )
  if (hit) return blocked(`This piece overlaps the road near node ${hit.index + 1}.`)
  const crowded = landingProblem(track, course, from, until)
  if (crowded) return blocked(crowded)
  if (gap(points.at(-1)!, points[0]) < limits.spacing)
    return blocked('This piece meets the start at the wrong angle.')
}
