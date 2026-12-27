import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toProgress, withProgress } from '../src/account/snapshot'
import { driverSummary, levelProgress, newMilestones, earnedMilestones } from '../src/profile/summary'
import { decodeProfile, stockProfile } from '../src/save'

const ids = (list: { id: string }[]) => list.map((milestone) => milestone.id)

test('level, XP bar and remaining XP agree at level boundaries', () => {
  assert.deepEqual(levelProgress(0), { level: 1, xp: 0, percent: 0, remaining: 1000 })
  assert.deepEqual(levelProgress(999), { level: 1, xp: 999, percent: 99.9, remaining: 1 })
  assert.deepEqual(levelProgress(1000), { level: 2, xp: 1000, percent: 0, remaining: 1000 })
  assert.deepEqual(levelProgress(2750), { level: 3, xp: 2750, percent: 75, remaining: 250 })
})

test('a new driver has every milestone locked', () => {
  const summary = driverSummary(stockProfile())
  assert.equal(summary.records, 0)
  assert.equal(summary.wins, 0)
  assert.deepEqual(ids(summary.milestones), ['record', 'win', 'champion'])
  assert.ok(summary.milestones.every((milestone) => !milestone.earned))
})

test('a migrated save shows what it already earned', () => {
  const migrated = decodeProfile(
    JSON.stringify({
      stars: 1500,
      career: [1, 3],
      pb: { summit: 71.2, broken: 0 },
      upgrades: [{ engine: 1 }],
    })
  )
  const summary = driverSummary(migrated)
  assert.equal(summary.level, 2)
  assert.equal(summary.remaining, 500)
  assert.equal(summary.records, 1)
  assert.deepEqual(
    summary.events.map((event) => [event.place, event.won]),
    [
      [1, true],
      [3, false],
      [0, false],
      [0, false],
      [0, false],
    ]
  )
  assert.deepEqual(earnedMilestones(migrated), ['record', 'win'])
})

test('a save with unreadable XP and records counts as none', () => {
  const summary = driverSummary(decodeProfile(JSON.stringify({ stars: 'many', pb: null })))
  assert.equal(summary.level, 1)
  assert.equal(summary.remaining, 1000)
  assert.equal(summary.records, 0)
})

test('a repeated win does not unlock the badge again', () => {
  const driver = stockProfile()
  const before = earnedMilestones(driver)
  driver.career[0] = 1
  assert.deepEqual(ids(newMilestones(before, driver)), ['win'])
  assert.deepEqual(newMilestones(earnedMilestones(driver), driver), [])
})

test('the championship needs all five career wins', () => {
  const driver = { ...stockProfile(), career: [1, 1, 1, 1, 2] }
  const before = earnedMilestones(driver)
  assert.ok(!before.includes('champion'))
  assert.equal(driverSummary(driver).milestones[2].condition, 'Win all 5 career events (4 of 5)')
  driver.career[4] = 1
  assert.deepEqual(ids(newMilestones(before, driver)), ['champion'])
})

test('a synced profile derives its own progress from the cloud save', () => {
  const cloud = { ...stockProfile(), stars: 3250, career: [1, 0, 0, 0, 0], pb: { summit: 70 } }
  const guest = stockProfile()
  const synced = withProgress(guest, toProgress(cloud))
  assert.deepEqual(driverSummary(synced), driverSummary(cloud))
  assert.deepEqual(earnedMilestones(guest), [])
})
