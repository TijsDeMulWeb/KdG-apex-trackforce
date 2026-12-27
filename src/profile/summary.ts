import type { Profile } from '../save'

export const careerEvents = [
  'Summit Sprint',
  'Strada Series',
  'Cedar Challenge',
  'Canyon Cup',
  'Midnight Finale',
]

const xpPerLevel = 1000

export type MilestoneId = 'record' | 'win' | 'champion'
export type Milestone = { id: MilestoneId; title: string; condition: string; earned: boolean }

export function levelProgress(stars: number) {
  const xp = Number.isFinite(stars) ? Math.max(0, Math.floor(stars)) : 0
  const into = xp % xpPerLevel
  return {
    level: 1 + Math.floor(xp / xpPerLevel),
    xp,
    percent: (into * 100) / xpPerLevel,
    remaining: xpPerLevel - into,
  }
}

/** Everything here follows from the saved results, so there is no second ledger to keep in step. */
export function driverSummary({ stars, career, pb }: Profile) {
  const events = careerEvents.map((name, i) => ({ name, place: career[i] || 0, won: career[i] === 1 }))
  const wins = events.filter((event) => event.won).length
  const records = Object.values(pb ?? {}).filter((time) => time > 0).length
  const milestones: Milestone[] = [
    { id: 'record', title: 'Personal best', condition: 'Set your first lap record', earned: records > 0 },
    { id: 'win', title: 'First victory', condition: 'Win a career event', earned: wins > 0 },
    {
      id: 'champion',
      title: 'Champion',
      condition: `Win all ${events.length} career events (${wins} of ${events.length})`,
      earned: wins === events.length,
    },
  ]
  return { ...levelProgress(stars), events, wins, records, milestones }
}

export const earnedMilestones = (profile: Profile) =>
  driverSummary(profile)
    .milestones.filter((milestone) => milestone.earned)
    .map((milestone) => milestone.id)

export const newMilestones = (held: MilestoneId[], profile: Profile) =>
  driverSummary(profile).milestones.filter((milestone) => milestone.earned && !held.includes(milestone.id))
