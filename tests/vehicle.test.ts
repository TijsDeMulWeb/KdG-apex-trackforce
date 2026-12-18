import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Bodywork } from '../src/bodywork'
import { Exhaust } from '../src/exhaust'
import { noDamage } from '../src/parts'
import type { Driver } from '../src/simVehicle'

for (const car of [0, 1, 2]) {
  test('Car ' + car + ' bends only the hit panels and releases copies on repair', async () => {
    const bytes = await readFile(new URL('../public/models/car' + car + '.glb', import.meta.url))
    const pool = (await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')).scene
    pool.traverse((obj) => {
      if (obj instanceof T.Mesh) obj.geometry.userData.shared = true
    })
    const shell = pool.clone()
    const wheels = ['FL', 'FR', 'RL', 'RR'].map((n) => shell.getObjectByName('Wheel' + n)!)
    const body = new Bodywork(shell, wheels, new Map())
    const meshes: T.Mesh[] = []
    shell.traverse((m) => {
      if (m instanceof T.Mesh && m.geometry.getAttribute('_panel')) meshes.push(m)
    })
    const paint = meshes.find((m) => m.material.name === 'Paint')!
    const original = paint.geometry
    const before = original.getAttribute('position').array.slice()
    const ids = new Set(meshes.flatMap((m) => Array.from(m.geometry.getAttribute('_panel').array)))
    for (const id of [-1, 0, 1, 3, 4]) assert.ok(ids.has(id))
    if (car !== 1) assert.ok(ids.has(2))

    const nose = { ...noDamage(), body: 1, front: 1, tires: 0.7, suspension: 0.8 }
    assert.ok(body.apply(nose))
    assert.ok(paint.geometry !== original)
    assert.equal(paint.geometry.userData.shared, false)
    assert.equal(original.userData.shared, true)
    assert.deepEqual(original.getAttribute('position').array, before)
    const bent = paint.geometry.getAttribute('position').array.slice()
    let moved = 0
    for (let i = 2; i < before.length; i += 3) {
      if (before[i] > 0) assert.equal(bent[i], before[i])
      if (bent[i] - before[i] > 0.15) moved++
    }
    assert.ok(moved > 80)
    assert.ok(Math.abs(wheels[0].rotation.z) > Math.abs(wheels[2].rotation.z))
    assert.equal(body.apply(nose), false)
    let disposed = 0
    paint.geometry.addEventListener('dispose', () => disposed++)
    body.apply({ ...nose, front: 0.48 })
    body.apply(nose)
    assert.deepEqual(paint.geometry.getAttribute('position').array, bent)
    body.apply(noDamage())
    assert.equal(disposed, 1)
    assert.ok(paint.geometry === original)
    assert.ok(wheels.every((w) => w.rotation.z === 0 && w.position.y === 0.356))

    const exhaust = new Exhaust(shell, car, body.hits)
    const light = shell.children.find((m) => m instanceof T.PointLight) as T.PointLight
    const plume = shell.children.find((m) => m instanceof T.InstancedMesh) as T.InstancedMesh
    assert.equal(plume.count, car === 1 ? 4 : 2)
    const baseline = new T.Matrix4(),
      crushed = new T.Matrix4()
    plume.getMatrixAt(0, baseline)
    body.apply({ ...noDamage(), rear: 0.65, body: 0.65 })
    exhaust.mount(body.hits)
    plume.getMatrixAt(0, crushed)
    assert.ok(crushed.elements[14] < baseline.elements[14])
    for (const boosting of [false, true, false]) {
      exhaust.update({ boosting, nitroMax: 4, nitro: 3 } as Driver)
      assert.equal(plume.visible, boosting)
      assert.equal(light.intensity > 0, boosting)
    }
  })
}
