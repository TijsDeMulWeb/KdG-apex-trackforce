import { clock } from '../types'
import { money } from '../ui'

type Results = {
  raceTime: number
  laps: number[]
  previousBest: number
  credits: number
  xp: number
  repair: number
}

const row = (key: string, label: string, value: string) =>
  `<div data-row="${key}"><span>${label}</span><b>${value}</b></div>`

export function breakdown({ raceTime, laps, previousBest, credits, xp, repair }: Results) {
  const fastest = laps.indexOf(Math.min(...laps))
  const lapRows = laps.map((time, i) => {
    const mark = laps.length > 1 && i === fastest ? ' <small>Fastest</small>' : ''
    return row('lap-' + (i + 1), 'Lap ' + (i + 1) + mark, clock(time))
  })
  return `<div class="results">
    ${row('race', 'Race time', clock(raceTime))}
    ${lapRows.join('')}
    ${row('previous', 'Previous best', previousBest ? clock(previousBest) : 'None yet')}
    ${row('credits', 'Credits earned', money(credits))}
    ${row('xp', 'XP earned', '+' + xp)}
    ${repair ? row('repair', 'Repair estimate', money(repair)) : ''}
  </div>`
}
