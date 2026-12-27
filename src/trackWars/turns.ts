import type { EventSpec } from '../race'
import type { Match } from './match'

/** Every turn uses this car without upgrades or damage. */
const car = 0

export function turnEvent(match: Match, done: (time: number | null) => void): EventSpec {
  return {
    mode: 'Track Wars',
    track: match.circuit.track,
    laps: 1,
    opponents: 0,
    difficulty: 0,
    turn: { driver: match.name, round: match.round, car, target: match.target, done },
  }
}
