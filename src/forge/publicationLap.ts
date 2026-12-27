import { soloLap } from '../racing/lapAttempt'
import type { EventSpec, LapCheck } from '../race'
import { clock } from '../types'
import { shareLink } from '../shareLink'
import type { CloudCircuit, Publication } from './cloudApi'
import type { CloudLibrary, Publish } from './cloudLibrary'

const problems: Record<Exclude<Publish['kind'], 'published'>, string> = {
  rejected: 'The server could not confirm this lap.',
  conflict: 'This circuit changed on another device. Return to Trackforge and open the latest version.',
  gone: 'This circuit was deleted from your account.',
  signedOut: 'You are signed out. Reload to sign in again.',
  offline: 'The lap could not be checked. Nothing was published.',
  busy: 'Another change is still being saved.',
}

const published = ({ url, token, seconds }: Publication): LapCheck => ({
  title: 'Circuit published',
  html: `<p class="turn-time">${clock(seconds)}</p><p>Anyone with this link can open the circuit.</p>${shareLink(url, token)}`,
  resend: false,
})

/** One lap on the saved circuit. The link appears once the server has driven the same lap. */
export const publicationLap = (library: CloudLibrary, { id, revision, track }: CloudCircuit): EventSpec => ({
  track: structuredClone(track),
  mode: 'Publication lap',
  ...soloLap,
  server: {
    send: async (replay) => {
      const result = await library.publish(id, revision, replay)
      if (result.kind === 'published') return published(result.publication)
      const message = (result.kind === 'rejected' && result.message) || problems[result.kind]
      return { title: 'Not published', message, resend: result.kind === 'offline' || result.kind === 'busy' }
    },
    checking: 'The server drives the same lap before it publishes the circuit.',
    goal: 'Finish one lap without recovering to get a public link. Your garage car is safe.',
    exit: 'Return to Trackforge',
  },
})
