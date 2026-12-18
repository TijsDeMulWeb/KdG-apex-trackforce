import assert from 'node:assert/strict'
import test from 'node:test'
import { Course } from '../src/course'
import { anchorGates, coursePreview, gateAt, neighborError, resnapGates, withNode } from '../src/forgeLayout'
import { freshTrack, tracks } from '../src/tracks'

test('Extending an unfinished layout and inserting before the start keep node order and start position', () => {
  const empty = freshTrack()
  const first = withNode(empty, 0, { x: 10, z: 15, h: 0 })
  const second = withNode(first, 1, { x: 10, z: 105, h: 0 })
  assert.equal(first.start, 0)
  assert.equal(coursePreview(second), undefined)
  const circuit = withNode(second, 2, { x: 115, z: 90, h: 0 })
  circuit.start = 2
  const split = withNode(circuit, 1, { x: 5, z: 65, h: 0 })
  assert.equal(split.start, 3)
  assert.equal(split.points[split.start], circuit.points[2])
  assert.equal(circuit.points.length, 3)
  assert.equal(empty.points.length, 0)
  assert.ok(coursePreview(split)!.length > 250)
})

test('Node spacing checks both neighbors and the closing edge while allowing elevated crossings', () => {
  const p = [
    { x: 0, z: 0, h: 0 },
    { x: 65, z: 0, h: 0 },
    { x: 65, z: 55, h: 0 },
    { x: 0, z: 55, h: 0 },
  ]
  assert.match(neighborError(p, 4, { x: 0, z: 2, h: 0 }), /node 1/)
  assert.match(neighborError(p, 1, { x: 60, z: 0, h: 0 }), /node 2/)
  assert.match(neighborError(p, 1, { x: 65, z: 52, h: 0 }, true), /node 3/)
  assert.equal(neighborError(p, 1, p[1], true), '')
  assert.equal(neighborError(p, 1, { x: 65, z: 55, h: 10 }), '')
})

test('Checkpoint stays on the reshaped final sector and follows elevation with a custom start', () => {
  const track = structuredClone(tracks[0])
  track.start = 2
  const original = new Course(track)
  const sample = original.at((original.knots[1] + original.length) / 2)
  track.props.push({ ...gateAt(sample), kind: 'checkpoint', scale: 1 })
  const align = anchorGates(original)
  track.points[1].x += 35
  track.points[2].h += 10
  const changed = new Course(track)
  align(changed)
  const gate = track.props[0]
  const goal = changed.at((changed.knots[1] + changed.length) / 2)
  assert.ok(Math.hypot(gate.x - goal.x, gate.z - goal.z, gate.h - goal.y) < 0.1)
  const split = withNode(track, 2, { x: 25, z: -190, h: 6 })
  const next = new Course(split)
  resnapGates(next)
  const nearest = next.nearest(gate.x, gate.z, gate.h)
  assert.ok(Math.hypot(gate.x - nearest.x, gate.z - nearest.z, gate.h - nearest.y) < 0.1)
})
