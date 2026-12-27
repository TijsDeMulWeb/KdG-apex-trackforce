import type { Engine } from '../engine'
import type { Input } from '../input'
import type { EventSpec } from '../race'
import { toast, ui } from '../ui'
import type { Extension } from './circuit'
import type { Hazard } from './hazards'
import { Match } from './match'
import { Overview } from './overview'
import {
  barrierScreen,
  draftScreen,
  finalScreen,
  handoffScreen,
  leaveScreen,
  nameLength,
  scoresScreen,
  seats,
  setupScreen,
} from './screens'
import { turnEvent } from './turns'
import './trackWars.css'

const seatName = (seat: number) => 'Player ' + (seat + 1)

/** Runs the screens of a match. Between turns `show` draws whatever the match waits for. */
export class TrackWars {
  active = false
  private match?: Match
  private picked = 0
  private shownOffers?: Extension[]
  private shownHazards?: Hazard[]
  private count = seats[0]
  private names = Array.from({ length: Math.max(...seats) }, (_, seat) => seatName(seat))
  private overview: Overview

  constructor(
    private engine: Engine,
    private input: Input,
    private drive: (event: EventSpec) => void,
    private exit: () => void
  ) {
    this.overview = new Overview(engine)
    // Walking through the cards with keys or a gamepad previews them.
    ui.addEventListener('focusin', (ev) => {
      const id = (ev.target as HTMLElement).dataset.action
      if (this.active && /^wars-(pick|side)-/.test(id ?? '')) this.pick(Number(id!.split('-')[2]))
    })
  }
  open() {
    this.active = true
    this.match = undefined
    this.show()
  }
  show() {
    const { match } = this
    if (!match) {
      ui.innerHTML = setupScreen(this.names, this.count)
      return
    }
    if (match.phase === 'build') this.draft(match)
    else if (match.phase === 'barrier') this.barrier(match)
    else if (match.phase === 'drive') {
      if (this.overview.active) this.overview.standing(match.circuit)
      this.input.handOver()
      ui.innerHTML = handoffScreen(match)
    } else ui.innerHTML = match.phase === 'scores' ? scoresScreen(match) : finalScreen(match)
  }
  action(id: string) {
    const { match } = this
    const [, verb, value] = id.split('-')
    if (id === 'back') this.back()
    else if (verb === 'exit') this.leave()
    else if (verb === 'stay') this.show()
    else if (!match) this.setup(verb, Number(value))
    else if (verb === 'pick' || verb === 'side') this.pick(Number(value))
    else if (verb === 'block') {
      match.block(match.hazards[this.picked])
      this.show()
    } else if (verb === 'skip') {
      match.skip()
      this.show()
    } else if (verb === 'place') {
      match.place(match.offers[this.picked])
      this.show()
    } else if (verb === 'ready' && match.phase === 'drive') this.ready(match)
    else if (verb === 'next') {
      match.advance()
      this.show()
    } else if (verb === 'rematch') this.start(match.rematch())
  }

  private setup(verb: string, value: number) {
    this.readNames()
    if (verb === 'count') {
      this.count = value
      this.show()
    } else if (verb === 'start') {
      const names = this.names.slice(0, this.count)
      if (new Set(names.map((name) => name.toLowerCase())).size < names.length)
        toast('Give every player a different name.')
      else this.start(new Match(names))
    }
  }
  private readNames() {
    for (const input of ui.querySelectorAll<HTMLInputElement>('[data-player]')) {
      const seat = Number(input.dataset.player)
      this.names[seat] = input.value.trim().slice(0, nameLength) || seatName(seat)
    }
  }
  private start(match: Match) {
    this.match = match
    this.show()
  }
  private draft(match: Match) {
    if (this.shownOffers !== match.offers || !this.overview.active) {
      this.shownOffers = match.offers
      this.picked = 0
      this.overview.open(match.circuit.track, match.offers)
    }
    ui.innerHTML = draftScreen(match, this.picked)
    this.overview.show(match.offers[this.picked])
  }
  private barrier(match: Match) {
    if (this.shownHazards !== match.hazards || !this.overview.active) {
      this.shownHazards = match.hazards
      this.picked = Math.max(
        0,
        match.hazards.findIndex((hazard) => !hazard.problem)
      )
      this.overview.openBarriers(match.circuit, match.hazards)
    }
    ui.innerHTML = barrierScreen(match, this.picked)
    this.overview.showBarrier(match.hazards[this.picked])
  }
  private pick(index: number) {
    const { match } = this
    const offer = match?.offers[index],
      hazard = match?.hazards[index]
    if ((!offer && !hazard) || index === this.picked) return
    this.picked = index
    ui.querySelectorAll('.choice').forEach((card, i) => {
      card.classList.toggle('lead', i === index)
      card.setAttribute('aria-pressed', String(i === index))
    })
    if (offer) this.overview.show(offer)
    if (hazard) {
      ui.querySelector<HTMLButtonElement>('[data-action="wars-block"]')!.disabled = !!hazard.problem
      this.overview.showBarrier(hazard)
    }
  }
  private ready(match: Match) {
    this.overview.close()
    this.drive(
      turnEvent(match, (time) => {
        match.finishTurn(time)
        this.show()
      })
    )
  }
  private back() {
    if (!this.match || this.match.phase === 'final') this.leave()
    else if (ui.querySelector('.leave')) this.show()
    else ui.innerHTML = leaveScreen()
  }
  private leave() {
    this.overview.close()
    this.active = false
    this.match = this.shownOffers = this.shownHazards = undefined
    this.exit()
  }
}
