import { driverMenu } from '../account/driverMenu'
import { session } from '../account/session'
import { escapeText, profile } from '../save'
import { pad } from '../types'
import { icon } from '../ui'
import { driverSummary, type Milestone } from './summary'
import './panel.css'

export const badge = ({ title, condition, earned }: Milestone) =>
  `<li class="badge ${earned ? 'earned' : 'locked'}">${icon(earned ? 'Trophy' : 'Lock')}<div><b>${title}</b><span>${condition}</span></div><em>${earned ? 'Earned' : 'Locked'}</em></li>`

function storageNote(online: boolean) {
  if (!session?.name) return 'Guest progress is saved on this device.'
  if (!online) return 'You are offline. Progress is kept on this device and syncs when you reconnect.'
  return 'Progress syncs with your account.'
}

export function profilePanel(online = navigator.onLine) {
  const driver = driverSummary(profile)
  return `<div class="level">
      <h2>${escapeText(session?.name ?? profile.driver)}</h2>
      <div class="rank"><b>Level ${driver.level}</b><span>${driver.remaining.toLocaleString('en-US')} XP to level ${driver.level + 1}</span></div>
      <div class="xpbar" role="progressbar" aria-label="XP to next level" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${driver.percent}"><i style="width:${driver.percent}%"></i></div>
      <p>${storageNote(online)}</p>
    </div>
    <small>Milestones</small>
    <ul class="badges">${driver.milestones.map(badge).join('')}</ul>
    <small>Career wins &nbsp; / &nbsp; ${driver.wins} of ${driver.events.length}</small>
    <ol class="wins">${driver.events
      .map(
        ({ name, place, won }, i) =>
          `<li class="${won ? 'won' : ''}" title="${name}">${won ? icon('Trophy') : `<b>${pad(i + 1)}</b>`}<span>${name}</span><em>${won ? 'Won' : place ? 'Best P' + place : 'No finish'}</em></li>`
      )
      .join('')}</ol>
    <div class="records">${icon('Timer')}<span>Lap records</span><b>${driver.records}</b></div>
    <div class="rule"></div>
    ${driverMenu()}`
}
