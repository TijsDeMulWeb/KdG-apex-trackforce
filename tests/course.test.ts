import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Mesh } from 'three'
import { Course } from '../src/course'
import { roadModel } from '../src/road'
import { inspectTrack, readTrack, recordKey } from '../src/save'
import { Simulation } from '../src/sim'
import { freshTrack, tracks } from '../src/tracks'
import type { Track } from '../src/types'

// Two perpendicular straights through (0,0), one at grade and the other 18 m above.
function crossing(): Track {
  const t = freshTrack()
  t.name = 'North & South'
  t.points = [
    [0, 100, 0],
    [0, -100, 0],
    [0, -160, 4],
    [100, -190, 10],
    [160, -110, 16],
    [150, 0, 18],
    [100, 0, 18],
    [-100, 0, 18],
    [-150, 0, 18],
    [-170, 90, 16],
    [-100, 180, 10],
    [0, 160, 4],
  ].map(([x, z, h]) => ({ x, z, h }))
  t.points[6].type = 'bridge'
  t.props.push({ x: 0, z: 0, h: 18, scale: 1, yaw: Math.PI / 2, kind: 'checkpoint' })
  return t
}

test('all circuits have closed, uniformly sampled roads with finite unit tangents', () => {
  for (const t of [...tracks, crossing()]) {
    assert.equal(inspectTrack(t), '', t.name)
    const course = new Course(t)
    assert.ok(course.spacing > 1.6 && course.spacing <= 1.7)
    assert.deepEqual(course.at(0), course.at(course.length))
    assert.deepEqual(course.at(-6), course.at(course.length - 6))
    course.samples.forEach((v, i, arr) => {
      const b = arr[(i + 1) % arr.length]
      assert.ok(Math.abs(Math.hypot(v.dx, v.dz) - 1) < 1e-8)
      assert.ok(Number.isFinite(v.grade))
      assert.ok(Math.abs(Math.hypot(v.x - b.x, v.y - b.y, v.z - b.z) - course.spacing) < 0.01)
      assert.ok(Math.abs(v.s - i * course.spacing) < 1e-8)
    })
  }
})

test('moving the start changes the distance origin while preserving the road dimensions', () => {
  const t = crossing()
  t.points[6].w = 10
  t.points[7].w = 20
  const initial = new Course(t)
  t.start = 6
  const shifted = new Course(t)
  assert.ok(Math.abs(initial.length - shifted.length) < 0.001)
  assert.equal(shifted.knots[6], 0)
  const start = shifted.at(0)
  assert.deepEqual([start.x, start.y, start.z, start.index, start.width], [100, 18, 0, 6, 10])
  assert.ok(Math.abs(shifted.at(100).width - 15) < 0.02)
  assert.ok(Math.abs(shifted.at(200).width - 20) < 0.02)
  assert.equal(shifted.at(-6).index, 5)
})

test('height distinguishes bridge and lower road, including custom gate order in a full lap', () => {
  const c = new Course(crossing())
  const lower = c.nearest(0, 0, 0),
    upper = c.nearest(0, 0, 18)
  assert.deepEqual([lower.index, lower.y, lower.type], [0, 0, 'road'])
  assert.deepEqual([upper.index, upper.y, upper.type], [6, 18, 'bridge'])
  assert.ok(upper.s - lower.s > 500)
  const sim = new Simulation(c, { car: 0, upgrade: 0, laps: 1, opponents: 1, difficulty: 1 })
  assert.ok(sim.checkpoints.some((s) => Math.abs(s - upper.s) < 0.01))
  assert.ok(sim.checkpoints.every((s) => Math.abs(s - lower.s) > 1))
  const ai = sim.drivers[1]
  for (let i = 0; i < 480 && !ai.finishTime; i++) {
    sim.step(0.25, { steer: 0, brake: 0, throttle: 0, handbrake: false })
    assert.equal(ai.missed, false)
  }
  assert.equal(ai.completed, 1)
  assert.ok(ai.finishTime > 0 && ai.finishTime < 120)
})

test('tunnels, jumps and bridges produce finite renderable editor meshes', () => {
  const t = crossing()
  t.points[3].type = 'tunnel'
  t.points[9].type = 'jump'
  t.points[10].sharp = true
  const c = new Course(t)
  const root = roadModel(c, 'editor')
  let triangles = 0
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return
    const geo = o.geometry
    const vertices = geo.getAttribute('position')
    assert.ok(vertices.count > 0)
    for (const n of vertices.array) assert.ok(Number.isFinite(n))
    triangles += (geo.index?.count ?? vertices.count) / 3
    geo.dispose()
    for (const mat of Array.isArray(o.material) ? o.material : [o.material]) mat.dispose()
  })
  assert.ok(triangles >= c.samples.length * 2)
})

test('JSON round trip preserves edits, record identity and driveable geometry', () => {
  const t = crossing()
  t.points[8].sharp = true
  t.points[2].w = 17
  t.props.push({ x: 44, z: 2, h: 0, yaw: 0.7, scale: 1.75, kind: 'stand' })
  t.surface = 'gravel'
  t.weather = 'rain'
  t.start = 3
  const restored = readTrack(JSON.stringify(t))
  assert.deepEqual(restored, t)
  assert.equal(recordKey(restored), recordKey(t))
  assert.deepEqual(new Course(restored).samples, new Course(t).samples)
  restored.points[1].x += 20
  assert.notEqual(recordKey(restored), recordKey(t))
  assert.equal(t.points[1].x, 0)
})

test('the importer rejects malformed JSON, unsupported values, and excessive workloads', () => {
  for (const raw of ['junk', 'null', '{}', '[]', '{"name":', ' '.repeat(256001)]) {
    assert.throws(() => readTrack(raw))
  }
  const t = crossing()
  for (const patch of [
    { name: '   ' },
    { name: 'T'.repeat(33) },
    { biome: 'constructor' },
    { weather: 'hurricane' },
    { surface: 'oil' },
    { width: 0 },
    { terrain: -1 },
    { scenery: 2 },
    { walls: 'true' },
    { hour: 42 },
    { start: 1.5 },
    { start: -1 },
    { start: t.points.length },
    { points: [] },
    { points: [null, ...t.points] },
    { points: Array(121).fill(t.points[0]) },
    { points: [t.points[0], ...t.points] },
    {
      points: [
        { x: 0, z: 0, h: 0 },
        { x: 20, z: 0, h: 0 },
        { x: 10, z: 18, h: 0 },
      ],
    },
    {
      points: [
        { x: 0, z: 0, h: 0 },
        { x: 20, z: 0, h: 40 },
        { x: 10, z: 180, h: 0 },
      ],
    },
    {
      points: [
        { x: 2500, z: 2500, h: 0 },
        { x: -2500, z: 2500, h: 0 },
        { x: -2500, z: -2500, h: 0 },
      ],
    },
    ...[{ x: 3000 }, { h: 90 }, { h: NaN }, { z: '2' }, { w: 50 }, { sharp: 1 }, { type: 'ramp' }].map(
      (p) => ({
        points: [{ ...t.points[0], ...p }, ...t.points.slice(1)],
      })
    ),
    { props: null },
    { props: [null] },
    { props: Array(351).fill(t.props[0]) },
    ...[{ kind: '__proto__' }, { kind: 'plane' }, { scale: -1 }, { yaw: 1e6 }, { x: 790 }].map((p) => ({
      props: [{ ...t.props[0], ...p }],
    })),
  ]) {
    assert.throws(() => readTrack(JSON.stringify({ ...t, ...patch })), JSON.stringify(patch).slice(0, 90))
  }
})
