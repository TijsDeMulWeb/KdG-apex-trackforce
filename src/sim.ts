import { clamp, mod, cars } from './types'
import { footprint } from './obstacles'
import type { Course } from './course'
import { Driver, DT, angleDiff, offset, type Controls, type Section } from './simVehicle'
import type { Damage, Upgrades } from './parts'
import { Sectors, sectorGates, spreadGates } from './racing/sectors'
import type { Recorder } from './racing/replay'
export { Driver, type Controls } from './simVehicle'

export type RaceOptions = {
  car: number
  upgrade: number
  parts?: Upgrades
  damage?: Damage
  laps: number
  opponents: number
  difficulty: number
}
const NAMES = [
  'You',
  'I. Santos',
  'K. Park',
  'M. Voss',
  'S. Esposito',
  'R. Tanaka',
  'E. Mensah',
  'A. Diallo',
  'F. Larsen',
  'Y. Chen',
  'J. Silva',
  'B. Moreau',
]
export const HALF_WIDTH = 0.985,
  HALF_LENGTH = 2.24
const PASSING_ROOM = 3.5
type Body = { x: number; z: number; yaw: number }
type Obstacle = Body & {
  y: number
  w: number
  l: number
  radius: number
  s: number
  lateral: number
  /** Half of its extent across the road. */
  reach: number
}

/** Project oriented boxes onto their four face normals, keeping the shortest separation. */
function overlap(a: Body, b: Body, w: number, l: number) {
  const ax = Math.cos(a.yaw),
    az = -Math.sin(a.yaw),
    bx = Math.cos(b.yaw),
    bz = -Math.sin(b.yaw)
  const dx = b.x - a.x,
    dz = b.z - a.z
  let depth = Infinity,
    nx = 0,
    nz = 0
  for (let i = 0; i < 4; i++) {
    const x = i === 0 ? ax : i === 1 ? -az : i === 2 ? bx : -bz
    const z = i === 0 ? az : i === 1 ? ax : i === 2 ? bz : bx
    const d = x * dx + z * dz
    const ra = HALF_WIDTH * Math.abs(x * ax + z * az) + HALF_LENGTH * Math.abs(z * ax - x * az)
    const rb = w * Math.abs(x * bx + z * bz) + l * Math.abs(z * bx - x * bz)
    const penetration = ra + rb - Math.abs(d)
    if (penetration <= 0) return
    if (penetration < depth) {
      depth = penetration
      nx = d >= 0 ? x : -x
      nz = d >= 0 ? z : -z
    }
  }
  return { depth, nx, nz }
}

function contact(a: Driver, b: Driver) {
  if ((a.x - b.x) ** 2 + (a.z - b.z) ** 2 > 25 || Math.abs(a.y - b.y) > 1.3) return
  const manifold = overlap(a, b, HALF_WIDTH, HALF_LENGTH)
  if (!manifold) return
  const { depth, nx, nz } = manifold
  const total = a.spec.mass + b.spec.mass
  const shareA = b.spec.mass / total,
    shareB = a.spec.mass / total
  a.x -= nx * depth * shareA
  a.z -= nz * depth * shareA
  b.x += nx * depth * shareB
  b.z += nz * depth * shareB
  const closing = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz
  if (closing <= 0) return
  const impulse = closing * 1.25
  a.vx -= nx * impulse * shareA
  a.vz -= nz * impulse * shareA
  b.vx += nx * impulse * shareB
  b.vz += nz * impulse * shareB
  a.hit(closing * 1.4 * shareA, nx, nz)
  b.hit(closing * 1.4 * shareB, -nx, -nz)
}

function impact(d: Driver, depth: number, nx: number, nz: number) {
  d.x -= depth * nx
  d.z -= depth * nz
  const closing = d.vx * nx + d.vz * nz
  if (closing <= 0) return
  // A glancing scrape dissipates energy for the full duration of contact.
  // Riding a rail through a bend should cost substantially more than braking.
  const friction = clamp(1 - closing * 0.015 - DT * (0.62 + 0.013 * Math.abs(d.speed)), 0.34, 1)
  d.vx = (d.vx - nx * closing * 1.14) * friction
  d.vz = (d.vz - nz * closing * 1.14) * friction
  d.hit(closing, nx, nz)
}

function walls(d: Driver, p: Section, side: number) {
  if (d.y > p.y + 1) return
  const nx = -p.dz * Math.sign(side),
    nz = p.dx * Math.sign(side)
  const c = Math.cos(d.yaw),
    s = Math.sin(d.yaw)
  const extent = HALF_WIDTH * Math.abs(c * nx - s * nz) + HALF_LENGTH * Math.abs(s * nx + c * nz)
  const depth = Math.abs(side) + extent - p.width * 0.5 - 1.15
  if (depth <= 0) return
  impact(d, depth, nx, nz)
  // Contact on a bumper creates a torque, so a glancing blow can slide down a rail.
  const forward = -s * p.dx - c * p.dz
  const heading = Math.atan2(-p.dx, -p.dz) + (forward < 0 ? Math.PI : 0)
  const delta = angleDiff(heading - d.yaw)
  d.yaw += delta * clamp(0.032 + depth * 0.04, 0, 0.21)
  if (d.yawRate * delta < 0) d.yawRate *= 0.56
}

/** Unwrapped distances are used for gate order. Start-grid cars have negative progress. */
export class Simulation {
  readonly course: Course
  readonly options: RaceOptions
  readonly drivers: Driver[] = []
  readonly player: Driver
  readonly checkpoints: number[] = []
  readonly sectors: Sectors
  private readonly obstacles: Obstacle[] = []
  private readonly speeds: number[] = []
  private remainder = 0
  private ticks = 0
  terrainHeight?: (x: number, z: number) => number
  scenery: { x: number; y: number; z: number; radius: number }[] = []
  private wrongTime = 0
  loopRecovery = 0
  /** How often the player was put back on the road, by choice or by the game. */
  recoveries = 0
  recorder?: Recorder
  private loopDrivers = new Set<Driver>()
  private loopEntries = new Map<number, number>()

  constructor(course: Course, options: RaceOptions) {
    this.course = course
    this.options = { ...options }
    const { track, length } = course
    for (const p of course.samples)
      if (p.loop !== undefined && !this.loopEntries.has(p.index)) this.loopEntries.set(p.index, p.s)
    const grip =
      (track.weather === 'rain' ? 0.79 : 1) *
      (track.surface === 'gravel' ? 0.73 : track.surface === 'concrete' ? 0.95 : 1)
    // Merge user-placed gates with sector gates. A gate near the finish is redundant.
    this.checkpoints.push(...spreadGates(length))
    for (const prop of track.props) {
      const nearest = course.nearest(prop.x, prop.z, prop.h)
      if (prop.kind === 'checkpoint') {
        if (
          nearest.s > 3 &&
          nearest.s < length - 3 &&
          !this.checkpoints.some((s) => Math.abs(s - nearest.s) < 1)
        )
          this.checkpoints.push(nearest.s)
      } else {
        const { w, l } = footprint(prop)!
        const angle = prop.yaw - Math.atan2(-nearest.dx, -nearest.dz)
        this.obstacles.push({
          ...prop,
          y: prop.h,
          w,
          l,
          radius: Math.hypot(w, l) + 2.5,
          s: nearest.s,
          lateral: offset(prop.x, prop.z, nearest),
          reach: w * Math.abs(Math.cos(angle)) + l * Math.abs(Math.sin(angle)),
        })
      }
    }
    this.checkpoints.sort((a, b) => a - b)
    this.sectors = new Sectors(sectorGates(this.checkpoints, length))
    for (let i = 0; i <= options.opponents; i++) {
      const skill = [0.69, 0.86, 1][clamp(Math.round(options.difficulty), 0, 2)] * (1 - ((i * 3) % 7) * 0.014)
      const model = i === 0 ? options.car : (options.car + i) % cars.length
      const d = new Driver(
        i,
        NAMES[i] ?? 'Racer ' + i,
        model,
        i === 0 ? options.upgrade : 0,
        grip,
        skill,
        i === 0 ? options.parts : undefined,
        i === 0 ? options.damage : undefined
      )
      d.wet = track.weather === 'rain'
      d.gravel = track.surface === 'gravel'
      const slot = i === 0 ? options.opponents : i - 1
      const start = -6 - 6.5 * slot,
        p = course.at(start)
      d.place(p, start, (slot % 2 === 0 ? 1 : -1) * p.width * 0.2)
      this.drivers.push(d)
    }
    this.player = this.drivers[0]
    this.planSpeeds()
  }

  get time() {
    return this.ticks * DT
  }
  get lap() {
    return this.player.completed + (this.finished ? 0 : 1)
  }
  get nextCheckpoint() {
    return this.player.gate
  }
  get lapTime() {
    return this.finished ? this.lastLap : this.time - this.player.lapStart
  }
  get lastLap() {
    return this.player.lastLap
  }
  get bestLap() {
    return this.player.bestLap
  }
  get finishTime() {
    return this.player.finishTime
  }
  get finished() {
    return !!this.finishTime
  }
  get wrongWay() {
    return this.wrongTime > 0.85
  }
  get missedCheckpoint() {
    return this.player.missed
  }
  get position() {
    const p = this.player
    let place = 1
    for (const d of this.drivers) {
      if (d === p) continue
      if (
        d.finishTime
          ? !this.finished || d.finishTime < this.finishTime
          : !this.finished && this.score(d) > this.score(p)
      )
        place++
    }
    return place
  }

  private required(d: Driver) {
    return this.course.length * d.completed + (this.checkpoints[d.gate] ?? this.course.length)
  }
  private score(d: Driver) {
    return Math.min(d.progress, this.required(d))
  }

  respawn() {
    this.recorder?.recover()
    this.recover(this.player)
    this.wrongTime = 0
  }

  private recover(d: Driver) {
    if (d === this.player) this.recoveries++
    const M = this.course.length
    if (d.section.loop !== undefined) {
      this.backToRunup(d)
      return
    }
    const s = d.missed ? this.required(d) - 8 : d.progress
    // Avoid placing a recovered car directly on another driver's nose.
    let point = this.course.at(s)
    let distance = s
    for (let i = 0; i < 5; i++) {
      if (!this.drivers.some((a) => a !== d && Math.abs(mod(a.s - distance + M / 2, M) - M / 2) < 6)) break
      distance -= 7
      point = this.course.at(distance)
    }
    d.place(point, distance, this.openLane(d, distance))
    if (d === this.player) this.sectors.recover()
  }

  /** The middle of the road, or the side the driver is on when something stands in the way. */
  private openLane(d: Driver, distance: number) {
    const side = offset(d.x, d.z, d.section) < 0 ? -1 : 1
    const blocked = (share: number) =>
      [0, 4, 8, 12].some((ahead) => {
        const p = this.course.at(distance + ahead)
        const x = p.x - share * p.width * p.dz,
          z = p.z + share * p.width * p.dx
        const car = { x, z, yaw: Math.atan2(-p.dx, -p.dz) }
        return this.obstacles.some(
          (o) =>
            (o.x - x) ** 2 + (o.z - z) ** 2 < (o.radius + 1) ** 2 &&
            p.y < o.y + 2 &&
            p.y > o.y - 1.2 &&
            overlap(car, o, o.w + 0.5, o.l + 0.5)
        )
      })
    const share = [0, side * 0.25, side * -0.25].find((lane) => !blocked(lane)) ?? 0
    return share * this.course.at(distance).width
  }

  private backToRunup(d: Driver) {
    const c = this.course
    const start = c.knots[d.section.index]
    const distance = d.progress - mod(d.s - start, c.length) + 4
    const s = c.at(distance)
    d.place(s, distance, 0)
    d.gate = this.checkpoints.filter((g) => g < s.s).length
    if (d !== this.player) return
    this.loopRecovery = 2.8
    this.sectors.recover()
  }

  /** Backwards braking envelope over the full circuit, including over the start seam. */
  private planSpeeds() {
    const { samples, spacing } = this.course,
      n = samples.length
    const span = Math.max(2, Math.round(5 / spacing))
    for (let i = 0; i < n; i++) {
      const a = samples[mod(i - span, n)],
        b = samples[(i + span) % n]
      const bend = Math.hypot(a.dx - b.dx, a.dz - b.dz) / (span * 2 * spacing)
      this.speeds[i] = clamp(11.9 / Math.max(0.001, bend), 7 ** 2, 72 ** 2)
    }
    for (let i = 2 * n - 1; i >= 0; i--)
      this.speeds[i % n] = Math.min(this.speeds[i % n], this.speeds[(i + 1) % n] + 2 * 10.4 * spacing)
    for (let i = 0; i < n; i++) this.speeds[i] = Math.sqrt(this.speeds[i])
  }

  /** Pursue a look-ahead point on a lane, with a shorter steering horizon through hairpins. */
  private autopilot(d: Driver) {
    const course = this.course
    const speed = Math.max(0, d.speed)
    const side = offset(d.x, d.z, d.section)
    let lane = d.section.width * (d.index % 2 ? -0.12 : 0.12)
    let pace = Infinity
    const horizon = clamp(5 + speed * 0.52, 6, 31)
    for (const other of this.drivers) {
      if (other === d) continue
      const lead = mod(other.s - d.s, course.length)
      if (lead > horizon + 10 || Math.abs(other.y - d.y) > 4) continue
      const offsetOther = offset(other.x, other.z, other.section)
      if (Math.abs(offsetOther - lane) < 2.7)
        lane = (offsetOther > 0 ? -1 : 1) * Math.max(1.3, d.section.width * 0.22)
      if (lead < 7 && Math.abs(offsetOther - side) < 1.9) pace = Math.max(4, other.speed - 1.5)
    }
    for (const ob of this.obstacles) {
      if (mod(ob.s - d.s, course.length) > horizon + ob.radius + 6) continue
      const half = d.section.width / 2,
        pass = side < ob.lateral ? -1 : 1,
        near = ob.lateral * pass + ob.reach + HALF_WIDTH
      if (Math.abs(ob.lateral) < half / 2 && near + 1 < half - HALF_WIDTH) {
        // Never cross in front of something in the middle of the road. Stay on this side of it.
        lane = pass * Math.max(lane * pass, Math.min(near + PASSING_ROOM, half - HALF_WIDTH))
      } else if (Math.abs(ob.lateral - lane) < ob.radius - 1)
        lane = (ob.lateral > 0 ? -1 : 1) * d.section.width * 0.3
    }
    const dest = course.at(d.s + horizon)
    const dx = dest.x - lane * dest.dz - d.x,
      dz = dest.z + lane * dest.dx - d.z
    const yawError = angleDiff(Math.atan2(-dx, -dz) - d.yaw)
    const curvature = (2 * Math.sin(yawError)) / Math.max(2, Math.hypot(dx, dz))
    const steer =
      Math.abs(yawError) > 1.3
        ? Math.sign(yawError)
        : Math.atan(curvature * (2.68 + 0.00145 * speed * speed)) / d.lock()
    const idx = Math.floor((d.s + 3 + speed * 0.18) / course.spacing) % this.speeds.length
    const desired = Math.min(pace, d.top * 0.96, this.speeds[idx] * Math.sqrt(d.grip) * d.skill)
    const target = Math.abs(yawError) > 1.0 ? 6 : d.offroad ? Math.min(13, desired) : desired
    d.input.steer = -clamp(steer, -1, 1)
    d.input.throttle = clamp((target - speed + 0.45) * 0.39, 0, d.skill)
    d.input.brake = clamp((speed - target - 0.7) * 0.32, 0, 1)
    d.input.handbrake = false
    if (course.track.points[d.section.index].type === 'loop' && course.at(d.s + 70).loop !== undefined) {
      d.input.throttle = speed < 39 ? 1 : 0
      d.input.brake = 0
    }
  }

  private timing(d: Driver, p: Section, isGateHit: boolean) {
    const L = this.course.length
    const before = d.progress
    const delta = mod(p.s - d.s + L / 2, L) - L / 2
    d.progress += delta
    d.s = p.s
    const required = this.required(d)
    if (before < required && d.progress >= required) {
      if (isGateHit && delta < 8) {
        // Interpolate the actual crossing between the two physics ticks.
        const crossing = this.time - (DT * (d.progress - required)) / delta
        if (d.gate < this.checkpoints.length) {
          if (d === this.player) this.sectors.passGate(d.gate, crossing - d.lapStart)
          d.gate++
        } else {
          d.lastLap = crossing - d.lapStart
          if (!d.bestLap || d.lastLap < d.bestLap) d.bestLap = d.lastLap
          if (d === this.player) this.sectors.finishLap(d.lastLap)
          d.lapStart = crossing
          d.completed++
          d.gate = 0
          if (this.options.laps > 0 && d.completed >= this.options.laps) d.finishTime = crossing
        }
      } else d.missed = true
    } else if (d.progress < required) d.missed = false
    if (d === this.player) {
      const travel = p.loop === undefined ? d.vx * p.dx + d.vz * p.dz : d.speed
      this.wrongTime = travel < -1 ? this.wrongTime + DT : Math.max(0, this.wrongTime - DT * 3)
    }
  }

  private constrain(d: Driver) {
    for (const obstacle of this.obstacles) {
      const gap = (obstacle.x - d.x) ** 2 + (obstacle.z - d.z) ** 2
      if (gap > obstacle.radius ** 2 || d.y > obstacle.y + 2 || d.y < obstacle.y - 1.2) continue
      const hit = overlap(d, obstacle, obstacle.w, obstacle.l)
      if (hit) impact(d, hit.depth, hit.nx, hit.nz)
    }
    const p = this.course.nearest(d.x, d.z, d.y)
    const side = offset(d.x, d.z, p)
    if (this.course.track.walls || p.y > 0.35 || p.type === 'bridge' || p.type === 'tunnel') walls(d, p, side)
    d.offroad = Math.abs(side) > p.width * 0.5 + 0.25
    const valid = Math.abs(side) <= p.width * 0.5 + 1.6
    if (!valid && !this.course.track.walls && p.y <= 0.35 && this.terrainHeight) {
      const blend = clamp((Math.abs(side) - p.width * 0.5 - 1.6) / 1.2, 0, 1)
      const floor = this.terrainHeight(d.x, d.z)
      if (floor < -1.45) {
        this.recover(d)
        return
      }
      p.y += (floor + 0.026 - p.y) * blend
      p.grade = clamp((this.terrainHeight(d.x + p.dx, d.z + p.dz) - floor) * blend, -0.38, 0.38)
      for (const tree of this.scenery) {
        if ((tree.x - d.x) ** 2 + (tree.z - d.z) ** 2 > (tree.radius + 3) ** 2) continue
        const hit = overlap(d, { ...tree, yaw: 0 }, tree.radius, tree.radius)
        if (hit) impact(d, hit.depth, hit.nx, hit.nz)
      }
    }
    if (!d.finishTime) this.timing(d, p, valid)
    else d.s = p.s
    const lip = p.type === 'jump' && this.course.at(p.s + this.course.spacing).type !== 'jump'
    d.suspend(p, lip)
    if (d !== this.player) {
      d.stuck = d.speed < 1.6 || d.missed ? d.stuck + DT : 0
      if (d.stuck > 2.65 || d.missed) this.recover(d)
    }
  }

  step(seconds: number, input: Controls) {
    this.remainder += clamp(seconds, 0, 0.25)
    while (this.remainder + 1e-10 >= DT) {
      this.remainder -= DT
      if (!this.finished) this.recorder?.tick(input)
      this.ticks++
      this.loopDrivers.clear()
      this.loopRecovery = Math.max(0, this.loopRecovery - DT)
      for (const d of this.drivers) {
        if (d.section.loop !== undefined) {
          this.loopDrivers.add(d)
          for (const other of this.drivers) {
            if (other === d || other.section.loop === undefined) continue
            const gap = other.s - d.s
            if (
              gap > 0 &&
              gap < 4.8 &&
              Math.abs(offset(other.x, other.z, other.section) - offset(d.x, d.z, d.section)) < 2.1 &&
              d.speed > other.speed
            ) {
              // Inside the loop the longitudinal impulse follows the road
              // tangent. Both vehicles still receive the corresponding damage.
              const closing = d.speed - other.speed
              const share = other.spec.mass / (d.spec.mass + other.spec.mass)
              d.hit(closing * 1.4 * share, d.section.dx, d.section.dz)
              other.hit(closing * 1.4 * (1 - share), -other.section.dx, -other.section.dz)
              d.speed -= closing * 1.25 * share
              other.speed += closing * 1.25 * (1 - share)
            }
          }
          const next = d.loopStep(
            this.course,
            d === this.player ? input : { throttle: 1, brake: 0, steer: 0, handbrake: false }
          )
          if (!next) this.recover(d)
          else if (!d.finishTime) this.timing(d, next, true)
          continue
        }
        const runup = d.s < (this.loopEntries.get(d.section.index) ?? 0)
        if (d !== this.player || d.finishTime) {
          if (this.ticks % 4 === 1) this.autopilot(d)
          d.integrate(d.input, runup)
        } else d.integrate(input, runup)
      }
      for (let i = 0; i < this.drivers.length; i++) {
        if (this.loopDrivers.has(this.drivers[i])) continue
        for (let j = i + 1; j < this.drivers.length; j++)
          if (!this.loopDrivers.has(this.drivers[j])) contact(this.drivers[i], this.drivers[j])
        this.constrain(this.drivers[i])
      }
    }
  }
}
