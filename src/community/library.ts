import { session } from '../account/session'
import { Course } from '../course'
import type { SharedCircuit } from '../publication'
import { diagram, type EventSpec } from '../race'
import { escapeText } from '../save'
import { clock, type Track } from '../types'
import { $, btn, icon, page, toast } from '../ui'
import './library.css'

type Card = {
  title: string
  driver: string
  length: number
  seconds: number
  layout: Pick<Track, 'width' | 'start' | 'points'>
  url: string
}
type Listing = { publications: Card[]; page: number; lastPage: number }
type Screen = { view: string; shared(circuit: SharedCircuit): void }

const unreachable = 'Community could not be reached. Try again.'
const gone = 'This circuit was withdrawn by its driver.'

/** A shared link answers a page or JSON. Stored JSON would show up when the browser goes back to it. */
const request = (url: string) => fetch(url, { headers: { Accept: 'application/json' }, cache: 'no-store' })

const note = (message: string, extra = '') => `<p class="note" role="status">${message}</p>${extra}`

const entry = ({ title, driver, length, seconds, layout }: Card, i: number) => {
  const name = escapeText(title)
  // The diagram reads nothing but the road itself.
  const course = new Course(layout as Track)
  return `<article class="circuit">
    <button class="choice" data-action="community-view-${i}">${diagram(course).svg}
    <div><h3>${name}</h3><span>${escapeText(driver)}</span><span>${(length / 1000).toFixed(2)} km · ${clock(seconds)}</span></div></button>
    <button class="btn" data-action="community-drive-${i}" aria-label="Drive ${name}">${icon('Play')}Drive</button></article>`
}

/** Browses published circuits. Every drive asks the server again, so a withdrawn circuit never starts. */
export class CommunityLibrary {
  /** The link of the circuit being previewed from the list. */
  previewing: string | null = null
  private listing: Listing = { publications: [], page: 1, lastPage: 1 }
  private search = ''
  private number = 1
  private latest = 0
  private typing = 0

  constructor(
    private screen: Screen,
    private launch: (spec: EventSpec) => void
  ) {}

  show() {
    this.screen.view = 'community'
    this.previewing = null
    page(
      'Community',
      `<input class="search" type="search" maxlength="32" placeholder="Search by title" aria-label="Search by title" value="${escapeText(this.search)}">
      <div class="results" aria-live="polite"></div>`,
      'events community'
    )
    $<HTMLInputElement>('.community .search').addEventListener('input', (event) => {
      const value = (event.target as HTMLInputElement).value.trim()
      clearTimeout(this.typing)
      this.typing = window.setTimeout(() => {
        if (value === this.search) return
        this.search = value
        this.number = 1
        this.load()
      }, 250)
    })
    this.load()
  }

  withdrawn() {
    this.screen.view = 'shared'
    this.previewing = null
    page('Shared circuit', note(gone, btn('community', 'Browse circuits', 'Globe', 'btn primary')), 'setup')
  }

  action(id: string) {
    const [, verb, index] = id.split('-')
    if (!verb) return this.show()
    if (verb === 'retry') return void this.load()
    if (verb === 'newer' || verb === 'older') {
      this.number = this.listing.page + (verb === 'newer' ? -1 : 1)
      return void this.load()
    }
    const card = this.listing.publications[Number(index)]
    if (verb === 'view') void this.preview(card.url)
    if (verb === 'drive') void this.drive(card.url, true)
  }

  /** The preview is either a result from the list or the page behind a shared link. */
  drivePreview() {
    void this.drive(this.previewing ?? location.href, !!this.previewing)
  }

  private async load(): Promise<void> {
    this.render(note('Loading circuits…'))
    const url = new URL(session!.communityUrl!)
    url.searchParams.set('search', this.search)
    url.searchParams.set('page', String(this.number))
    const reply = await this.ask<Listing>(url.href)
    if (!reply) return
    if (!reply.body) {
      this.render(note(unreachable, btn('community-retry', 'Retry', 'RotateCcw')))
      return
    }
    this.listing = reply.body
    const { publications, page: current, lastPage } = this.listing
    this.number = current
    // Withdrawals can leave the page that was open past the end.
    if (current > lastPage) {
      this.number = lastPage
      return this.load()
    }
    if (!publications.length) {
      this.render(note(this.search ? 'No circuit has that title.' : 'No circuits have been published yet.'))
      return
    }
    const pager = `<nav class="pager">
      <button class="btn" data-action="community-newer" ${current === 1 ? 'disabled' : ''}>${icon('ChevronLeft')}Newer</button>
      <span>${current} of ${lastPage}</span>
      <button class="btn" data-action="community-older" ${current === lastPage ? 'disabled' : ''}>Older${icon('ChevronRight')}</button></nav>`
    this.render(publications.map(entry).join('') + (lastPage > 1 ? pager : ''))
  }

  private render(html: string) {
    const results = document.querySelector('.community .results')
    if (results) results.innerHTML = html
  }

  /** Resolves to nothing when the player moved on while the server was answering. */
  private async ask<T>(url: string) {
    const turn = ++this.latest
    const view = this.screen.view
    let status = 0
    let body: T | undefined
    try {
      const response = await request(url)
      status = response.status
      if (response.ok) body = await response.json()
    } catch {
      body = undefined
    }
    if (turn !== this.latest || view !== this.screen.view) return
    return { status, body }
  }

  private async fetchCircuit(url: string, fromList: boolean) {
    const reply = await this.ask<SharedCircuit>(url)
    if (!reply) return
    if (reply.body) return reply.body
    if (reply.status !== 404) {
      toast(unreachable)
      return
    }
    if (!fromList) return void this.withdrawn()
    this.show()
    toast(gone)
  }

  private async preview(url: string) {
    const circuit = await this.fetchCircuit(url, true)
    if (!circuit) return
    this.previewing = url
    this.screen.shared(circuit)
  }

  private async drive(url: string, fromList: boolean) {
    const circuit = await this.fetchCircuit(url, fromList)
    if (!circuit) return
    this.launch({
      mode: 'Time trial',
      track: circuit.track,
      laps: 3,
      opponents: 0,
      difficulty: 0,
      community: fromList,
    })
  }
}
