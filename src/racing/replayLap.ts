import { Course } from '../course'
import { DT } from '../simVehicle'
import type { Track } from '../types'
import { addSurroundings, lapAttempt } from './lapAttempt'
import { decode } from './replay'

export type Verdict =
  | { status: 'finished'; ticks: number; seconds: number }
  | { status: 'rejected'; reason: 'recovered' | 'incomplete' | 'overrun' }

/** Drives the recorded controls on the given track. Only the simulation decides the lap time. */
export function replayLap(track: Track, replay: string): Verdict {
  const runs = decode(replay)
  const sim = lapAttempt(new Course(track))
  addSurroundings(sim)
  let ticks = 0
  for (const { ticks: length, controls, recover } of runs) {
    if (recover) sim.respawn()
    for (let i = 0; i < length; i++) {
      if (sim.finished) return { status: 'rejected', reason: 'overrun' }
      sim.step(DT, controls)
      ticks++
      if (sim.recoveries) return { status: 'rejected', reason: 'recovered' }
    }
  }
  if (!sim.finished) return { status: 'rejected', reason: 'incomplete' }
  return { status: 'finished', ticks, seconds: sim.finishTime }
}
