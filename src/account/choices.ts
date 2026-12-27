import { estimate, parts } from '../parts'
import { money } from '../ui'
import { choose } from './dialog'
import type { Progress } from './snapshot'

const rows: [string, (save: Progress) => string][] = [
  ['Credits', (save) => money(save.credits)],
  ['XP', (save) => save.xp.toLocaleString('en-US')],
  ['Career wins', (save) => String(save.career.filter((place) => place === 1).length)],
  [
    'Upgrades',
    (save) => String(save.cars.reduce((sum, car) => sum + parts.reduce((n, k) => n + car.parts[k], 0), 0)),
  ],
  ['Lap records', (save) => String(save.bests.length)],
  ['Repairs due', (save) => money(save.cars.reduce((sum, car) => sum + estimate(car.damage), 0))],
]

function compare(columns: [string, Progress][]) {
  return `<table><tr><td></td>${columns.map(([name]) => `<th>${name}</th>`).join('')}</tr>${rows
    .map(
      ([label, value]) =>
        `<tr><th>${label}</th>${columns.map(([, save]) => `<td>${value(save)}</td>`).join('')}</tr>`
    )
    .join('')}</table>`
}

export const offerGuestCopy = (guest: Progress) =>
  choose(
    'Bring your progress?',
    `<p>This account has no cloud save yet. Copy the career and garage from this browser, or start fresh. Your guest save stays as it is.</p>${compare([['Guest', guest]])}`,
    [
      ['copy', 'Copy guest progress'],
      ['fresh', 'Start fresh'],
    ]
  )

export const chooseSave = (device: Progress, cloud: Progress) =>
  choose(
    'Choose your progress',
    `<p>This device and your cloud save differ. The one you do not keep is replaced.</p>${compare([
      ['This device', device],
      ['Cloud', cloud],
    ])}`,
    [
      ['device', 'Keep this device'],
      ['cloud', 'Use cloud save'],
    ]
  )
