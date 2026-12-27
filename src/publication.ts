import type { Track } from './types'

export type SharedCircuit = {
  track: Track
  seconds: number
  revision: number
  standingsUrl: string
  rankUrl: string
}

// Only the page behind a share link renders #publication.
const node = document.querySelector<HTMLElement>('#publication')

/** The link of a circuit that its creator took back. */
export const withdrawn = !!document.querySelector('#withdrawn')

export const shared: SharedCircuit | null = node && JSON.parse(node.dataset.content!)
