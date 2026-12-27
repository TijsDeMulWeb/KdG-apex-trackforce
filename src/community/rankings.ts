import { session } from '../account/session'
import type { SharedCircuit } from '../publication'
import type { EventSpec, LapCheck } from '../race'
import { soloLap } from '../racing/lapAttempt'
import { escapeText } from '../save'
import { DT } from '../simVehicle'
import { clock } from '../types'
import { $, btn } from '../ui'
import './rankings.css'

type Standing = { rank: number; driver: string; ticks: number; current: boolean }
type Standings = { revision: number; laps: Standing[]; own: Standing | null }

const time = (ticks: number) => clock(ticks * DT)

const line = ({ rank, driver, ticks, current }: Standing, cls = '') =>
  `<li class="${current ? 'you' : ''} ${cls}"><span>${rank}</span><strong>${escapeText(driver)}${current ? '<small>You</small>' : ''}</strong><time>${time(ticks)}</time></li>`

/** The top ten, followed by the signed in driver when they are further down. */
function board({ laps, own }: Standings) {
  if (!laps.length) return '<p>No ranked laps yet.</p>'
  const below = own && !laps.some((lap) => lap.current) ? line(own, 'below') : ''
  return `<ol>${laps.map((lap) => line(lap)).join('')}${below}</ol>`
}

export const rankings = () => `<div class="rankings"><h3>Ranked laps</h3>
  <p>One lap alone in a stock Veloce R, the same for every driver.</p>
  ${session?.id ? btn('ranked', 'Set a ranked lap', 'Timer') : btn('sign-in', 'Sign in to set a ranked lap', 'Timer')}
  <div id="standings" role="status"><p>Loading standings</p></div></div>`

export async function showStandings({ standingsUrl, revision }: SharedCircuit) {
  const node = $('#standings')
  try {
    const response = await fetch(standingsUrl, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) throw Error('Standings unavailable')
    const standings: Standings = await response.json()
    node.innerHTML =
      standings.revision === revision
        ? board(standings)
        : '<p>This circuit was republished. Reload to race the new version.</p>'
  } catch {
    node.innerHTML = '<p>The standings are not available. Reload to try again.</p>'
  }
}

const notRanked = (message: string, resend = false): LapCheck => ({ title: 'Not ranked', message, resend })

function ranked({ own }: Standings, replay: string): LapCheck {
  const driven = replay.split(';').reduce((ticks, run) => ticks + parseInt(run), 0)
  const { ticks, rank } = own!
  return driven > ticks
    ? {
        title: 'Faster lap kept',
        message: `This lap took ${time(driven)}. Your ${time(ticks)} stays at rank ${rank}.`,
        resend: false,
      }
    : { title: 'Lap ranked', message: `${time(ticks)} puts you at rank ${rank}.`, resend: false }
}

/** Sends the recorded controls. Only the server says what time they are worth. */
async function send({ rankUrl, revision }: SharedCircuit, replay: string): Promise<LapCheck> {
  const unavailable = notRanked('The lap could not be checked. Try again in a moment.', true)
  try {
    const response = await fetch(rankUrl, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-CSRF-TOKEN': session!.csrf!,
      },
      body: JSON.stringify({ driver: session!.id, revision, replay }),
      // The server drives the whole lap before it answers.
      signal: AbortSignal.timeout(40000),
    })
    if (response.ok) return ranked(await response.json(), replay)
    if ([401, 403, 419].includes(response.status))
      return notRanked('You are signed out. Reload to sign in again.')
    if ([404, 409].includes(response.status))
      return notRanked('This circuit was republished or removed. Reload the page.')
    if (response.status === 422) return notRanked((await response.json()).message)
    return unavailable
  } catch {
    return unavailable
  }
}

export const rankedLap = (circuit: SharedCircuit): EventSpec => ({
  track: structuredClone(circuit.track),
  mode: 'Ranked lap',
  ...soloLap,
  server: {
    send: (replay) => send(circuit, replay),
    checking: 'The server drives the same lap before it counts.',
    goal: 'Finish one lap without recovering to get on the board. Your garage car is safe.',
    exit: 'Back to circuit',
  },
})
