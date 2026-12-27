import { DT, type Controls } from '../simVehicle'
import { clamp } from '../types'

/** Ten minutes of physics. app/Racing/LapReplay.php applies the same limit. */
export const maxTicks = Math.round(600 / DT)

/** Controls held for a number of physics ticks. A recovery happens before the first of them. */
export type Run = { ticks: number; controls: Controls; recover: boolean }

const pattern = /^\d{1,5},-?\d{1,3},\d{1,3},\d{1,3},[0-7]$/
const percent = (n: number, low: number) => Math.round(clamp(n || 0, low, 1) * 100) || 0

/** The input as a replay stores it. Drive with this, or the replay takes another line than the lap did. */
export const steady = (input: Controls): Controls => ({
  steer: percent(input.steer, -1) / 100,
  throttle: percent(input.throttle, 0) / 100,
  brake: percent(input.brake, 0) / 100,
  handbrake: input.handbrake,
  nitro: !!input.nitro,
})

/** Records the controls of every physics tick, so the frame rate of the lap does not matter. */
export class Recorder {
  ticks = 0
  private runs: { ticks: number; key: string }[] = []
  private recovering = false

  tick(input: Controls) {
    const { steer, throttle, brake, handbrake, nitro } = input
    const buttons = Number(handbrake) + 2 * Number(!!nitro)
    const pedals = `${percent(steer, -1)},${percent(throttle, 0)},${percent(brake, 0)}`
    const key = `${pedals},${buttons + 4 * Number(this.recovering)}`
    const last = this.runs.at(-1)
    if (last?.key === key && !this.recovering) last.ticks++
    else this.runs.push({ ticks: 1, key })
    this.recovering = false
    this.ticks++
  }

  recover() {
    this.recovering = true
  }

  encode() {
    return this.runs.map(({ ticks, key }) => `${ticks},${key}`).join(';')
  }
}

export function decode(replay: string): Run[] {
  let total = 0
  return replay.split(';').map((run) => {
    if (!pattern.test(run)) throw Error('Malformed replay')
    const [ticks, steer, throttle, brake, buttons] = run.split(',').map(Number)
    total += ticks
    if (!ticks || total > maxTicks || Math.abs(steer) > 100 || throttle > 100 || brake > 100)
      throw Error('Replay out of bounds')
    return {
      ticks,
      controls: {
        steer: steer / 100,
        throttle: throttle / 100,
        brake: brake / 100,
        handbrake: !!(buttons & 1),
        nitro: !!(buttons & 2),
      },
      recover: !!(buttons & 4),
    }
  })
}
