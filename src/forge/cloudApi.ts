import type { Track } from '../types'

export type CloudCircuit = { id: number; revision: number; track: Track }
export type Listing = Pick<CloudCircuit, 'id' | 'revision'> & { name: string }

/** A tested copy that anyone with the link can open. "circuit" is null once the original is deleted. */
export type Publication = {
  token: string
  circuit: number | null
  revision: number
  name: string
  seconds: number
  url: string
}

export type Failure = 'gone' | 'offline' | 'signedOut' | 'rejected'
export type Reply<T> =
  { kind: 'ok'; body: T } | { kind: 'conflict'; circuit: CloudCircuit } | { kind: Failure; message?: string }

export type CloudApi = ReturnType<typeof createCloudApi>

export type CloudAccount = {
  driver: number
  indexUrl: string
  itemUrl: string
  publishUrl: string
  publicationUrl: string
  csrf: string
}

export function createCloudApi(
  { driver, indexUrl, itemUrl, publishUrl, publicationUrl, csrf }: CloudAccount,
  send: typeof fetch = (input, init) => fetch(input, init)
) {
  async function call<T>(url: string, method = 'GET', data?: object, timeout = 8000): Promise<Reply<T>> {
    try {
      const response = await send(url, {
        method,
        headers: {
          Accept: 'application/json',
          ...(method !== 'GET' && { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': csrf }),
        },
        body: data && JSON.stringify(data),
        signal: AbortSignal.timeout(timeout),
      })
      if ([401, 403, 419].includes(response.status)) return { kind: 'signedOut' }
      if (response.status === 404) return { kind: 'gone' }
      if (response.status === 422) return { kind: 'rejected', message: (await response.json()).message }
      if (!response.ok && response.status !== 409) return { kind: 'offline' }
      const { driver: owner, ...body } = await response.json()
      if (owner !== driver) return { kind: 'signedOut' }
      if (response.status === 409) return { kind: 'conflict', circuit: body.circuit }
      return { kind: 'ok', body }
    } catch {
      return { kind: 'offline' }
    }
  }

  const item = (id: number) => itemUrl.replace('__id__', String(id))

  return {
    list: () => call<{ circuits: Listing[]; publications: Publication[] }>(indexUrl),
    show: (id: number) => call<{ circuit: CloudCircuit }>(item(id)),
    store: (track: Track) => call<{ circuit: CloudCircuit }>(indexUrl, 'POST', { driver, track }),
    update: (id: number, revision: number, track: Track) =>
      call<{ circuit: CloudCircuit }>(item(id), 'PUT', { driver, revision, track }),
    destroy: (id: number) => call<object>(item(id), 'DELETE'),
    // The server drives the whole lap before it answers.
    publish: (id: number, revision: number, replay: string) =>
      call<{ publication: Publication }>(
        publishUrl.replace('__id__', String(id)),
        'POST',
        { driver, revision, replay },
        40000
      ),
    unpublish: (token: string) => call<object>(publicationUrl.replace('__token__', token), 'DELETE'),
  }
}
