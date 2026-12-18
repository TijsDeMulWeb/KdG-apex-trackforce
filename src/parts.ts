import { clamp } from './types'

export const prices = {
  engine: [5500, 10000, 16000],
  turbo: [4250, 8500, 13500],
  tires: [3200, 6100, 9500],
  gearbox: [2800, 5400, 8300],
  brakes: [2150, 4200, 6500],
  suspension: [2650, 5200, 8100],
  nitro: [3500, 6700, 10500],
} as const
const rebuild = { body: 1250, engine: 1850, tires: 650, suspension: 1050 }
export type Part = keyof typeof prices
export type Component = keyof typeof rebuild
export type Upgrades = Record<Part, number>
export const tireKeys = ['tireFL', 'tireFR', 'tireRL', 'tireRR'] as const
export const springKeys = ['springFL', 'springFR', 'springRL', 'springRR'] as const
export type Damage = Record<
  Component | 'front' | 'rear' | 'left' | 'right' | (typeof tireKeys)[number] | (typeof springKeys)[number],
  number
>
export const parts = Object.keys(prices) as Part[]
export const components = Object.keys(rebuild) as Component[]
export const stockParts = (engine = 0): Upgrades => ({
  engine,
  turbo: 0,
  tires: 0,
  gearbox: 0,
  brakes: 0,
  suspension: 0,
  nitro: 0,
})
export const noDamage = (): Damage => ({
  body: 0,
  engine: 0,
  tires: 0,
  suspension: 0,
  front: 0,
  rear: 0,
  left: 0,
  right: 0,
  tireFL: 0,
  tireFR: 0,
  tireRL: 0,
  tireRR: 0,
  springFL: 0,
  springFR: 0,
  springRL: 0,
  springRR: 0,
})
export const nitroSeconds = (p: Upgrades) => 4 + p.nitro * 1.5
export const limit = (k: Component) => (k === 'body' ? 0.85 : 0.7)
export const critical = (d: Damage) => components.some((k) => d[k] >= limit(k))
export const percent = (v: number) => (v > 0 && v < 0.01 ? '<1%' : Math.floor(v * 100 + 1e-8) + '%')
export const damageKeys = Object.keys(noDamage()) as (keyof Damage)[]
export const worst = (d: Damage) => components.reduce((a, b) => (d[b] / limit(b) > d[a] / limit(a) ? b : a))

function bounded(n: unknown, max: number) {
  return typeof n === 'number' && Number.isFinite(n) ? clamp(n, 0, max) : 0
}
export function readParts(data: Partial<Upgrades> | undefined, previous: number) {
  const values = stockParts()
  for (const k of parts) values[k] = Math.floor(bounded(data?.[k] ?? (k === 'engine' ? previous : 0), 3))
  return values
}
export function readDamage(data?: Partial<Damage>) {
  const d = noDamage()
  for (const key of damageKeys) d[key] = bounded(data?.[key], 1)
  return d
}

export function repairCost(d: Damage, k: Component) {
  return Math.ceil((d[k] * rebuild[k]) / 10) * 10
}
export const estimate = (d: Damage, requiredOnly = false) =>
  components.reduce((sum, k) => sum + (requiredOnly && d[k] < limit(k) ? 0 : repairCost(d, k)), 0)

export function repaired(d: Damage, k: Component | 'all'): Damage {
  if (k === 'all') return noDamage()
  const next = { ...d, [k]: 0 }
  if (k === 'body') next.front = next.rear = next.left = next.right = 0
  if (k === 'tires') for (const key of tireKeys) next[key] = 0
  if (k === 'suspension') for (const key of springKeys) next[key] = 0
  return next
}

// A stranded driver can always make one car roadworthy. Damage short of the start
// limit still requires regular repairs, and this service never awards credits.
export function roadside(d: Damage): Damage {
  const next = { ...d }
  for (const key of components) if (next[key] >= limit(key)) next[key] = 0.4
  if (next.body < d.body) {
    for (const dir of ['front', 'rear', 'left', 'right'] as const) next[dir] *= next.body / d.body
  }
  if (next.tires < d.tires) for (const k of tireKeys) next[k] *= next.tires / d.tires
  if (next.suspension < d.suspension) for (const k of springKeys) next[k] *= next.suspension / d.suspension
  return next
}
