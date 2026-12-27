import { headingTo } from '../forge/checks'
import type { Pose } from '../forge/pieces'
import { mod, type Point } from '../types'

type Spot = { x: number; z: number }
/** 1 turns right all the way home, -1 turns left. */
export type Side = 1 | -1

export const returnRadius = 60
const nodeStep = Math.PI / 6
const minGap = 12
const longSection = 60
const slack = 1e-4

const turnTo = (from: number, to: number, side: Side) =>
  Math.max(0, mod(side * (from - to) + slack, Math.PI * 2) - slack)
const beside = (p: Spot, heading: number, offset: number): Spot => ({
  x: p.x + Math.cos(heading) * offset,
  z: p.z - Math.sin(heading) * offset,
})
const distance = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z)

/**
 * Bends from the exit back to node 1, wrapped around the built road like a belt.
 * Every bend turns the same way, so the return never crosses itself, and it keeps
 * a full bend radius away from all built nodes.
 */
function belt(road: Point[], exit: Pose, home: Pose, side: Side) {
  const target = beside(home, home.heading, side * returnRadius)
  const posts: Spot[] = [...road, target]
  const bends: { center: Spot; heading: number; turn: number }[] = []
  let center = beside(exit, exit.heading, side * returnRadius),
    heading = exit.heading
  while (center !== target) {
    let next = target,
      turn = Infinity
    for (const post of posts) {
      if (distance(center, post) < 1) continue
      const candidate = turnTo(heading, headingTo(center as Point, post as Point), side)
      const closer = Math.abs(candidate - turn) < slack && distance(center, post) > distance(center, next)
      if (candidate < turn - slack || closer) {
        next = post
        turn = candidate
      }
    }
    bends.push({ center, heading, turn })
    heading -= side * turn
    center = next
    if (bends.length > posts.length) return
  }
  bends.push({ center, heading, turn: turnTo(heading, home.heading, side) })
  return bends
}

/** Nodes for the road from the exit back to the first built node. Heights come down on the long sections. */
export function returnNodes(road: Point[], exit: Pose, home: Pose, side: Side): Point[] | undefined {
  const spots: Spot[] = []
  for (const { center, heading, turn } of belt(road, exit, home, side) ?? []) {
    const steps = turn < nodeStep / 2 ? 0 : Math.ceil(turn / nodeStep)
    for (let i = 0; i <= steps; i++) {
      const angle = heading - side * (steps ? (turn * i) / steps : turn / 2)
      const spot = beside(center, angle, -side * returnRadius)
      if (distance(spot, spots.at(-1) ?? exit) >= minGap && distance(spot, home) >= minGap) spots.push(spot)
    }
  }
  if (!spots.length) return
  const runs = spots.map((spot, i) => distance(spot, spots[i - 1] ?? exit))
  runs.push(distance(spots.at(-1)!, home))
  const long = runs.map((run) => (run >= longSection ? run : 0))
  const total = long.reduce((sum, run) => sum + run, 0)
  let covered = 0
  return spots.map(({ x, z }, i) => {
    covered += long[i]
    const h = total ? exit.h * (1 - covered / total) : 0
    return { x: Math.round(x * 1000) / 1000, z: Math.round(z * 1000) / 1000, h: Math.round(h * 1000) / 1000 }
  })
}
