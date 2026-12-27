import type { Track } from './types'

export type SharedCircuit = { track: Track; seconds: number }

// Only the page behind a share link renders #publication.
const node = document.querySelector<HTMLElement>('#publication')

export const shared: SharedCircuit | null = node && JSON.parse(node.dataset.content!)
