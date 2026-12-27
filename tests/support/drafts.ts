import type { Extension } from '../../src/trackWars/circuit'
import type { Random } from '../../src/trackWars/draft'

/** Mulberry32. The same seed always gives the same draft. */
export function seeded(seed: number): Random {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const size = (offer: Extension) => offer.placement.course!.length
/** Ways to pick a card. All but the first try to wear out the map or the rules. */
export const habits: Record<string, (offers: Extension[], random: Random) => Extension> = {
  random: (offers, random) => offers[Math.floor(random() * offers.length)],
  longest: (offers) => offers.reduce((a, b) => (size(b) > size(a) ? b : a)),
  ramps: (offers) => offers.find((o) => o.id === 'climb' || o.id === 'descent') ?? offers[0],
  bends: (offers) => offers.find((o) => o.id === 'left' || o.id === 'right') ?? offers[0],
  sideways: (offers) =>
    offers.find((o) => Math.abs(o.circuit.built.points.at(-1)!.x) > 400 && o.id === 'climb') ??
    offers.reduce((a, b) => (b.circuit.built.points.at(-1)!.x > a.circuit.built.points.at(-1)!.x ? b : a)),
}
