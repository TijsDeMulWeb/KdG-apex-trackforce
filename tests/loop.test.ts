import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Course } from '../src/course'
import { loopTrack, tracks } from '../src/tracks'
import { placePiece, starterTrack, type PieceId } from '../src/forge/pieces'
import { inspectTrack, readTrack } from '../src/save'
import { Simulation } from '../src/sim'
const drive = { throttle: 1, brake: 0, steer: 0, handbrake: false }
test('level run-up, inversion, exit and AI lap through Orbit Raceway', () => {
  const course = new Course(readTrack(JSON.stringify(loopTrack)))
  const sim = new Simulation(course, { car: 0, upgrade: 0, laps: 1, opponents: 2, difficulty: 0 })
  let inverted = false,
    exited = false
  for (let i = 0; i < 800; i++) {
    sim.step(0.1, drive)
    const p = sim.player
    if (p.y > 43.8 && Math.abs(p.pitch - Math.PI) < 0.15) inverted = true
    if (inverted && p.y < 0.1 && p.s > 300 && p.section.loop === undefined) exited = true
  }
  assert.ok(inverted && exited)
  assert.ok(sim.drivers.slice(1).every((d) => d.completed === 1))
})
test('braking through the loop loses contact and restores a safe run-up', () => {
  const sim = new Simulation(new Course(loopTrack), {
    car: 1,
    upgrade: 0,
    laps: 1,
    opponents: 0,
    difficulty: 1,
  })
  let attempted = false
  for (let i = 0; i < 200 && !sim.loopRecovery; i++) {
    if (sim.player.section.loop != null) attempted = true
    sim.step(0.1, attempted ? { ...drive, brake: 1, throttle: 0 } : drive)
  }
  assert.ok(attempted && sim.loopRecovery > 0)
  assert.equal(Math.abs(sim.player.speed), 0)
  assert.equal(sim.nextCheckpoint, 0)
  assert.ok(sim.player.s < 6)
})
test('rejects short loops, overlapping segments and malformed prop kinds', () => {
  const bad = structuredClone(tracks[0])
  bad.points[0].type = 'loop'
  assert.match(inspectTrack(bad), /240/)
  bad.points = [0, -100, 100].map((z) => ({ x: 0, z, h: 0 }))
  assert.match(inspectTrack(bad), /overlap/)
  assert.throws(() =>
    readTrack(
      JSON.stringify({ ...tracks[0], props: [{ kind: ['tree'], x: 1, z: 0, h: 0, scale: 1, yaw: 0 }] })
    )
  )
})

const circuit: PieceId[] = ['loop', 'right', 'right', ...Array<PieceId>(7).fill('straight'), 'right', 'right']

test('a circuit built with the loop piece saves, reloads and can be driven', () => {
  let track = starterTrack()
  for (const id of circuit) {
    const placement = placePiece(track, id)!
    assert.equal(placement.problem, '', id)
    track = placement.track
  }
  assert.equal(inspectTrack(track), '')
  const loaded = readTrack(JSON.stringify(track, null, 2))
  assert.deepEqual(loaded, track)

  const sim = new Simulation(new Course(loaded), {
    car: 0,
    upgrade: 0,
    laps: 1,
    opponents: 1,
    difficulty: 0,
  })
  let inverted = false,
    exited = false
  for (let i = 0; i < 800 && !(exited && sim.drivers[1].completed); i++) {
    sim.step(0.1, i < 120 ? drive : { ...drive, throttle: 0, brake: 1 })
    const p = sim.player
    if (p.y > 43.8 && Math.abs(p.pitch - Math.PI) < 0.15) inverted = true
    if (inverted && p.y < 0.1 && p.section.loop === undefined) exited = true
  }
  assert.ok(inverted && exited)
  assert.equal(sim.loopRecovery, 0)
  assert.equal(sim.drivers[1].completed, 1)
})
