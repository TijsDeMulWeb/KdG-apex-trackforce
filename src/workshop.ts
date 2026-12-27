import {
  components,
  critical,
  estimate,
  limit,
  parts,
  percent,
  prices,
  repairCost,
  repaired,
  roadside,
  worst,
  type Component,
  type Damage,
  type Part,
} from './parts'
import { escapeText, profile, save, unlocked } from './save'
import { stats } from './tuning'
import { cars, paint, rims, pad } from './types'
import { btn, ib, icon, money, toast, type Icon } from './ui'
import { units } from './race'

export type Tab = 'style' | 'upgrades' | 'repairs'
const tabs: [Tab, string, Icon][] = [
  ['style', 'Style', 'PaintBucket'],
  ['upgrades', 'Upgrades', 'Gauge'],
  ['repairs', 'Repairs', 'Wrench'],
]
const details: Record<Part | Component, [string, Icon]> = {
  engine: ['Engine', 'Gauge'],
  turbo: ['Turbo', 'Fan'],
  tires: ['Tires', 'CircleDot'],
  gearbox: ['Gearbox', 'Cog'],
  brakes: ['Brakes', 'Disc3'],
  suspension: ['Suspension', 'MoveVertical'],
  nitro: ['Nitro', 'Zap'],
  body: ['Bodywork', 'CarFront'],
}
const assistance = (i: number) =>
  unlocked(i) &&
  profile.credits < estimate(profile.damage[i], true) &&
  !profile.damage.some((d, j) => unlocked(j) && !critical(d))

export function purchase(i: number, action: string) {
  if (!unlocked(i)) return false
  const p = profile.parts[i],
    d = profile.damage[i]
  let price: number, message: string, apply: () => void
  const [type, key] = action.split('-')
  if (type === 'install') {
    const k = parts.find((k) => k === key)
    if (!k || p[k] >= 3) return false
    price = prices[k][p[k]]
    apply = () => p[k]++
    message = details[k][0] + ' · Stage ' + (p[k] + 1) + ' installed'
  } else if (type === 'repair') {
    const k = key === 'all' ? 'all' : components.find((k) => k === key)
    if (!k) return false
    price = k === 'all' ? estimate(d) : repairCost(d, k)
    if (!price) return false
    apply = () => (profile.damage[i] = repaired(d, k))
    message = k === 'all' ? 'Car fully repaired' : details[k][0] + ' repaired'
  } else if (action === 'assistance' && assistance(i)) {
    price = profile.credits
    apply = () => (profile.damage[i] = roadside(d))
    message = 'Emergency repairs complete · Cleared to race'
  } else return false
  if (profile.credits < price) {
    toast(
      critical(d)
        ? 'Repair the marked parts first or select another car.'
        : 'Finish a race to earn more credits.'
    )
    return false
  }
  profile.credits -= price
  apply()
  if (save()) toast(message)
  return true
}

function spec(k: Part, s: ReturnType<typeof stats>) {
  switch (k) {
    case 'engine':
      return units(s.top) + ' ' + profile.units
    case 'turbo':
      return 'Boost +' + Math.round(s.turbo * 100) + '%'
    case 'tires':
      return 'Grip ' + s.grip.toFixed(2)
    case 'gearbox':
      return Math.round(s.shift * 1000) + ' ms shift'
    case 'brakes':
      return s.brake.toFixed(1) + ' m/s²'
    case 'suspension':
      return 'Response ' + s.response.toFixed(2)
    case 'nitro':
      return s.nitro.toFixed(1) + ' s tank'
  }
}

function charge(cost: number) {
  return `<span class="quote ${profile.credits < cost ? 'short' : ''}">${money(cost)}</span>`
}
function upgradeRows(i: number) {
  const p = profile.parts[i],
    s = stats(i, p)
  return (
    `<div class="job-list">` +
    parts
      .map((k) => {
        const level = p[k],
          full = level === 3,
          next = stats(i, { ...p, [k]: Math.min(level + 1, 3) })
        const [label, ico] = details[k]
        const compare = spec(k, s) + ' → ' + spec(k, next)
        return `<button class="job ${k}" data-action="install-${k}" ${full ? 'disabled' : ''} title="${label} · ${full ? spec(k, s) : compare}">
      ${icon(ico)}<div class="product"><b>${label}</b>
      <span>${
        full
          ? spec(k, s)
          : compare
              .replace(/( km\/h| mph| ms shift| m\/s²| s tank) → /, ' → ')
              .replace('→ Grip ', '→ ')
              .replace('→ Boost ', '→ ')
              .replace('→ Response ', '→ ')
      }</span></div>
      <div class="stages" aria-label="Stage ${level} of 3">${[1, 2, 3].map((n) => `<i class="${level >= n ? 'fitted' : ''}"></i>`).join('')}</div>
      ${full ? '<span class="quote good">MAX</span>' : charge(prices[k][level])}</button>`
      })
      .join('') +
    `</div><p class="shop-note">Select a part to buy its next stage. Add tire grip to put more power down.</p>`
  )
}
function repairRows(i: number) {
  const d = profile.damage[i],
    total = estimate(d),
    stranded = assistance(i)
  const status = critical(d)
    ? 'Repair marked parts or switch cars'
    : !total
      ? 'All systems ready'
      : 'Cleared to race'
  return `<div class="health ${critical(d) ? 'urgent' : ''}">${icon(critical(d) ? 'Wrench' : 'ShieldCheck')}${status}</div>
    <div class="job-list">${components
      .map((k) => {
        const value = d[k],
          bill = repairCost(d, k),
          [label, ico] = details[k]
        return `<button data-action="repair-${k}" class="job service ${value >= limit(k) ? 'urgent' : ''}" ${bill ? '' : 'disabled'}>
        ${icon(ico)}<div class="product"><b>${label}</b><span>${value >= limit(k) ? 'Repair required' : bill ? 'Repair part' : 'Fully restored'}</span></div>
        <div class="wear"><b>${escapeText(percent(value))}</b><i style="--wear:${value * 100}%"></i></div>
        ${bill ? charge(bill) : '<span class="quote good">OK</span>'}</button>`
      })
      .join('')}</div>
    ${total ? btn('repair-all', 'Repair all &nbsp; ' + money(total), 'Wrench', critical(d) && !stranded ? 'btn primary' : 'btn') : ''}
    ${stranded ? btn('assistance', 'Emergency repair &nbsp; ' + money(profile.credits), 'ShieldCheck', 'btn primary') : ''}
    <p class="shop-note">${stranded ? 'All owned cars are out. Emergency service spends your remaining credits to reduce critical damage to 40%.' : 'Damage persists between races. The start limit is 85% for bodywork and 70% for mechanical parts.'}</p>`
}

function finishes(arr: string[], selected: number, name: string, locked: boolean) {
  return `<div class="swatches">${arr.map((col, j) => `<button style="--sw:${col}" data-action="${name}-${j}" aria-label="${name} ${j + 1}" class="${selected === j ? 'picked' : ''}" ${locked ? 'disabled' : ''}>${selected === j ? icon('Check') : ''}</button>`).join('')}</div>`
}
function paintwork(i: number) {
  const locked = !unlocked(i)
  return `<small>Body paint</small>${finishes(paint, profile.colors[i], 'paint', locked)}
    <small>Wheel finish</small>${finishes(rims, profile.wheels[i], 'rim', locked)}`
}

function carState(i: number) {
  if (!unlocked(i)) return icon('Lock') + 'Locked'
  if (i === profile.car) return icon('Check') + 'Selected'
  if (critical(profile.damage[i])) return 'Needs repair'
  return estimate(profile.damage[i]) ? 'Damaged' : 'Ready'
}
function bill(i: number) {
  const total = unlocked(i) ? estimate(profile.damage[i]) : 0
  return total ? `<span class="bill">Repair ${money(total)}</span>` : ''
}
function picker(shown: number) {
  return `<div class="carpick">${cars
    .map(
      (car, i) =>
        `<button data-action="car-${i}" aria-pressed="${i === shown}" class="${unlocked(i) && critical(profile.damage[i]) ? 'urgent' : ''}"><b>${car.name}</b><span>${carState(i)}</span>${bill(i)}</button>`
    )
    .join('')}</div>`
}
function selection(i: number) {
  if (!unlocked(i)) return btn('career', 'Win Summit Sprint to unlock', 'Lock')
  if (i === profile.car)
    return `<div class="carstate selected">${icon('Check')}Selected for your next race</div>`
  return `<div class="carstate"><span>Previewing. ${cars[profile.car].name} stays selected.</span>${btn('select-car', 'Select car', 'Check', 'btn primary')}</div>`
}

function delta(difference: number, digits: number, lowerIsBetter = false) {
  const value = difference.toFixed(digits)
  if (!Number(value)) return '<span class="delta">Same</span>'
  const better = lowerIsBetter ? difference < 0 : difference > 0
  return `<span class="delta ${better ? 'better' : 'worse'}">${difference > 0 ? '+' : ''}${value}</span>`
}
function comparison(i: number) {
  const s = stats(i, profile.parts[i]),
    active = stats(profile.car, profile.parts[profile.car]),
    own = i === profile.car
  const spec = (label: string, value: string | number, unit: string, difference: string) =>
    `<div><small>${label}</small><b>${value}</b> ${unit}${own ? '' : difference}</div>`
  return `<div class="compare">${own ? '' : `<small>Compared with ${cars[profile.car].name}</small>`}<div class="specs">
    ${spec('Top speed', units(s.top), profile.units, delta(units(s.top) - units(active.top), 0))}
    ${spec(`0–${units(100)} ${profile.units}`, s.accel.toFixed(2), 's', delta(s.accel - active.accel, 2, true))}
    ${spec('Grip', s.grip.toFixed(2), '', delta(s.grip - active.grip, 2))}
  </div></div>`
}
function condition(d: Damage) {
  const total = estimate(d)
  if (!total) return `<div class="condition">${icon('ShieldCheck')}No damage</div>`
  const k = worst(d)
  return `<div class="condition ${critical(d) ? 'urgent' : 'worn'}">${icon('Wrench')}<span>${details[k][0]} ${escapeText(percent(d[k]))}</span><span>Repairs ${money(total)}</span></div>`
}

export function workshop(i: number, tab: Tab, returnToEvent: boolean) {
  const car = cars[i],
    d = profile.damage[i]
  const header = `<div class="garselect">${ib('prev', 'Previous car', 'ChevronLeft')}<div><small>${car.category} &nbsp; / &nbsp; ${pad(i + 1)} OF ${pad(cars.length)}</small><h2>${car.name}</h2></div>${ib('next', 'Next car', 'ChevronRight')}</div>
    ${picker(i)}${selection(i)}${comparison(i)}`
  if (!unlocked(i)) return header + paintwork(i)
  const nav = `<nav class="shop-tabs">${tabs.map(([k, label, ico]) => `<button data-action="tab-${k}" aria-pressed="${tab === k}" class="${k === 'repairs' && estimate(d) ? 'alert' : ''}">${icon(ico)}${label}</button>`).join('')}</nav>`
  const panel = tab === 'upgrades' ? upgradeRows(i) : tab === 'repairs' ? repairRows(i) : paintwork(i)
  const shop = header + condition(d) + nav + panel
  if (i !== profile.car) return shop
  const drive = critical(d)
    ? tab === 'repairs'
      ? ''
      : btn('tab-repairs', 'Repair required', 'Wrench', 'btn primary')
    : btn(
        returnToEvent ? 'rejoin' : 'play',
        returnToEvent ? 'Start event' : 'Drive this car',
        'Play',
        'btn primary'
      )
  return shop + drive
}
