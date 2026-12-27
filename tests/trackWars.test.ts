import assert from 'node:assert/strict'
import test from 'node:test'
import { profile } from '../src/save'
import { Match, rounds } from '../src/trackWars/match'
import { turnEvent } from '../src/trackWars/turns'
import { scoreRound } from '../src/trackWars/scoring'
import { habits, seeded } from './support/drafts'

const buildRound = (match: Match, random = seeded(1)) => {
  while (match.phase === 'build') match.place(habits.random(match.offers, random))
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
  match.place(offer)
  match.place(offer)
  assert.equal(match.piece, 2, 'An offer from an earlier draw cannot be placed')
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
