import { critical, estimate } from '../parts'
import { careerEvents, levelProgress } from '../profile/summary'
import type { EventSpec } from '../race'
import type { Profile } from '../save'
import { tracks } from '../tracks'
import { cars } from '../types'

export const difficulty = { 0: 'Club', 1: 'Pro', 2: 'Elite' }

export const careerSpec = (i: number): EventSpec => ({
  track: tracks[i],
  mode: 'Career',
  laps: [1, 1, 2, 2, 3][i],
  opponents: i + 2,
  difficulty: [0, 0, 1, 1, 2][i],
  round: i,
})

export const quickRace = (): EventSpec => ({
  mode: 'Quick race',
  track: tracks[0],
  opponents: 3,
  difficulty: 0,
  laps: 1,
})

export const laps = (count: number) => `${count} lap${count === 1 ? '' : 's'}`

function featured({ stars, career, pb }: Profile) {
  if (!stars && !career.some(Boolean) && !Object.keys(pb ?? {}).length) {
    const { track, laps: count, opponents } = quickRace()
    return {
      action: 'quick',
      kicker: 'Your first race',
      title: 'Quick race',
      detail: `${track.name} · ${laps(count)} · ${opponents} rivals`,
    }
  }
  // The first event without a victory always has every event before it won, so it is unlocked.
  const i = careerEvents.findIndex((_, event) => career[event] !== 1)
  if (i === -1) {
    return {
      action: 'trial',
      kicker: 'Champion',
      title: 'Time trial',
      detail: `${tracks[0].name} · ${laps(3)} · Set a personal best`,
    }
  }
  const spec = careerSpec(i)
  return {
    action: `event-${i}`,
    kicker: `Next career event · ${i + 1} of ${careerEvents.length}`,
    title: careerEvents[i],
    detail: `${spec.track.name} · ${laps(spec.laps)} · ${difficulty[spec.difficulty as 0 | 1 | 2]}`,
  }
}

function carCondition({ car, damage }: Profile) {
  const { name } = cars[car]
  const worn = damage[car]
  if (critical(worn)) {
    const cost = estimate(worn, true).toLocaleString('en-US')
    return { condition: 'immobilized', car: `${name} · Repair required, CR ${cost}` } as const
  }
  const cost = estimate(worn)
  if (cost) {
    return {
      condition: 'worn',
      car: `${name} · Damaged, CR ${cost.toLocaleString('en-US')} to repair`,
    } as const
  }
  return { condition: 'ready', car: `${name} · No damage` } as const
}

export function nextEvent(profile: Profile) {
  const wins = profile.career.filter((place) => place === 1).length
  return {
    ...featured(profile),
    ...carCondition(profile),
    progress: `Level ${levelProgress(profile.stars).level} · ${wins} of ${careerEvents.length} career wins`,
  }
}
