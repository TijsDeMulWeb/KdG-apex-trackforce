import type { Course } from '../course'
import { anchorGates, coursePreview } from '../forgeLayout'
import { inspectTrack, limits } from '../save'
import { freshTrack } from '../tracks'
import type { Point, Track } from '../types'
import { gap, headingTo, headroom, overlap, placementProblem, returnsStraight } from './checks'
import { dividerBarriers, splitProblem, splitWidth, type Split } from './split'

const bendRadius = 45
// Every piece ends straight, so the last two nodes always give its exit heading.
const runOut = 15

/** Heading 0 points towards -z. A left turn increases it, matching prop yaw. */
export type Pose = { x: number; z: number; h: number; heading: number }
/** Local coordinates start at the entry, facing -z. Points leave out the shared entry node. */
export type Piece = {
  label: string
  points: Point[]
  exit: Pose
  note?: string
  /** A divider between two of the piece's points. The tight lane is on the given side. */
  divider?: { from: number; to: number; side: 1 | -1 }
}
export type Placement = {
  track: Track
  course?: Course
  /** The new road runs from node `from` to node `to`. The return leg follows it. */
  from: number
  to: number
  /** The section after a new jump starts at this node. */
  landing?: number
  /** The divider of a new split bend. Its barriers are already part of the draft. */
  split?: Split
  problem: string
  /** The node where the problem is explained. */
  at: number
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

/** A bend that widens into two lanes around a divider, then narrows back to the normal road. */
function splitBend(label: string, side: 1 | -1): Piece {
  const radius = 60,
    taper = 45
  const arc = [0, 30, 60, 90].map((degrees) => {
    const angle = (degrees * Math.PI) / 180
    return {
      x: side * radius * (1 - Math.cos(angle)),
      z: -taper - radius * Math.sin(angle),
      h: 0,
      w: splitWidth,
    }
  })
  const merge = { x: side * (radius + taper), z: -taper - radius, h: 0 }
  const end = { ...merge, x: merge.x + side * runOut }
  return {
    label,
    note: 'Yellow marks the tight inside lane, blue the wider outside lane.',
    points: [...arc, merge, end],
    exit: { ...end, heading: (-side * Math.PI) / 2 },
    divider: { from: 0, to: arc.length - 1, side },
  }
}

type Section = { run: number; rise?: number; type?: Point['type'] }

/** A straight stunt. The level approach lets every section type start on a node of its own. */
function stunt(label: string, note: string, approach: number, sections: Section[]): Piece {
  let z = -approach,
    h = 0
  const points: Point[] = [{ x: 0, z, h }]
  for (const { run, rise = 0, type } of sections) {
    if (type) points.at(-1)!.type = type
    z -= run
    h += rise
    points.push({ x: 0, z, h })
  }
  const end = { x: 0, z: z - runOut, h }
  return { label, note, points: [...points, end], exit: { ...end, heading: 0 } }
}

export const pieces = {
  left: bend('Left bend', -1),
  straight: straight(),
  right: bend('Right bend', 1),
  climb: stunt('Climb', 'Climbs 8 m.', 30, [{ run: 60, rise: 8 }]),
  descent: stunt('Descent', 'Drops 8 m.', 30, [{ run: 60, rise: -8 }]),
  jump: stunt('Jump', `Keep ${headroom} m above the landing clear.`, 45, [
    { run: 45, type: 'jump' },
    { run: 120 },
  ]),
  // A spare meter keeps the loop long enough after its ends are rounded to millimeters.
  loop: stunt('Loop', 'Enter at 120 km/h and keep the throttle down.', 45, [
    { run: limits.loopSpan + 1, type: 'loop' },
  ]),
  splitLeft: splitBend('Split left', -1),
  splitRight: splitBend('Split right', 1),
} satisfies Record<string, Piece>
export type PieceId = keyof typeof pieces

/** A start straight with room for the full grid behind the line. */
export function starterTrack(): Track {
  const points = [60, 60 - runOut, 0, runOut - 60, -60].map((z) => ({ x: 0, z, h: 0 }))
  return { ...freshTrack(), points, start: 2 }
}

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

function splitAt(course: Course, first: number, { from, to, side }: NonNullable<Piece['divider']>): Split {
  const start = first + from,
    end = first + to
  return { from: start, to: end, side, barriers: dividerBarriers(course, start, end) }
}

/** Drafts the track with a piece joined to its last node. The given track is never changed. */
export function placePiece(before: Track, id: PieceId): Placement | undefined {
  const entry = exitPose(before.points)
  if (!entry) return
  const from = before.points.length - 1
  const track = structuredClone(before)
  const join = track.points[from]
  const piece: Piece = pieces[id]
  const added = snapTo(entry, piece)
  if (join.w) added.forEach((p) => (p.w ??= join.w))
  const all = [...track.points, ...added]
  const closes = returnsStraight(all) && gap(all.at(-1)!, all[0]) < limits.spacing
  // Node 1 already marks the join, so leave out the nodes that land on it.
  if (closes) while (added.length > 1 && gap(added.at(-1)!, all[0]) < limits.spacing) added.pop()
  // The last node's section type describes the return leg, which moves to the new exit.
  if (join.type) {
    added.at(-1)!.type ??= join.type
    delete join.type
  }
  track.points.push(...added)
  const course = coursePreview(track)
  const previous = coursePreview({ ...before, props: track.props })
  if (course && previous) anchorGates(previous)(course)
  const to = track.points.length - 1
  // A closing piece also builds the section back to node 1.
  const until = closes ? to + 1 : to
  const jump = track.points.findIndex((p, i) => i >= from && i < until && p.type === 'jump')
  const existing = track.props
  const split = course && piece.divider && splitAt(course, from + 1, piece.divider)
  if (split) track.props = [...existing, ...split.barriers]
  let found = placementProblem(before, track, course, from, until)
  if (!found && split) {
    const problem = splitProblem(course, existing, split, from, to)
    if (problem) found = { problem, at: from }
  }
  return {
    track,
    course,
    from,
    to,
    landing: jump < 0 ? undefined : (jump + 1) % track.points.length,
    split,
    problem: found?.problem ?? '',
    at: found?.at ?? from,
    closes,
    ready: !found && !inspectTrack(track),
  }
}

/** Whether the road itself is sound and only the automatic return to node 1 still fails. */
export function returnUnfinished(track: Track, problem = inspectTrack(track)) {
  const last = track.points.length - 1
  if (problem.startsWith('Roads overlap')) {
    const course = coursePreview(track)
    const road = course?.samples.filter((s, i) => s.index !== last && i % 2 === 0)
    return !!course && !!road && !overlap(course, road, road, false, () => limits.overlap)
  }
  return Number(/nodes? (\d+)/.exec(problem)?.[1]) === last + 1
}
