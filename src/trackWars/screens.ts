import { icons } from '../forge/piecePanel'
import { pieces } from '../forge/pieces'
import { escapeText } from '../save'
import { clock } from '../types'
import { btn, ib, icon } from '../ui'
import type { DraftPiece, Extension } from './circuit'
import type { Hazard } from './hazards'
import { rounds, type Match } from './match'
import { sketch } from './sketch'

export const seats = [2, 3, 4]
export const nameLength = 14

const notes: Record<DraftPiece, string> = {
  left: 'Quarter turn',
  straight: '60 m of speed',
  right: 'Quarter turn',
  climb: 'Rises 8 m',
  descent: 'Drops 8 m',
  jump: 'Ramp and landing',
  loop: 'Enter at 120 km/h',
}
const sides = {
  left: { label: 'Left side', icon: 'ArrowLeft' },
  right: { label: 'Right side', icon: 'ArrowRight' },
} as const
const screen = (cls: string, head: string, body: string) =>
  `<main class="sub wars ${cls} show"><div class="shade"></div>
  <div class="pagehead">${ib('back', 'Back', 'ArrowLeft')}<div>${head}</div></div>
  <section class="pane">${body}</section></main>`
const sheet = (cls: string, html: string) =>
  `<main class="wars"><div class="modal"><section class="sheet ${cls}">${html}</section></div></main>`
const roundOf = (match: Match) => `Round ${match.round} of ${rounds}`

export function setupScreen(names: string[], count: number) {
  return screen(
    'wars-setup',
    '<h1>Track Wars</h1>',
    `<p>Take turns to add a piece to one circuit. Then everyone drives a timed lap on it. Most points after ${rounds} rounds wins.</p>
    <div class="seats" role="group" aria-label="Players">${seats
      .map(
        (n) =>
          `<button class="btn ${n === count ? 'active' : ''}" data-action="wars-count-${n}" aria-pressed="${n === count}">${n} players</button>`
      )
      .join('')}</div>
    <div class="group">${names
      .slice(0, count)
      .map(
        (name, i) =>
          `<label class="row"><span>Player ${i + 1}</span><input data-player="${i}" maxlength="${nameLength}" autocomplete="off" value="${escapeText(name)}"></label>`
      )
      .join('')}</div>
    ${btn('wars-start', 'Start match', 'Play', 'btn primary')}
    <p>Everyone drives the same stock Veloce R. A match does not change your garage, credits or records.</p>`
  )
}

function card({ id, placement, preset }: Extension, i: number, picked: boolean) {
  const { course, from, to } = placement
  return `<button class="choice ${picked ? 'lead' : ''}" data-action="wars-pick-${i}" aria-pressed="${picked}">
    ${icon(icons[id])}<div><h3>${pieces[id].label}</h3><span>${preset ? 'Always fits' : notes[id]}</span></div>
    <span class="lap">${(course!.length / 1000).toFixed(2)} km</span>${sketch(course!, from, to)}</button>`
}
const turnHead = (match: Match, task: string) => {
  const seat = ((match.piece - 1) % match.names.length) + 1
  return `<small>${roundOf(match)} · Piece ${seat} of ${match.names.length}</small><h1>${escapeText(match.name)}, ${task}</h1>`
}
export function draftScreen(match: Match, picked: number) {
  return screen(
    'wars-draft',
    turnHead(match, 'add a piece'),
    `<p class="legend"><i></i>New piece <i class="back"></i>Way back to the start</p>
    ${match.offers.map((offer, i) => card(offer, i, i === picked)).join('')}
    ${btn('wars-place', 'Place piece', 'Check', 'btn primary')}`
  )
}

function barrierCard({ side, problem }: Hazard, i: number, picked: boolean) {
  return `<button class="choice ${picked ? 'lead' : ''} ${problem ? 'rejected' : ''}" data-action="wars-side-${i}" aria-pressed="${picked}">
    ${icon(sides[side].icon)}<div><h3>${sides[side].label}</h3><span>${problem || 'One lane stays clear.'}</span></div>
    <span class="verdict">${problem ? 'Not allowed' : 'Fits'}</span></button>`
}
export function barrierScreen(match: Match, picked: number) {
  const { hazards } = match
  const place = btn('wars-block', 'Place barrier', 'Check', 'btn primary')
  return screen(
    'wars-draft wars-barrier',
    turnHead(match, 'add a barrier?'),
    `<p class="legend">Everyone drives past it, in this round and the later ones.</p>
    ${hazards.map((hazard, i) => barrierCard(hazard, i, i === picked)).join('')}
    ${hazards[picked].problem ? place.replace('<button', '<button disabled') : place}
    ${btn('wars-skip', 'Skip', 'ArrowRight')}`
  )
}

export function handoffScreen(match: Match) {
  const name = escapeText(match.name)
  const { target } = match
  return sheet(
    'handoff',
    `<small>${roundOf(match)} · Timed lap</small>
    <h2>Pass the controller to ${name}</h2>
    <p>${target ? `Time to beat: <b>${clock(target)}</b>` : 'You drive first and set the time to beat.'}</p>
    ${btn('wars-ready', 'Ready', 'Play', 'btn primary')}${btn('back', 'Leave match', 'ArrowLeft')}`
  )
}

export function scoresScreen(match: Match) {
  const last = match.round === rounds
  return sheet(
    'scores',
    `<small>Track Wars</small><h2>${roundOf(match)}</h2>
    <table><thead><tr><th></th><th>Player</th><th>Time</th><th>Points</th><th>Total</th></tr></thead><tbody>${match.results
      .map(
        ({ player, time, place, points }) =>
          `<tr data-player="${player}"><td>${place || '-'}</td><th scope="row">${escapeText(match.names[player])}</th><td>${time === null ? 'Retired' : clock(time)}</td><td>+${points}</td><td><b>${match.totals[player]}</b></td></tr>`
      )
      .join('')}</tbody></table>
    ${btn('wars-next', last ? 'Final standings' : `Build round ${match.round + 1}`, 'ArrowRight', 'btn primary')}`
  )
}

const listed = new Intl.ListFormat('en', { type: 'conjunction' })
function verdict({ names, winners }: Match) {
  if (!winners.length) return 'Nobody scored'
  const list = escapeText(listed.format(winners.map((player) => names[player])))
  return winners.length > 1 ? `${list} share the win` : `${list} wins`
}
export function finalScreen(match: Match) {
  const { names, totals, history } = match
  const order = names.map((_, player) => player).sort((a, b) => totals[b] - totals[a])
  return sheet(
    'scores final',
    `<small>Track Wars · Final standings</small><h2>${verdict(match)}</h2>
    <table><thead><tr><th></th><th>Player</th>${history.map((_, i) => `<th>R${i + 1}</th>`).join('')}<th>Total</th></tr></thead><tbody>${order
      .map(
        (player) =>
          `<tr data-player="${player}" class="${match.winners.includes(player) ? 'winner' : ''}"><td>${1 + totals.filter((total) => total > totals[player]).length}</td><th scope="row">${escapeText(names[player])}</th>${history.map((points) => `<td>${points[player]}</td>`).join('')}<td><b>${totals[player]}</b></td></tr>`
      )
      .join('')}</tbody></table>
    ${btn('wars-rematch', 'Rematch', 'RotateCcw', 'btn primary')}${btn('wars-exit', 'Exit', 'ArrowLeft')}`
  )
}

export const leaveScreen = () =>
  sheet(
    'leave',
    `<h2>Leave this match?</h2><p>The circuit and the scores are not saved.</p>
    ${btn('wars-stay', 'Keep playing', 'Play', 'btn primary')}${btn('wars-exit', 'Leave match', 'LogOut')}`
  )
