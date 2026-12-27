import type { Track } from '../types'

export type CloudCircuit = { id: number; revision: number; track: Track }
export type Listing = Pick<CloudCircuit, 'id' | 'revision'> & { name: string }

export type Failure = 'gone' | 'offline' | 'signedOut' | 'rejected'
export type Reply<T> =
  { kind: 'ok'; body: T } | { kind: 'conflict'; circuit: CloudCircuit } | { kind: Failure }

export type CloudApi = ReturnType<typeof createCloudApi>

export type CloudAccount = { driver: number; indexUrl: string; itemUrl: string; csrf: string }

export function createCloudApi(
  { driver, indexUrl, itemUrl, csrf }: CloudAccount,
  send: typeof fetch = (input, init) => fetch(input, init)
) {
  async function call<T>(url: string, method = 'GET', data?: object): Promise<Reply<T>> {
    try {
      const response = await send(url, {
        method,
        headers: {
          Accept: 'application/json',
          ...(method !== 'GET' && { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': csrf }),
        },
        body: data && JSON.stringify(data),
        signal: AbortSignal.timeout(8000),
      })
      if ([401, 403, 419].includes(response.status)) return { kind: 'signedOut' }
      if (response.status === 404) return { kind: 'gone' }
      if (response.status === 422) return { kind: 'rejected' }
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
    list: () => call<{ circuits: Listing[] }>(indexUrl),
    show: (id: number) => call<{ circuit: CloudCircuit }>(item(id)),
    store: (track: Track) => call<{ circuit: CloudCircuit }>(indexUrl, 'POST', { driver, track }),
    update: (id: number, revision: number, track: Track) =>
      call<{ circuit: CloudCircuit }>(item(id), 'PUT', { driver, revision, track }),
    destroy: (id: number) => call<object>(item(id), 'DELETE'),
  }
}
