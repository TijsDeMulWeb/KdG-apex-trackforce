import type { Api, Reply } from './api'
import { reconcile, type Meta, type Remote } from './reconcile'
import { encode, type Progress } from './snapshot'

export type State = 'synced' | 'pending' | 'retrying' | 'conflict' | 'signedOut' | 'rejected'

type Link = {
  api: Api
  read: () => Progress
  persist: (meta: Meta) => void
  notify: (state: State) => void
}

/** Writes one account's progress, one request at a time and always on top of a known revision. */
export class Sync {
  state: State = 'synced'
  remote: Remote | null = null
  private synced: string | null
  private known: boolean
  private checked: boolean
  private timer?: ReturnType<typeof setTimeout>
  private busy?: Promise<void>
  private failures = 0
  private stopped = false
  private abort = new AbortController()

  constructor(
    private link: Link,
    private meta: Meta,
    { known, checked }: { known: boolean; checked: boolean }
  ) {
    this.known = known
    this.checked = checked
    this.synced = meta.pending ? null : encode(link.read())
  }

  start() {
    if (this.checked && !this.meta.pending) return
    this.report('pending')
    this.push()
  }

  changed() {
    this.known = true
    this.settle()
  }

  async flush() {
    await this.busy
    await this.push()
    if (this.state === 'pending') await this.push()
  }

  retryNow() {
    if (this.state === 'retrying') this.push()
  }

  keepDevice() {
    if (!this.remote) return
    this.rebase(this.remote)
    this.remote = null
    this.settle(0)
  }

  stop() {
    this.stopped = true
    this.cancel()
    this.abort.abort()
  }

  private get halted() {
    return this.stopped || this.state === 'conflict' || this.state === 'signedOut'
  }

  private settle(delay = 1200) {
    const dirty = this.meta.sent.length > 0 || encode(this.link.read()) !== this.synced
    this.meta.pending = dirty
    this.link.persist(this.meta)
    if (this.halted || this.busy) return
    if (!dirty && this.checked) {
      this.cancel()
      this.report('synced')
      return
    }
    if (this.timer !== undefined) return
    if (this.state !== 'retrying') this.report('pending')
    this.schedule(delay)
  }

  private push() {
    if (this.busy || this.halted) return this.busy
    this.cancel()
    const progress = this.link.read()
    const text = encode(progress)
    if (this.checked && !this.meta.sent.length && text === this.synced) {
      this.settle()
      return
    }
    this.busy = this.checked ? this.write(progress, text) : this.check()
    return this.busy
  }

  private async write(progress: Progress, text: string) {
    this.meta.sent = [...this.meta.sent, text].slice(-5)
    this.meta.pending = true
    this.link.persist(this.meta)
    const reply = await this.link.api.save(this.meta.revision, progress, this.abort.signal)
    this.busy = undefined
    if (!this.stopped) this.apply(reply, text)
  }

  private async check() {
    const reply = await this.link.api.load(this.abort.signal)
    this.busy = undefined
    if (!this.stopped) this.apply(reply)
  }

  private apply(reply: Reply, sent?: string) {
    switch (reply.kind) {
      case 'saved':
        this.meta.revision = reply.revision
        this.meta.sent = []
        this.synced = sent!
        this.failures = 0
        this.state = 'pending'
        this.settle()
        break
      case 'loaded':
      case 'conflict':
        this.compare(reply.remote)
        break
      case 'offline':
        this.failures++
        this.report('retrying')
        this.schedule(Math.min(1000 * 2 ** this.failures, 30000))
        break
      case 'rejected':
        this.meta.sent = this.meta.sent.filter((text) => text !== sent)
        this.link.persist(this.meta)
        this.report('rejected')
        break
      case 'signedOut':
        this.report('signedOut')
    }
  }

  private compare(remote: Remote) {
    const step = reconcile(this.known ? this.meta : null, this.link.read(), remote)
    this.checked = true
    this.failures = 0
    if (step === 'adopt' || step === 'conflict') {
      this.remote = remote
      this.report('conflict')
      return
    }
    // The guest copy is offered at the next start, before play.
    if (step === 'offer') {
      this.report('synced')
      return
    }
    this.rebase(remote)
    this.settle(0)
  }

  private rebase(remote: Remote) {
    this.meta.revision = remote.revision
    this.meta.sent = []
    this.synced = remote.progress && encode(remote.progress)
    this.state = 'pending'
  }

  private schedule(delay: number) {
    this.cancel()
    this.timer = setTimeout(() => {
      this.timer = undefined
      this.push()
    }, delay)
  }

  private cancel() {
    clearTimeout(this.timer)
    this.timer = undefined
  }

  private report(state: State) {
    this.state = state
    this.link.notify(state)
  }
}
