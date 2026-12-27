import { session } from '../account/session'
import { profile, recordKey, save } from '../save'
import type { Track } from '../types'
import { canonicalTrack, sameCircuit } from './canonicalTrack'
import { createCloudApi, type CloudApi, type CloudCircuit, type Failure, type Publication } from './cloudApi'

export type Upload = { kind: 'saved' | 'conflict'; circuit: CloudCircuit } | { kind: Failure | 'busy' }

export type Publish =
  { kind: 'published'; publication: Publication } | { kind: Failure | 'conflict' | 'busy'; message?: string }

/** Where circuits live that are not in the account: the signed in driver's browser slot. */
type Device = {
  data: () => { tracks: Track[]; pb: Record<string, number> }
  persist: () => boolean
}

export class CloudLibrary {
  circuits: CloudCircuit[] = []
  publications: Publication[] = []
  state: 'loading' | 'ready' | 'offline' | 'signedOut' = 'loading'
  private writing = false
  private writes = 0
  private refreshing?: Promise<void>

  constructor(
    private api: CloudApi,
    private device: Device
  ) {}

  get busy() {
    return this.writing
  }

  refresh() {
    this.refreshing ??= this.load().finally(() => (this.refreshing = undefined))
    return this.refreshing
  }

  /** Sends a draft from the device to the account. It only leaves the device once the account has it. */
  async upload(draft: Track): Promise<Upload> {
    if (this.writing) return { kind: 'busy' }
    this.writing = true
    try {
      const track = canonicalTrack(draft)
      const { id, revision } = draft.cloud ?? {}
      const reply = id ? await this.api.update(id, revision!, track) : await this.api.store(track)
      if (reply.kind === 'conflict') {
        this.keep(reply.circuit)
        // The newer copy can be this very write, when its answer got lost.
        if (!sameCircuit(reply.circuit.track, track)) return { kind: 'conflict', circuit: reply.circuit }
        this.moved(draft, reply.circuit)
        return { kind: 'saved', circuit: reply.circuit }
      }
      if (reply.kind !== 'ok') return reply
      this.keep(reply.body.circuit)
      this.moved(draft, reply.body.circuit)
      return { kind: 'saved', circuit: reply.body.circuit }
    } finally {
      this.writing = false
    }
  }

  async remove(id: number): Promise<'removed' | 'offline' | 'signedOut'> {
    const reply = await this.api.destroy(id)
    if (reply.kind === 'signedOut') return 'signedOut'
    if (reply.kind !== 'ok' && reply.kind !== 'gone') return 'offline'
    this.writes++
    this.circuits = this.circuits.filter((c) => c.id !== id)
    this.publications = this.publications.map((p) => (p.circuit === id ? { ...p, circuit: null } : p))
    return 'removed'
  }

  /** Sends the replay of a lap on a saved revision. The server decides whether it counts. */
  async publish(id: number, revision: number, replay: string): Promise<Publish> {
    if (this.writing) return { kind: 'busy' }
    this.writing = true
    try {
      const reply = await this.api.publish(id, revision, replay)
      if (reply.kind !== 'ok') return reply
      const { publication } = reply.body
      this.writes++
      this.publications = [...this.publications.filter((p) => p.token !== publication.token), publication]
      return { kind: 'published', publication }
    } finally {
      this.writing = false
    }
  }

  async unpublish(token: string) {
    const reply = await this.api.unpublish(token)
    if (reply.kind !== 'ok' && reply.kind !== 'gone') return false
    this.writes++
    this.publications = this.publications.filter((p) => p.token !== token)
    return true
  }

  private keep(circuit: CloudCircuit) {
    this.writes++
    const at = this.circuits.findIndex((c) => c.id === circuit.id)
    if (at < 0) this.circuits = [...this.circuits, circuit]
    else this.circuits = this.circuits.map((c, i) => (i === at ? circuit : c))
  }

  private moved(draft: Track, { track }: CloudCircuit) {
    const { pb } = this.device.data()
    const from = recordKey(draft),
      to = recordKey(track)
    if (from !== to && pb[from]) {
      pb[to] = Math.min(pb[from], pb[to] ?? Infinity)
      delete pb[from]
    }
    this.drop(draft)
    this.device.persist()
  }

  private drop(draft: Track) {
    const { tracks } = this.device.data()
    const at = tracks.indexOf(draft)
    if (at >= 0) tracks.splice(at, 1)
  }

  private async load(): Promise<void> {
    const writes = this.writes
    const listed = await this.api.list()
    if (listed.kind !== 'ok') return this.failed(listed.kind)
    const found: CloudCircuit[] = []
    const { circuits, publications } = listed.body
    for (let i = 0; i < circuits.length; i += 4) {
      const batch = circuits.slice(i, i + 4).map(async ({ id, revision }) => {
        const known = this.circuits.find((c) => c.id === id && c.revision === revision)
        if (known) return { kind: 'ok' as const, body: { circuit: known } }
        return this.api.show(id)
      })
      for (const reply of await Promise.all(batch)) {
        if (reply.kind === 'gone') continue
        if (reply.kind !== 'ok') return this.failed(reply.kind)
        found.push(reply.body.circuit)
      }
    }
    // A write that finished meanwhile may be newer than what was just read.
    if (writes !== this.writes) return this.load()
    this.circuits = found
    this.publications = publications
    this.state = 'ready'
    this.settleDrafts()
  }

  /** Drops drafts that reached the account although their answer never arrived. */
  private settleDrafts() {
    if (this.writing) return
    const arrived = this.device
      .data()
      .tracks.filter((draft) => draft.cloud && this.circuits.some((c) => sameCircuit(c.track, draft)))
    if (!arrived.length) return
    arrived.forEach((draft) => this.drop(draft))
    this.device.persist()
  }

  private failed(kind: Failure | 'conflict') {
    this.state = kind === 'signedOut' ? 'signedOut' : 'offline'
  }
}

/** The signed in driver's circuits. Guests and the standalone file have none. */
export const account = session?.id
  ? new CloudLibrary(
      createCloudApi({
        driver: session.id,
        indexUrl: session.circuitsUrl!,
        itemUrl: session.circuitUrl!,
        publishUrl: session.publishUrl!,
        publicationUrl: session.publicationUrl!,
        csrf: session.csrf!,
      }),
      { data: () => profile, persist: save }
    )
  : undefined
