import type { State } from './sync'

const messages: Record<State, string> = {
  synced: 'Saved to cloud',
  pending: 'Saving to cloud',
  retrying: 'Not synced yet. Retrying.',
  conflict: 'Cloud save differs. Open the main menu to choose.',
  signedOut: 'Signed out. Changes stay on this device.',
  rejected: 'Cloud save refused. Changes stay on this device.',
}
const actions: Partial<Record<State, string>> = { retrying: 'Retry now', signedOut: 'Reload' }
let chip: HTMLElement | undefined
let hide = 0
let shown: State = 'synced'

export function showSync(state: State, act: (state: State) => void) {
  if (state === shown) return
  shown = state
  if (!chip) {
    chip = document.createElement('div')
    chip.id = 'sync'
    chip.setAttribute('role', 'status')
    document.body.append(chip)
  }
  clearTimeout(hide)
  chip.className = state
  chip.textContent = messages[state]
  const label = actions[state]
  if (label) {
    const button = document.createElement('button')
    button.textContent = label
    button.addEventListener('click', () => act(state))
    chip.append(button)
  }
  if (state === 'synced') hide = window.setTimeout(() => (chip!.className = 'synced faded'), 2500)
}
