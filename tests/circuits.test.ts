import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Course, type Sample } from '../src/course'
import { canonicalTrack, sameCircuit } from '../src/forge/canonicalTrack'
import { inspectTrack, limits } from '../src/save'
import type { Track } from '../src/types'

// The same file runs through the PHP mirror in tests/Feature/CircuitInspectorTest.php.
const fixtures = JSON.parse(readFileSync(new URL('./fixtures/circuits.json', import.meta.url), 'utf8'))

function patched({ base, set = {}, unset = [] }: any): Track {
  const track = structuredClone(fixtures.bases[base])
  const reach = (path: string) => {
    const keys = path.split('.')
    const last = keys.pop()!
    return [keys.reduce((node, key) => node[key], track), last] as const
  }
  for (const [path, value] of Object.entries(set)) {
    const [node, key] = reach(path)
    node[key] = structuredClone(value)
  }
  for (const path of unset) {
    const [node, key] = reach(path)
    delete node[key]
  }
  return track
}

test('the shared limits are the ones the game uses', () => {
  assert.deepEqual(fixtures.limits, limits)
})

test('every shared circuit case gets its expected answer', () => {
  for (const item of fixtures.cases) assert.equal(inspectTrack(patched(item)), item.error, item.name)
})

test('the shared road geometry is the one the game builds', () => {
  const close = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-6)
  const match = (sample: Sample, expected: any) => {
    for (const key of ['x', 'y', 'z', 'width'] as const) close(sample[key], expected[key])
    assert.equal(sample.index, expected.index)
    if (expected.loop === null) assert.equal(sample.loop, undefined)
    else close(sample.loop!, expected.loop)
  }
  for (const expected of fixtures.geometry) {
    const course = new Course(fixtures.bases[expected.base])
    close(course.length, expected.length)
    assert.equal(course.samples.length, expected.count)
    for (const sample of expected.samples) match(course.samples[sample.at], sample)
    for (const probe of expected.nearest)
      match(course.nearest(...(probe.from as [number, number, number])), probe)
  }
})

test('the canonical form keeps a circuit and fixes its key order', () => {
  for (const base of Object.values<Track>(fixtures.bases))
    assert.equal(JSON.stringify(canonicalTrack(base)), JSON.stringify(base))
  const messy = structuredClone(fixtures.bases.square) as Track
  messy.cloud = { id: 3, revision: 2 }
  messy.points[1] = { sharp: true, h: -0, z: -100.00000001, x: 1e-15 }
  messy.props[0] = { kind: 'tree', x: 50, z: -50, h: 0, scale: 1, yaw: 0.1 + 0.2 }
  const tidy = canonicalTrack(messy)
  assert.ok(!('cloud' in tidy))
  assert.equal(JSON.stringify(tidy.points[1]), '{"x":0,"z":-100,"h":0,"sharp":true}')
  assert.equal(JSON.stringify(tidy.props[0]), '{"x":50,"z":-50,"h":0,"kind":"tree","yaw":0.3,"scale":1}')
  assert.ok(sameCircuit(messy, tidy))
  assert.ok(!sameCircuit(messy, { ...tidy, name: 'Other' }))
})
