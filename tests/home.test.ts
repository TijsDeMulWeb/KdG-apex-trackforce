import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nextEvent } from '../src/home/nextEvent'
import { decodeProfile, stockProfile } from '../src/save'

test('a new driver gets a Quick Race in one action', () => {
  const next = nextEvent(stockProfile())
  assert.equal(next.action, 'quick')
  assert.equal(next.title, 'Quick race')
  assert.equal(next.condition, 'ready')
  assert.equal(next.car, 'Veloce R · No damage')
  assert.equal(next.progress, 'Level 1 · 0 of 5 career wins')
})

test('a returning driver gets the first unfinished unlocked event', () => {
  const next = nextEvent({ ...stockProfile(), stars: 1500, career: [1, 3, 0, 0, 0] })
  assert.equal(next.action, 'event-1')
  assert.equal(next.title, 'Strada Series')
  assert.match(next.detail, /2 laps|1 lap/)
  assert.equal(next.kicker, 'Next career event · 2 of 5')
  assert.equal(next.progress, 'Level 2 · 1 of 5 career wins')
})

test('a driver who only set a lap record moves on to the career', () => {
  const next = nextEvent({ ...stockProfile(), pb: { summit: 70 } })
  assert.equal(next.action, 'event-0')
  assert.equal(next.title, 'Summit Sprint')
})

test('a completed championship offers a Time Trial', () => {
  const next = nextEvent({ ...stockProfile(), stars: 6000, career: [1, 1, 1, 1, 1] })
  assert.equal(next.action, 'trial')
  assert.equal(next.title, 'Time trial')
  assert.equal(next.progress, 'Level 7 · 5 of 5 career wins')
})

test('an immobilized car asks for the required repair only', () => {
  const driver = decodeProfile(
    JSON.stringify({ career: [1, 0, 0, 0, 0], damage: [{ engine: 0.9, tires: 0.1 }] })
  )
  const next = nextEvent(driver)
  assert.equal(next.action, 'event-1')
  assert.equal(next.condition, 'immobilized')
  assert.equal(next.car, 'Veloce R · Repair required, CR 1,670')
})

test('a worn car that may still start says what repairs cost', () => {
  const next = nextEvent(decodeProfile(JSON.stringify({ car: 1, damage: [{}, { body: 0.2 }] })))
  assert.equal(next.condition, 'worn')
  assert.equal(next.car, 'Strada GT · Damaged, CR 250 to repair')
})
