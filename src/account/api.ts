import type { Remote } from './reconcile'
import type { Progress } from './snapshot'

export type Reply =
  | { kind: 'loaded'; remote: Remote }
  | { kind: 'saved'; revision: number }
  | { kind: 'conflict'; remote: Remote }
  | { kind: 'offline' | 'signedOut' | 'rejected' }

export type Api = {
  load: (signal?: AbortSignal) => Promise<Reply>
  save: (revision: number, progress: Progress, signal?: AbortSignal) => Promise<Reply>
}

type Account = { loadUrl: string; saveUrl: string; csrf: string; driver: number }

export function createApi(
  { loadUrl, saveUrl, csrf, driver }: Account,
  send: typeof fetch = (input, init) => fetch(input, init)
): Api {
  async function call(
    url: string,
    init: RequestInit,
    answer: (status: number, body: Remote) => Reply,
    signal?: AbortSignal
  ): Promise<Reply> {
    const timeout = AbortSignal.timeout(8000)
    try {
      const response = await send(url, {
        ...init,
        headers: { Accept: 'application/json', ...init.headers },
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      })
      if ([401, 403, 419].includes(response.status)) return { kind: 'signedOut' }
      if (response.status === 422) return { kind: 'rejected' }
      if (!response.ok && response.status !== 409) return { kind: 'offline' }
      const { driver: owner, ...body } = await response.json()
      if (owner !== driver) return { kind: 'signedOut' }
      return answer(response.status, body)
    } catch {
      return { kind: 'offline' }
    }
  }

  return {
    load: (signal) => call(loadUrl, {}, (_, remote) => ({ kind: 'loaded', remote }), signal),
    save: (revision, progress, signal) =>
      call(
        saveUrl,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': csrf },
          body: JSON.stringify({ driver, revision, progress }),
        },
        (status, body) =>
          status === 409 ? { kind: 'conflict', remote: body } : { kind: 'saved', revision: body.revision },
        signal
      ),
  }
}
