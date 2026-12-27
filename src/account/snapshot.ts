import { damageKeys, parts, type Damage, type Upgrades } from '../parts'
import { stockProfile, type Profile } from '../save'
import { clamp } from '../types'

export type Progress = {
  credits: number
  xp: number
  car: number
  cars: { paint: number; rim: number; parts: Upgrades; damage: Damage }[]
  career: number[]
  bests: { track: string; time: number }[]
}

const whole = (n: unknown, max: number) => (Number.isFinite(n) ? clamp(Math.floor(n as number), 0, max) : 0)
// The database keeps 14 significant digits, so more would never compare equal again.
const exact = (n: number) => Math.round(n * 1e6) / 1e6

export function toProgress(profile: Profile): Progress {
  return {
    credits: whole(profile.credits, 1e9),
    xp: whole(profile.stars, 1e9),
    car: whole(profile.car, 2),
    cars: profile.parts.map((fitted, i) => ({
      paint: whole(profile.colors[i], 7),
      rim: whole(profile.wheels[i], 3),
      parts: Object.fromEntries(parts.map((k) => [k, whole(fitted[k], 3)])) as Upgrades,
      damage: Object.fromEntries(
        damageKeys.map((k) => [k, exact(clamp(profile.damage[i][k] || 0, 0, 1))])
      ) as Damage,
    })),
    career: profile.career.map((place) => whole(place, 8)),
    bests: Object.entries(profile.pb)
      .filter(([track, time]) => track.length <= 64 && typeof time === 'number' && time <= 86400)
      .map(([track, time]) => ({ track, time: exact(time) }))
      .filter(({ track, time }) => track && time > 0)
      .slice(-500)
      .sort((a, b) => (a.track < b.track ? -1 : 1)),
  }
}

/** Device settings, driver name and circuits stay those of the given profile. */
export function withProgress(profile: Profile, progress: Progress): Profile {
  return {
    ...structuredClone(profile),
    credits: progress.credits,
    stars: progress.xp,
    car: progress.car,
    colors: progress.cars.map((car) => car.paint),
    wheels: progress.cars.map((car) => car.rim),
    parts: progress.cars.map((car) => ({ ...car.parts })),
    damage: progress.cars.map((car) => ({ ...car.damage })),
    career: [...progress.career],
    pb: Object.fromEntries(progress.bests.map((best) => [best.track, best.time])),
  }
}

export const encode = (progress: Progress) =>
  JSON.stringify(toProgress(withProgress(stockProfile(), progress)))
