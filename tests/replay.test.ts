import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Course } from '../src/course'
import { addSurroundings, lapAttempt } from '../src/racing/lapAttempt'
import { decode, maxTicks, Recorder, steady } from '../src/racing/replay'
import { replayLap } from '../src/racing/replayLap'
import type { Controls } from '../src/sim'
import { clock, type Track } from '../src/types'
import { buildWorld } from '../src/world'

const lap: { track: Track; clock: string; replay: string } = JSON.parse(
  readFileSync('tests/fixtures/lap.json', 'utf8')
)
const recorded = decode(lap.replay)

/** The recorded lap at another frame rate, on the world that the game builds and draws. */
function drive(track: Track, seconds: () => number, swerve = false) {
  const course = new Course(track)
  const sim = lapAttempt(course)
  const { height, collisions } = buildWorld(track, course, false).userData
  sim.terrainHeight = height
  sim.scenery = collisions
  const recorder = (sim.recorder = new Recorder())
  const inputs = recorded.flatMap(({ ticks, controls }) => Array<Controls>(ticks).fill(controls))
  let offroad = 0
  for (let frame = 0; frame < 20000 && !sim.finished; frame++) {
    const input = inputs[Math.min(recorder.ticks, inputs.length - 1)]
    const steer = swerve && recorder.ticks < 1200 ? 0.123456 * Math.sin(frame / 9) + 0.2 : input.steer
    sim.step(seconds(), steady({ ...input, steer }))
    if (sim.player.offroad) offroad++
  }
  return { sim, replay: recorder.encode(), offroad }
}

test('a lap recorded in the browser gives the time the browser showed', () => {
  const verdict = replayLap(lap.track, lap.replay)
  assert.equal(verdict.status, 'finished')
  assert.equal(verdict.status === 'finished' && clock(verdict.seconds), lap.clock)
})

test('frame rate does not change what is recorded', () => {
  let frame = 0
  const { sim, replay } = drive(lap.track, () => [0, 1 / 144, 1 / 120, 1 / 240][frame++ % 4])
  const verdict = replayLap(lap.track, replay)
  assert.ok(sim.finished)
  assert.deepEqual(verdict, { status: 'finished', ticks: sim.recorder!.ticks, seconds: sim.finishTime })
})

test('leaving the road meets the same ground and trees without graphics', () => {
  const { sim, replay, offroad } = drive(lap.track, () => 1 / 60, true)
  assert.ok(offroad > 60, 'The car leaves the road')
  const course = new Course(lap.track)
  const world = buildWorld(lap.track, course, false).userData
  assert.ok(world.collisions.length > 50)
  const again = lapAttempt(course)

  addSurroundings(again)
  for (const { ticks, controls, recover } of decode(replay)) {
    if (recover) again.respawn()
    for (let i = 0; i < ticks; i++) again.step(1 / 120, controls)
  }
  assert.deepEqual([again.player.x, again.player.z], [sim.player.x, sim.player.z])
  assert.deepEqual(again.player.condition, sim.player.condition)
})

test('a blocked, unfinished, recovered or padded lap is rejected', () => {
  const p = new Course(lap.track).at(120)
  const wall = { x: p.x, z: p.z, h: p.y, kind: 'building' as const, yaw: 0, scale: 3 }
  const blocked = { ...lap.track, props: [...lap.track.props, wall] }
  const half = lap.replay.split(';').slice(0, 40).join(';')
  const reason = (track: Track, replay: string) => {
    const verdict = replayLap(track, replay)
    return verdict.status === 'rejected' ? verdict.reason : verdict.status
  }
  assert.equal(reason(blocked, lap.replay), 'incomplete')
  assert.equal(reason(lap.track, half), 'incomplete')
  assert.equal(reason(lap.track, lap.replay + ';1,0,0,0,4'), 'overrun')
  assert.equal(reason(lap.track, half + ';1,0,0,0,4;' + lap.replay), 'recovered')
})

test('replays keep every tick and stay within bounds', () => {
  const recorder = new Recorder()
  const input = { steer: -0.337, throttle: 0.5, brake: 0, handbrake: true, nitro: true }
  for (let i = 0; i < 3; i++) recorder.tick(input)
  recorder.recover()
  recorder.tick(input)
  recorder.tick(input)
  assert.equal(recorder.encode(), '3,-34,50,0,3;1,-34,50,0,7;1,-34,50,0,3')
  assert.deepEqual(decode(recorder.encode())[0].controls, steady(input))
  assert.doesNotThrow(() => decode(`${maxTicks},0,100,0,0`))
  for (const bad of [
    '',
    'x',
    '0,0,0,0,0',
    '1,101,0,0,0',
    '1,0,0,0,8',
    '1,0,-1,0,0',
    `${maxTicks},0,0,0,0;1,0,0,0,0`,
  ])
    assert.throws(() => decode(bad), bad)
})
