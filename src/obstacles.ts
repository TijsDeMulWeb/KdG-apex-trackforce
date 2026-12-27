import type { Prop, PropKind } from './types'

/** Ground size of each solid object in meters, across and along its own axes. */
const dimensions: Partial<Record<PropKind, [number, number]>> = {
  barrier: [4, 0.45],
  stand: [24, 10],
  pit: [30, 11],
  building: [12, 11],
  rock: [3, 2],
  advert: [5.8, 0.25],
  sign: [0.2, 0.2],
  light: [0.2, 0.2],
  tree: [0.4, 0.4],
}

/** Half extents of an object's hitbox. Checkpoints are not solid. */
export function footprint({ kind, scale }: Pick<Prop, 'kind' | 'scale'>) {
  const size = dimensions[kind]
  return size && { w: size[0] * scale * 0.5, l: size[1] * scale * 0.5 }
}

/** Distance from a point to the edge of an object, or 0 inside it. */
export function distanceTo(prop: Prop, x: number, z: number) {
  const { w, l } = footprint(prop) ?? { w: 0, l: 0 }
  const cos = Math.cos(prop.yaw),
    sin = Math.sin(prop.yaw),
    dx = x - prop.x,
    dz = z - prop.z
  return Math.hypot(
    Math.max(0, Math.abs(dx * cos - dz * sin) - w),
    Math.max(0, Math.abs(dx * sin + dz * cos) - l)
  )
}
