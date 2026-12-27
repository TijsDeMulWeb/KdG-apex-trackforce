import type { Course, Sample } from '../course'
import { anchorGates, coursePreview } from '../forgeLayout'
import { inspectTrack } from '../save'
import { freshTrack } from '../tracks'
import { mod, type Point, type Track } from '../types'

const minSpacing = 9
const maxNodes = 120
const maxLength = 9000
const edge = 2500
const bendRadius = 45
// Every piece ends straight, so the last two nodes always give its exit heading.
const runOut = 15

/** Heading 0 points towards -z. A left turn increases it, matching prop yaw. */
export type Pose = { x: number; z: number; h: number; heading: number }
/** Local coordinates start at the entry, facing -z. Points leave out the shared entry node. */
export type Piece = { label: string; points: Point[]; exit: Pose }
export type Placement = {
  track: Track
  course?: Course
  /** The new road runs from node `from` to node `to`. The return leg follows it. */
  from: number
  to: number
  problem: string
  closes: boolean
  /** The draft, including its return leg, passes every circuit check. */
  ready: boolean
}

function straight(): Piece {
  const end = { x: 0, z: -60, h: 0 }
  return { label: 'Straight', points: [{ x: 0, z: runOut - 60, h: 0 }, end], exit: { ...end, heading: 0 } }
}

function bend(label: string, side: 1 | -1): Piece {
  const arc = [30, 60, 90].map((degrees) => {
    const angle = (degrees * Math.PI) / 180
    return { x: side * bendRadius * (1 - Math.cos(angle)), z: -bendRadius * Math.sin(angle), h: 0 }
  })
  const end = { x: side * (bendRadius + runOut), z: -bendRadius, h: 0 }
  return { label, points: [...arc, end], exit: { ...end, heading: (-side * Math.PI) / 2 } }
}

export const pieces = {
  left: bend('Left bend', -1),
  straight: straight(),
  right: bend('Right bend', 1),
} satisfies Record<string, Piece>
export type PieceId = keyof typeof pieces

/** A start straight with room for the full grid behind the line. */
export function starterTrack(): Track {
  const points = [60, 60 - runOut, 0, runOut - 60, -60].map((z) => ({ x: 0, z, h: 0 }))
  return { ...freshTrack(), points, start: 2 }
}

const headingTo = (a: Point, b: Point) => Math.atan2(a.x - b.x, a.z - b.z)
const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z)
const turnBetween = (a: number, b: number) => Math.abs(mod(a - b + Math.PI, Math.PI * 2) - Math.PI)
const millimeters = (v: number) => Math.round(v * 1000) / 1000 || 0

export function exitPose(points: Point[]): Pose | undefined {
  const last = points.at(-1),
    previous = points.at(-2)
  if (!last || !previous) return
  return { x: last.x, z: last.z, h: last.h, heading: headingTo(previous, last) }
}

function snapTo(entry: Pose, piece: Piece): Point[] {
  const sin = Math.sin(entry.heading),
    cos = Math.cos(entry.heading)
  return piece.points.map((p) => ({
    ...p,
    x: millimeters(entry.x + p.x * cos + p.z * sin),
    z: millimeters(entry.z - p.x * sin + p.z * cos),
    h: entry.h + p.h,
  }))
}

function returnsStraight(points: Point[]) {
  const last = points.at(-1)!,
    approach = headingTo(points.at(-2)!, last),
    departure = headingTo(points[0], points[1]),
    distance = gap(last, points[0])
  if (distance >= 30) return false
  const direct = distance < minSpacing ? departure : headingTo(last, points[0])
  return turnBetween(approach, direct) < Math.PI / 4 && turnBetween(direct, departure) < Math.PI / 4
}

/** First sample of `road` that `added` runs into. Neighboring sections of one road are ignored. */
function overlap(
  course: Course,
  added: Sample[],
  road: Sample[],
  joinsStart: boolean,
  clearance: (a: Sample, b: Sample) => number
) {
  const distance = (s: Sample) => mod(s.s - course.knots[0], course.length)
  for (const a of added)
    for (const b of road) {
      const limit = clearance(a, b)
      if (Math.abs(a.y - b.y) >= 5 || Math.hypot(a.x - b.x, a.z - b.z) >= limit) continue
      const along = Math.abs(distance(a) - distance(b))
      const near = Math.max(25, limit * 1.5)
      if (along > near && !(joinsStart && course.length - along <= near)) return b
    }
}

function placementProblem(before: Track, track: Track, course: Course | undefined, from: number) {
  const { points } = track,
    to = points.length - 1
  if (returnsStraight(before.points)) return 'The circuit is closed. Undo a piece or reshape it in Move.'
  if (points.length > maxNodes) return 'Maximum of 120 nodes reached.'
  if (points.some((p) => Math.max(Math.abs(p.x), Math.abs(p.z)) > edge)) return 'This piece leaves the map.'
  const length = points.reduce((sum, p, i) => sum + gap(p, points[(i + 1) % points.length]), 0)
  if (!course || length > maxLength) return 'This piece makes the circuit longer than 9 km.'
  const hit = overlap(
    course,
    course.samples.filter((s) => s.index >= from && s.index < to),
    course.samples.filter((s) => s.index < from),
    returnsStraight(points),
    (a, b) => (a.width + b.width) / 2
  )
  if (hit) return 'This piece overlaps the road near node ' + (hit.index + 1) + '.'
  if (gap(points[to], points[0]) < minSpacing) return 'This piece meets the start at the wrong angle.'
  return ''
}

/** Drafts the track with a piece joined to its last node. The given track is never changed. */
export function placePiece(before: Track, id: PieceId): Placement | undefined {
  const entry = exitPose(before.points)
  if (!entry) return
  const from = before.points.length - 1
  const track = structuredClone(before)
  const join = track.points[from]
  const added = snapTo(entry, pieces[id])
  if (join.w) added.forEach((p) => (p.w ??= join.w))
  const all = [...track.points, ...added]
  const closes = returnsStraight(all) && gap(all.at(-1)!, all[0]) < minSpacing
  // Node 1 already marks the join, so leave out the nodes that land on it.
  if (closes) while (added.length > 1 && gap(added.at(-1)!, all[0]) < minSpacing) added.pop()
  // The last node's section type describes the return leg, which moves to the new exit.
  if (join.type) {
    added.at(-1)!.type ??= join.type
    delete join.type
  }
  track.points.push(...added)
  const course = coursePreview(track)
  const previous = coursePreview({ ...before, props: track.props })
  if (course && previous) anchorGates(previous)(course)
  const problem = placementProblem(before, track, course, from)
  return {
    track,
    course,
    from,
    to: track.points.length - 1,
    problem,
    closes,
    ready: !problem && !inspectTrack(track),
  }
}

/** Whether the road itself is sound and only the automatic return to node 1 still fails. */
export function returnUnfinished(track: Track, problem = inspectTrack(track)) {
  const last = track.points.length - 1
  if (problem.startsWith('Roads overlap')) {
    const course = coursePreview(track)
    const road = course?.samples.filter((s, i) => s.index !== last && i % 2 === 0)
    return !!course && !!road && !overlap(course, road, road, false, () => 4.5)
  }
  return Number(/nodes? (\d+)/.exec(problem)?.[1]) === last + 1
}
