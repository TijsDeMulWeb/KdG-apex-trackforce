/** A null time is a retired turn. */
export type Turn = { player: number; time: number | null }
/** Place 0 is a retired turn. */
export type Result = Turn & { place: number; points: number }

const awards = [5, 3, 2, 1]
// Times that read the same on the clock are a tie.
const milliseconds = (time: number) => Math.floor(time * 1000)

/** Results from first to last. Tied players all get the points of the place they share. */
export function scoreRound(turns: Turn[]): Result[] {
  const finished = turns.flatMap(({ time }) => (time === null ? [] : [milliseconds(time)]))
  return turns
    .map((turn) => {
      if (turn.time === null) return { ...turn, place: 0, points: 0 }
      const own = milliseconds(turn.time)
      const place = 1 + finished.filter((time) => time < own).length
      return { ...turn, place, points: awards[place - 1] ?? 0 }
    })
    .sort((a, b) => (a.place || Infinity) - (b.place || Infinity) || 0)
}
