import { Vector3 } from 'three'
import type { Course, Sample } from './course'
import { hash } from './ground'
import type { Track } from './types'

type Pavilion = { kind: 'pit' | 'stand'; p: Sample; x: number; z: number; yaw: number; width: number }
type Plant = {
  kind: string
  x: number
  y: number
  z: number
  yaw: number
  girth: number
  scale: number
  brightness: number
}

export function offset(p: Sample, d: number, h = 0) {
  return new Vector3(p.x - d * p.dz, p.y + h, p.z + d * p.dx)
}

/** Distance from the nearest edge of the road. */
export const roadClearance = (path: Course) => (x: number, z: number) => {
  const p = path.nearest(x, z)
  return Math.hypot(p.x - x, p.z - z) - p.width * 0.5
}

export const standsClear = (structures: Pavilion[]) => (x: number, z: number, r: number) =>
  !structures.some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < (o.width * 0.5 + r) ** 2)

/** Pit garage and grandstands along the start straight. */
export function pavilions({ biome, scenery }: Track, path: Course) {
  const structures: Pavilion[] = []
  if (biome !== 'circuit' || path.length <= 264 || scenery <= 0.15) return structures
  const clearance = roadClearance(path),
    clear = standsClear(structures)
  const add = (s: number, kind: Pavilion['kind']) => {
    const p = path.at(s)
    if (p.type !== 'road' || Math.abs(p.grade) > 0.03) return
    const width = kind === 'pit' ? 30 : 24
    const { x, z } = offset(p, -(p.width * 0.5 + 12.6))
    for (const test of [-width * 0.5, 0, width * 0.5]) {
      if (clearance(x + p.dx * test, z + p.dz * test) < 10) return
      if (!clear(x + p.dx * test, z + p.dz * test, 2)) return
    }
    structures.push({ kind, p, x, z, yaw: Math.atan2(-p.dz, p.dx), width })
  }
  add(53, 'pit')
  add(81.5, 'stand')
  add(106, 'stand')
  if (scenery > 0.5) {
    add(130.5, 'stand')
    add(path.length * 0.56, 'stand')
  }
  return structures
}

/** Trees, bushes and rocks close to the road. */
export function plants(
  { biome, scenery }: Track,
  path: Course,
  height: (x: number, z: number) => number,
  structures: Pavilion[],
  editor: boolean
) {
  const found: Plant[] = []
  if (!scenery || biome === 'city') return found
  const forest = biome === 'forest',
    circuit = biome === 'circuit'
  const clearance = roadClearance(path),
    clear = standsClear(structures)
  const rows = editor ? 1 : forest ? 5 : 3
  for (let i = 0, d = 0; d < path.length - 8; d += 8, i++) {
    if (path.at(d).type !== 'road') continue
    for (let j = 0; j < rows; j++) {
      if (hash(712 + i, j * 9) > (forest ? scenery : scenery * 0.73)) continue
      const flank = (i + j) % 2 ? 1 : -1
      if (circuit && flank < 0 && (d < 160 || d > path.length - 96)) continue
      const v = path.at(d + hash(i, 29 + j) * 7)
      const inset = 5.8 + hash(i, 25 + j) * 6 + j * 7.9 + (circuit ? 8 : 0)
      const { x, z } = offset(v, flank * (v.width * 0.5 + inset))
      const y = height(x, z)
      if (y < -1.2 || clearance(x, z) < 5 || !clear(x, z, 3)) continue
      const f = hash(i + 72, j * 6),
        scale = 0.69 + hash(j * 7, i) * 0.85
      const kind =
        biome === 'desert'
          ? f > 0.72
            ? 'cactus'
            : 'rock'
          : biome === 'coast'
            ? f > 0.5
              ? 'palm'
              : 'rock'
            : f > 0.78
              ? 'tree'
              : f > 0.48
                ? 'fir'
                : f > 0.11
                  ? 'bush'
                  : 'rock'
      const girth = (kind === 'rock' ? 1.68 : 1) * scale
      found.push({ kind, x, y, z, yaw: f * 6.28, girth, scale, brightness: 0.73 + hash(i, j) * 0.56 })
    }
  }
  return found
}

/** What a car can hit once it leaves a road without barriers. */
export const solidPlants = ({ walls }: Track, found: Plant[]) =>
  walls
    ? []
    : found
        .filter(({ kind }) => kind !== 'bush')
        .map(({ kind, x, y, z, girth }) => ({ x, y, z, radius: girth * (kind === 'rock' ? 1.14 : 0.28) }))
