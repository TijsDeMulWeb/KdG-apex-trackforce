export type Biome = 'circuit' | 'coast' | 'forest' | 'desert' | 'city'
export type Point = {
  x: number
  z: number
  h: number
  w?: number
  sharp?: boolean
  type?: 'road' | 'bridge' | 'tunnel' | 'jump' | 'loop'
}
export type PropKind =
  'tree' | 'building' | 'barrier' | 'stand' | 'pit' | 'light' | 'advert' | 'sign' | 'rock' | 'checkpoint'
export type Prop = { x: number; z: number; h: number; kind: PropKind; yaw: number; scale: number }
export type Track = {
  name: string
  biome: Biome
  weather: 'clear' | 'rain' | 'mist'
  hour: number
  surface: 'asphalt' | 'gravel' | 'concrete'
  width: number
  walls: boolean
  scenery: number
  terrain: number
  points: Point[]
  props: Prop[]
  start: number
  /** Set on a device copy that is meant for the account and has not arrived there yet. */
  cloud?: { id?: number; revision?: number }
}
export const cars = [
  { name: 'Veloce R', category: 'Supercar', top: 318, accel: 3.1, grip: 1.04 },
  { name: 'Strada GT', category: 'Sport', top: 277, accel: 4.2, grip: 1.12 },
  { name: 'Vortex RS', category: 'Hypercar', top: 354, accel: 2.6, grip: 1.17 },
]
export const biomes: Record<Biome, string> = {
  circuit: 'Alpine Circuit',
  coast: 'Pacific Coast',
  forest: 'Pine Valley',
  desert: 'Red Canyon',
  city: 'Metro District',
}
export const propNames: Record<PropKind, string> = {
  tree: 'Tree',
  building: 'Tower',
  barrier: 'Barrier',
  stand: 'Grandstand',
  pit: 'Pit garage',
  light: 'Light',
  advert: 'Ad board',
  sign: 'Sign',
  rock: 'Boulder',
  checkpoint: 'Checkpoint',
}
export const paint = ['#ff5205', '#f7f6ec', '#f2b809', '#df112d', '#179af4', '#287f6e', '#838ea2', '#131722']
export const rims = ['#212327', '#b6c0c6', '#c08742', '#eeeae2']
export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
export const mod = (a: number, n: number) => ((a % n) + n) % n
export const pad = (n: number) => String(n).padStart(2, '0')
export function clock(t: number) {
  if (!t || t < 0) return '00:00.000'
  const ms = Math.floor(t * 1000)
  return (
    pad(Math.floor(ms / 60000)) +
    ':' +
    pad(Math.floor(ms / 1000) % 60) +
    '.' +
    String(ms % 1000).padStart(3, '0')
  )
}
