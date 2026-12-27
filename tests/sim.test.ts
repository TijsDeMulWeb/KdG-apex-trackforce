import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Course } from '../src/course'
import { Simulation, type Controls, type RaceOptions } from '../src/sim'
import { describeSplit, formatDelta } from '../src/racing/splitDisplay'
import { sectorGates, type Split } from '../src/racing/sectors'
import { placePiece, starterTrack } from '../src/forge/pieces'
import { loopTrack, tracks } from '../src/tracks'
import { cars, type Track } from '../src/types'

const idle: Controls = { steer: 0, brake: 0, throttle: 0, handbrake: false }
const go: Controls = { ...idle, throttle: 1 }
const race = (opts: Partial<RaceOptions> = {}, track: Track = tracks[0]) =>
  new Simulation(new Course(track), { car: 0, upgrade: 0, opponents: 0, laps: 1, difficulty: 1, ...opts })
function run(sim: Simulation, seconds: number, controls = go) {
  for (let i = 0; i < Math.round(seconds * 60); i++) sim.step(1 / 60, controls)
}

test('gearing and acceleration agree with vehicle stats, upgrades improve the launch', () => {
  for (const [car, spec] of cars.entries()) {
    const stock = race({ car }),
      upgraded = race({ car, upgrade: 3 })
    run(stock, spec.accel)
    run(upgraded, spec.accel)
    assert.ok(Math.abs(stock.player.speed * 3.6 - 100) < 4)
    assert.ok(stock.player.gear >= 2 && stock.player.rpm > 4000)
    assert.ok(upgraded.player.speed > stock.player.speed)
  }
})

test('the same inputs give the same result at different display rates', () => {
  const a = race(),
    b = race()
  run(a, 3)
  for (let i = 0; i < 72; i++) b.step(1 / 24, go)
  assert.equal(a.time, b.time)
  assert.equal(a.player.speed, b.player.speed)
  assert.equal(a.player.s, b.player.s)
  run(b, 3.8, { ...idle, brake: 1 })
  assert.equal(b.player.gear, -1)
  assert.ok(b.player.speed < 0 && b.wrongWay)
  b.respawn()
  assert.equal(b.player.speed, 0)
  assert.equal(b.wrongWay, false)
})

test('handbrake can break rear traction, with weight transfer and grip recovery', () => {
  const sim = race()
  run(sim, 1.5)
  const yaw = sim.player.yaw
  run(sim, 0.4, { ...go, steer: -1, handbrake: true })
  assert.ok(sim.player.yaw > yaw && sim.player.slip > 0.6)
  assert.ok(Math.abs(sim.player.roll) > 0.01)
  run(sim, 1.5, idle)
  assert.ok(sim.player.slip < 0.2)
})

test('user-placed obstacles have solid geometry and normal impulses', () => {
  const track = structuredClone(tracks[0])
  track.props.push({ x: 3, z: -35, h: 0, kind: 'barrier', yaw: 0, scale: 1.5 })
  const sim = race({}, track)
  run(sim, 3.2)
  assert.ok(sim.player.damage > 0)
  assert.ok(sim.player.z > -35 && sim.player.speed < 5)
})

test('jump ramps provide lift, flight, landing and suspension recovery', () => {
  const track = structuredClone(tracks[0])
  track.points[0].type = 'jump'
  const sim = race({}, track)
  run(sim, 6.6)
  assert.ok(!sim.player.grounded && sim.player.y > 2)
  run(sim, 1.4)
  assert.ok(sim.player.grounded && Math.abs(sim.player.heave) < 0.001)
})

test('a shortcut cannot register an unvisited custom gate or award a lap', () => {
  const track = structuredClone(tracks[0])
  track.props.push({ x: 0, z: -32, h: 0, yaw: 0, scale: 1, kind: 'checkpoint' })
  const sim = race({}, track)
  assert.ok(Math.abs(sim.checkpoints[0] - 32) < 0.1)
  sim.player.z = -50
  sim.step(1 / 60, idle)
  assert.ok(sim.missedCheckpoint && !sim.finished)
  assert.equal(sim.nextCheckpoint, 0)
  sim.respawn()
  run(sim, 2)
  assert.equal(sim.nextCheckpoint, 1)
  assert.equal(sim.missedCheckpoint, false)
})

test('steering and throttle alone can complete two laps and preserve finish order and timing', () => {
  const sim = race({ laps: 2, opponents: 1 })
  for (let i = 0; i < 2000 && !sim.finished; i++) {
    const d = sim.player
    const p = sim.course.at(d.s + 10)
    const error = Math.sin(Math.atan2(d.x - p.x, d.z - p.z) - d.yaw)
    const steer = Math.abs(error) > 0.05 ? -Math.sign(error) : 0
    sim.step(0.1, { ...idle, throttle: d.speed < 18 ? 1 : 0, steer })
  }
  assert.ok(sim.finished && sim.player.completed === 2 && !sim.missedCheckpoint)
  assert.ok(sim.bestLap > 50 && sim.bestLap <= sim.lastLap)
  assert.equal(sim.position, 2)
  const time = sim.finishTime
  run(sim, 1)
  assert.equal(sim.finishTime, time)
  assert.equal(sim.position, 2)
})

test('AI drivers negotiate all five circuits and higher difficulty improves pace', () => {
  for (const track of tracks) {
    const times = []
    for (const difficulty of [0, 2]) {
      const sim = race({ opponents: 3, difficulty }, track)
      const opponents = sim.drivers.slice(1)
      for (let i = 0; i < 630 && opponents.some((d) => !d.finishTime); i++) sim.step(0.25, idle)
      assert.ok(
        opponents.every((d) => d.finishTime > 0 && d.completed === 1),
        track.name
      )
      times.push(Math.min(...opponents.map((d) => d.finishTime)))
      assert.ok(!sim.finished)
    }
    assert.ok(times[0] > times[1], track.name)
  }
})

/** Follows the road with steering and throttle only, collecting every split on the way. */
function drive(sim: Simulation, pace: number, until: () => boolean, controls: Partial<Controls> = {}) {
  const splits: Split[] = []
  let last = sim.sectors.latest
  for (let i = 0; i < 4000 && !until(); i++) {
    const d = sim.player
    const p = sim.course.at(d.s + 10)
    const error = Math.sin(Math.atan2(d.x - p.x, d.z - p.z) - d.yaw)
    const steer = Math.abs(error) > 0.05 ? -Math.sign(error) : 0
    sim.step(0.1, { ...idle, throttle: d.speed < pace ? 1 : 0, steer, ...controls })
    if (sim.sectors.latest && sim.sectors.latest !== last) splits.push((last = sim.sectors.latest))
  }
  assert.ok(until(), 'the driver did not get there')
  return splits
}
const lapOf = (sim: Simulation, pace: number) => {
  const lap = sim.player.completed
  return drive(sim, pace, () => sim.player.completed > lap)
}
const total = (splits: Split[]) => splits.reduce((sum, s) => sum + s.time, 0)
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, a + ' is not ' + b)

test('sectors close on the two distinct gates nearest one third and two thirds, in order', () => {
  assert.deepEqual(sectorGates([100, 200, 300, 400, 500], 600), [1, 3])
  assert.deepEqual(sectorGates([100, 190, 210, 390, 405, 500], 600), [1, 4])
  assert.deepEqual(sectorGates([10, 20], 600), [0, 1])
})

test('custom checkpoints move the sector gates, and deltas stay correct across laps', () => {
  const track = structuredClone(tracks[0])
  const course = new Course(track)
  for (const share of [0.04, 1 / 3, 2 / 3]) {
    const p = course.at(share * course.length)
    track.props.push({ x: p.x, z: p.z, h: p.y, yaw: 0, scale: 1, kind: 'checkpoint' })
  }
  const sim = race({ laps: 2 }, track)
  const [first, second] = sim.sectors.gates
  assert.ok(Math.abs(sim.checkpoints[first] - sim.course.length / 3) < 2)
  assert.ok(Math.abs(sim.checkpoints[second] - (2 * sim.course.length) / 3) < 2)
  drive(sim, 18, () => sim.sectors.latest !== null)
  assert.equal(sim.nextCheckpoint, first + 1)
  assert.equal(sim.sectors.latest!.sector, 1)
  drive(sim, 18, () => sim.sectors.latest!.sector === 2)
  assert.equal(sim.nextCheckpoint, second + 1)
  const marks = [sim.sectors.latest!]
  lapOf(sim, 18)
  const firstLap = sim.lastLap
  const two = lapOf(sim, 21)
  near(total(two), sim.lastLap)
  near(
    two.reduce((sum, s) => sum + s.delta!, 0),
    sim.lastLap - firstLap
  )
  near(two[1].delta!, two[1].time - marks[0].time)
  assert.ok(sim.finished && sim.lastLap < firstLap)
})

test('the first lap is a baseline and later laps show signed deltas to the fastest lap', () => {
  const sim = race({ laps: 3 })
  const one = lapOf(sim, 16)
  assert.deepEqual(
    one.map((s) => [s.sector, s.delta]),
    [
      [1, null],
      [2, null],
      [3, null],
    ]
  )
  near(total(one), sim.lastLap)
  const two = lapOf(sim, 20)
  near(total(two), sim.lastLap)
  for (const [i, split] of two.entries()) {
    near(split.delta!, split.time - one[i].time)
    assert.ok(split.delta! < 0)
  }
  const three = lapOf(sim, 14)
  for (const [i, split] of three.entries()) {
    near(split.delta!, split.time - two[i].time)
    assert.ok(split.delta! > 0)
  }
})

test('a recovered lap is compared but never becomes the reference', () => {
  const sim = race({ laps: 3 })
  const one = lapOf(sim, 14)
  drive(sim, 20, () => sim.sectors.latest!.sector === 1 && sim.lap === 2)
  sim.respawn()
  const two = lapOf(sim, 20)
  assert.ok(two.every((s) => s.recovered && s.delta !== null))
  assert.ok(sim.lastLap < total(one), 'the recovered lap has to be the faster one')
  const three = lapOf(sim, 16)
  for (const [i, split] of three.entries()) near(split.delta!, split.time - one[i].time)
  assert.ok(three.every((s) => !s.recovered))
})

test('a recovered first lap leaves the second lap as the baseline', () => {
  const sim = race({ laps: 2 })
  drive(sim, 16, () => sim.player.speed > 10)
  sim.respawn()
  assert.ok(lapOf(sim, 16).every((s) => s.recovered && s.delta === null))
  assert.ok(lapOf(sim, 16).every((s) => !s.recovered && s.delta === null))
})

test('losing contact in a loop counts as a recovery', () => {
  const sim = race({ car: 1, laps: 2 }, loopTrack)
  for (let i = 0, attempted = false; i < 200 && !sim.loopRecovery; i++) {
    attempted ||= sim.player.section.loop != null
    sim.step(0.1, attempted ? { ...idle, brake: 1 } : go)
  }
  assert.ok(sim.loopRecovery > 0)
  const lap = lapOf(sim, 45)
  assert.ok(lap.every((s) => s.recovered && s.delta === null))
})

test('a restart begins again from a baseline and splits do not depend on the display rate', () => {
  const a = race({ laps: 2 })
  lapOf(a, 18)
  const b = race({ laps: 2 }),
    c = race({ laps: 2 })
  assert.equal(b.sectors.latest, null)
  for (let i = 0; i < 400; i++) {
    const d = b.player,
      p = b.course.at(d.s + 10)
    const error = Math.sin(Math.atan2(d.x - p.x, d.z - p.z) - d.yaw)
    const controls = {
      ...idle,
      throttle: d.speed < 18 ? 1 : 0,
      steer: Math.abs(error) > 0.05 ? -Math.sign(error) : 0,
    }
    b.step(0.1, controls)
    run(c, 0.1, controls)
  }
  assert.equal(b.sectors.latest!.delta, null)
  assert.deepEqual(b.sectors.latest, c.sectors.latest)
})

test('split deltas carry a sign and a word, not only a colour', () => {
  assert.equal(formatDelta(0.4321), '+0.432')
  assert.equal(formatDelta(-0.25), '−0.250')
  assert.equal(formatDelta(-0.0002), '±0.000')
  const split = { sector: 2, time: 21.5, delta: null, recovered: false }
  assert.deepEqual(describeSplit(split), { value: '00:21.500', note: 'Baseline', tone: 'baseline' })
  assert.deepEqual(describeSplit({ ...split, recovered: true }).note, 'Recovered')
  assert.deepEqual(describeSplit({ ...split, delta: -1.2 }), {
    value: '−1.200',
    note: 'Faster',
    tone: 'faster',
  })
  assert.deepEqual(describeSplit({ ...split, delta: 1.2 }).note, 'Slower')
  assert.deepEqual(describeSplit({ ...split, delta: 0 }).note, 'Even')
})

/** A closed circuit with one split bend, and the distances where its divider starts and ends. */
function splitCircuit(id: 'splitLeft' | 'splitRight' = 'splitRight') {
  const turn = id === 'splitRight' ? 'right' : 'left'
  let track = starterTrack(),
    split = { from: 0, to: 0, side: 1 }
  for (const piece of [turn, id, 'straight', turn, 'straight', turn] as const) {
    const placement = placePiece(track, piece)!
    assert.equal(placement.problem, '')
    if (placement.split) split = placement.split
    track = placement.track
  }
  const { knots } = new Course(track)
  return { track, start: knots[split.from], end: knots[split.to], side: split.side }
}
const lateral = ({ x, z, section: p }: Simulation['player']) => (z - p.z) * p.dx - (x - p.x) * p.dz

/** Steers towards an offset from the middle of the road, starting shortly before the divider. */
function steerTo(sim: Simulation, lane: number, [start, end]: [number, number], pace = 18) {
  const d = sim.player
  const p = sim.course.at(d.s + 10)
  const aim = d.s > start - 40 && d.s < end ? lane : 0
  const error = Math.sin(Math.atan2(d.x - (p.x - aim * p.dz), d.z - (p.z + aim * p.dx)) - d.yaw)
  const steer = Math.max(-1, Math.min(1, -error * 3))
  sim.step(1 / 60, { ...idle, throttle: d.speed < pace ? 1 : 0, steer })
}

test('either lane of a split leads to a valid lap that passes every gate once', () => {
  for (const id of ['splitLeft', 'splitRight'] as const) {
    const { track, start, end } = splitCircuit(id)
    const course = new Course(track)
    const middle = course.at((start + end) / 2)
    track.props.push({ kind: 'checkpoint', x: middle.x, z: middle.z, h: 0, yaw: 0, scale: 1 })
    const times = [-6, 6].map((lane) => {
      const sim = race({ laps: 1 }, track)
      assert.ok(sim.checkpoints.some((s) => Math.abs(s - middle.s) < 1))
      const gates = [sim.nextCheckpoint],
        sides = new Set<number>()
      for (let i = 0; i < 9000 && !sim.finished; i++) {
        steerTo(sim, lane, [start, end])
        assert.ok(!sim.missedCheckpoint)
        if (sim.nextCheckpoint !== gates.at(-1)) gates.push(sim.nextCheckpoint)
        const { s } = sim.player
        if (s > start && s < end) sides.add(Math.sign(lateral(sim.player)))
      }
      assert.ok(sim.finished && sim.player.completed === 1)
      assert.deepEqual([...sides], [Math.sign(lane)], 'The car stays in the chosen lane')
      assert.deepEqual(gates, [...Array(sim.checkpoints.length + 1).keys(), 0])
      assert.equal(sim.player.damage, 0)
      return sim.finishTime
    })
    const [inside, outside] = id === 'splitLeft' ? times : times.reverse()
    assert.ok(inside < outside, 'The inside lane is shorter at the same pace')
  }
})

test('the divider stops a car that tries to change lanes, and lets it drive on', () => {
  const { track, start, end } = splitCircuit()
  for (const lane of [-6, 6]) {
    const sim = race({ laps: 0 }, track)
    let crossing = 0,
      closest = Infinity
    for (let i = 0; i < 6000 && sim.player.progress < end - 3; i++) {
      const lean = sim.player.progress > start + 15 && crossing++ < 150
      steerTo(sim, lean ? -lane : lane, [start, end], 14)
      if (sim.player.progress < start + 3) continue
      const side = lateral(sim.player)
      assert.equal(Math.sign(side), Math.sign(lane))
      closest = Math.min(closest, Math.abs(side))
    }
    assert.ok(closest < 2.6 && sim.player.damage > 0, 'the car hit the divider')
    assert.ok(sim.player.progress >= end - 3, 'the car got through')
  }
})

test('recovery in a split puts the car in its own lane, clear of the divider', () => {
  const { track, start, end } = splitCircuit()
  for (const lane of [-6, 6])
    for (const at of [start - 6, start + 1, (start + end) / 2, end - 1]) {
      const sim = race({ laps: 0 }, track)
      sim.player.place(sim.course.at(at), at, lane)
      sim.step(1 / 60, idle)
      sim.respawn()
      const side = lateral(sim.player)
      assert.equal(Math.sign(side), Math.sign(lane))
      run(sim, 1, go)
      assert.equal(sim.player.damage, 0)
      assert.ok(sim.player.speed > 5, 'the car can drive off at ' + at)
    }
  const sim = race({ laps: 0 }, track)
  sim.player.place(sim.course.at(20), 20, 3)
  sim.respawn()
  assert.ok(Math.abs(lateral(sim.player)) < 0.01, 'an open road still recovers to the middle')
})

test('AI drivers get past the divider in both directions', () => {
  for (const id of ['splitLeft', 'splitRight'] as const) {
    const { track } = splitCircuit(id)
    for (const difficulty of [0, 2]) {
      const sim = race({ opponents: 7, difficulty, laps: 2 }, track)
      const rivals = sim.drivers.slice(1)
      let stuck = 0
      for (let i = 0; i < 4000 && rivals.some((d) => !d.finishTime); i++) {
        sim.step(0.05, idle)
        stuck = Math.max(stuck, ...rivals.filter((d) => d.progress > 0).map((d) => d.stuck))
      }
      assert.ok(rivals.every((d) => d.completed === 2))
      assert.ok(stuck < 2.6, 'no rival had to be recovered')
    }
  }
})
