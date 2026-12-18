import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Course } from '../src/course'
import { noDamage, repaired, stockParts, type Damage, type Upgrades } from '../src/parts'
import { Simulation } from '../src/sim'
import { Driver, DT, type Controls } from '../src/simVehicle'
import { loopTrack, tracks } from '../src/tracks'
import { cars } from '../src/types'

const idle: Controls = { throttle: 0, steer: 0, brake: 0, handbrake: false }
const go = { ...idle, throttle: 1 }
const boost = { ...go, nitro: true }
const section = new Course(tracks[0]).at(0)
const options = { car: 0, upgrade: 0, opponents: 0, laps: 1, difficulty: 1 }

// Evaluate the actual fixed-step physics on an unbounded level test pad.
function driver(
  speed: number,
  parts: Partial<Upgrades> = {},
  damage: Partial<Damage> = {},
  car = 0,
  grip = 1
) {
  const d = new Driver(
    0,
    'test',
    car,
    0,
    grip,
    1,
    { ...stockParts(), ...parts },
    { ...noDamage(), ...damage }
  )
  d.place(section, 0, 0)
  d.vz = -speed
  d.speed = speed
  return d
}
function run(d: Driver, seconds: number, input: Controls) {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    d.integrate(input)
    d.suspend(section, false)
  }
  return d
}
function slipAngle(d: Driver) {
  return Math.atan2(d.vx * Math.cos(d.yaw) - d.vz * Math.sin(d.yaw), d.speed)
}

test('throttle holds a slide and countersteering settles it on each car and surface', () => {
  for (const car of cars.keys())
    for (const grip of [1, 0.79, 0.73, 0.79 * 0.73])
      for (const steer of [-1, 1]) {
        const d = driver(30, {}, {}, car, grip)
        run(d, 0.6, { ...go, steer, handbrake: true })
        assert.ok(-steer * slipAngle(d) > 0.15 && d.slip > 0.65)
        run(d, 0.5, { ...go, steer: steer * 0.25 })
        const heldAngle = Math.abs(slipAngle(d))
        assert.ok(heldAngle > 0.21 && heldAngle < 0.85)
        run(d, 0.3, { ...go, steer: -steer * 0.35 })
        assert.ok(Math.abs(slipAngle(d)) < heldAngle)
        run(d, 1, idle)
        assert.ok(Math.abs(slipAngle(d)) < 0.03 && Math.abs(d.yawRate) < 0.05 && d.slip < 0.05)
        assert.ok(-d.yaw * steer > 0 && Math.abs(d.yaw) < Math.PI / 2)
      }
  const parked = run(driver(0), 2, { ...go, steer: 1, handbrake: true })
  assert.equal(parked.speed, 0)
  assert.equal(parked.slip, 0)
})

test('nitro gives actual thrust, meters active time only, and never refills on recovery', () => {
  const boosted = run(driver(0), 2, boost)
  assert.ok(boosted.speed > run(driver(0), 2, go).speed + 4)
  assert.ok(boosted.boosting)
  const remaining = boosted.nitro
  assert.ok(Math.abs(remaining - (boosted.nitroMax - 2)) < 1e-8)
  for (const input of [
    { ...boost, throttle: 0 },
    { ...boost, brake: 1 },
    { ...boost, handbrake: true },
    go,
  ]) {
    run(boosted, 0.25, input)
    assert.ok(!boosted.boosting && boosted.nitro === remaining)
  }
  boosted.place(section, 0, 0)
  assert.equal(boosted.nitro, remaining)
  run(boosted, remaining + 0.25, boost)
  assert.ok(!boosted.boosting && boosted.nitro === 0)
  const kit = driver(0, { nitro: 3 })
  run(kit, boosted.nitroMax + 0.5, boost)
  assert.ok(kit.boosting && kit.nitro > 0)
})

test('all performance kits change the corresponding driving characteristics', () => {
  const stockLaunch = run(driver(0), 3, go)
  assert.ok(run(driver(0, { engine: 3 }), 3, go).speed > stockLaunch.speed + 3)
  assert.ok(run(driver(0, { gearbox: 3 }), 3, go).speed > stockLaunch.speed + 1)
  assert.ok(run(driver(30, { turbo: 3 }), 3, go).speed > run(driver(30), 3, go).speed + 1)
  const braking = { ...idle, brake: 1 }
  assert.ok(run(driver(30, { brakes: 3 }), 1, braking).speed < run(driver(30), 1, braking).speed - 1)
  const corner = { ...idle, steer: 0.9 }
  assert.ok(Math.abs(run(driver(30, { tires: 3 }), 1, corner).yaw) > Math.abs(run(driver(30), 1, corner).yaw))
  assert.ok(
    Math.abs(run(driver(30, { suspension: 3 }), 1, corner).roll) < Math.abs(run(driver(30), 1, corner).roll)
  )
  const power = { engine: 3, turbo: 3, gearbox: 3 }
  const bare = run(driver(0, power, {}, 2), 1.5, boost)
  const fitted = run(driver(0, { ...power, tires: 3 }, {}, 2), 1.5, boost)
  assert.ok(bare.slip > fitted.slip && bare.speed < fitted.speed)
})

test('damage follows the contact normal and worn components independently affect handling', () => {
  const nose = driver(0)
  nose.hit(2.5, 0, -1)
  assert.equal(nose.damage, 0)
  nose.hit(21, 0, -1)
  assert.ok(nose.condition.front > 0.3 && nose.condition.rear === 0)
  const side = driver(0)
  side.yaw = Math.PI / 2
  side.hit(21, 0, -1)
  assert.ok(side.condition.right > 0.3 && side.condition.left === 0)
  assert.ok(nose.condition.engine > side.condition.engine && side.condition.tires > nose.condition.tires)
  const bodyFixed = repaired(side.condition, 'body')
  assert.ok(bodyFixed.tireFR > bodyFixed.tireFL && bodyFixed.springRR > bodyFixed.springRL)
  const tireFixed = repaired(bodyFixed, 'tires')
  assert.ok(tireFixed.tireFR === 0 && tireFixed.springRR === bodyFixed.springRR)
  assert.equal(repaired(tireFixed, 'suspension').springRR, 0)
  assert.ok(run(driver(0, {}, { engine: 0.5 }), 2, go).speed < run(driver(0), 2, go).speed * 0.8)
  const braking = { ...idle, brake: 1 }
  assert.ok(run(driver(30, {}, { tires: 0.55 }), 1, braking).speed > run(driver(30), 1, braking).speed + 1)
  const corner = { ...idle, steer: 0.7 }
  assert.ok(
    Math.abs(run(driver(30, {}, { suspension: 0.5 }), 0.1, corner).steer) <
      Math.abs(run(driver(30), 0.1, corner).steer)
  )
})

test('a high-speed barrier collision survives recovery, preserving the original profile snapshot', () => {
  const track = structuredClone(tracks[0])
  track.props.push({ x: 3, z: -105, h: 0, kind: 'barrier', yaw: 0, scale: 2 })
  const damage = noDamage()
  const parts = stockParts()
  const sim = new Simulation(new Course(track), { ...options, damage, parts })
  const d = sim.player
  for (let i = 0; i < 80 && !d.limping; i++) sim.step(0.1, go)
  assert.ok(d.limping && d.condition.front > 0.85 && d.condition.engine > 0.7)
  assert.deepEqual(damage, noDamage())
  assert.notEqual(parts, d.parts)
  sim.respawn()
  assert.ok(d.limping && d.damage > 0.85)
  d.place(section, 0, 0)
  run(d, 10, boost)
  assert.ok(d.speed > 5 && d.speed < 18 && !d.boosting && d.nitro === d.nitroMax)
})

test('a damaged car can still clear a loop and boost works inside the loop', () => {
  for (const damaged of [true, false]) {
    const damage = noDamage()
    if (damaged) damage.engine = damage.body = damage.tires = 1
    const sim = new Simulation(new Course(loopTrack), { ...options, car: 1, damage })
    let boosting = false
    const d = sim.player
    for (let i = 0; i < 180 && d.progress < 330; i++) {
      sim.step(0.1, d.section.loop === undefined ? go : boost)
      boosting ||= d.boosting
    }
    assert.equal(boosting, !damaged)
    assert.ok(d.progress >= 330 && d.section.loop === undefined)
  }
})
