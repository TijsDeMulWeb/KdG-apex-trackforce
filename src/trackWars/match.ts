import { starterCircuit, type Circuit, type Extension } from './circuit'
import { drawExtensions, type Random } from './draft'
import { proposeBarriers, withBarrier, type Hazard } from './hazards'
import { scoreRound, type Result, type Turn } from './scoring'

export const rounds = 5
export type Phase = 'build' | 'barrier' | 'drive' | 'scores' | 'final'

/** One match on one device. Nothing here is stored or touches the driver profile. */
export class Match {
  round = 1
  phase: Phase = 'build'
  circuit: Circuit = starterCircuit()
  offers: Extension[]
  /** Places for a barrier on the piece that was just built. */
  hazards: Hazard[] = []
  results: Result[] = []
  /** Points per round, by player. */
  readonly history: number[][] = []
  readonly totals: number[]
  private turn = 0
  private turns: Turn[] = []

  constructor(
    readonly names: readonly string[],
    private random: Random = Math.random
  ) {
    this.totals = names.map(() => 0)
    this.offers = this.draw()
  }
  /** The player who builds or drives now. The first one moves up a seat every round. */
  get player() {
    return (this.round - 1 + this.turn) % this.names.length
  }
  get name() {
    return this.names[this.player]
  }
  /** Counts the pieces of the whole match, starting at 1. */
  get piece() {
    return (this.round - 1) * this.names.length + this.turn + 1
  }
  get pieces() {
    return rounds * this.names.length
  }
  /** Fastest time of this round so far, or 0. */
  get target() {
    const times = this.turns.flatMap(({ time }) => (time === null ? [] : [time]))
    return times.length ? Math.min(...times) : 0
  }
  get winners() {
    const best = Math.max(...this.totals)
    return best ? this.names.flatMap((_, player) => (this.totals[player] === best ? [player] : [])) : []
  }

  place(offer: Extension) {
    if (this.phase !== 'build' || !this.offers.includes(offer)) return
    this.circuit = offer.circuit
    this.offers = []
    this.hazards = proposeBarriers(this.circuit, offer.placement.from)
    this.phase = 'barrier'
  }
  block(hazard: Hazard) {
    if (this.phase !== 'barrier' || !this.hazards.includes(hazard) || hazard.problem) return
    this.circuit = withBarrier(this.circuit, hazard.barrier)
    this.endBuild()
  }
  skip() {
    if (this.phase === 'barrier') this.endBuild()
  }
  finishTurn(time: number | null) {
    if (this.phase !== 'drive') return
    this.turns.push({ player: this.player, time })
    if (!this.lastTurn()) return
    this.phase = 'scores'
    this.results = scoreRound(this.turns)
    const points = this.names.map((_, player) => this.results.find((r) => r.player === player)!.points)
    points.forEach((earned, player) => (this.totals[player] += earned))
    this.history.push(points)
  }
  advance() {
    if (this.phase !== 'scores') return
    if (this.round === rounds) {
      this.phase = 'final'
      return
    }
    this.round++
    this.turns = []
    this.phase = 'build'
    this.offers = this.draw()
  }
  rematch() {
    return new Match(this.names, this.random)
  }

  private endBuild() {
    this.hazards = []
    if (this.lastTurn()) this.phase = 'drive'
    else {
      this.phase = 'build'
      this.offers = this.draw()
    }
  }
  private lastTurn() {
    this.turn = (this.turn + 1) % this.names.length
    return this.turn === 0
  }
  private draw() {
    return drawExtensions(this.circuit, this.pieces - this.piece, this.random)
  }
}
