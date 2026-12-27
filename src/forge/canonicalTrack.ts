import type { Point, Prop, Track } from '../types'

// The database keeps 14 significant digits, so more would never compare equal again.
const exact = (n: number) => Math.round(n * 1e6) / 1e6 || 0

const point = ({ x, z, h, w, sharp, type }: Point): Point => ({
  x: exact(x),
  z: exact(z),
  h: exact(h),
  ...(w !== undefined && { w: exact(w) }),
  ...(sharp !== undefined && { sharp }),
  ...(type !== undefined && { type }),
})

const prop = ({ x, z, h, kind, yaw, scale }: Prop): Prop => ({
  x: exact(x),
  z: exact(z),
  h: exact(h),
  kind,
  yaw: exact(yaw),
  scale: exact(scale),
})

/** A circuit exactly as the account returns it. Lap records are keyed on this order. */
export const canonicalTrack = (t: Track): Track => ({
  name: t.name,
  biome: t.biome,
  weather: t.weather,
  hour: exact(t.hour),
  surface: t.surface,
  width: exact(t.width),
  walls: t.walls,
  scenery: exact(t.scenery),
  terrain: exact(t.terrain),
  points: t.points.map(point),
  props: t.props.map(prop),
  start: t.start,
})

export const sameCircuit = (a: Track, b: Track) =>
  JSON.stringify(canonicalTrack(a)) === JSON.stringify(canonicalTrack(b))
