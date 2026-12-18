import { nitroSeconds, type Upgrades } from './parts'
import { cars } from './types'

export const peakGrip = 14.75
export const driveFraction = 0.865

// Mass in kg, axle distances measured from the centre of mass in metres.
// The GT is front-heavy. The lighter RS changes direction more quickly.
const chassis = [
  {
    mass: 1445,
    front: 1.36,
    rear: 1.27,
    response: 1,
    brake: 15.4,
    shift: 0.115,
    aero: 0.21,
    rearDrive: 0.84,
  },
  {
    mass: 1590,
    front: 1.22,
    rear: 1.49,
    response: 0.94,
    brake: 14.5,
    shift: 0.15,
    aero: 0.14,
    rearDrive: 0.68,
  },
  {
    mass: 1310,
    front: 1.48,
    rear: 1.24,
    response: 1.09,
    brake: 16.8,
    shift: 0.085,
    aero: 0.28,
    rearDrive: 0.73,
  },
]

/** Dry-road garage projections and matching drivetrain coefficients for the integrator. */
export function stats(car: number, parts: Upgrades) {
  const c = chassis[car]
  const spec = cars[car]
  const shift = c.shift * (1 - 0.18 * parts.gearbox)
  const top = spec.top * (1 + 0.018 * parts.engine + 0.024 * parts.turbo)
  const grip = spec.grip * (1 + 0.046 * parts.tires)
  const brake = c.brake * (1 + 0.069 * parts.brakes)
  const response = c.response * (1 + 0.09 * parts.suspension)
  const torque = (1 + 0.052 * parts.engine) * (1 + 0.016 * parts.gearbox)
  const turbo = 0.064 * parts.turbo
  const baseline = (100 / 3.6 / spec.accel) * [1.062, 1.078, 1.052][car]
  const thrust = baseline * torque
  // An upshift interrupts most of the torque once in a standing 0–100 run.
  // The turbo spools across the first gears, and launch grip limits large builds.
  const launch = Math.min(torque * (1 + 0.45 * turbo), (peakGrip * grip * driveFraction) / baseline)
  const accel = (spec.accel - c.shift * 0.72) / launch + shift * 0.72
  return { ...c, top, accel, grip, brake, response, shift, thrust, turbo, nitro: nitroSeconds(parts) }
}
