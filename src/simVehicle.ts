import { clamp } from './types'
import { LOOP_RADIUS, type Course } from './course'
import { critical, noDamage, stockParts, tireKeys, springKeys, type Damage, type Upgrades } from './parts'
import { driveFraction, peakGrip, stats } from './tuning'

export type Section = ReturnType<Course['at']>
/** Positive steer input turns right. All angles in the vehicle state use Three.js axes. */
export type Controls = { throttle: number; brake: number; steer: number; handbrake: boolean; nitro?: boolean }
export const DT = 1 / 120
const GEARS = [0.23, 0.38, 0.51, 0.66, 0.83, 1]
const G = 9.81
export function angleDiff(x: number) {
  return Math.atan2(Math.sin(x), Math.cos(x))
}
export function offset(x: number, z: number, p: Section) {
  return (z - p.z) * p.dx - (x - p.x) * p.dz
}
const ease = (a: number, b: number, k: number) => a + (b - a) * (1 - Math.exp(-k * DT))

/** Per-car state. Positions and velocities are in metres and seconds. Y is the tyre contact plane. */
export class Driver {
  readonly car: number
  readonly name: string
  readonly spec: ReturnType<typeof stats>
  readonly parts: Upgrades
  readonly condition: Damage
  readonly nitroMax: number
  nitro: number
  boosting = false
  limping: boolean
  readonly top: number
  readonly accel: number
  readonly grip: number
  readonly skill: number
  readonly index: number
  x = 0
  y = 0
  z = 0
  yaw = 0
  pitch = 0
  roll = 0
  vx = 0
  vy = 0
  vz = 0
  speed = 0
  wheelSpin = 0
  steer = 0
  yawRate = 0
  rpm = 1050
  gear = 1
  throttle = 0
  braking = false
  slip = 0
  offroad = false
  grounded = true
  get damage() {
    const d = this.condition
    return Math.max(d.body, d.engine, d.tires, d.suspension)
  }
  /** Body slip in radians. Ignore low-speed manoeuvres, reversing and airtime. */
  get sideslip() {
    if (this.speed <= 6 || !this.grounded || this.section?.loop !== undefined) return 0
    const lateral = this.vx * Math.cos(this.yaw) - this.vz * Math.sin(this.yaw)
    return Math.atan2(lateral, this.speed) * clamp((this.speed - 6) / 4, 0, 1)
  }
  private get support() {
    return 1 + this.parts.suspension * 0.09 - this.condition.suspension * 0.38
  }
  impact = 0
  impactSide = 0
  heave = 0
  wet = false
  gravel = false
  s = 0
  progress = 0
  finishTime = 0
  lapStart = 0
  lastLap = 0
  bestLap = 0
  completed = 0
  gate = 0
  missed = false
  stuck = 0
  section!: Section
  input: Controls = { throttle: 0, brake: 0, steer: 0, handbrake: false }
  private rack = 0
  private reverseHold = 0
  private slide = 0
  private loopLateral = 0
  private shift = 0
  private transfer = 0
  private rollRate = 0
  private pitchRate = 0
  private heaveRate = 0
  private turn = 0
  private drive = 0
  private grade = 0
  private airTime = 0

  constructor(
    index: number,
    name: string,
    car: number,
    upgrade: number,
    grip: number,
    skill: number,
    parts = stockParts(upgrade),
    damage = noDamage()
  ) {
    this.parts = { ...parts }
    this.condition = { ...damage }
    this.limping = critical(this.condition)
    const spec = stats(car, this.parts)
    this.spec = spec
    this.nitro = this.nitroMax = spec.nitro
    this.index = index
    this.name = name
    this.car = car
    this.top = spec.top / 3.6
    this.accel = spec.thrust
    this.grip = spec.grip * grip
    this.skill = skill
  }

  place(p: Section, distance: number, lane: number) {
    this.section = p
    this.progress = distance
    this.s = p.s
    this.x = p.x - lane * p.dz
    this.z = p.z + lane * p.dx
    this.y = p.y
    this.yaw = Math.atan2(-p.dx, -p.dz)
    this.grade = clamp(p.grade, -0.65, 0.65)
    this.pitch = Math.atan(this.grade)
    this.vx = this.vy = this.vz = this.speed = this.yawRate = this.roll = this.steer = 0
    this.rollRate = this.pitchRate = this.heaveRate = this.heave = this.transfer = 0
    this.loopLateral = 0
    this.rack = this.slide = this.reverseHold = this.shift = this.airTime = 0
    this.throttle = this.slip = this.impact = this.turn = this.drive = this.stuck = 0
    this.grounded = true
    this.offroad = this.braking = this.missed = this.boosting = false
    this.rpm = 1050
    this.gear = 1
  }

  hit(normalSpeed: number, nx: number, nz: number) {
    if (normalSpeed < 1.4) return
    const intensity = clamp(normalSpeed * 0.058, 0, 1)
    if (intensity < this.impact) return
    this.impact = intensity
    const side = nx * Math.cos(this.yaw) - nz * Math.sin(this.yaw)
    const nose = -nx * Math.sin(this.yaw) - nz * Math.cos(this.yaw)
    this.impactSide = Math.sign(side)
    this.rollRate -= side * intensity * 0.5
    // Damage is a function of closing velocity along the contact normal.
    // Grazing a rail at high road speed can still spark without totaling the car.
    if (normalSpeed <= 3 || this.finishTime) return
    const v = (normalSpeed - 3) / 32
    const severity = Math.min(1.2, v * (0.39 + 0.61 * v))
    const d = this.condition
    const end = nose >= 0 ? 'front' : 'rear'
    const flank = side >= 0 ? 'right' : 'left'
    d[end] = Math.min(1, d[end] + severity * nose ** 2)
    d[flank] = Math.min(1, d[flank] + severity * side ** 2)
    d.body = Math.min(1, d.body + severity)
    d.engine = Math.min(1, d.engine + severity * (0.12 + (nose > 0 ? 0.68 : 0.48) * nose ** 2))
    const tireHit = severity * (0.18 + 0.69 * side ** 2)
    const suspensionHit = severity * (0.34 + 0.49 * side ** 2)
    d.tires = Math.min(1, d.tires + tireHit)
    d.suspension = Math.min(1, d.suspension + suspensionHit)
    // Keep each wheel's damage independent of later bodywork repairs.
    for (let i = 0; i < 4; i++) {
      const onAxle = i < 2 === nose >= 0
      const onSide = (i % 2 === 1) === side >= 0
      const load = 0.17 + 0.83 * ((onAxle ? nose * nose : 0) + (onSide ? side * side : 0))
      const tire = tireKeys[i],
        spring = springKeys[i]
      d[tire] = Math.min(1, d[tire] + load * tireHit)
      d[spring] = Math.min(1, d[spring] + load * suspensionHit)
    }
    this.limping = critical(d)
    if (this.limping) this.boosting = false
  }

  /** Steering lock falls with speed. The extra slip angle allows the tyres to load up in a corner. */
  lock() {
    const wheelbase = this.spec.front + this.spec.rear
    return Math.min(0.56, Math.atan((wheelbase * this.grip * 14.8) / (this.speed * this.speed + 1)) + 0.057)
  }

  private gearbox(throttle: number, brake: number, v: number) {
    if (throttle > 0.04 && v > -0.8 && this.gear < 0) this.gear = 1
    if (brake > 0.1 && throttle < 0.04 && v < 0.5) this.reverseHold += DT
    else this.reverseHold = 0
    if (this.reverseHold > 0.24) this.gear = -1
    this.shift = Math.max(0, this.shift - DT)
    const ratio = Math.abs(v) / this.top
    if (!this.shift && this.gear > 0) {
      if (this.gear < 6 && ratio > GEARS[this.gear - 1] * 0.969) {
        this.gear++
        this.shift = this.spec.shift
      } else if (this.gear > 1 && ratio < GEARS[this.gear - 2] * 0.79) {
        this.gear--
        this.shift = this.spec.shift * 0.58
      }
    }
    const wheelRPM = (ratio * 8200) / (this.gear < 0 ? 0.18 : GEARS[this.gear - 1])
    const clutch = 1050 + (this.gear < 0 ? brake : throttle) * (1750 + this.slide * 2400)
    this.rpm = ease(this.rpm, Math.min(8250, Math.max(clutch, wheelRPM)), 20)
  }

  private power(input: Controls, v: number, runup: boolean) {
    this.boosting =
      !!input.nitro &&
      input.throttle > 0.1 &&
      input.brake < 0.05 &&
      !input.handbrake &&
      this.gear > 0 &&
      v >= -0.05 &&
      this.grounded &&
      this.nitro > 0 &&
      !this.limping &&
      !this.finishTime
    let boost = 0
    if (this.boosting) {
      boost = 5.6 * clamp((1.17 * this.top - v) / 9, 0, 1)
      this.nitro = Math.max(0, this.nitro - DT)
      if (this.nitro < 1e-8) {
        this.nitro = 0
        this.boosting = false
      }
    }
    // A loop's run-up needs enough power to get over the top, even in limp mode.
    // Let a damaged car draw on reserve power up to loop entry speed.
    const normal = this.limping ? 0.46 * clamp((18 - v) / 5, 0, 1) : 1 - this.condition.engine * 0.63
    const health = runup ? Math.max(normal, clamp((38 - v) / 5, 0, 1)) : normal
    const turbo = 1 + this.spec.turbo * clamp((v - 3) / 23, 0, 1)
    const delivery = this.accel * turbo * Math.min(1, 28 / Math.max(1, v)) * (this.shift > 0 ? 0.28 : 1)
    return delivery * health + boost
  }

  private drag(v: number) {
    return ((this.accel * (1 + this.spec.turbo) * 28) / this.top - 0.18) * (v / this.top) ** 2
  }

  /** Resolve thrust, drag and gravity along a vertical ribbon. A negative
   * normal load means the tires can no longer hold the inside of the loop. */
  loopStep(course: Course, input: Controls): Section | undefined {
    const p = this.section,
      angle = p.loop!
    this.gearbox(input.throttle, input.brake, this.speed)
    this.throttle = input.throttle
    this.braking = input.brake > 0.05 || input.handbrake
    const thrust = this.throttle * this.power(input, this.speed, true)
    const brake = this.spec.brake * input.brake + (input.handbrake ? 7 : 0)
    const drag = 0.18 + this.drag(this.speed)
    this.speed += DT * (thrust - brake - drag - G * Math.sin(angle))
    if (this.speed < 1.5 || this.speed ** 2 / LOOP_RADIUS + G * Math.cos(angle) < 0) return
    const next = course.at(p.s + this.speed * DT)
    const lane = offset(this.x, this.z, p)
    this.steer = -input.steer * 0.13
    this.loopLateral = ease(this.loopLateral, input.steer * 6, 4)
    const cap = next.width * 0.5
    let shift = lane + this.loopLateral * DT
    if (Math.abs(shift) > cap) {
      shift = clamp(shift, -cap, cap)
      this.hit(Math.abs(this.loopLateral), -next.dz * Math.sign(shift), next.dx * Math.sign(shift))
      this.loopLateral = 0
    }
    this.x = next.x - next.dz * shift
    this.y = next.y
    this.z = next.z + next.dx * shift
    this.pitch = next.loop ?? 0
    this.yaw = Math.atan2(-next.dx, -next.dz)
    this.roll *= 0.94
    this.yawRate = this.pitchRate = this.heaveRate = this.grade = 0
    this.vx = next.dx * this.speed * Math.cos(this.pitch)
    this.vz = next.dz * this.speed * Math.cos(this.pitch)
    this.vy = this.speed * Math.sin(this.pitch)
    this.wheelSpin -= (this.speed / 0.345) * DT
    this.slip *= 0.95
    this.impact *= 0.97
    this.section = next
    return next
  }

  /** Nonlinear bicycle model with a kinematic low-speed blend, tyre saturation and stability assist. */
  integrate(input: Controls, runup = false) {
    const { front, rear, response, rearDrive, aero } = this.spec
    const wheelbase = front + rear
    const sin = Math.sin(this.yaw),
      cos = Math.cos(this.yaw)
    const v = -sin * this.vx - cos * this.vz,
      u = cos * this.vx - sin * this.vz
    const absv = Math.abs(v)
    const throttle = clamp(input.throttle, 0, 1),
      brake = clamp(input.brake, 0, 1)
    const steer = clamp(input.steer, -1, 1)
    this.gearbox(throttle, brake, v)
    this.throttle = this.gear < 0 ? brake : throttle
    this.impact = Math.max(0, this.impact - DT * 3.2)
    const rearAngle = Math.atan2(u + this.yawRate * rear, Math.max(4, absv))
    const correcting = steer * rearAngle > 0.05 && v > 0
    const rackRate = correcting
      ? 19
      : steer === 0 || this.rack * steer < 0
        ? 14
        : 8.8 - Math.min(3, absv * 0.054)
    this.rack = ease(this.rack, steer, rackRate * response * (1 - 0.4 * this.condition.suspension))
    // A handbrake tap unlocks the rear. Throttle can hold a slide, lifting
    // or steering against the yaw settles it. Don't turn a low-speed stop
    // or a straight handbrake pull into an artificial spin.
    const rollingForward = clamp((v - 3) / 6, 0, 1)
    const hold = throttle * clamp((Math.abs(rearAngle) - 0.07) * 5, 0, 1) * this.slide * 0.87
    const slideTarget = rollingForward * (input.handbrake ? 1 : correcting ? 0 : hold)
    this.slide = ease(this.slide, slideTarget, input.handbrake ? 14 : correcting ? 12 : 7)
    this.steer = -this.rack * this.lock()
    this.braking = input.handbrake || (this.gear < 0 ? throttle > 0.08 : brake > 0.08)
    const power = this.power(input, v, runup)
    if (!this.grounded) {
      this.yawRate = ease(this.yawRate, 0, 2)
      this.yaw += this.yawRate * DT
      this.x += this.vx * DT
      this.z += this.vz * DT
      return
    }

    const surface = this.offroad ? 0.55 : 1
    const tireGrip = 1 - this.condition.tires * 0.44
    const grip = peakGrip * this.grip * surface * tireGrip * (1 + Math.min(aero, (v * v * aero) / 3500))
    const cmd = this.gear < 0 ? -brake : throttle
    const stop = this.gear < 0 ? throttle : brake
    const engine = cmd * power * (cmd < 0 ? 0.62 * clamp(1 + v / 14, 0, 1) : 1)
    const handbrake = input.handbrake ? 6.8 - 3.3 * throttle * rollingForward : 0
    const braking = stop * this.spec.brake + handbrake + (cmd * v < 0 ? Math.abs(cmd) * 8 : 0)
    const drag = this.drag(v)
    const rolling = 0.18 + (1 - Math.abs(cmd)) * 0.84 + (this.offroad ? 1.9 + absv * 0.19 : 0)
    const resistance = Math.min(absv / DT, Math.min(grip * 1.15, braking) + drag + rolling)
    const gradeForce = G * this.grade * (-sin * this.section.dx - cos * this.section.dz)
    const traction = grip * driveFraction
    const drivePower = engine * (input.handbrake ? rollingForward * 0.59 : 1)
    const wheelSlip = clamp((Math.abs(drivePower) - traction) / traction, 0, 1)
    let longitudinal = clamp(drivePower, -traction, traction) - Math.sign(v) * resistance - gradeForce
    if (absv < 0.12 && (!cmd || input.handbrake) && Math.abs(gradeForce) < braking + 1.6)
      longitudinal = -v / DT
    // Axle load changes with acceleration. Braking and propulsion share tyre grip with lateral force.
    const support = this.support
    this.transfer = ease(this.transfer, clamp(longitudinal * 0.007, -0.075, 0.066), 8 * support)
    const frontLoad = rear / wheelbase - this.transfer
    const rearLoad = 1 - frontLoad
    const demand = clamp(longitudinal / grip, -1, 1)
    const frontCap = grip * frontLoad * Math.sqrt(1 - (demand < 0 ? 0.56 : 0.15) * demand ** 2)
    const rearCap =
      grip *
      rearLoad *
      Math.sqrt(1 - (demand < 0 ? 0.4 : rearDrive) * demand ** 2) *
      (1 - 0.69 * this.slide) *
      (1 - this.condition.suspension * 0.19)
    const frontAngle = Math.atan2(u - this.yawRate * front, Math.max(4, absv)) + Math.sign(v) * this.steer
    const frontForce = -frontCap * Math.tanh(12.8 * frontAngle * support)
    const rearForce = -rearCap * Math.tanh(15.8 * rearAngle * support)
    const lateral = frontForce * Math.cos(this.steer) + rearForce
    const yawTorque = (rear * rearForce - front * frontForce) / (wheelbase ** 2 * 0.235)
    const slow = clamp((9 - absv) / 5, 0, 1)
    const kinematic = (Math.tan(this.steer) * v) / wheelbase
    const turnLimit = Math.min(1.45, grip / Math.max(4, absv))
    const target = clamp(kinematic, -turnLimit, turnLimit) * (1 + this.slide * 0.65)
    const stability = (7 + Math.max(0, absv - 20) * 0.13) * support
    const assist =
      (target - this.yawRate) * (5.7 + Math.max(0, absv - 20) * 0.07) -
      rearAngle *
        Math.sign(v) *
        (stability * (1 - 0.52 * this.slide) + Math.max(0, Math.abs(rearAngle) - 0.38) * 22)
    this.yawRate = clamp(this.yawRate + (yawTorque + assist) * DT, -1.85, 1.85)
    this.yawRate += (kinematic - this.yawRate) * slow * 0.42
    const scrub = Math.min(absv / DT, Math.abs(frontForce * Math.sin(this.steer)) + Math.abs(u) * 0.13)
    const drive = longitudinal - Math.sign(v) * scrub
    this.vx += (-sin * drive + cos * lateral) * DT
    this.vz += (-cos * drive - sin * lateral) * DT
    this.yaw += this.yawRate * DT
    if (slow > 0) {
      const ny = Math.sin(this.yaw),
        cy = Math.cos(this.yaw)
      const correction = (-this.yawRate * rear - this.vx * cy + this.vz * ny) * slow * 0.55
      this.vx += correction * cy
      this.vz -= correction * ny
    }
    this.x += this.vx * DT
    this.z += this.vz * DT
    this.turn = lateral
    this.drive = drive
    this.slip = ease(
      this.slip,
      clamp((Math.abs(rearAngle) - 0.06) * 3.8 + this.slide * 0.74 + wheelSlip, 0, 1) * clamp(absv / 8, 0, 1),
      14
    )
  }

  /** Spring/damper body response around the tyre plane and ballistic flight over ramp lips. */
  suspend(p: Section, lip: boolean) {
    const travel = this.vx * p.dx + this.vz * p.dz
    const leaving = this.section.type === 'jump' && (lip || p.type !== 'jump') && travel > 2
    const drop = this.y - p.y > 0.52 && this.section.type === 'jump'
    if (this.grounded && (leaving || drop)) {
      this.grounded = false
      this.vy = clamp(travel * Math.max(0.14, this.grade), 1, 13)
      this.airTime = 0
    }
    if (!this.grounded) {
      this.airTime += DT
      this.vy -= G * DT
      this.y += this.vy * DT
      if (this.y <= p.y && (this.airTime > 0.09 || this.vy <= 0)) {
        this.grounded = true
        this.heaveRate = -Math.min(1.8, Math.abs(this.vy) * 0.19)
        this.pitchRate -= 0.16
      }
    }
    if (this.grounded) {
      this.grade = ease(this.grade, clamp(p.grade, -0.55, 0.55), 22)
      this.y = p.y
      this.vy = travel * this.grade
    }
    const heading = -Math.sin(this.yaw) * p.dx - Math.cos(this.yaw) * p.dz
    const angle = this.grounded
      ? Math.atan(this.grade * heading)
      : Math.atan2(this.vy, Math.max(10, Math.abs(travel))) * 0.7
    const support = this.support
    const pitchTarget = angle + clamp((this.drive * 0.003) / support, -0.052, 0.04)
    const rollTarget = clamp((this.turn * 0.0036) / support, -0.073, 0.073)
    this.pitchRate += ((pitchTarget - this.pitch) * 220 - this.pitchRate * 24 * support) * DT
    this.rollRate += ((rollTarget - this.roll) * 180 - this.rollRate * 20 * support) * DT
    this.pitch += this.pitchRate * DT
    this.roll += this.rollRate * DT
    this.heaveRate += (-520 * this.heave - 26 * this.heaveRate) * DT
    this.heave += this.heaveRate * DT
    this.speed = -this.vx * Math.sin(this.yaw) - this.vz * Math.cos(this.yaw)
    this.wheelSpin -= (this.speed / 0.345) * DT
    this.section = p
  }
}
