import assert from 'node:assert/strict'
import { Course } from '../../src/course'
import { inspectTrack, limits, trackLength } from '../../src/save'
import { Simulation } from '../../src/sim'
import { longestLap, starterCircuit, type Circuit } from '../../src/trackWars/circuit'
import { drawExtensions } from '../../src/trackWars/draft'
import type { Point } from '../../src/types'
import { habits, seeded } from './drafts'

/** Shortest distance between two stretches of road that are not neighbors. */
function clearance({ samples, length }: Course) {
  const spots = samples.filter((_, i) => i % 6 === 0)
  let closest = Infinity
  for (const [i, a] of spots.entries())
    for (const b of spots.slice(i + 1)) {
      const along = b.s - a.s
      if (Math.min(along, length - along) > 200) closest = Math.min(closest, Math.hypot(a.x - b.x, a.z - b.z))
    }
  return closest
}
/** Tightest bend measured over 20 m of road, leaving out vertical loops. */
function tightestBend(course: Course) {
  let sharpest = 0
  for (let s = 0; s < course.length; s += 4) {
    const a = course.at(s),
      b = course.at(s + 20)
    if ([a, b, course.at(s + 10)].some((p) => p.loop !== undefined)) continue
    const turn = Math.abs(Math.atan2(a.dx * b.dz - a.dz * b.dx, a.dx * b.dx + a.dz * b.dz))
    sharpest = Math.max(sharpest, turn)
  }
  return 20 / sharpest
}
export function assertSound({ built, track }: Circuit, label: string) {
  const course = new Course(track)
  assert.equal(inspectTrack(track), '', label)
  assert.ok(track.points.length <= limits.nodes, label)
  assert.ok(trackLength(track.points) <= longestLap, label)
  assert.ok(course.samples.every((p) => Math.max(Math.abs(p.x), Math.abs(p.z)) < limits.edge))
  assert.deepEqual(track.points.slice(0, built.points.length), built.points, label)
  assert.ok(clearance(course) > track.width + 15, `${label}: road ${clearance(course)} m apart`)
  assert.ok(tightestBend(course) > 30, `${label}: bend of ${tightestBend(course)} m`)
}
/** A computer driver in a stock Veloce R finishes the lap without being put back on track. */
export function lapTime(circuit: Circuit, label: string) {
  const course = new Course(circuit.track)
  const sim = new Simulation(course, { car: 2, upgrade: 0, laps: 1, opponents: 1, difficulty: 2 })
  const rival = sim.drivers[1]
  assert.equal(rival.car, 0)
  let rescued = 0
  const parked = { throttle: 0, brake: 1, steer: 0, handbrake: false }
  let before = rival.progress
  for (let i = 0; i < 3000 && !rival.finishTime; i++) {
    sim.step(0.1, parked)
    if (rival.progress < before - 1) rescued++
    before = rival.progress
  }
  assert.ok(rival.finishTime, label + ' can be finished')
  assert.equal(rescued, 0, label + ' needs no rescue')
  return rival.finishTime
}

/** Plays the building half of a four player match and checks the circuit every round. */
export function assertDraft(habit: string, seed: number) {
  const random = seeded(seed)
  let circuit = starterCircuit()
  for (let piece = 1; piece <= 20; piece++) {
    const label = `${habit} draft ${seed}, piece ${piece}`
    const offers = drawExtensions(circuit, 20 - piece, random)
    assert.equal(new Set(offers.map((o) => o.id)).size, 3, label)
    assert.ok(offers.every((o) => !o.preset && !inspectTrack(o.circuit.track)))
    const place = ({ x, z, h }: Point) => ({ x, z, h })
    const road = circuit.built.points.map(place)
    circuit = habits[habit](offers, random).circuit
    const kept = circuit.built.points.slice(0, road.length).map(place)
    assert.deepEqual(kept, road, label + ' keeps the road that was built')
    if (piece % 4 === 0) assertSound(circuit, label)
  }
  lapTime(circuit, `${habit} draft ${seed}`)
}
