import { clock } from '../types'
import type { Split } from './sectors'

const SECONDS_SHOWN = 2.5

export function formatDelta(delta: number) {
  const ms = Math.round(delta * 1000)
  const sign = ms > 0 ? '+' : ms < 0 ? '−' : '±'
  return sign + (Math.abs(ms) / 1000).toFixed(3)
}

export function describeSplit({ time, delta, recovered }: Split) {
  if (delta === null)
    return { value: clock(time), note: recovered ? 'Recovered' : 'Baseline', tone: 'baseline' }
  const value = formatDelta(delta)
  const note = value.startsWith('+') ? 'Slower' : value.startsWith('−') ? 'Faster' : 'Even'
  return { value, note, tone: note.toLowerCase() }
}

/** Shows each new split for a moment of race time, so pausing also holds it. */
export class SplitDisplay {
  private shown: Split | null = null
  private remaining = 0

  constructor(private element: HTMLElement) {}

  update(latest: Split | null, dt: number) {
    this.remaining -= dt
    if (latest && latest !== this.shown) {
      this.shown = latest
      this.remaining = SECONDS_SHOWN
      const { value, note, tone } = describeSplit(latest)
      this.element.className = 'split ' + tone
      this.element.innerHTML = `<small>Sector ${latest.sector}</small><b>${value}</b><span>${note}</span>`
    } else if (this.remaining <= 0 && this.element.firstChild) this.element.replaceChildren()
  }
}
