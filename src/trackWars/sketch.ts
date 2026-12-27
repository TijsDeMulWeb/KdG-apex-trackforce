import type { Course, Sample } from '../course'

/** A small map of the whole circuit with the new road from node `from` to node `to` in orange. */
export function sketch(course: Course, from: number, to: number) {
  const { samples } = course
  const xs = samples.map((p) => p.x),
    zs = samples.map((p) => p.z)
  const left = Math.min(...xs),
    top = Math.min(...zs),
    width = Math.max(...xs) - left,
    height = Math.max(...zs) - top
  const scale = 88 / Math.max(width, height)
  const spot = ({ x, z }: Sample) =>
    [50 + (x - left - width / 2) * scale, 50 + (z - top - height / 2) * scale]
      .map((v) => v.toFixed(1))
      .join(',')
  const line = (road: Sample[]) => road.filter((_, i) => i % 4 === 0 || i === road.length - 1).map(spot)
  const added = samples.filter((p) => p.index >= from && p.index < to)
  const [x, y] = spot(samples[0]).split(',')
  return `<svg class="sketch" viewBox="0 0 100 100" fill="none" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">
    <polygon points="${line(samples).join(' ')}"/><polyline points="${line(added).join(' ')}"/><circle cx="${x}" cy="${y}" r="4"/></svg>`
}
