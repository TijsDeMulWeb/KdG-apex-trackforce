import { session } from '../account/session'
import { escapeText, profile } from '../save'
import { templates } from '../tracks'
import type { Track } from '../types'
import { btn, ib } from '../ui'
import { account, type CloudLibrary } from './cloudLibrary'

const entry = (action: string, track: Track, buttons = '') =>
  `<div class="flex">${btn(action, escapeText(track.name), 'Route')}${buttons}</div>`

function accountList({ circuits, state }: CloudLibrary) {
  const rows = circuits
    .map((c) => entry('cloud-' + c.id, c.track, ib('forget-' + c.id, 'Delete from your account', 'Trash2')))
    .join('')
  let note = circuits.length ? '' : '<p>Press Save to add a circuit to your account.</p>'
  if (state === 'loading') note = '<p>Loading your circuits.</p>'
  if (state === 'signedOut') note = '<p>You are signed out. Reload to sign in again.</p>'
  if (state === 'offline')
    note = `<p>Could not load your account circuits.</p>${btn('retry', 'Try again', 'RotateCcw')}`
  return `<small>In your account</small>${rows}${note}`
}

function deviceList() {
  const rows = profile.tracks
    .map((t, i) =>
      entry(
        'load-' + i,
        t,
        (account ? ib('upload-' + i, 'Upload to your account', 'Upload') : '') +
          ib('remove-' + i, 'Delete saved track', 'Trash2')
      )
    )
    .join('')
  if (account) {
    if (!rows) return ''
    return `<small>On this device only</small>${rows}<p>Not in your account. Upload a circuit to open it on other devices.</p>`
  }
  const hint = session ? '<p>Sign in to keep circuits in your account.</p>' : ''
  return `<small>Saved on this device</small>${rows || '<p>Save your first circuit to see it here.</p>'}${hint}`
}

export const libraryLists = () =>
  `${account ? accountList(account) : ''}${deviceList()}<small>Templates</small>${templates
    .map((t, i) => entry('template-' + i, t))
    .join('')}`
