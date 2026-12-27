import { extend, type Circuit, type DraftPiece, type Extension } from './circuit'

export const choices = 3
const deck: DraftPiece[] = ['left', 'straight', 'right', 'climb', 'descent', 'jump', 'loop']
/** Always fits: it moves the exit away from the built road without turning or climbing. */
const presetPiece: DraftPiece = 'straight'

export type Random = () => number

export function shuffle<T>(items: readonly T[], random: Random): T[] {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

/**
 * Up to three different pieces that fit the marked build section. `remaining` counts the
 * pieces still to come in this match, so an early draw cannot use up their room.
 */
export function drawExtensions(circuit: Circuit, remaining: number, random: Random): Extension[] {
  const offers: Extension[] = []
  for (const id of shuffle(deck, random)) {
    const offer = extend(circuit, id, remaining)
    if (offer) offers.push(offer)
    if (offers.length === choices) return offers
  }
  if (offers.length) return offers
  const preset = extend(circuit, presetPiece)
  return preset ? [{ ...preset, preset: true }] : []
}
