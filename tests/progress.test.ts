import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createApi, type Reply } from '../src/account/api'
import { reconcile, type Meta, type Remote } from '../src/account/reconcile'
import { readSlot, slotKey, writeSlot } from '../src/account/slot'
import { encode, toProgress, withProgress, type Progress } from '../src/account/snapshot'
import { Sync } from '../src/account/sync'
import { decodeProfile, stockProfile } from '../src/save'
import { tracks } from '../src/tracks'

const played = (credits: number) => ({ ...toProgress(stockProfile()), credits })
const meta = (change: Partial<Meta> = {}): Meta => ({ revision: 1, pending: false, sent: [], ...change })
const settled = () => new Promise((done) => setImmediate(done))

test('cloud progress carries the career and garage but no settings, name or circuits', () => {
  const guest = {
    ...stockProfile(),
    driver: 'Guest',
    credits: 4200,
    stars: 1250,
    car: 1,
    career: [1, 3, 0, 0, 0],
    pb: { b: 70.1234567891, a: 61.5 },
    quality: 0,
    tracks: [tracks[0]],
  }
  guest.colors[1] = 4
  guest.wheels[2] = 3
  guest.parts[0].turbo = 2
  guest.damage[1].tireFL = 0.30000000000000004
  const progress = toProgress(guest)
  assert.deepEqual(Object.keys(progress), ['credits', 'xp', 'car', 'cars', 'career', 'bests'])
  assert.equal(progress.cars[1].damage.tireFL, 0.3)
  assert.deepEqual(progress.bests, [
    { track: 'a', time: 61.5 },
    { track: 'b', time: 70.123457 },
  ])

  const device = { ...stockProfile(), driver: 'Other', volume: 0.1, tracks: [tracks[1]] }
  const restored = withProgress(device, progress)
  assert.deepEqual(toProgress(restored), progress)
  assert.equal(restored.stars, 1250)
  assert.equal(restored.driver, 'Other')
  assert.equal(restored.volume, 0.1)
  assert.deepEqual(restored.tracks, [tracks[1]])
  assert.equal(device.credits, 12500)
})

test('a damaged local save is brought inside the limits the server accepts', () => {
  const broken = decodeProfile(
    JSON.stringify({
      stars: 'many',
      career: [99, -1],
      pb: { ok: 1, zero: 0, ['x'.repeat(65)]: 3, text: 'fast' },
    })
  )
  const progress = toProgress(broken)
  assert.equal(progress.xp, 0)
  assert.deepEqual(progress.career, [8, 0, 0, 0, 0])
  assert.deepEqual(progress.bests, [{ track: 'ok', time: 1 }])

  const many = {
    ...stockProfile(),
    pb: Object.fromEntries(Array.from({ length: 520 }, (_, i) => ['t' + i, 1])),
  }
  assert.equal(toProgress(many).bests.length, 500)
  assert.ok(toProgress(many).bests.some((best) => best.track === 't519'))
})

test('the order of object keys and records does not make two saves differ', () => {
  const progress = {
    ...played(5),
    bests: [
      { track: 'b', time: 2 },
      { track: 'a', time: 1 },
    ],
  }
  const reordered = JSON.parse(JSON.stringify(progress))
  reordered.bests.reverse()
  reordered.cars[0] = Object.fromEntries(Object.entries(reordered.cars[0]).reverse())
  assert.equal(encode(reordered), encode(progress))
})

test('reconcile never replaces unsynced progress or an existing cloud save on its own', () => {
  const empty: Remote = { revision: 0, progress: null }
  const cloud: Remote = { revision: 4, progress: played(900) }
  assert.equal(reconcile(null, played(1), empty), 'offer')
  assert.equal(reconcile(meta({ pending: true }), played(1), empty), 'push')
  assert.equal(reconcile(null, played(1), cloud), 'adopt')
  assert.equal(reconcile(meta(), played(1), cloud), 'adopt')
  assert.equal(reconcile(meta(), played(900), cloud), 'current')
  assert.equal(reconcile(meta({ pending: true, revision: 4 }), played(1), cloud), 'push')
  assert.equal(reconcile(meta({ pending: true, revision: 3 }), played(1), cloud), 'conflict')
  assert.equal(
    reconcile(meta({ pending: true, revision: 3, sent: [encode(played(900))] }), played(1), cloud),
    'push'
  )
})

function harness(t: TestContext, start: Partial<Meta> = {}, replies: Reply[] = [], checked = true) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const local = { progress: played(100) }
  const writes: { revision: number; progress: Progress }[] = []
  const stored: Meta[] = []
  const gate: { wait?: Promise<void> } = {}
  let revision = start.revision ?? 1
  const sync = new Sync(
    {
      api: {
        load: async () => replies.shift() ?? { kind: 'offline' },
        save: async (base, progress) => {
          writes.push({ revision: base, progress })
          await gate.wait
          return replies.shift() ?? { kind: 'saved', revision: ++revision }
        },
      },
      read: () => structuredClone(local.progress),
      persist: (value) => stored.push(structuredClone(value)),
      notify: () => {},
    },
    meta(start),
    { known: true, checked }
  )
  const play = (credits: number) => {
    local.progress = played(credits)
    sync.changed()
  }
  const wait = async (ms: number) => {
    t.mock.timers.tick(ms)
    await settled()
  }
  return { sync, local, writes, stored, gate, play, wait }
}

test('a burst of saves becomes one write of the latest progress', async (t) => {
  const { sync, writes, stored, play, wait } = harness(t)
  play(90)
  play(80)
  play(70)
  assert.equal(sync.state, 'pending')
  assert.equal(stored.at(-1)!.pending, true)
  assert.equal(writes.length, 0)
  await wait(1200)
  assert.deepEqual(writes, [{ revision: 1, progress: played(70) }])
  assert.equal(sync.state, 'synced')
  assert.deepEqual(stored.at(-1), meta({ revision: 2 }))
})

test('saving something the cloud does not keep writes nothing', async (t) => {
  const { sync, writes, wait } = harness(t)
  sync.changed()
  await wait(1200)
  assert.equal(writes.length, 0)
  assert.equal(sync.state, 'synced')
})

test('progress made during a write is sent afterwards', async (t) => {
  const { writes, gate, stored, play, wait } = harness(t)
  let release = () => {}
  gate.wait = new Promise((done) => (release = done))
  play(90)
  await wait(1200)
  play(80)
  await wait(5000)
  assert.equal(writes.length, 1)
  assert.equal(stored.at(-1)!.pending, true)
  gate.wait = undefined
  release()
  await settled()
  await wait(1200)
  assert.deepEqual(writes[1], { revision: 2, progress: played(80) })
})

test('a failed write stays pending and retries with a growing delay', async (t) => {
  const { sync, writes, stored, play, wait } = harness(t, {}, [{ kind: 'offline' }, { kind: 'offline' }])
  play(90)
  await wait(1200)
  assert.equal(sync.state, 'retrying')
  assert.equal(stored.at(-1)!.pending, true)
  play(80)
  await wait(1900)
  assert.equal(writes.length, 1)
  await wait(100)
  assert.equal(writes.length, 2)
  await wait(3900)
  assert.equal(writes.length, 2)
  await wait(100)
  assert.deepEqual(writes[2], { revision: 1, progress: played(80) })
  assert.equal(sync.state, 'synced')
})

test('a stale revision stops writing until the player chooses this device', async (t) => {
  const cloud = { revision: 5, progress: played(900) }
  const { sync, writes, play, wait } = harness(t, {}, [{ kind: 'conflict', remote: cloud }])
  play(90)
  await wait(1200)
  assert.equal(sync.state, 'conflict')
  assert.deepEqual(sync.remote, cloud)
  play(80)
  await wait(60000)
  await sync.flush()
  assert.equal(writes.length, 1)
  sync.keepDevice()
  await wait(0)
  assert.deepEqual(writes[1], { revision: 5, progress: played(80) })
})

test('a write whose answer got lost is not reported as a conflict', async (t) => {
  const landed = { revision: 2, progress: played(90) }
  const { sync, writes, play, wait } = harness(t, {}, [
    { kind: 'offline' },
    { kind: 'conflict', remote: landed },
  ])
  play(90)
  await wait(1200)
  play(80)
  await wait(2000)
  await wait(0)
  assert.deepEqual(writes.at(-1), { revision: 2, progress: played(80) })
  assert.equal(sync.state, 'synced')
})

test('a stopped sync sends nothing more and ignores a late answer', async (t) => {
  const { sync, writes, gate, stored, play, wait } = harness(t)
  let release = () => {}
  gate.wait = new Promise((done) => (release = done))
  play(90)
  await wait(1200)
  sync.stop()
  const before = stored.length
  release()
  await settled()
  assert.equal(stored.length, before)
  play(80)
  await wait(60000)
  assert.equal(writes.length, 1)
  assert.equal(stored.at(-1)!.pending, true)
})

test('a lost session keeps progress pending and stops writing', async (t) => {
  const { sync, writes, stored, play, wait } = harness(t, {}, [{ kind: 'signedOut' }])
  play(90)
  await wait(1200)
  play(80)
  await wait(60000)
  assert.equal(sync.state, 'signedOut')
  assert.equal(writes.length, 1)
  assert.equal(stored.at(-1)!.pending, true)
})

test('flush writes pending progress without waiting', async (t) => {
  const { sync, writes, play } = harness(t)
  play(90)
  await sync.flush()
  assert.equal(writes.length, 1)
  assert.equal(sync.state, 'synced')
})

test('when the cloud was unreachable at start, a different save is offered as a choice', async (t) => {
  const cloud = { revision: 7, progress: played(900) }
  const { sync, writes, wait } = harness(
    t,
    {},
    [{ kind: 'offline' }, { kind: 'loaded', remote: cloud }],
    false
  )
  sync.start()
  await settled()
  assert.equal(sync.state, 'retrying')
  await wait(2000)
  assert.equal(sync.state, 'conflict')
  assert.equal(writes.length, 0)
})

test('api answers are mapped to what the sync has to do', async () => {
  const remote = { revision: 3, progress: played(1) }
  const answer = (status: number, body: unknown = {}) =>
    createApi({ loadUrl: '/load', saveUrl: '/save', csrf: 'token', driver: 7 }, async () =>
      Response.json(body, { status })
    )

  assert.deepEqual(await answer(200, { driver: 7, ...remote }).load(), { kind: 'loaded', remote })
  assert.deepEqual(await answer(200, { driver: 7, revision: 4 }).save(3, played(1)), {
    kind: 'saved',
    revision: 4,
  })
  assert.deepEqual(await answer(409, { driver: 7, ...remote }).save(2, played(1)), {
    kind: 'conflict',
    remote,
  })
  assert.deepEqual(await answer(200, { driver: 8, ...remote }).load(), { kind: 'signedOut' })
  for (const status of [401, 403, 419])
    assert.deepEqual(await answer(status).save(1, played(1)), { kind: 'signedOut' })
  assert.deepEqual(await answer(422).save(1, played(1)), { kind: 'rejected' })
  assert.deepEqual(await answer(500).save(1, played(1)), { kind: 'offline' })
  const down = createApi({ loadUrl: '/', saveUrl: '/', csrf: '', driver: 7 }, async () => {
    throw new TypeError('Failed to fetch')
  })
  assert.deepEqual(await down.load(), { kind: 'offline' })
})

test('a write names its driver, revision and token', async () => {
  let sent: [string, RequestInit] | undefined
  const api = createApi(
    { loadUrl: '/load', saveUrl: '/save', csrf: 'token', driver: 7 },
    async (url, init) => {
      sent = [String(url), init!]
      return Response.json({ driver: 7, revision: 4 })
    }
  )
  await api.save(3, played(1))
  assert.equal(sent![0], '/save')
  assert.equal(sent![1].method, 'PUT')
  assert.equal((sent![1].headers as Record<string, string>)['X-CSRF-TOKEN'], 'token')
  assert.deepEqual(JSON.parse(String(sent![1].body)), { driver: 7, revision: 3, progress: played(1) })
})

test('each account has its own slot and the guest save is never written', () => {
  const values = new Map([['apex-trackforge-v1', '{"driver":"Guest"}']])
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  }
  writeSlot(storage, 1, { ...meta({ pending: true }), profile: withProgress(stockProfile(), played(1)) })
  writeSlot(storage, 2, { ...meta(), profile: withProgress(stockProfile(), played(2)) })
  assert.equal(readSlot(storage, 1)!.profile.credits, 1)
  assert.equal(readSlot(storage, 1)!.pending, true)
  assert.equal(readSlot(storage, 2)!.profile.credits, 2)
  assert.equal(readSlot(storage, 3), null)
  assert.equal(values.get('apex-trackforge-v1'), '{"driver":"Guest"}')
  assert.notEqual(slotKey(1), slotKey(2))
  values.set(slotKey(3), 'not json')
  assert.equal(readSlot(storage, 3), null)
})
