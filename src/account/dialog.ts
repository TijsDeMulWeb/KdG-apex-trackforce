import { Input } from '../input'
import { mod } from '../types'

let current: HTMLDialogElement | null = null
let pad: Input | undefined

export const choosing = () => !!current

function move(command: string) {
  if (!current) return
  const buttons = Array.from(current.querySelectorAll('button'))
  const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
  if (command === 'select') buttons[index]?.click()
  else if (command === 'up' || command === 'left')
    buttons[mod(Math.max(index, 0) - 1, buttons.length)].focus()
  else if (command === 'down' || command === 'right') buttons[mod(index + 1, buttons.length)].focus()
}

// The game loop is not running yet when the first choice is asked.
function watchGamepad() {
  if (!current) return
  pad!.poll(false)
  requestAnimationFrame(watchGamepad)
}

function confirmHeld() {
  try {
    return !!navigator.getGamepads?.().some((p) => p?.buttons[0]?.pressed)
  } catch {
    return false
  }
}

/** Stays open until one of the options is picked. Nothing is preselected. */
export function choose<T extends string>(title: string, html: string, options: [T, string][]) {
  return new Promise<T>((resolve) => {
    const dialog = document.createElement('dialog')
    dialog.className = 'save-choice'
    dialog.tabIndex = -1
    dialog.setAttribute('closedby', 'none')
    dialog.setAttribute('aria-label', title)
    dialog.innerHTML = `<div class="sheet"><h2>${title}</h2>${html}${options
      .map(
        ([value, label], i) => `<button class="btn ${i ? '' : 'primary'}" value="${value}">${label}</button>`
      )
      .join('')}</div>`
    dialog.addEventListener('click', (ev) => {
      const button = (ev.target as Element).closest('button')
      if (button) dialog.close(button.value)
    })
    dialog.addEventListener('cancel', (ev) => ev.preventDefault())
    dialog.addEventListener('close', () => {
      // A repeated Escape can close a dialog that refused the first one.
      if (!dialog.returnValue) {
        dialog.showModal()
        dialog.focus()
        return
      }
      dialog.remove()
      finish()
    })
    // The press that chose must not also press something in the menu behind.
    const finish = () => {
      if (confirmHeld()) {
        requestAnimationFrame(finish)
        return
      }
      current = null
      resolve(dialog.returnValue as T)
    }
    dialog.addEventListener('keydown', (ev) => {
      ev.stopPropagation()
      const command = ev.key.replace('Arrow', '').toLowerCase()
      if (['up', 'down', 'left', 'right'].includes(command)) {
        ev.preventDefault()
        move(command)
      }
    })
    document.body.append(dialog)
    current = dialog
    dialog.showModal()
    dialog.focus()
    pad ??= new Input(move)
    watchGamepad()
  })
}
