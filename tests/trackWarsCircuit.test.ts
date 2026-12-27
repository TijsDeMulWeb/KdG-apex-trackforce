import assert from 'node:assert/strict'
import test from 'node:test'
import { Course } from '../src/course'
import { extend, starterCircuit } from '../src/trackWars/circuit'
import { drawExtensions } from '../src/trackWars/draft'
import { assertSound, lapTime } from './support/circuits'
import { seeded } from './support/drafts'

test('The starter loop is short, closed and drivable', () => {
  const circuit = starterCircuit()
  assertSound(circuit, 'starter')
  assert.ok(new Course(circuit.track).length < 700)
  assert.ok(lapTime(circuit, 'starter') < 35)
})

test('The same seed deals the same pieces', () => {
  const deal = (seed: number) => drawExtensions(starterCircuit(), 9, seeded(seed)).map((o) => o.id)
  assert.deepEqual(deal(4), deal(4))
  assert.ok(new Set(Array.from({ length: 12 }, (_, seed) => deal(seed).join())).size > 6)
})

test('A draw without a fitting piece offers the safe straight', () => {
  const circuit = starterCircuit()
  const [preset, ...others] = drawExtensions(circuit, 1000, seeded(1))
  assert.equal(others.length, 0)
  assert.equal(preset.id, 'straight')
  assert.equal(preset.preset, true)
  assertSound(preset.circuit, 'preset')
})

test('Placing a piece never changes the circuit it extends', () => {
  const circuit = starterCircuit()
  const before = structuredClone(circuit)
  for (const id of ['left', 'loop', 'climb'] as const) assert.ok(extend(circuit, id))
  assert.equal(extend(circuit, 'descent'), undefined, 'There is nothing to descend from')
  assert.deepEqual(circuit, before)
})
