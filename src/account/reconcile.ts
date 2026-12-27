import { encode, type Progress } from './snapshot'

export type Remote = { revision: number; progress: Progress | null }
export type Meta = { revision: number; pending: boolean; sent: string[] }
export type Step = 'offer' | 'adopt' | 'current' | 'push' | 'conflict'

/** `meta` is null when this browser has never held a save for the account. */
export function reconcile(meta: Meta | null, local: Progress, remote: Remote): Step {
  if (!remote.progress) return meta ? 'push' : 'offer'
  const theirs = encode(remote.progress)
  if (theirs === encode(local)) return 'current'
  if (!meta?.pending) return 'adopt'
  // An earlier write of ours can land while its answer gets lost.
  if (meta.sent.includes(theirs)) return 'push'
  return remote.revision === meta.revision ? 'push' : 'conflict'
}
