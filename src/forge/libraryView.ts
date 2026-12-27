import { session } from '../account/session'
import { escapeText, profile } from '../save'
import { templates } from '../tracks'
import { shareLink } from '../shareLink'
import { clock, type Track } from '../types'
import { btn, ib } from '../ui'
import type { Publication } from './cloudApi'
import { account, type CloudLibrary } from './cloudLibrary'

const entry = (action: string, track: Track, buttons = '') =>
  `<div class="flex">${btn(action, escapeText(track.name), 'Route')}${buttons}</div>`

const shared = ({ token, url, seconds }: Publication, note = '') =>
  `<div class="published"><div class="flex"><span>Published · Test lap ${clock(seconds)}</span>${btn('unpublish-' + token, 'Unpublish', 'X')}</div>${shareLink(url, token)}${note && `<p>${note}</p>`}</div>`

function accountList({ circuits, publications, state }: CloudLibrary) {
  const rows = circuits
    .map((c) => {
      const live = publications.find((p) => p.circuit === c.id)
      const label = live ? 'Drive a lap to publish this version' : 'Drive a lap to publish'
      const buttons =
        ib('publish-' + c.id, label, 'Globe') + ib('forget-' + c.id, 'Delete from your account', 'Trash2')
      const edited = live && live.revision !== c.revision
      const note = edited ? 'Your latest changes are private. Publish again to update the link.' : ''
      return entry('cloud-' + c.id, c.track, buttons) + (live ? shared(live, note) : '')
    })
    .join('')
  const kept = publications
    .filter((p) => p.circuit === null)
    .map(
      (p) =>
        `<div class="orphan">${escapeText(p.name)}</div>${shared(p, 'You deleted the original. The link still works.')}`
    )
    .join('')
  let note = circuits.length ? '' : '<p>Press Save to add a circuit to your account.</p>'
  if (state === 'loading') note = '<p>Loading your circuits.</p>'
  if (state === 'signedOut') note = '<p>You are signed out. Reload to sign in again.</p>'
  if (state === 'offline')
    note = `<p>Could not load your account circuits.</p>${btn('retry', 'Try again', 'RotateCcw')}`
  return `<small>In your account</small>${rows}${kept}${note}`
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
