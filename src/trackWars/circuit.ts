import type { Course } from '../course'
import { coursePreview } from '../forgeLayout'
import {
  exitPose,
  pieces,
  placePiece,
  starterTrack,
  type PieceId,
  type Placement,
  type Pose,
} from '../forge/pieces'
import { inspectTrack, limits, trackLength } from '../save'
import { mod, type Point, type Track } from '../types'
import { barriersStand } from './hazards'
import { returnNodes } from './returnRoad'

/** Longest lap a match may grow to, in meters. */
export const longestLap = 6000
/** What an ordinary piece adds on average, counting the road out and the road back. */
const pieceReserve = 210
/** Turning away from the return can cost this much more once. */
const turnReserve = 200
const longPieces: DraftPiece[] = ['jump', 'loop']
/** Lower than the editor allows, so a short return never becomes a steep drop. */
const highest = 24
const steepest = 0.15

/** Split bends come with barriers and are not part of the draft. */
export type DraftPiece = Exclude<PieceId, 'splitLeft' | 'splitRight'>
export type Circuit = {
  /** The road built so far. Its last node is the marked join for the next piece. */
  built: Track
  /** The closed course: the built road plus its return to node 1. */
  track: Track
}
/** A checked piece. `placement` shows it on the closed course and `circuit` is the result. */
export type Extension = { id: DraftPiece; circuit: Circuit; placement: Placement; preset?: boolean }

const quarter = (heading: number) => mod(Math.round(heading / (Math.PI / 2)), 4)

/** The built road with its shortest return that has a gentle enough way down. */
function close(built: Track): Track | undefined {
  const { points } = built
  const exit = exitPose(points)!
  const home: Pose = { ...points[0], heading: 0 }
  // Rounded coordinates tilt the measured heading a little. Every piece turns in quarters.
  exit.heading = quarter(exit.heading) * (Math.PI / 2)
  return ([1, -1] as const)
    .flatMap((side) => {
      const nodes = returnNodes(points, exit, home, side)
      return nodes && gentle([exit, ...nodes, home]) ? { ...built, points: [...points, ...nodes] } : []
    })
    .sort((a, b) => trackLength(a.points) - trackLength(b.points))[0]
}

function gentle(road: Point[]) {
  // Heights ease in and out, which makes the middle of a section half again as steep.
  return road.every((p, i) => {
    const next = road[i + 1] ?? p
    return 1.5 * Math.abs(p.h - next.h) <= steepest * Math.hypot(p.x - next.x, p.z - next.z)
  })
}

export function starterCircuit(): Circuit {
  const starter = starterTrack()
  const built: Track = {
    ...starter,
    name: 'Track Wars',
    // Growth heads towards -z, so start on the near side of the map.
    points: starter.points.map((p) => ({ ...p, z: p.z + 1000 })),
  }
  return { built, track: close(built)! }
}

/** Whether `remaining` more pieces still fit. Only long pieces have to save lap length for later. */
function leavesRoom({ built, track }: Circuit, id: DraftPiece, remaining: number) {
  const reach = Math.max(...built.points.map((p) => Math.abs(p.x)))
  const saved = longPieces.includes(id) ? remaining * pieceReserve + turnReserve : 0
  return (
    trackLength(track.points) + saved <= longestLap &&
    reach + (remaining * pieceReserve) / 2 <= limits.edge - 100
  )
}

/**
 * Adds a piece at the join and closes the loop again. The built road never heads back
 * towards the start, so it cannot cross itself and the way around it stays open.
 */
export function extend(circuit: Circuit, id: DraftPiece, remaining = 0): Extension | undefined {
  const join = exitPose(circuit.built.points)!
  const { exit } = pieces[id]
  if (quarter(join.heading + exit.heading) === 2 || join.h + exit.h > highest) return
  const placement = placePiece(circuit.built, id)
  if (!placement || placement.problem) return
  const built = placement.track
  const track = close(built)
  if (!track) return
  const next = { built, track }
  if (!leavesRoom(next, id, remaining) || inspectTrack(track) || !barriersStand(next)) return
  const course: Course | undefined = coursePreview(track)
  return { id, circuit: next, placement: { ...placement, track, course, closes: false, ready: true } }
}
