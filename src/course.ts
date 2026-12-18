import { clamp, mod, type Point, type Track } from './types'
export const LOOP_RADIUS = 22
const circle = Math.PI * 2
export type Sample = {
  loop?: number
  x: number
  y: number
  z: number
  s: number
  dx: number
  dz: number
  grade: number
  width: number
  type: NonNullable<Point['type']>
  index: number
}
type Knot = { loop?: number; x: number; y: number; z: number; width: number; s: number; index: number }
const mix = (a: number, b: number, f: number) => a + (b - a) * f
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z)
export class Course {
  length = 0
  samples: Sample[] = []
  knots: number[] = []
  spacing = 0
  private cells = new Map<number, number[]>()
  constructor(public track: Track) {
    const p = track.points,
      n = p.length
    if (n < 3) throw new Error('A circuit needs at least three points.')
    const raw: Knot[] = []
    for (let k = 0; k < n; k++) {
      const i = (track.start + k) % n,
        a = p[mod(i - 1, n)],
        b = p[i],
        c = p[(i + 1) % n],
        d = p[(i + 2) % n]
      const len = dist(b, c),
        steps = Math.max(16, Math.ceil(len))
      const add = (x: number, y: number, z: number, width: number, loop?: number) => {
        const prev = raw.at(-1)
        if (prev) this.length += Math.hypot(x - prev.x, z - prev.z, y - prev.y)
        raw.push({ x, y, z, s: this.length, index: i, width, loop })
      }
      add(b.x, b.h, b.z, b.w ?? track.width)
      this.knots[i] = this.length
      const t0 = ((b.sharp ? 0.15 : 1) * len) / Math.max(1, len + dist(a, b))
      const t1 = ((c.sharp ? 0.15 : 1) * len) / Math.max(1, len + dist(c, d))
      if (b.type === 'loop' && len >= 240 && b.h === c.h) {
        const dx = (c.x - b.x) / len,
          dz = (c.z - b.z) / len,
          half = len * 0.5
        const w0 = b.w ?? track.width,
          w1 = c.w ?? track.width,
          width = 0.5 * (w0 + w1)
        const shift = width + 7
        const append = (run: number, side: number, height: number, angle?: number) => {
          add(
            b.x + dx * run - dz * side,
            b.h + height,
            b.z + dz * run + dx * side,
            mix(w0, w1, run / len),
            angle
          )
        }
        // Keep the entry and exit on separate lanes with parallel tangents.
        // The extra lateral displacement across the loop has zero end slopes.
        for (let j = 1; j < Math.ceil(half); j++) {
          const t = j / Math.ceil(half)
          const steer = t0 * ((c.z - a.z) * dx - (c.x - a.x) * dz) * t * (1 - t) ** 2 * 0.5
          append(t * half, steer, 0)
        }
        for (let j = 0; j <= 230; j++) {
          const angle = (circle * j) / 230
          append(
            half + LOOP_RADIUS * Math.sin(angle),
            shift * (1 - Math.cos(angle * 0.5)) * 0.5,
            LOOP_RADIUS * (1 - Math.cos(angle)),
            angle
          )
        }
        for (let j = 1; j < Math.ceil(half); j++) {
          const t = j / Math.ceil(half)
          const steer = t1 * ((d.z - b.z) * dx - (d.x - b.x) * dz) * t * t * (t - 1) * 0.5
          append(half * (1 + t), shift * (1 - t * t * (3 - 2 * t)) + steer, 0)
        }
        continue
      }
      for (let j = 1; j < steps; j++) {
        const t = j / steps,
          u = 1 - t,
          e = t * t * (3 - 2 * t)
        const hermite = (f: 'x' | 'z') =>
          mix(b[f], c[f], e) + t * u * (u * t0 * (c[f] - a[f]) - t * t1 * (d[f] - b[f]))
        add(hermite('x'), mix(b.h, c.h, e), hermite('z'), mix(b.w ?? track.width, c.w ?? track.width, e))
      }
    }
    const a = raw[0],
      b = raw.at(-1)!
    this.length += Math.hypot(a.x - b.x, a.z - b.z, a.y - b.y)
    raw.push({ ...a, s: this.length })
    const count = Math.max(16, Math.ceil(this.length / 1.7))
    this.spacing = this.length / count
    let j = 0
    for (let i = 0; i < count; i++) {
      const s = i * this.spacing
      while (j + 2 < raw.length && raw[j + 1].s <= s) j++
      const r = raw[j],
        t = raw[j + 1],
        f = (s - r.s) / Math.max(t.s - r.s, 0.0001)
      const loop = r.loop !== undefined && t.loop !== undefined ? mix(r.loop, t.loop, f) : undefined
      const type =
        loop !== undefined ? 'loop' : p[r.index].type === 'loop' ? 'road' : (p[r.index].type ?? 'road')
      let y = mix(r.y, t.y, f)
      if (type === 'jump') {
        const left = mod(this.knots[(r.index + 1) % n] - s, this.length)
        y += 1.9 * Math.pow(clamp(1 - left / 12, 0, 1), 1.45)
      }
      this.samples.push({
        loop,
        x: mix(r.x, t.x, f),
        y,
        z: mix(r.z, t.z, f),
        width: mix(r.width, t.width, f),
        dx: 0,
        dz: 0,
        grade: 0,
        type,
        index: r.index,
        s,
      })
    }
    this.samples.forEach((v, i, arr) => {
      const key = Math.floor(v.x / 32) + Math.floor(v.z / 32) * 1024
      let bucket = this.cells.get(key)
      if (!bucket) {
        bucket = []
        this.cells.set(key, bucket)
      }
      bucket.push(i)
      const a = arr[mod(i - 1, count)],
        b = arr[(i + 1) % count],
        l = Math.max(0.001, Math.hypot(b.x - a.x, b.z - a.z))
      if (v.loop !== undefined) {
        const a = p[v.index],
          b = p[(v.index + 1) % n],
          len = dist(a, b)
        v.dx = (b.x - a.x) / len
        v.dz = (b.z - a.z) / len
      } else {
        v.dx = (b.x - a.x) / l
        v.dz = (b.z - a.z) / l
        v.grade = (b.y - a.y) / l
      }
    })
  }
  at(distance: number): Sample {
    const s = mod(distance, this.length),
      v = s / this.spacing,
      i = Math.min(Math.floor(v), this.samples.length - 1)
    const a = this.samples[i],
      b = this.samples[(i + 1) % this.samples.length],
      f = v - i
    const loop = a.loop === undefined ? undefined : mix(a.loop, b.loop ?? circle, f)
    return {
      loop,
      x: mix(a.x, b.x, f),
      y: mix(a.y, b.y, f),
      z: mix(a.z, b.z, f),
      width: mix(a.width, b.width, f),
      dx: mix(a.dx, b.dx, f),
      dz: mix(a.dz, b.dz, f),
      grade: mix(a.grade, b.grade, f),
      s,
      type: a.type,
      index: a.index,
    }
  }
  nearest(x: number, z: number, h?: number): Sample {
    const arr = this.samples,
      n = arr.length
    let best = Infinity,
      idx = 0
    // Adjacent cells cover any road within 32 m. Distant world placement
    // queries fall back to the full course for a globally correct result.
    const center = Math.floor(x / 32) + Math.floor(z / 32) * 1024
    for (let cx = -1; cx <= 1; cx++)
      for (let cz = -1; cz <= 1; cz++) {
        const indices = this.cells.get(center + cx + cz * 1024)
        if (!indices) continue
        for (const i of indices) {
          const a = arr[i],
            dx = x - a.x,
            dz = z - a.z,
            dy = h == null ? 0 : h - a.y,
            d = dx * dx + dz * dz + dy * dy
          if (d < best || (d === best && i < idx)) {
            best = d
            idx = i
          }
        }
      }
    if (best >= 1024)
      for (let i = 0; i < n; i++) {
        const a = arr[i],
          dx = x - a.x,
          dz = z - a.z,
          dy = h == null ? 0 : h - a.y,
          d = dx * dx + dz * dz + dy * dy
        if (d < best || (d === best && i < idx)) {
          best = d
          idx = i
        }
      }
    const a = arr[idx]
    let projection = (x - a.x) * a.dx + (z - a.z) * a.dz
    if (a.loop !== undefined)
      projection = projection * Math.cos(a.loop) + ((h ?? a.y) - a.y) * Math.sin(a.loop)
    return this.at(a.s + clamp(projection, -this.spacing, this.spacing))
  }
}
