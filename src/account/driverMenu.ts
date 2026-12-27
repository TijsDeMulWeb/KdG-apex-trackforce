import { escapeText } from '../save'
import { icon, type Icon } from '../ui'
import { session } from './session'

const choice = (id: string, title: string, subtitle: string, ico: Icon, cls = '') => `
  <button data-action="${id}" class="choice ${cls}">
    ${icon(ico)}<div><h3>${title}</h3><span>${subtitle}</span></div>${icon('ChevronRight')}
  </button>`

export function driverMenu() {
  const settings = choice(
    'settings',
    'Settings',
    session?.name ? 'Graphics, camera and audio' : 'Driver name, graphics and audio',
    'Settings'
  )
  // The standalone file has no accounts.
  if (!session) return settings

  const account = session.name
    ? `<small>Signed in as ${escapeText(session.name)}</small>
      ${choice('logout', 'Log out', 'Keep racing as a guest', 'LogOut')}`
    : `<small>Racing as a guest</small>
      ${choice('sign-in', 'Sign in with Launcher', 'Use your MCT account', 'LogIn', 'lead')}
      ${choice('email-login', 'Sign in with email', 'Use your APEX account', 'LogIn')}
      ${choice('register', 'Create account', 'Email and password', 'UserPlus')}`

  return account + settings
}
