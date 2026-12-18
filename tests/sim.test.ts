import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Course } from '../src/course'
import { Simulation, type Controls, type RaceOptions } from '../src/sim'
import { tracks } from '../src/tracks'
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
