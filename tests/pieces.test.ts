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
import { headroom } from '../src/forge/checks'
import { gateAt } from '../src/forgeLayout'
import { ForgePreview } from '../src/forgePreview'
import { distanceTo, footprint } from '../src/obstacles'
import { inspectTrack, limits, readTrack } from '../src/save'
import { Simulation } from '../src/sim'
import { BufferAttribute, Line3, LineSegments, Mesh, Vector3 } from 'three'
import { templates, tracks } from '../src/tracks'
import { mod, type Point, type Prop, type Track } from '../src/types'

const ids = Object.keys(pieces) as PieceId[]
const oval: PieceId[] = ['right', 'straight', 'right', 'straight', 'straight', 'right', 'straight', 'right']

function distanceToRoad({ samples }: Course, x: number, y: number, z: number) {
  const point = new Vector3(x, y, z),
    closest = new Vector3()
  return Math.min(
    ...samples.map((a, i) => {
      const b = samples[(i + 1) % samples.length]
      const line = new Line3(new Vector3(a.x, a.y, a.z), new Vector3(b.x, b.y, b.z))
      return line.closestPointToPoint(point, true, closest).distanceTo(point)
    })
  )
}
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
  track.points = [0, 50, 90].map((run) => ({ x: x * run + 20, z: z * run - 30, h: 12 }))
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
      const { x, z, h, heading: bend } = pieces[id].exit
      const exit = exitPose(next.points)!
      assert.ok(turn(exit.heading, heading + bend) < 1e-3)
      assert.ok(Math.abs(exit.x - entry.x - x * Math.cos(heading) - z * Math.sin(heading)) < 0.01)
      assert.ok(Math.abs(exit.z - entry.z + x * Math.sin(heading) - z * Math.cos(heading)) < 0.01)
      assert.equal(exit.h, 12 + h)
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
      (o): o is Mesh =>
        o instanceof Mesh &&
        o.visible &&
        !['landing', 'inside', 'outside'].includes(o.name) &&
        o.geometry.drawRange.count < Infinity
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
        assert.ok(distanceToRoad(placed, x, (p.getY(i) + p.getY(i + 1)) / 2, z) < 0.1)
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

// An unfinished route whose end is at the origin, height `h`, heading towards -z.
function ending(h = 0, before: Point[] = []): Track {
  const track = starterTrack()
  track.points = [...before, { x: 0, z: 100, h }, { x: 0, z: 0, h }]
  track.start = 0
  return track
}
function preview(track: Track, id: PieceId) {
  const view = new ForgePreview()
  view.showPiece(placePiece(track, id)!)
  return view
}
function vertices(view: ForgePreview, name: string) {
  const object = view.getObjectByName(name) as Mesh | LineSegments
  if (!object.visible) return []
  const p = object.geometry.getAttribute('position') as BufferAttribute
  const count = Math.min(p.count, object.geometry.drawRange.count)
  return Array.from({ length: count }, (_, i) => ({ x: p.getX(i), y: p.getY(i), z: p.getZ(i) }))
}

test('Stunt pieces put each section type on the node where that section begins', () => {
  const track = ending(12)
  const join = track.points.length - 1
  const added = (id: PieceId) => placePiece(track, id)!.track.points.slice(join)
  for (const [id, rise] of [
    ['climb', 8],
    ['descent', -8],
  ] as const) {
    const nodes = added(id)
    assert.deepEqual(
      nodes.map((p) => p.h),
      [12, 12, 12 + rise, 12 + rise],
      'A level approach and exit surround the ramp'
    )
  }

  const jump = added('jump')
  assert.deepEqual(
    jump.map((p) => p.type),
    [undefined, 'jump', undefined, undefined, undefined]
  )
  assert.ok(jump[2].z - jump[3].z >= 100, 'The lip is followed by a landing')
  assert.equal(placePiece(track, 'jump')!.landing, join + 2)

  const loop = added('loop')
  assert.deepEqual(
    loop.map((p) => p.type),
    [undefined, 'loop', undefined, undefined]
  )
  assert.ok(Math.hypot(loop[1].x - loop[2].x, loop[1].z - loop[2].z) >= limits.loopSpan)
  assert.ok(loop.every((p) => p.h === 12))
  assert.ok(new Course(placePiece(track, 'loop')!.track).samples.some((s) => s.loop !== undefined))
})

test('Ramps stop at the height limit and at ground level', () => {
  const high = placePiece(ending(limits.height - 5), 'climb')!
  assert.match(high.problem, /above 80 m/)
  assert.equal(high.at, high.from)
  assert.equal(placePiece(ending(limits.height - 8), 'climb')!.problem, '')
  assert.match(placePiece(ending(4), 'descent')!.problem, /below ground/)
  assert.equal(placePiece(ending(8), 'descent')!.problem, '')
})

test('A piece that would reach node 1 too steeply is blocked at that join', () => {
  const track = build(starterTrack(), oval.slice(0, -1))
  const raise = (h: number) => {
    const next = structuredClone(track)
    next.points.slice(5).forEach((p) => (p.h = h))
    return next
  }
  const steep = placePiece(raise(8), 'right')!
  assert.match(steep.problem, /Too steep where it meets node 1/)
  assert.equal(steep.at, 0)
  assert.equal(placePiece(raise(4), 'right')!.problem, '')
})

test('A road far above node 1 is not a closed circuit', () => {
  const before = [
    { x: 0, z: 0, h: 0 },
    { x: 0, z: -50, h: 0 },
    { x: 200, z: -50, h: 0 },
    { x: 200, z: 100, h: 0 },
  ]
  const track = ending(12, before)
  track.points.at(-1)!.z = 5
  assert.equal(placePiece(track, 'straight')!.problem, '')
  track.points.slice(-2).forEach((p) => (p.h = 0))
  assert.match(placePiece(track, 'straight')!.problem, /closed/)
})

test('A closing loop must stay level', () => {
  const track = ending(8, [
    { x: 0, z: -293.5, h: 0 },
    { x: 0, z: -400, h: 0 },
  ])
  const placement = placePiece(track, 'loop')!
  assert.equal(placement.closes, true)
  assert.match(placement.problem, /loop needs a level section/i)
  assert.equal(placement.at, 0)
})

test('A jump needs clear air above its landing', () => {
  const crossed = (h: number) =>
    ending(0, [
      { x: -100, z: -150, h },
      { x: 100, z: -150, h },
      { x: 150, z: 100, h: 0 },
    ])
  assert.match(placePiece(crossed(3), 'jump')!.problem, /overlaps/)
  assert.match(placePiece(crossed(headroom - 3), 'jump')!.problem, /landing needs 10 m of clear air/i)
  assert.equal(placePiece(crossed(headroom + 2), 'jump')!.problem, '')
  assert.equal(placePiece(crossed(headroom - 3), 'straight')!.problem, '', 'Only landings need headroom')
})

test('Later pieces cannot roof over a landing', () => {
  const bridge = (h: number) => {
    const track = starterTrack()
    track.points = [
      { x: 0, z: 60, h: 0 },
      { x: 0, z: 0, h: 0, type: 'jump' },
      { x: 0, z: -45, h: 0 },
      { x: 0, z: -165, h: 0 },
      { x: 0, z: -250, h: 0 },
      { x: 100, z: -250, h },
      { x: 100, z: -100, h },
      { x: 40, z: -100, h },
    ]
    track.start = 0
    return track
  }
  assert.match(placePiece(bridge(headroom - 3), 'straight')!.problem, /landing needs 10 m/i)
  assert.equal(placePiece(bridge(headroom + 2), 'straight')!.problem, '')
})

test('A landing must stay on the map and free of objects', () => {
  const edge = ending(0)
  edge.points.forEach((p) => (p.z -= limits.edge - 150))
  assert.match(placePiece(edge, 'jump')!.problem, /landing leaves the map/i)
  assert.match(placePiece(edge, 'straight')!.problem, /^$/)

  const track = ending(0)
  track.props.push({ kind: 'building', x: 2, z: -140, h: 0, yaw: 0, scale: 1 })
  assert.match(placePiece(track, 'jump')!.problem, /object is in the landing/i)
  assert.equal(placePiece(track, 'straight')!.problem, '')
  track.props[0].x = 40
  assert.equal(placePiece(track, 'jump')!.problem, '')
})

test('A loop without room is blocked', () => {
  const track = ending(0, [
    { x: -100, z: -200, h: 0 },
    { x: 100, z: -200, h: 0 },
    { x: 150, z: 100, h: 0 },
  ])
  assert.match(placePiece(track, 'loop')!.problem, /overlaps the road near node/)
})

test('A jump built from pieces lets the car fly and land on the road', () => {
  const straights = (n: number) => Array<PieceId>(n).fill('straight')
  const circuit: PieceId[] = [
    'jump',
    ...straights(2),
    'right',
    'right',
    'jump',
    ...straights(4),
    'right',
    'right',
  ]
  const track = build(starterTrack(), circuit)
  assert.equal(inspectTrack(track), '')
  const sim = new Simulation(new Course(track), { car: 0, upgrade: 0, laps: 1, opponents: 0, difficulty: 1 })
  const go = { throttle: 1, brake: 0, steer: 0, handbrake: false }
  let flight = 0,
    height = 0,
    landed = false
  for (let i = 0; i < 600 && !landed; i++) {
    sim.step(1 / 60, go)
    const p = sim.player
    if (!p.grounded) {
      flight = p.airTime
      height = Math.max(height, p.y)
    } else if (flight) landed = true
  }
  assert.ok(flight > 0.5 && height > 2)
  assert.ok(landed && sim.player.y < 0.1 && !sim.player.offroad)
})

test('The preview shows ramp height and the air a landing needs', () => {
  const posts = vertices(preview(ending(12), 'climb'), 'heights')
  assert.ok(Math.min(...posts.map((p) => p.y)) === 0 && Math.max(...posts.map((p) => p.y)) === 20)
  assert.deepEqual(vertices(preview(ending(0), 'straight'), 'heights'), [])
  assert.deepEqual(vertices(preview(ending(0), 'straight'), 'landing'), [])

  const view = preview(ending(12), 'jump')
  const zone = vertices(view, 'landing')
  assert.ok(Math.max(...zone.map((p) => p.z)) <= -89 && Math.min(...zone.map((p) => p.z)) >= -211)
  assert.ok(Math.max(...zone.map((p) => p.z)) - Math.min(...zone.map((p) => p.z)) > 100)
  const frame = vertices(view, 'clearance')
  assert.ok(Math.abs(Math.max(...frame.map((p) => p.y)) - 12 - headroom) < 0.5)

  view.showReturn(starterTrack(), undefined, false)
  for (const name of ['heights', 'landing', 'clearance'])
    assert.equal(view.getObjectByName(name)!.visible, false)
})

const lap: PieceId[] = ['right', 'splitRight', 'straight', 'right', 'straight', 'right']

test('A split bend widens into two lanes around an unbroken divider and narrows again', () => {
  for (const id of ['splitLeft', 'splitRight'] as const) {
    const placement = placePiece(pointing(0.6), id)!
    const { track, course, from, to, split } = placement
    assert.equal(placement.problem, '')
    const { barriers } = split!
    assert.deepEqual(track.props, barriers)
    assert.deepEqual([from + 1, to - 2], [split!.from, split!.to])
    assert.ok(barriers.every((o) => o.kind === 'barrier' && o.h === 12))
    assert.ok(barriers.length < 25)
    for (const o of barriers) {
      const s = course!.nearest(o.x, o.z, o.h)
      assert.ok(Math.hypot(s.x - o.x, s.z - o.z) < 0.01, 'The divider follows the middle of the road')
      assert.ok(s.width / 2 - footprint(o)!.l > 11, 'Each lane is as wide as a road')
    }
    for (let s = course!.knots[split!.from]; s < course!.knots[split!.to]; s += 0.5) {
      const p = course!.at(s)
      assert.ok(Math.min(...barriers.map((o) => distanceTo(o, p.x, p.z))) < 0.15, 'No gap at ' + s)
    }
    assert.equal(course!.at(course!.knots[from]).width, track.width)
    assert.equal(course!.at(course!.knots[to]).width, track.width)
  }
})

test('A split keeps its place when the next piece reshapes the return leg', () => {
  const { track } = placePiece(starterTrack(), 'splitLeft')!
  const next = placePiece(track, 'right')!
  assert.deepEqual(next.track.props, track.props)
  for (const o of next.track.props) {
    const s = next.course!.nearest(o.x, o.z, o.h)
    assert.ok(Math.hypot(s.x - o.x, s.z - o.z) < 0.05)
  }
})

test('Placing a split does not touch the original, and the circuit survives JSON', () => {
  const start = starterTrack(),
    before = structuredClone(start)
  placePiece(start, 'splitRight')
  assert.deepEqual(start, before)
  const track = build(start, lap)
  assert.equal(inspectTrack(track), '')
  const reopened = readTrack(JSON.stringify(track))
  assert.deepEqual(reopened, track)
  const known = new Set(['x', 'z', 'h', 'w', 'type', 'sharp'])
  assert.ok(reopened.points.every((p) => Object.keys(p).every((key) => known.has(key))))
  assert.deepEqual([...new Set(reopened.props.flatMap((o) => Object.keys(o)))].sort(), [
    'h',
    'kind',
    'scale',
    'x',
    'yaw',
    'z',
  ])
})

test('A split bend can close the circuit', () => {
  const straights: PieceId[] = ['straight', 'straight', 'straight']
  const track = build(starterTrack(), ['right', 'straight', 'right', ...straights, 'right'])
  const { closes, ready, course, split } = placePiece(track, 'splitRight')!
  assert.ok(closes && ready)
  for (const o of split!.barriers) {
    const s = course!.nearest(o.x, o.z, o.h)
    assert.ok(Math.hypot(s.x - o.x, s.z - o.z) < 0.01)
  }
})

test('Objects and checkpoints may not stand in the lanes of a split', () => {
  const track = ending(0)
  const add = (prop: Partial<Prop>) => {
    track.props = [{ kind: 'building', x: 0, z: 0, h: 0, yaw: 0, scale: 1, ...prop }]
    return placePiece(track, 'splitRight')!
  }
  assert.match(add({ x: -13, z: -45 }).problem, /object blocks a lane/)
  assert.equal(add({ x: -13, z: -45 }).at, 1)
  assert.equal(add({ x: -13, z: -45, h: 20 }).problem, '')
  assert.equal(add({ x: -25, z: -45 }).problem, '')
  assert.match(add({ kind: 'checkpoint', x: 0, z: -40 }).problem, /checkpoint would land/)
  assert.equal(add({ kind: 'checkpoint', x: 0, z: 60 }).problem, '')
})

test('A split is blocked without room for its road or its barriers', () => {
  const near = ending(0, [
    { x: -100, z: -120, h: 0 },
    { x: 100, z: -120, h: 0 },
    { x: 150, z: 100, h: 0 },
  ])
  assert.match(placePiece(near, 'splitRight')!.problem, /overlaps/)
  const full = ending(0)
  full.props = Array.from({ length: 340 }, () => ({
    kind: 'tree',
    x: 300,
    z: 300,
    h: 0,
    yaw: 0,
    scale: 1,
  }))
  assert.match(placePiece(full, 'splitRight')!.problem, /limit is 350 objects/)
})

test('The preview shows both lanes of a split with the divider between them', () => {
  for (const id of ['splitLeft', 'splitRight'] as const) {
    const { split, course } = placePiece(ending(0), id)!
    const view = preview(ending(0), id)
    const lateral = (name: string) =>
      vertices(view, name).map((p) => {
        const s = course!.nearest(p.x, p.z)
        return ((p.z - s.z) * s.dx - (p.x - s.x) * s.dz) * split!.side
      })
    const [inside, outside] = [lateral('inside'), lateral('outside')]
    assert.ok(Math.min(...inside) > 0.3 && Math.max(...inside) > 11)
    assert.ok(Math.max(...outside) < -0.3 && Math.min(...outside) < -11)
    assert.ok(vertices(view, 'divider').length > 0)
    view.showReturn(starterTrack(), undefined, false)
    for (const name of ['inside', 'outside', 'divider'])
      assert.equal(view.getObjectByName(name)!.visible, false)
  }
})
