import { biomes, cars, clamp, paint, propNames, rims, type Track } from './types'
import { Course } from './course'
import { noDamage, readDamage, readParts, stockParts } from './parts'
const slot = 'apex-trackforge-v1'
/** Circuit limits shared by validation and piece placement, in meters unless noted. */
export const limits = {
  edge: 2500,
  height: 80,
  slope: 0.38,
  spacing: 9,
  loopSpan: 240,
  crossing: 5,
  overlap: 4.5,
  nodes: 120,
  length: 9000,
}
/** Road length along the node chords, plus the extra way around each loop. */
export function trackLength(points: Track['points']) {
  return points.reduce((length, p, i) => {
    const b = points[(i + 1) % points.length]
    return length + Math.hypot(p.x - b.x, p.z - b.z) + (p.type === 'loop' ? 141 : 0)
  }, 0)
}
export function inspectTrack(t: Track) {
  const valid = (n: number, min: number, max: number) => Number.isFinite(n) && n >= min && n <= max
  if (!t || typeof t.name !== 'string' || !t.name.trim() || t.name.length > 32)
    return 'Enter a name of up to 32 characters.'
  if (!Array.isArray(t.points) || t.points.length < 3 || t.points.length > limits.nodes)
    return 'Place 3 to 120 road nodes to close the circuit.'
  if (!Array.isArray(t.props) || t.props.length > 350) return 'Use at most 350 objects.'
  if (
    typeof t.biome !== 'string' ||
    !Object.hasOwn(biomes, t.biome) ||
    !['clear', 'rain', 'mist'].includes(t.weather) ||
    !['asphalt', 'concrete', 'gravel'].includes(t.surface) ||
    !valid(t.width, 7, 24) ||
    !valid(t.hour, 0, 24) ||
    !valid(t.scenery, 0, 1) ||
    !valid(t.terrain, 0, 1) ||
    typeof t.walls !== 'boolean' ||
    !Number.isInteger(t.start) ||
    !valid(t.start, 0, t.points.length - 1)
  )
    return 'Check track settings and the start node.'
  for (const [i, p] of t.points.entries()) {
    if (
      !p ||
      !valid(p.x, -limits.edge, limits.edge) ||
      !valid(p.z, -limits.edge, limits.edge) ||
      !valid(p.h, 0, limits.height) ||
      (p.w !== undefined && !valid(p.w, 7, 24)) ||
      p.type === null ||
      !['road', 'jump', 'bridge', 'tunnel', 'loop'].includes(p.type ?? 'road') ||
      (p.sharp !== undefined && typeof p.sharp !== 'boolean')
    )
      return 'Invalid road node ' + (i + 1) + '.'
    const b = t.points[(i + 1) % t.points.length]
    if (!b) return 'Missing road node.'
    const span = Math.hypot(p.x - b.x, p.z - b.z)
    if (p.type === 'loop' && (span < limits.loopSpan || p.h !== b.h))
      return 'Loop after node ' + (i + 1) + ' needs a level section of at least 240 m.'
    if (span < limits.spacing)
      return 'Separate nodes ' + (i + 1) + ' and ' + (((i + 1) % t.points.length) + 1) + ' by at least 9 m.'
    if (Math.abs(p.h - b.h) > span * limits.slope) return 'Reduce the slope after node ' + (i + 1) + '.'
  }
  const length = trackLength(t.points)
  if (length < 95 || length > limits.length) return 'Track length must be between 95 m and 9 km.'
  if (
    t.props.some(
      (o) =>
        !o ||
        typeof o.kind !== 'string' ||
        !Object.hasOwn(propNames, o.kind) ||
        !valid(o.x, -2500, 2500) ||
        !valid(o.z, -2500, 2500) ||
        !valid(o.h, -5, 100) ||
        !valid(o.yaw, -100, 100) ||
        !valid(o.scale, 0.25, 4)
    )
  )
    return 'An object is outside the editing limits.'
  const c = new Course(t)
  // Test non-neighboring pieces at roughly three-meter intervals.
  const cells = new Map<string, typeof c.samples>()
  for (let i = 0; i < c.samples.length; i += 2) {
    const a = c.samples[i],
      x = Math.floor(a.x / 6),
      z = Math.floor(a.z / 6)
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++) {
        for (const b of cells.get(x + dx + ',' + (z + dz)) ?? []) {
          const arc = a.s - b.s
          if (
            arc > 25 &&
            c.length - arc > 25 &&
            Math.abs(a.y - b.y) < limits.crossing &&
            Math.hypot(a.x - b.x, a.z - b.z) < limits.overlap
          )
            return (
              'Roads overlap near node ' + (a.index + 1) + '. Separate them or raise one by at least 5 m.'
            )
        }
      }
    const key = x + ',' + z
    if (!cells.has(key)) cells.set(key, [])
    cells.get(key)!.push(a)
  }
  for (const o of t.props)
    if (o.kind === 'checkpoint') {
      const a = c.nearest(o.x, o.z, o.h)
      if (a.loop !== undefined) return 'Place checkpoints outside the loop.'
      if (Math.hypot(a.x - o.x, a.z - o.z) > a.width * 0.5) return 'Move the checkpoint onto the road.'
    }
  return ''
}
export function readTrack(json: string): Track {
  if (json.length > 256000) throw Error('Track exceeds the 256 KB limit.')
  let track: Track
  try {
    track = JSON.parse(json)
  } catch {
    throw Error('Select a Trackforge JSON file.')
  }
  const error = inspectTrack(track)
  if (error) throw Error(error)
  // A shared file must not point a save at somebody's account circuit.
  delete track.cloud
  return track
}
const base = {
  driver: 'Player 01',
  credits: 12500,
  stars: 0,
  car: 0,
  colors: [0, 1, 2],
  wheels: [0, 1, 2],
  parts: cars.map(() => stockParts()),
  damage: cars.map(() => noDamage()),
  pb: {} as Record<string, number>,
  tracks: [] as Track[],
  career: [0, 0, 0, 0, 0],
  quality: 2,
  volume: 0.65,
  music: 0.38,
  mute: false,
  units: 'km/h',
  camera: 0,
  cycle: false,
}
export function decodeProfile(json: string) {
  const defaults = structuredClone(base)
  try {
    // Keep the original storage key. The first release stored a single stage per car.
    const { upgrades, ...data } = JSON.parse(json)
    const p: typeof base = { ...defaults, ...data }
    p.parts = cars.map((_, i) => readParts(data.parts?.[i], upgrades?.[i]))
    p.damage = cars.map((_, i) => readDamage(data.damage?.[i]))
    p.credits = Number.isFinite(p.credits) ? Math.max(0, Math.floor(p.credits)) : base.credits
    p.tracks = Array.isArray(p.tracks) ? p.tracks.filter((t) => !inspectTrack(t)) : []
    p.career = base.career.map((_, i) => (Number.isInteger(data.career?.[i]) ? data.career[i] : 0))
    p.car = clamp(Math.round(+p.car || 0), 0, cars.length - 1)
    if (p.car === 2 && p.career[0] !== 1) p.car = 0
    p.colors = cars.map((_, i) => (paint[p.colors?.[i]] ? p.colors[i] : 0))
    p.wheels = cars.map((_, i) => (rims[p.wheels?.[i]] ? p.wheels[i] : 0))
    return p
  } catch {
    return defaults
  }
}
function getProfile() {
  try {
    if (typeof window !== 'undefined') return decodeProfile(localStorage.getItem(slot) ?? '{}')
  } catch {
    // Storage can be disabled for local files.
  }
  return structuredClone(base)
}
export type Profile = typeof base
export const stockProfile = () => decodeProfile('{}')
export const profile = getProfile()
let write = (data: Profile) => localStorage.setItem(slot, JSON.stringify(data))
export function writeSavesWith(next: typeof write) {
  write = next
}
export const unlocked = (i: number) => i !== 2 || profile.career[0] === 1
export function save() {
  try {
    write(profile)
    return true
  } catch {
    window.dispatchEvent(new CustomEvent('storageError'))
    return false
  }
}
export function recordKey(t: Track) {
  const str = JSON.stringify([t.points, t.width, t.surface, t.start, t.weather, t.walls, t.props])
  let h = 0
  for (let i = 0; i < str.length; i++) h = (Math.imul(31, h) + str.charCodeAt(i)) | 0
  return t.name + '_' + h
}
export function escapeText(s: string) {
  return s.replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';')
}
