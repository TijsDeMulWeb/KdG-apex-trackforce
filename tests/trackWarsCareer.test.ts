import { screenText } from './support/hud'
import assert from 'node:assert/strict'
import test from 'node:test'
import type { Engine } from '../src/engine'
import type { Sound } from '../src/sound'
import type { EventSpec } from '../src/race'

const { Race } = await import('../src/race')
const { profile, writeSavesWith } = await import('../src/save')
const { Sync } = await import('../src/account/sync')
const { encode, toProgress } = await import('../src/account/snapshot')
const { Match } = await import('../src/trackWars/match')
const { turnEvent } = await import('../src/trackWars/turns')
const { seeded } = await import('./support/drafts')

const engine = { race() {}, follow() {}, render() {}, snap: false } as unknown as Engine
const sound = { play() {} } as unknown as Sound
const hardThrottle = { throttle: 1, brake: 0, steer: 0, handbrake: false }

/** A signed in driver whose progress is in step with the cloud. */
function signedIn() {
  const calls: string[] = []
  const states: string[] = []
  const sync = new Sync(
    {
      api: {
        load: async () => (calls.push('load'), { kind: 'offline' as const }),
        save: async () => (calls.push('save'), { kind: 'offline' as const }),
      },
      read: () => toProgress(profile),
      persist: () => {},
      notify: (state) => states.push(state),
    },
    { revision: 7, pending: false, sent: [] },
    { known: true, checked: true }
  )
  let writes = 0
  writeSavesWith(() => {
    writes++
    sync.changed()
  })
  return { sync, calls, states, writes: () => writes }
}
const start = (event: EventSpec) =>
  new Race(
    engine,
    sound,
    event,
    '',
    () => {},
    () => {},
    () => {}
  )
const crash = (race: InstanceType<typeof Race>) => {
  for (let i = 0; i < 400 && !race.sim.player.damage; i++) race.step(0.1, hardThrottle)
  assert.ok(race.sim.player.damage > 0, 'The car hit a barrier')
  for (let i = 0; i < 10; i++) race.step(0.1, hardThrottle)
}
const finish = (race: InstanceType<typeof Race>) => {
  race.action('respawn')
  for (let i = 0; i < 4000 && !race.done; i++) {
    const { player: d, course } = race.sim
    const p = course.at(d.s + 10)
    const error = Math.sin(Math.atan2(d.x - p.x, d.z - p.z) - d.yaw)
    const steer = Math.abs(error) > 0.05 ? -Math.sign(error) : 0
    race.step(0.05, { ...hardThrottle, steer, throttle: d.speed < 14 ? 1 : 0 })
  }
  assert.ok(race.done, 'The lap was finished')
}

test('A match turn neither uses nor changes nor syncs the progress of a signed in driver', () => {
  profile.car = 1
  profile.parts[0].engine = 3
  profile.damage[0].body = 0.9
  const before = structuredClone(profile)
  const progress = encode(toProgress(profile))
  const { sync, calls, states, writes } = signedIn()

  const match = new Match(['<i>Ada</i>', 'Bo'], seeded(1))
  // The simple driver below cannot keep up speed for a vertical loop.
  while (match.phase === 'build') {
    match.place(match.offers.find((o) => o.id !== 'loop')!)
    match.skip()
  }
  const report = (time: number | null) => match.finishTurn(time)

  const first = start(turnEvent(match, report))
  assert.equal(first.sim.player.car, 0)
  assert.equal(first.sim.player.parts.engine, 0)
  assert.equal(first.sim.player.damage, 0)
  assert.match(screenText(), /&#60;i&#62;Ada/)
  assert.doesNotMatch(screenText(), /<i>Ada/)
  crash(first)
  finish(first)
  first.action('restart')
  assert.equal(match.name, '<i>Ada</i>', 'A lap cannot be driven again')
  first.action('exit')

  const second = start(turnEvent(match, report))
  assert.equal(second.sim.player.damage, 0, 'The next driver gets a healthy car')
  assert.deepEqual(second.sim.course.samples, first.sim.course.samples)
  crash(second)
  second.action('retire')
  assert.equal(match.phase, 'drive', 'Retiring asks for a pause first')
  second.action('pause')
  second.action('retire')
  assert.equal(match.phase, 'scores')
  assert.deepEqual(match.totals, [5, 0])

  assert.deepEqual(profile, before)
  assert.equal(encode(toProgress(profile)), progress)
  assert.equal(writes(), 0)
  assert.equal(sync.state, 'synced')
  assert.deepEqual([calls, states], [[], []])
  sync.stop()
})

test('The same crash in an ordinary event is saved and marked for sync', () => {
  const { sync, states, writes } = signedIn()
  profile.damage[profile.car].body = 0
  const { track } = turnEvent(new Match(['A', 'B'], seeded(1)), () => {})
  crash(start({ mode: 'Quick race', track, laps: 1, opponents: 0, difficulty: 0 }))
  assert.ok(writes() > 0)
  assert.ok(states.includes('pending'))
  sync.stop()
})
