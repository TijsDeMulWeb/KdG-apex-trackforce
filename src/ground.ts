import * as T from 'three'
import type { Course } from './course'
import { clamp, type Track } from './types'

// Coordinate noise is shared by the road cut, rock strata and treeline.
// The same circuit always gets the same scenery, including after a JSON round trip.
export function hash(x: number, z: number) {
  let v = Math.imul(x, 75883) ^ Math.imul(z, 312457)
  v = Math.imul(v ^ (v >>> 15), 0x846ca68b)
  v = Math.imul(v ^ (v >>> 16), 0x7feb352d)
  return ((v ^ (v >>> 16)) >>> 0) / 4294967296
}
export function blend(a: number, b: number, t: number) {
  return a + (b - a) * t
}
export function smooth(t: number) {
  t = clamp(t, 0, 1)
  return t * t * (3 - 2 * t)
}
export function noise(x: number, z: number) {
  const i = Math.floor(x),
    j = Math.floor(z),
    u = smooth(x - i),
    v = smooth(z - j)
  return blend(blend(hash(i, j), hash(i + 1, j), u), blend(hash(i, j + 1), hash(i + 1, j + 1), u), v)
}

/** Splat the swept road area into a regular heightfield. Every vertex of
 * each triangle near the asphalt is kept under the lowest road deck, even
 * where two segments with different heights cross.
 * The game and the lap verifier both drive on this surface. */
export function groundSurface(
  track: Track,
  path: Course,
  editor: boolean,
  paint?: (vertex: number, local: number, low: number, distance: number) => void
) {
  const { biome, terrain: relief } = track,
    samples = path.samples
  const bounds = new T.Box2()
  for (const p of samples) bounds.expandByPoint(new T.Vector2(p.x, p.z))
  const center = bounds.getCenter(new T.Vector2()),
    cx = center.x,
    cz = center.y
  let radius = 1
  for (const p of samples) radius = Math.max(radius, Math.hypot(p.x - cx, p.z - cz))
  const span = editor ? radius * 4.7 + 710 : radius * 2 + 365,
    gridSize = editor ? 98 : clamp(Math.round(span / 4.5), 120, 260)
  const step = span / gridSize,
    stride = gridSize + 1,
    num = stride * stride
  const minX = cx - span * 0.5,
    minZ = cz - span * 0.5
  const plane = new T.PlaneGeometry(span, span, gridSize, gridSize)
  plane.rotateX(-Math.PI / 2).translate(cx, 0, cz)
  const position = plane.getAttribute('position')
  const margin = new Float32Array(num).fill(1e4)
  const roadHeight = new Float32Array(num),
    ceiling = new Float32Array(num).fill(1e4)
  for (const p of samples) {
    const r = p.width * 0.5 + 1.6
    const c = Math.ceil((r + Math.max(47, 2 * step)) / step)
    const ix = Math.round((p.x - minX) / step),
      iz = Math.round((p.z - minZ) / step)
    const base = (p.loop == null ? p.y : track.points[p.index].h) - (p.type === 'jump' ? 2.1 : 0.16)
    for (let j = iz - c; j <= iz + c; j++)
      for (let i = ix - c; i <= ix + c; i++) {
        const idx = i + j * stride,
          dx = minX + i * step - p.x,
          dz = minZ + j * step - p.z
        const delta = Math.sqrt(dx * dx + dz * dz) - r
        if (delta < step * 1.5 + 1) ceiling[idx] = Math.min(ceiling[idx], base)
        if (delta < margin[idx]) {
          margin[idx] = delta
          roadHeight[idx] = p.type === 'bridge' ? Math.min(-0.46, base) : base
        }
      }
  }
  const amplitude = { coast: 14, desert: 7, forest: 12, city: 0, circuit: 4 }[biome] * relief
  const sea = biome === 'coast'
  for (let k = 0; k < num; k++) {
    const x = position.getX(k),
      z = position.getZ(k),
      distance = margin[k]
    const local = noise(x * 0.067, z * 0.067),
      low = noise(x * 0.018, z * 0.018)
    const land = low * 0.74 + local * 0.17 + noise(x * 0.007, z * 0.007) * 0.5
    let natural = amplitude * land - 0.35
    if (biome === 'circuit') {
      const edge = clamp((Math.hypot(x - cx, z - cz) - radius * 0.73) / 110, 0, 1)
      natural = natural * (0.26 + edge * 1.2) - 0.14
    }
    if (sea) {
      const shore = cx - radius * 0.39 + (low - 0.5) * 53 + Math.sin(z / 62) * 32
      const bay = cz - radius * 0.35 - 45 * Math.cos(x / 62)
      const exposure = Math.max(smooth((shore - x) / 46), smooth((bay - z) / 46))
      natural = blend(natural, -10 + 4 * local, exposure)
    }
    const y = Math.min(ceiling[k], blend(roadHeight[k], natural, smooth((distance - step * 1.4) / 32)))
    position.setY(k, y)
    paint?.(k, local, low, distance)
  }
  function height(x: number, z: number) {
    const u = clamp((x - minX) / step, 0, gridSize - 0.001),
      v = clamp((z - minZ) / step, 0, gridSize - 0.001)
    const i = Math.floor(u),
      j = Math.floor(v),
      k = i + j * stride
    return blend(
      blend(position.getY(k), position.getY(k + 1), u - i),
      blend(position.getY(k + stride), position.getY(k + stride + 1), u - i),
      v - j
    )
  }
  return { plane, height, minX, minZ, cx, cz, radius }
}
