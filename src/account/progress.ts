import { profile, stockProfile, writeSavesWith } from '../save'
import { createApi } from './api'
import { chooseSave, offerGuestCopy } from './choices'
import { choosing } from './dialog'
import { reconcile, type Meta, type Remote } from './reconcile'
import { session } from './session'
import { readSlot, writeSlot } from './slot'
import { encode, toProgress, withProgress, type Progress } from './snapshot'
import { showSync } from './status'
import { Sync, type State } from './sync'
import './sync.css'

// Reached lazily, so that blocked storage throws where it is caught.
const storage = {
  getItem: (key: string) => localStorage.getItem(key),
  setItem: (key: string, value: string) => localStorage.setItem(key, value),
}
let sync: Sync | undefined
let failed = false

const fresh = () => toProgress(stockProfile())
const apply = (progress: Progress) => Object.assign(profile, withProgress(profile, progress))

function persist(driver: number, meta: Meta) {
  try {
    writeSlot(storage, driver, { ...meta, profile })
  } catch {
    failed = true
  }
}

async function firstChoice(meta: Meta | null, remote: Remote, guest: Progress): Promise<Meta> {
  const step = reconcile(meta, toProgress(profile), remote)
  const base = { revision: remote.revision, sent: [] }
  if (step === 'offer') {
    if (encode(guest) !== encode(fresh()) && (await offerGuestCopy(guest)) === 'copy') apply(guest)
    return { ...base, pending: true }
  }
  if (step === 'current') return { ...base, pending: false }
  if (step === 'push') return { ...base, pending: true }
  if (step === 'conflict' && (await chooseSave(toProgress(profile), remote.progress!)) === 'device')
    return { ...base, pending: true }
  apply(remote.progress!)
  return { ...base, pending: false }
}

function act(state: State) {
  if (state === 'retrying') sync!.retryNow()
  else location.reload()
}

/** Swaps the guest save for the signed in driver's own slot and brings it up to date. */
export async function openProgress() {
  const driver = session?.id
  if (!driver) return

  const api = createApi({
    driver,
    loadUrl: session!.loadUrl!,
    saveUrl: session!.saveUrl!,
    csrf: session!.csrf!,
  })
  // What was loaded so far is the guest save. It is only ever read from here on.
  const guest = structuredClone(profile)
  const slot = readSlot(storage, driver)
  Object.assign(profile, slot?.profile ?? withProgress(guest, fresh()))

  const reply = await api.load()
  const loaded = reply.kind === 'loaded'
  let meta: Meta = slot
    ? { revision: slot.revision, pending: slot.pending, sent: slot.sent }
    : { revision: 0, pending: false, sent: [] }
  if (loaded) {
    meta = await firstChoice(slot && meta, reply.remote, toProgress(guest))
    persist(driver, meta)
  }

  sync = new Sync(
    {
      api,
      read: () => toProgress(profile),
      persist: (value) => persist(driver, value),
      notify: (state) => showSync(state, act),
    },
    meta,
    { known: !!slot || loaded, checked: loaded }
  )
  writeSavesWith(() => {
    failed = false
    sync!.changed()
    if (failed) throw Error('Storage unavailable')
  })
  sync.start()
  watchPage()
}

function watchPage() {
  window.addEventListener('online', () => sync!.retryNow())
  window.addEventListener('pageshow', (ev) => ev.persisted && location.reload())
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) sync!.flush()
  })
  const form = document.querySelector<HTMLFormElement>('#logout')!
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault()
    await Promise.race([sync!.flush(), new Promise((done) => setTimeout(done, 3000))])
    sync!.stop()
    form.submit()
  })
}

/** Asks about a cloud save that moved on during play, once `idle` says a reload loses nothing. */
export function askWhenIdle(idle: () => boolean) {
  if (!sync) return
  window.setInterval(async () => {
    const remote = sync!.remote
    if (!remote?.progress || choosing() || !idle()) return
    const driver = session!.id!
    if ((await chooseSave(toProgress(profile), remote.progress)) === 'device') {
      sync!.keepDevice()
      return
    }
    sync!.stop()
    writeSavesWith(() => {})
    const cloud = withProgress(profile, remote.progress)
    Object.assign(profile, cloud)
    persist(driver, { revision: remote.revision, pending: false, sent: [] })
    location.reload()
  }, 500)
}
