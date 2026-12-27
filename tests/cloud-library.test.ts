import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canonicalTrack } from '../src/forge/canonicalTrack'
import { createCloudApi } from '../src/forge/cloudApi'
import { CloudLibrary } from '../src/forge/cloudLibrary'
import { recordKey } from '../src/save'
import { tracks } from '../src/tracks'
import type { Track } from '../src/types'

const named = (name: string, change: Partial<Track> = {}): Track => ({
  ...structuredClone(tracks[0]),
  name,
  ...change,
})

/** An account server that keeps circuits in memory and can be taken offline. */
function account(driver = 7) {
  const rows = new Map<number, { id: number; revision: number; track: Track }>()
  const calls: string[] = []
  const server = { rows, calls, driver, offline: false, status: 0, dropAnswer: false }
  let ids = 0
  const send = (async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    calls.push(method + ' ' + url)
    if (server.offline) throw TypeError('Failed to fetch')
    if (server.status) return new Response('{}', { status: server.status })
    const json = (body: object, status = 200) =>
      new Response(JSON.stringify({ driver: server.driver, ...body }), { status })
    const id = Number(url.split('/circuits/')[1])
    const row = rows.get(id)
    const body = init.body ? JSON.parse(init.body as string) : {}
    let answer: Response
    if (method === 'GET' && !id)
      answer = json({
        circuits: [...rows.values()].map(({ id, revision, track }) => ({ id, revision, name: track.name })),
        publications: [],
      })
    else if (method === 'POST') {
      const circuit = { id: ++ids, revision: 1, track: body.track }
      rows.set(ids, circuit)
      answer = json({ circuit }, 201)
    } else if (!row) return new Response('{}', { status: 404 })
    else if (method === 'GET') answer = json({ circuit: row })
    else if (method === 'DELETE') {
      rows.delete(id)
      answer = json({})
    } else if (row.revision !== body.revision) answer = json({ circuit: row }, 409)
    else {
      const circuit = { id, revision: row.revision + 1, track: body.track }
      rows.set(id, circuit)
      answer = json({ circuit })
    }
    if (server.dropAnswer) {
      server.dropAnswer = false
      throw TypeError('Failed to fetch')
    }
    return answer
  }) as typeof fetch
  return { server, send }
}

function device(send: typeof fetch, drafts: Track[] = []) {
  const data = { tracks: drafts, pb: {} as Record<string, number> }
  let writes = 0
  const api = createCloudApi(
    {
      driver: 7,
      indexUrl: '/circuits',
      itemUrl: '/circuits/__id__',
      publishUrl: '/circuits/__id__/publications',
      publicationUrl: '/publications/__token__',
      csrf: 'token',
    },
    send
  )
  const library = new CloudLibrary(api, {
    data: () => data,
    persist: () => ++writes > 0,
  })
  const draft = (track: Track, cloud: Track['cloud'] = {}) => {
    const entry = { ...track, cloud }
    data.tracks.push(entry)
    return entry
  }
  return { library, data, draft, writes: () => writes }
}

test('an uploaded draft moves into the account and reopens on another device', async () => {
  const { send } = account()
  const laptop = device(send, [named('Guest copy')])
  const reply = await laptop.library.upload(laptop.draft(named('Orbit')))
  assert.equal(reply.kind, 'saved')
  assert.deepEqual(
    laptop.data.tracks.map((t) => t.name),
    ['Guest copy'],
    'Only the uploaded draft leaves the device'
  )
  assert.ok(laptop.writes() > 0)

  const phone = device(send)
  await phone.library.refresh()
  assert.equal(phone.library.state, 'ready')
  assert.deepEqual(
    phone.library.circuits.map((c) => [c.id, c.revision, c.track]),
    [[1, 1, canonicalTrack(named('Orbit'))]]
  )
})

test('loading the account never uploads circuits from the device', async () => {
  const { server, send } = account()
  const one = device(send, [named('Guest copy')])
  await one.library.refresh()
  assert.deepEqual(server.calls, ['GET /circuits'])
  assert.equal(one.data.tracks.length, 1)
})

test('only new or changed circuits are fetched again', async () => {
  const { server, send } = account()
  const one = device(send)
  await one.library.upload(one.draft(named('A')))
  await one.library.upload(one.draft(named('B')))
  server.rows.get(2)!.revision = 2
  server.calls.length = 0
  await one.library.refresh()
  assert.deepEqual(server.calls, ['GET /circuits', 'GET /circuits/2'])
})

test('a failed write keeps the draft on the device', async () => {
  for (const [status, kind] of [
    [0, 'offline'],
    [500, 'offline'],
    [401, 'signedOut'],
    [419, 'signedOut'],
    [422, 'rejected'],
  ] as const) {
    const { server, send } = account()
    server.status = status
    server.offline = !status
    const one = device(send)
    const entry = one.draft(named('Orbit'))
    assert.equal((await one.library.upload(entry)).kind, kind)
    assert.deepEqual(one.data.tracks, [entry])
  }
})

test('a reply for another account counts as signed out and keeps the draft', async () => {
  const { send } = account(8)
  const one = device(send)
  assert.equal((await one.library.upload(one.draft(named('Orbit')))).kind, 'signedOut')
  assert.equal(one.data.tracks.length, 1)
  await one.library.refresh()
  assert.equal(one.library.state, 'signedOut')
})

test('a stale revision reports the newer circuit and keeps both', async () => {
  const { send } = account()
  const laptop = device(send),
    phone = device(send)
  await laptop.library.upload(laptop.draft(named('Orbit')))
  await phone.library.upload(phone.draft(named('Orbit', { width: 9 }), { id: 1, revision: 1 }))
  const entry = laptop.draft(named('Orbit', { width: 20 }), { id: 1, revision: 1 })
  const reply = await laptop.library.upload(entry)
  assert.equal(reply.kind, 'conflict')
  assert.equal(reply.kind === 'conflict' && reply.circuit.track.width, 9)
  assert.equal(laptop.library.circuits[0].revision, 2)
  assert.deepEqual(laptop.data.tracks, [entry])
})

test('a write whose answer got lost is recognized instead of reported or repeated', async () => {
  const { server, send } = account()
  const one = device(send)
  server.dropAnswer = true
  const created = one.draft(named('Orbit'))
  assert.equal((await one.library.upload(created)).kind, 'offline')
  await one.library.refresh()
  assert.deepEqual(one.data.tracks, [], 'The draft that did arrive is not offered again')
  assert.equal(one.library.circuits.length, 1)

  server.dropAnswer = true
  const updated = one.draft(named('Orbit', { width: 9 }), { id: 1, revision: 1 })
  assert.equal((await one.library.upload(updated)).kind, 'offline')
  assert.equal((await one.library.upload(updated)).kind, 'saved')
  assert.equal(server.rows.size, 1)
  assert.deepEqual(one.data.tracks, [])
})

test('refreshing keeps device circuits that were never meant for the account', async () => {
  const { send } = account()
  const one = device(send, [named('Orbit')])
  await one.library.upload(one.draft(named('Orbit')))
  await one.library.refresh()
  assert.equal(one.data.tracks.length, 1)
})

test('a circuit deleted elsewhere is reported and its draft survives', async () => {
  const { send } = account()
  const one = device(send)
  const entry = one.draft(named('Orbit'), { id: 99, revision: 1 })
  assert.equal((await one.library.upload(entry)).kind, 'gone')
  assert.deepEqual(one.data.tracks, [entry])
})

test('removing a circuit deletes it from the account', async () => {
  const { server, send } = account()
  const one = device(send)
  await one.library.upload(one.draft(named('Orbit')))
  server.offline = true
  assert.equal(await one.library.remove(1), 'offline')
  assert.equal(one.library.circuits.length, 1)
  server.offline = false
  assert.equal(await one.library.remove(1), 'removed')
  assert.equal(server.rows.size, 0)
  assert.equal(one.library.circuits.length, 0)
  assert.equal(await one.library.remove(1), 'removed', 'Already gone counts as removed')
})

test('the lap record follows a circuit into the account', async () => {
  const { send } = account()
  const one = device(send)
  const track = named('Orbit', { props: [{ kind: 'tree', x: 400, z: 0, h: 0, scale: 1, yaw: 0 }] })
  const before = recordKey(track),
    after = recordKey(canonicalTrack(track))
  assert.notEqual(before, after)
  one.data.pb[before] = 61.5
  await one.library.upload(one.draft(track))
  assert.deepEqual(one.data.pb, { [after]: 61.5 })
})

test('a second write is refused while the first is on its way', async () => {
  const { server, send } = account()
  const one = device(send)
  const [first, second] = await Promise.all([
    one.library.upload(one.draft(named('A'))),
    one.library.upload(one.draft(named('B'))),
  ])
  assert.deepEqual([first.kind, second.kind], ['saved', 'busy'])
  assert.equal(server.rows.size, 1)
  assert.equal(one.data.tracks.length, 1)
})

test('a published lap adds one link that unpublishing removes', async () => {
  const publication = {
    token: 'abc',
    circuit: 1,
    revision: 1,
    name: 'Orbit',
    seconds: 61.5,
    url: '/publications/abc',
  }
  const calls: string[] = []
  let status = 201
  const send = (async (url: string, init: RequestInit = {}) => {
    calls.push(init.method + ' ' + url)
    return new Response(JSON.stringify({ driver: 7, publication, message: 'Not finished' }), { status })
  }) as typeof fetch
  const { library } = device(send)
  assert.equal((await library.publish(1, 1, '1,0,0,0,0')).kind, 'published')
  assert.equal((await library.publish(1, 1, '1,0,0,0,0')).kind, 'published')
  assert.deepEqual(library.publications, [publication])
  status = 422
  assert.deepEqual(await library.publish(1, 1, '1,0,0,0,0'), { kind: 'rejected', message: 'Not finished' })
  status = 409
  assert.equal((await library.publish(1, 1, '1,0,0,0,0')).kind, 'conflict')
  status = 503
  assert.equal(await library.unpublish('abc'), false)
  assert.equal(library.publications.length, 1)
  status = 200
  assert.equal(await library.unpublish('abc'), true)
  assert.deepEqual(library.publications, [])
  assert.deepEqual([calls[0], calls.at(-1)], ['POST /circuits/1/publications', 'DELETE /publications/abc'])
})
