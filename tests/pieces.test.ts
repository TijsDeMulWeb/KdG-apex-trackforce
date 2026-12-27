import assert from 'node:assert/strict'
import test from 'node:test'
import { Course } from '../src/course'
import {
  exitPose,
  pieces,
  placePiece,
  returnUnfinished,
  starterTrack,
  type PieceId,
} from '../src/forge/pieces'
import { gateAt } from '../src/forgeLayout'
import { ForgePreview } from '../src/forgePreview'
import { inspectTrack, readTrack } from '../src/save'
import { Simulation } from '../src/sim'
import { BufferAttribute, Mesh } from 'three'
import { templates, tracks } from '../src/tracks'
import { mod, type Track } from '../src/types'

const ids = Object.keys(pieces) as PieceId[]
const oval: PieceId[] = ['right', 'straight', 'right', 'straight', 'straight', 'right', 'straight', 'right']

function build(track: Track, route: PieceId[]) {
  for (const id of route) {
    const placement = placePiece(track, id)!
    assert.equal(placement.problem, '', id + ' after node ' + track.points.length)
    track = placement.track
  }
  return track
}
function turn(a: number, b: number) {
  return Math.abs(mod(a - b + Math.PI, Math.PI * 2) - Math.PI)
}
// An unfinished route that leaves its last node in the given direction.
function pointing(heading: number): Track {
  const track = starterTrack()
  const [x, z] = [-Math.sin(heading), -Math.cos(heading)]
  track.points = [0, 50, 90].map((run) => ({ x: x * run + 20, z: z * run - 30, h: 6 }))
  return track
}

test('Pieces join at the exit of the last road in any direction', () => {
  for (const degrees of [0, 37, 90, 143, 200, 311]) {
    const heading = (degrees * Math.PI) / 180
    for (const id of ids) {
      const track = pointing(heading)
      const entry = exitPose(track.points)!
      assert.ok(turn(entry.heading, heading) < 1e-3)
      const { track: next, from, to, problem } = placePiece(track, id)!
      assert.equal(problem, '')
      const { x, z, heading: bend } = pieces[id].exit
      const exit = exitPose(next.points)!
      assert.ok(turn(exit.heading, heading + bend) < 1e-3)
      assert.ok(Math.abs(exit.x - entry.x - x * Math.cos(heading) - z * Math.sin(heading)) < 0.01)
      assert.ok(Math.abs(exit.z - entry.z + x * Math.sin(heading) - z * Math.cos(heading)) < 0.01)
      assert.equal(exit.h, 6)
      assert.deepEqual([from, to], [2, next.points.length - 1])
    }
  }
  assert.ok(pieces.left.exit.x < 0 && pieces.right.exit.x > 0)
})

test('Joins share one node and the road leaves them along the previous direction', () => {
  const track = build(starterTrack(), ['left', 'straight'])
  for (const [i, p] of track.points.entries()) {
    const q = track.points[(i + 1) % track.points.length]
    assert.ok(Math.hypot(p.x - q.x, p.z - q.z) > 9)
  }
  const course = new Course(track)
  const join = starterTrack().points.length - 1
  const s = course.at(course.knots[join])
  assert.ok(turn(Math.atan2(-s.dx, -s.dz), 0) < 0.2)
})

test('Placing a piece leaves the original design intact', () => {
  const track = pointing(0.6)
  track.start = 1
  track.props.push({ kind: 'checkpoint', x: 20, z: -30, h: 6, yaw: 0, scale: 1 })
  const before = structuredClone(track)
  const { track: next } = placePiece(track, 'right')!
  assert.deepEqual(track, before)
  assert.deepEqual(next.points.slice(0, 3), before.points)
  assert.equal(next.start, 1)
})

test('The previewed strip lies on the road that is placed', () => {
  const track = pointing(0.6)
  for (const id of ids) {
    const placement = placePiece(track, id)!
    const preview = new ForgePreview()
    preview.showPiece(placement)
    const strips = preview.children.filter(
      (o): o is Mesh => o instanceof Mesh && o.visible && o.geometry.drawRange.count < Infinity
    )
    assert.equal(strips.length, 2, 'The piece and its return leg are separate')
    const placed = new Course(placePiece(track, id)!.track)
    assert.deepEqual(placed.track, placement.track)
    const ends = strips.map((strip) => {
      const p = strip.geometry.getAttribute('position') as BufferAttribute
      const { count } = strip.geometry.drawRange
      // Each quad starts with one pair of road edges and ends with vertices 2 and 4.
      const middle = (i: number, j: number) => ({
        x: (p.getX(i) + p.getX(j)) / 2,
        z: (p.getZ(i) + p.getZ(j)) / 2,
      })
      for (let i = 0; i < count; i += 6) {
        const { x, z } = middle(i, i + 1)
        const s = placed.nearest(x, z, 6)
        assert.ok(Math.hypot(s.x - x, s.z - z) < 0.1)
      }
      return [middle(0, 1), middle(count - 4, count - 2)]
    })
    const nodes = placement.track.points
    const expected = [
      [nodes[placement.from], nodes[placement.to]],
      [nodes[placement.to], nodes[0]],
    ]
    for (const [i, pair] of expected.entries())
      for (const [j, node] of pair.entries())
        assert.ok(Math.hypot(ends[i][j].x - node.x, ends[i][j].z - node.z) < 1)
  }
})

test('A circuit made only from pieces closes on the start, reloads and can be raced', () => {
  let track = starterTrack()
  assert.ok(inspectTrack(track))
  assert.ok(returnUnfinished(track))
  track = build(track, oval.slice(0, -1))
  const last = placePiece(track, 'right')!
  assert.equal(last.closes, true)
  track = last.track
  assert.equal(inspectTrack(track), '')
  const count = starterTrack().points.length + oval.reduce((n, id) => n + pieces[id].points.length, 0)
  assert.equal(track.points.length, count - 1, 'The exit reuses node 1')
  assert.deepEqual(readTrack(JSON.stringify(track)), track)
  for (const id of ids) assert.match(placePiece(track, id)!.problem, /closed/)

  const sim = new Simulation(new Course(track), { car: 0, upgrade: 0, laps: 1, opponents: 1, difficulty: 1 })
  const drive = { throttle: 0, brake: 1, steer: 0, handbrake: false }
  for (let i = 0; i < 900 && !sim.drivers[1].completed; i++) sim.step(0.1, drive)
  assert.equal(sim.drivers[1].completed, 1)
})

test('A return leg that crosses the road is unfinished, while a crossing in the road is not', () => {
  const track = build(starterTrack(), ['right', 'right', 'right'])
  const blocked = placePiece(track, 'straight')!
  assert.match(blocked.problem, /overlaps the road near node [23]\b/)
  assert.ok(inspectTrack(blocked.track))
  assert.equal(returnUnfinished(blocked.track), false)
  assert.equal(returnUnfinished({ ...starterTrack(), name: '' }), false)
})

test('Pieces stay on the map and within the node and length limits', () => {
  const track = pointing(0)
  track.points.forEach((p) => (p.z -= 2370))
  assert.match(placePiece(track, 'straight')!.problem, /map/)
  const full = pointing(0)
  full.points = Array.from({ length: 119 }, (_, i) => ({ x: 0, z: -i * 10, h: 0 }))
  assert.match(placePiece(full, 'straight')!.problem, /120 nodes/)
  const long = pointing(0)
  long.points = [2300, 0, -2170].map((z) => ({ x: 0, z, h: 0 }))
  assert.match(placePiece(long, 'straight')!.problem, /9 km/)
  assert.equal(placePiece({ ...track, points: [] }, 'left'), undefined)
})

test('Wide roads cannot be placed edge over edge', () => {
  const track = pointing(0)
  track.points = [
    { x: 70, z: -200, h: 0 },
    { x: 70, z: 100, h: 0 },
    { x: 0, z: 100, h: 0 },
    { x: 0, z: 0, h: 0 },
  ]
  track.width = 10
  assert.equal(placePiece(track, 'right')!.problem, '')
  track.width = 24
  assert.match(placePiece(track, 'right')!.problem, /overlaps/)
})

test('Checkpoints keep their section when a piece is added', () => {
  const track = build(starterTrack(), ['right', 'right'])
  const course = new Course(track)
  const last = track.points.length - 1
  const placed = course.at((course.knots[3] + course.knots[4]) / 2)
  const returning = course.at((course.knots[last] + course.knots[0]) / 2)
  for (const s of [placed, returning]) track.props.push({ ...gateAt(s), kind: 'checkpoint', scale: 1 })
  const before = structuredClone(track)
  const { track: next, to } = placePiece(track, 'left')!
  const reshaped = new Course(next)
  assert.deepEqual(track, before)
  const sections = next.props.map((p) => reshaped.nearest(p.x, p.z, p.h))
  assert.deepEqual(
    sections.map((s) => s.index),
    [3, to]
  )
  assert.ok(Math.hypot(next.props[0].x - placed.x, next.props[0].z - placed.z) < 0.5)
  for (const [i, s] of sections.entries())
    assert.ok(Math.hypot(next.props[i].x - s.x, next.props[i].z - s.z) < 0.1)
})

test('Older designs load unchanged and can be extended without losing road settings', () => {
  for (const template of templates) {
    const track = readTrack(JSON.stringify(template))
    assert.deepEqual(track, template)
    const { track: next } = placePiece(track, 'left')!
    assert.deepEqual(track, template)
    assert.deepEqual(next.points.slice(0, track.points.length), template.points)
  }
  const track = structuredClone(tracks[1])
  Object.assign(track.points.at(-1)!, { type: 'bridge', w: 18 })
  const { track: next, from } = placePiece(track, 'left')!
  assert.equal(next.points[from].type, undefined)
  assert.equal(next.points.at(-1)!.type, 'bridge', 'The return leg keeps its type')
  assert.ok(next.points.slice(from).every((p) => p.w === 18))
})
