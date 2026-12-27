import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  components,
  critical,
  estimate,
  limit,
  noDamage,
  parts,
  prices,
  readParts,
  repairCost,
  repaired,
  roadside,
  stockParts,
} from '../src/parts'
import { toProgress } from '../src/account/snapshot'
import { decodeProfile } from '../src/save'
import { tracks } from '../src/tracks'
import { stats } from '../src/tuning'

test('existing profile keeps every vehicle, old engine stages, credits, records and player circuits', () => {
  const legacy = {
    car: 2,
    driver: 'Morgan',
    credits: 7830,
    stars: 1250,
    colors: [4, 0, 1],
    wheels: [3, 0, 1],
    upgrades: [2, 1, 3],
    career: [1, 3, 0, 0, 0],
    pb: { Summit: 61.5 },
    tracks: [tracks[0]],
  }
  const saved = decodeProfile(JSON.stringify(legacy))
  assert.deepEqual(
    saved.parts,
    legacy.upgrades.map((n) => stockParts(n))
  )
  assert.deepEqual(
    saved.damage,
    legacy.upgrades.map(() => noDamage())
  )
  const { upgrades, ...existing } = legacy
  for (const [k, v] of Object.entries(existing)) assert.deepEqual(saved[k as keyof typeof saved], v)
  saved.damage[1].rear = 0.98
  saved.damage[1].body = 0.99
  saved.parts[0].turbo = 2
  assert.deepEqual(decodeProfile(JSON.stringify(saved)), saved)
  assert.deepEqual(saved.parts[1], stockParts(1))
  assert.deepEqual(saved.damage[0], noDamage())
})
test('new garage records tolerate short arrays, malformed entries and missing per-car data', () => {
  const p = decodeProfile(
    JSON.stringify({
      upgrades: [1, 3],
      parts: [{ nitro: 5, brakes: 1.9, tires: -2 }],
      damage: [{ body: 7, engine: 'broken' }],
      credits: -400,
    })
  )
  assert.deepEqual(p.parts, [{ ...stockParts(1), nitro: 3, brakes: 1 }, stockParts(3), stockParts()])
  assert.deepEqual(p.damage[0], { ...noDamage(), body: 1 })
  assert.equal(p.credits, 0)
  assert.deepEqual(readParts({ turbo: Infinity, engine: NaN }, 0), stockParts())
})
test('repair thresholds, bodywork directions, charge and emergency service', () => {
  for (const k of components) {
    const d = { ...noDamage(), [k]: limit(k) - 0.0001 }
    assert.equal(critical(d), false)
    d[k] = limit(k)
    assert.equal(critical(d), true)
    assert.equal(estimate(d), repairCost(d, k))
    assert.ok(estimate(d) > 0)
    assert.deepEqual(repaired(d, k), noDamage())
  }
  const d = { ...noDamage(), body: 1, front: 0.7, left: 0.3, suspension: 0.87, engine: 0.24 }
  const mechanical = repaired(d, 'suspension')
  assert.equal(mechanical.front, 0.7)
  assert.equal(critical(mechanical), true)
  const fixed = repaired(mechanical, 'body')
  assert.deepEqual(fixed, { ...noDamage(), engine: 0.24 })
  assert.equal(estimate(d, true) + estimate(fixed), estimate(d))
  assert.deepEqual(repaired(d, 'all'), noDamage())
  const help = roadside(d)
  assert.ok(!critical(help) && estimate(help) > 0)
  assert.equal(help.engine, 0.24)
  assert.ok(help.front < d.front)
  assert.ok(critical(d))
})
test('each upgrade has three rising prices and a distinct measurable effect per stage', () => {
  const s = (car: number, p: ReturnType<typeof stockParts>) => {
    const v = stats(car, p)
    return {
      engine: v.thrust,
      turbo: v.turbo,
      tires: v.grip,
      gearbox: -v.shift,
      brakes: v.brake,
      suspension: v.response,
      nitro: v.nitro,
    }
  }
  for (const car of [0, 1, 2])
    for (const k of parts) {
      const p = stockParts()
      let last = 0
      for (const price of prices[k]) {
        assert.ok(price > last)
        last = price
        const previous = s(car, p)
        p[k]++
        assert.ok(s(car, p)[k] > previous[k], k)
      }
      assert.equal(p[k], 3)
    }
})
test('an old guest save can be copied to the cloud without losing its garage', () => {
  const saved = decodeProfile(
    JSON.stringify({ upgrades: [2, 1, 3], car: 1, credits: 7830, pb: { Summit: 61.5 } })
  )
  const progress = toProgress(saved)
  assert.deepEqual(
    progress.cars.map((car) => car.parts.engine),
    [2, 1, 3]
  )
  assert.equal(progress.credits, 7830)
  assert.deepEqual(progress.bests, [{ track: 'Summit', time: 61.5 }])
})
