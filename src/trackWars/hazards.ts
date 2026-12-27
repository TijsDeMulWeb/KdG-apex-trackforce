import { Course, type Sample } from '../course'
import { footprint } from '../obstacles'
import { spreadGates } from '../racing/sectors'
import { HALF_LENGTH, HALF_WIDTH } from '../sim'
import type { Prop } from '../types'
import type { Circuit } from './circuit'

export type Side = 'left' | 'right'
/** A place offered to the builder. A problem means it is shown but cannot be confirmed. */
export type Hazard = { side: Side; barrier: Prop; problem: string }

/** Every car has the same hitbox. A lane leaves 75 cm on both sides of it. */
const lane = 2 * HALF_WIDTH + 1.5
/** Meters a driver can move sideways for every meter of road. */
const swerve = 0.2
/** Road after and before the start line, including the grid. */
const startClear = { after: 60, before: 80 }
/** Longer than the approach of a jump or loop piece. */
const runUp = 55
const gateClear = 8
const barrierGap = 12

type Span = [number, number]

/** Lateral positions of a car's center that an object takes away at this sample. */
function shadow(o: Prop, p: Sample): Span | undefined {
  const dx = o.x - p.x,
    dz = o.z - p.z
  const size = footprint(o)
  if (!size || dx * dx + dz * dz > 400 || p.y > o.h + 2 || p.y < o.h - 1.2) return
  const angle = o.yaw - Math.atan2(-p.dx, -p.dz)
  const cos = Math.abs(Math.cos(angle)),
    sin = Math.abs(Math.sin(angle))
  if (Math.abs(dx * p.dx + dz * p.dz) > size.w * sin + size.l * cos + HALF_LENGTH) return
  const middle = dz * p.dx - dx * p.dz,
    half = size.w * cos + size.l * sin + lane / 2
  return [middle - half, middle + half]
}

const without = (spans: Span[], [from, to]: Span) =>
  spans.flatMap(([a, b]) =>
    (
      [
        [a, Math.min(b, from)],
        [Math.max(a, to), b],
      ] as Span[]
    ).filter(([low, high]) => high > low)
  )

/** Whether one unbroken lane leads around the whole lap. */
function hasClearLane({ samples, spacing }: Course, props: Prop[]) {
  const shift = swerve * spacing
  let reach: Span[] | undefined
  for (const p of samples) {
    const edge = p.width / 2 - lane / 2
    let open: Span[] = [[-edge, edge]]
    for (const prop of props) {
      const taken = shadow(prop, p)
      if (taken) open = without(open, taken)
    }
    reach = reach
      ? open.flatMap(([a, b]) =>
          reach!.flatMap(([from, to]): Span[] => {
            const low = Math.max(a, from - shift),
              high = Math.min(b, to + shift)
            return high > low ? [[low, high]] : []
          })
        )
      : open
    if (!reach.length) return false
    // Keeps the list short where neighbors grew into each other.
    reach = reach
      .sort((a, b) => a[0] - b[0])
      .reduce<Span[]>((merged, [a, b]) => {
        const last = merged.at(-1)
        if (last && a <= last[1]) last[1] = Math.max(last[1], b)
        else merged.push([a, b])
        return merged
      }, [])
  }
  return true
}

function isStunt({ points }: Circuit['track'], index: number) {
  const { type } = points[index]
  const landing = points[(index || points.length) - 1].type === 'jump'
  return type === 'jump' || type === 'loop' || landing
}

/** Why the road at this spot may not hold a barrier, whatever else stands on it. */
function spotProblem({ built, track }: Circuit, course: Course, barrier: Prop, others: Prop[]) {
  const s = course.nearest(barrier.x, barrier.z, barrier.h)
  if (s.s < startClear.after || course.length - s.s < startClear.before) return 'Keep the start clear.'
  if (s.index >= built.points.length - 1) return 'Only on your new road, not on the way back.'
  for (let ahead = -4; ahead <= runUp; ahead += 4)
    if (isStunt(track, course.at(s.s + ahead).index)) return 'Not on or right before a jump, loop or landing.'
  for (const o of others) {
    const apart = Math.hypot(o.x - barrier.x, o.z - barrier.z)
    if (o.kind === 'checkpoint') {
      if (apart < gateClear) return 'Keep the timing gates clear.'
    } else if (o.kind === 'barrier' && apart < barrierGap && Math.abs(o.h - barrier.h) < 2)
      return 'Too close to another barrier.'
  }
  return ''
}

const noLane = 'Cars would have no clear lane here.'

/** Why this barrier cannot be added to the circuit, or an empty string. */
export function barrierProblem(circuit: Circuit, barrier: Prop, course = new Course(circuit.track)) {
  const { props } = circuit.track
  const problem = spotProblem(circuit, course, barrier, props)
  if (problem) return problem
  return hasClearLane(course, [...props, barrier]) ? '' : noLane
}

/**
 * Whether the barriers built earlier are still fair on this circuit. Timing gates on the road
 * move with the lap length, so they only limit where a new barrier may go.
 */
export function barriersStand(circuit: Circuit) {
  const { props } = circuit.track
  if (!props.length) return true
  const course = new Course(circuit.track)
  return (
    props.every(
      (barrier) =>
        !spotProblem(
          circuit,
          course,
          barrier,
          props.filter((o) => o !== barrier)
        )
    ) && hasClearLane(course, props)
  )
}

/** A barrier across the road, a little in from the edge on the given side. */
function barrierAt(course: Course, distance: number, side: Side): Prop {
  const s = course.at(distance)
  const offset =
    (side === 'left' ? -1 : 1) * (s.width / 2 - footprint({ kind: 'barrier', scale: 1 })!.w - 0.5)
  return {
    kind: 'barrier',
    x: s.x - offset * s.dz,
    z: s.z + offset * s.dx,
    h: s.y,
    yaw: Math.atan2(-s.dx, -s.dz),
    scale: 1,
  }
}

/**
 * One place on each side of the road added from node `from`: the legal one closest to its
 * middle, or the middle itself with the reason why nothing fits.
 */
export function proposeBarriers(circuit: Circuit, from: number): Hazard[] {
  const course = new Course(circuit.track)
  const last = circuit.built.points.length - 1
  const start = course.knots[from]
  // The last stretch still changes shape with the road that follows it.
  const open = course.knots[last - 1]
  const middle = (start + course.knots[last]) / 2
  const gates = spreadGates(course.length)
  const spots: number[] = []
  for (let s = start; s < open; s += 3) spots.push(s)
  spots.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))
  const check = (barrier: Prop, distance: number) => {
    if (distance >= open) return 'Too close to the open end of the road.'
    if (gates.some((gate) => Math.abs(gate - distance) < gateClear)) return 'Keep the timing gates clear.'
    return barrierProblem(circuit, barrier, course)
  }
  return (['left', 'right'] as const).map((side) => {
    for (const distance of spots) {
      const barrier = barrierAt(course, distance, side)
      if (!check(barrier, distance)) return { side, barrier, problem: '' }
    }
    const barrier = barrierAt(course, middle, side)
    return { side, barrier, problem: check(barrier, middle) }
  })
}

export function withBarrier({ built, track }: Circuit, barrier: Prop): Circuit {
  const props = [...built.props, barrier]
  return { built: { ...built, props }, track: { ...track, props } }
}
