import assert from 'node:assert/strict'
import test from 'node:test'
import { Course } from '../src/course'
import { profile } from '../src/save'
import type { Prop } from '../src/types'
import { extend, starterCircuit, type Circuit, type DraftPiece } from '../src/trackWars/circuit'
import { barrierProblem, proposeBarriers, withBarrier } from '../src/trackWars/hazards'
import { Match, rounds } from '../src/trackWars/match'
import { turnEvent } from '../src/trackWars/turns'
import { scoreRound } from '../src/trackWars/scoring'
import { lapTime } from './support/circuits'
import { habits, seeded } from './support/drafts'

/** Places a random piece and, when asked, the first legal barrier for it. */
const buildTurn = (match: Match, random = seeded(1), barriers = false) => {
  match.place(habits.random(match.offers, random))
  const legal = barriers && match.hazards.find((h) => !h.problem)
  if (legal) match.block(legal)
  else match.skip()
}
const buildRound = (match: Match, random = seeded(1), barriers = false) => {
  while (match.phase === 'build') buildTurn(match, random, barriers)
}
const driveRound = (match: Match, time: (player: number) => number | null) => {
  while (match.phase === 'drive') match.finishTurn(time(match.player))
}

test('Places earn 5, 3, 2 and 1 points and a retired turn earns none', () => {
  const points = (times: (number | null)[]) => {
    const results = scoreRound(times.map((time, player) => ({ player, time })))
    return times.map((_, player) => results.find((r) => r.player === player)!.points)
  }
  assert.deepEqual(points([40, 30, 50, 60]), [3, 5, 2, 1])
  assert.deepEqual(points([null, 30]), [0, 5])
  assert.deepEqual(points([null, null, null]), [0, 0, 0])
  assert.deepEqual(points([30, 30, 40]), [5, 5, 2], 'A shared first place leaves no second place')
  assert.deepEqual(points([20, 30.0001, 30.0004, 40]), [5, 3, 3, 1], 'Equal on the clock is a tie')
  assert.deepEqual(points([20, 30.0009, 30.0011, null]), [5, 3, 2, 0])
  assert.deepEqual(points([30, 30, 30, 30]), [5, 5, 5, 5])
})

test('Two players build, drive and score five rounds, then start over', () => {
  const match = new Match(['Ada', 'Bo'], seeded(5))
  const starter = match.circuit
  const firsts: number[] = []
  for (let round = 1; round <= rounds; round++) {
    assert.equal(match.round, round)
    assert.equal(match.phase, 'build')
    firsts.push(match.player)
    const nodes = match.circuit.built.points.length
    buildRound(match)
    assert.ok(match.circuit.built.points.length > nodes)
    driveRound(match, (player) => 60 + player)
    assert.equal(match.phase, 'scores')
    assert.deepEqual(
      match.results.map((r) => [r.player, r.points]),
      [
        [0, 5],
        [1, 3],
      ]
    )
    match.advance()
  }
  assert.deepEqual(firsts, [0, 1, 0, 1, 0])
  assert.equal(match.phase, 'final')
  assert.deepEqual(match.totals, [25, 15])
  assert.deepEqual(match.winners, [0])

  const rematch = match.rematch()
  assert.equal(rematch.round, 1)
  assert.equal(rematch.phase, 'build')
  assert.deepEqual(rematch.totals, [0, 0])
  assert.deepEqual(rematch.names, match.names)
  assert.deepEqual(rematch.circuit, starter)
})

test('Four players rotate the first builder and race identical geometry', () => {
  const match = new Match(['A', 'B', 'C', 'D'], seeded(8))
  for (let round = 1; round <= rounds; round++) {
    const builders: number[] = []
    while (match.phase === 'build') {
      builders.push(match.player)
      match.place(match.offers[0])
      match.skip()
    }
    const first = (round - 1) % 4
    assert.deepEqual(
      builders,
      [0, 1, 2, 3].map((i) => (first + i) % 4)
    )
    const raced: string[] = []
    const drivers: number[] = []
    while (match.phase === 'drive') {
      drivers.push(match.player)
      raced.push(JSON.stringify(turnEvent(match, () => {}).track))
      match.finishTurn(match.player === 3 ? null : 50)
    }
    assert.deepEqual(drivers, builders)
    assert.equal(new Set(raced).size, 1)
    match.advance()
  }
  assert.deepEqual(match.totals, [25, 25, 25, 0])
  assert.deepEqual(match.winners, [0, 1, 2], 'Equal totals share the win')
})

test('Moves outside their phase are ignored', () => {
  const match = new Match(['A', 'B'], seeded(2))
  match.finishTurn(10)
  match.advance()
  assert.equal(match.phase, 'build')
  const [offer] = match.offers
  match.skip()
  assert.equal(match.piece, 1, 'There is no barrier to skip before a piece is placed')
  match.place(offer)
  match.place(offer)
  assert.equal(match.phase, 'barrier')
  match.skip()
  match.skip()
  assert.equal(match.piece, 2)
  match.place(offer)
  assert.equal(match.phase, 'build', 'An offer from an earlier draw cannot be placed')
  buildRound(match)
  match.advance()
  assert.equal(match.phase, 'drive')
})

test('A match without a finisher has no winner', () => {
  const match = new Match(['A', 'B'], seeded(3))
  while (match.phase !== 'final') {
    buildRound(match)
    driveRound(match, () => null)
    match.advance()
  }
  assert.deepEqual(match.winners, [])
})

test('Each turn is one lap alone in the same car and reports once', () => {
  const match = new Match(['Ada', 'Bo'], seeded(6))
  buildRound(match)
  const before = structuredClone(profile)
  const times: (number | null)[] = []
  const first = turnEvent(match, (time) => times.push(time))
  match.finishTurn(41)
  const second = turnEvent(match, (time) => times.push(time))
  assert.equal(first.laps, 1)
  assert.equal(first.opponents, 0)
  assert.deepEqual([first.turn!.driver, second.turn!.driver], ['Ada', 'Bo'])
  assert.equal(first.turn!.car, second.turn!.car)
  assert.equal(first.turn!.target, 0)
  assert.equal(second.turn!.target, 41)
  assert.deepEqual(profile, before)
})

const grow = (circuit: Circuit, ...ids: DraftPiece[]) =>
  ids.reduce((c, id) => {
    const next = extend(c, id)
    assert.ok(next, id + ' fits')
    return next.circuit
  }, circuit)
/** The starter loop and one straight, with the barriers proposed for it. */
const straight = (width = 13) => {
  const before = starterCircuit()
  before.built.width = before.track.width = width
  const from = before.built.points.length - 1
  const circuit = grow(before, 'straight')
  return { circuit, from, hazards: proposeBarriers(circuit, from) }
}
/** A barrier across the road, `at` meters after the start line and `lane` meters to the right. */
const across = ({ track }: Circuit, at: number, lane: number): Prop => {
  const s = new Course(track).at(at)
  const yaw = Math.atan2(-s.dx, -s.dz)
  return { kind: 'barrier', x: s.x - lane * s.dz, z: s.z + lane * s.dx, h: s.y, yaw, scale: 1 }
}
/** How far along the lap and how far right of the middle a barrier stands. */
const spot = ({ track }: Circuit, { x, z, h }: Prop) => {
  const s = new Course(track).nearest(x, z, h)
  return { at: s.s, lane: (z - s.z) * s.dx - (x - s.x) * s.dz, index: s.index }
}

test('A new straight gets a legal barrier on each side of it', () => {
  const { circuit, from, hazards } = straight()
  assert.deepEqual(
    hazards.map((h) => [h.side, h.problem]),
    [
      ['left', ''],
      ['right', ''],
    ]
  )
  const [left, right] = hazards.map((h) => spot(circuit, h.barrier))
  assert.ok(left.lane < -2 && right.lane > 2)
  for (const { index } of [left, right]) assert.ok(index >= from && index < circuit.built.points.length - 1)
})

test('The start and the grid stay clear', () => {
  const { circuit } = straight()
  const length = new Course(circuit.track).length
  for (const at of [0, 20, 50, length - 20, length - 60])
    assert.match(barrierProblem(circuit, across(circuit, at, 4)), /start/i, String(at))
})

test('A narrow road has no room for a barrier', () => {
  assert.ok(straight(9).hazards.every((h) => !h.problem))
  const { hazards } = straight(7)
  assert.equal(hazards.length, 2, 'Rejected places are still shown')
  for (const { problem } of hazards) assert.match(problem, /clear lane/i)
})

test('Barriers may not overlap or crowd each other', () => {
  const { circuit, hazards } = straight()
  const [{ barrier }] = hazards
  const blocked = withBarrier(circuit, barrier)
  assert.match(barrierProblem(blocked, barrier), /another barrier/i)
  const { at, lane } = spot(circuit, barrier)
  assert.match(barrierProblem(blocked, across(circuit, at + 8, -lane)), /another barrier/i)
})

test('Objects that together close the road are refused', () => {
  const { circuit, hazards } = straight()
  const [{ barrier }] = hazards
  const { at, lane } = spot(circuit, barrier)
  const rock: Prop = { ...across(circuit, at, -lane), kind: 'rock', scale: 2 }
  assert.match(barrierProblem(withBarrier(circuit, rock), barrier), /clear lane/i)
})

test('No barrier on a jump, a loop, their run-up or the way back', () => {
  for (const id of ['jump', 'loop'] as const) {
    const before = starterCircuit()
    const hazards = proposeBarriers(grow(before, id), before.built.points.length - 1)
    assert.equal(hazards.length, 2)
    for (const { problem } of hazards) assert.match(problem, /jump|loop|landing/i, id)
  }
  const { circuit } = straight()
  const way = new Course(circuit.track)
  const home = way.knots[circuit.built.points.length] + 5
  assert.match(barrierProblem(circuit, across(circuit, home, 4)), /way back/i)
})

test('Kept barriers stay put and passable while the course grows and its return moves', () => {
  const { circuit, hazards } = straight()
  const [{ barrier }] = hazards
  let grown = withBarrier(circuit, barrier)
  const lane = spot(grown, barrier).lane
  for (const id of ['left', 'straight', 'right', 'right', 'straight', 'loop'] as const) {
    grown = grow(grown, id)
    assert.deepEqual(grown.built.props, [barrier], id)
    assert.deepEqual(grown.track.props, [barrier], id)
    assert.equal(barrierProblem({ ...grown, track: { ...grown.track, props: [] } }, barrier), '', id)
    assert.ok(Math.abs(spot(grown, barrier).lane - lane) < 0.1, id)
  }
})

test('A piece that would make a kept barrier unfair is not offered', () => {
  const { circuit } = straight()
  const end = new Course(circuit.track).knots[circuit.built.points.length - 1]
  const late = withBarrier(circuit, across(circuit, end - 2, 4))
  assert.ok(extend(late, 'straight'))
  assert.equal(extend(late, 'jump'), undefined, 'It would stand right before the ramp')
})

test('A turn places at most one legal barrier, or none', () => {
  const match = new Match(['Ada', 'Bo'], seeded(1))
  assert.deepEqual(match.hazards, [])
  const piece = () => match.offers.find((o) => o.id !== 'jump' && o.id !== 'loop')!
  match.place(piece())
  const legal = match.hazards.find((h) => !h.problem)!
  match.block({ ...legal })
  assert.equal(match.phase, 'barrier', 'Only a proposed barrier can be confirmed')
  match.block({ ...legal, problem: 'No room.' })
  const shown = match.hazards.findIndex((h) => h === legal)
  match.hazards[shown].problem = 'No room.'
  match.block(match.hazards[shown])
  assert.equal(match.phase, 'barrier', 'A rejected barrier cannot be confirmed')
  assert.equal(match.circuit.track.props.length, 0)
  match.hazards[shown].problem = ''
  match.block(legal)
  match.block(legal)
  assert.deepEqual([match.phase, match.piece], ['build', 2])
  assert.deepEqual(match.circuit.track.props, [legal.barrier])
  assert.deepEqual(match.hazards, [])
  match.place(piece())
  match.skip()
  assert.equal(match.phase, 'drive')
  assert.deepEqual(match.circuit.track.props, [legal.barrier])
})

test('Everyone drives past the same barriers and a rematch starts without any', () => {
  const match = new Match(['A', 'B', 'C', 'D'], seeded(8))
  const random = seeded(3)
  let kept = 0
  while (match.phase !== 'final') {
    buildRound(match, random, true)
    const { props } = match.circuit.track
    assert.ok(props.length >= kept && props.length <= kept + 4)
    kept = props.length
    const raced: Prop[][] = []
    while (match.phase === 'drive') {
      raced.push(structuredClone(turnEvent(match, () => {}).track.props))
      match.finishTurn(60)
    }
    assert.ok(raced.every((r) => JSON.stringify(r) === JSON.stringify(props)))
    lapTime(match.circuit, 'round ' + match.round)
    match.advance()
  }
  assert.ok(kept >= 8, 'Barriers found room: ' + kept)
  const rematch = match.rematch()
  assert.deepEqual(rematch.circuit.built.props, [])
  assert.deepEqual(rematch.circuit.track.props, [])
})
