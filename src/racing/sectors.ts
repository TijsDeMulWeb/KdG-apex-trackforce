export type Split = {
  sector: number
  time: number
  /** Seconds against the fastest clean lap. Null until there is one. */
  delta: number | null
  recovered: boolean
}

/** Distances of the timing gates that every lap gets, about 155 m apart. */
export function spreadGates(length: number) {
  const sectors = Math.max(4, Math.min(24, Math.round(length / 155)))
  return Array.from({ length: sectors - 1 }, (_, i) => ((i + 1) * length) / sectors)
}

/** Indexes of the two distinct gates that close sectors one and two. */
export function sectorGates(gates: number[], length: number): [number, number] {
  const nearest = (target: number, from: number, to: number) => {
    let best = from
    for (let i = from + 1; i < to; i++)
      if (Math.abs(gates[i] - target) < Math.abs(gates[best] - target)) best = i
    return best
  }
  const first = nearest(length / 3, 0, gates.length - 1)
  return [first, nearest((2 * length) / 3, first + 1, gates.length)]
}

const duration = (marks: number[], sector: number) => marks[sector] - (sector ? marks[sector - 1] : 0)

/** Splits of one driving session, measured from the start of each lap. */
export class Sectors {
  latest: Split | null = null
  private marks: number[] = []
  private reference: number[] | null = null
  private recovered = false

  constructor(readonly gates: [number, number]) {}

  passGate(gate: number, elapsed: number) {
    const sector = this.gates.indexOf(gate)
    if (sector >= 0) this.mark(sector, elapsed)
  }

  finishLap(elapsed: number) {
    this.mark(2, elapsed)
    if (!this.recovered && (!this.reference || elapsed < this.reference[2])) this.reference = this.marks
    this.marks = []
    this.recovered = false
  }

  recover() {
    this.recovered = true
  }

  private mark(index: number, elapsed: number) {
    this.marks[index] = elapsed
    const time = duration(this.marks, index)
    this.latest = {
      sector: index + 1,
      time,
      delta: this.reference ? time - duration(this.reference, index) : null,
      recovered: this.recovered,
    }
  }
}
