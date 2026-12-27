import type { Course } from '../course'
import { groundSurface } from '../ground'
import { noDamage, stockParts } from '../parts'
import { pavilions, plants, solidPlants } from '../roadside'
import { Simulation } from '../sim'

export const soloLap = { laps: 1, opponents: 0, difficulty: 0 }

/** One lap alone in a healthy stock Veloce R, the same for every driver. */
export const lapAttempt = (course: Course) =>
  new Simulation(course, { ...soloLap, car: 0, upgrade: 0, parts: stockParts(), damage: noDamage() })

/** Gives a simulation without graphics the ground and plants that buildWorld gives the game. */
export function addSurroundings(sim: Simulation) {
  const { course } = sim,
    { track } = course
  const { height } = groundSurface(track, course, false)
  sim.terrainHeight = height
  sim.scenery = solidPlants(track, plants(track, course, height, pavilions(track, course), false))
}
