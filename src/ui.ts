import {
  createElement,
  Play,
  Trophy,
  Route,
  CarFront,
  Flag,
  Settings2,
  Settings,
  Volume2,
  VolumeX,
  ChevronLeft,
  ChevronRight,
  ChevronsRight,
  ArrowUp,
  ArrowDown,
  CornerDownLeft,
  ArrowLeft,
  Timer,
  Map,
  Lock,
  Check,
  Plus,
  X,
  Globe,
  FolderOpen,
  Save,
  Undo2,
  Redo2,
  Trash2,
  Copy,
  MousePointer2,
  PenTool,
  Trees,
  Grid3X3,
  Download,
  Upload,
  Focus,
  Move3d,
  RotateCw,
  Scaling,
  CloudSun,
  Milestone,
  Pause,
  Camera,
  RotateCcw,
  Keyboard,
  Gamepad2,
  Wrench,
  Clock3,
  ShieldCheck,
  ArrowRight,
  ChevronDown,
  Sun,
  FlagTriangleRight,
  Gauge,
  Fan,
  CircleDot,
  Cog,
  Disc3,
  MoveVertical,
  Zap,
  PaintBucket,
  LogIn,
  LogOut,
  UserPlus,
  CornerUpLeft,
  CornerUpRight,
  TrendingUp,
  TrendingDown,
  Rainbow,
  Puzzle,
  Split,
  Users,
} from 'lucide'
import { apexLogo } from './road'
import { profile, escapeText, unlocked } from './save'
import { cars, pad } from './types'
import { critical } from './parts'
import { session } from './account/session'
import { levelProgress } from './profile/summary'
const icons = {
  Play,
  Trophy,
  Route,
  CarFront,
  Flag,
  Settings2,
  Settings,
  Volume2,
  VolumeX,
  ChevronLeft,
  ChevronRight,
  ChevronsRight,
  ArrowUp,
  ArrowDown,
  CornerDownLeft,
  ArrowLeft,
  Timer,
  Map,
  Lock,
  Check,
  Plus,
  X,
  Globe,
  FolderOpen,
  Save,
  Undo2,
  Redo2,
  Trash2,
  Copy,
  MousePointer2,
  PenTool,
  Trees,
  Grid3X3,
  Download,
  Upload,
  Focus,
  Move3d,
  RotateCw,
  Scaling,
  CloudSun,
  Milestone,
  Pause,
  Camera,
  RotateCcw,
  Keyboard,
  Gamepad2,
  Wrench,
  Clock3,
  ShieldCheck,
  ArrowRight,
  ChevronDown,
  Sun,
  FlagTriangleRight,
  Gauge,
  Fan,
  CircleDot,
  Cog,
  Disc3,
  MoveVertical,
  Zap,
  PaintBucket,
  LogIn,
  LogOut,
  UserPlus,
  CornerUpLeft,
  CornerUpRight,
  TrendingUp,
  TrendingDown,
  Rainbow,
  Puzzle,
  Split,
  Users,
}
export type Icon = keyof typeof icons
export const icon = (name: Icon) => createElement(icons[name]).outerHTML
export const ui = document.querySelector<HTMLElement>('#ui')!
export const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!
export const btn = (id: string, label: string, ico?: Icon, cls = 'btn') =>
  `<button class="${cls}" data-action="${id}">${ico ? icon(ico) : ''}${label}</button>`
export const ib = (id: string, label: string, ico: Icon, cls = 'ib') =>
  `<button class="${cls}" data-action="${id}" title="${label}" aria-label="${label}">${icon(ico)}</button>`
export const range = (id: string, val: number, min: number, max: number, step: number) =>
  `<input type="range" min="${min}" max="${max}" step="${step}" value="${val}" data-field="${id}">`
export const select = (id: string, val: string | number, list: Record<string, string>) =>
  `<select data-field="${id}">${Object.entries(list)
    .map(([v, n]) => `<option value="${v}" ${String(val) === v ? 'selected' : ''}>${escapeText(n)}</option>`)
    .join('')}</select>`
export const row = (name: string, control: string) =>
  `<label class="row"><span>${name}</span>${control}</label>`
export const logo = `<div class="brand">${apexLogo}<div><i></i>TRACKFORGE<i></i></div></div>`
export const money = (v: number) => `<span class="credit">CR</span> ${v.toLocaleString('en-US')}`
export function account() {
  const { level, percent } = levelProgress(profile.stars)
  return `<div class="account">
    <button class="driver" data-action="driver" title="Driver profile"><svg class="helmet" viewBox="0 0 32 32"><path fill="currentColor" d="M4.5 24C1 12 7 3 17 3c6 0 10 3 12 9L14 13l1.5 4 14 2 1 7-14 3z"/><path d="M17 14.5l12-1 1 4-12-1Z" fill="#ff581c"/></svg>
    <div><strong>${escapeText(session?.name ?? profile.driver)}</strong><small>LV. ${pad(level)}<span><i style="width:${percent}%"></i></span></small></div></button>
    <span class="funds">${money(profile.credits)}</span>
    ${ib('mute', profile.mute ? 'Enable sound' : 'Mute sound', profile.mute ? 'VolumeX' : 'Volume2', 'sound')}</div>`
}
const modes: [string, string, Icon][] = [
  ['play', 'Play', 'Play'],
  ['career', 'Career', 'Trophy'],
  ['forge', 'Trackforge', 'Route'],
  ['garage', 'Garage', 'CarFront'],
  ['custom', 'Custom race', 'Flag'],
  ['settings', 'Settings', 'Settings'],
]
export function homeMenu(active: number) {
  ui.innerHTML = `<main class="home show"><div class="shade"></div>${logo}${account()}
    <nav class="modes">${modes.map(([id, label, i], j) => `<button class="mode ${active === j ? 'current' : ''}" data-action="${id}"><span class="fill"></span>${icon(i)}<b>${label}</b>${icon('ChevronsRight')}</button>`).join('')}</nav>
    <div class="keys"><kbd>${icon('ArrowUp')}</kbd><kbd>${icon('ArrowDown')}</kbd> Navigate <kbd>Enter ${icon('CornerDownLeft')}</kbd> Select</div>
    ${carSwitch(profile.car)}
  </main>`
}
export function carSwitch(car: number) {
  return `<div class="carswitch">${ib('prev', 'Previous car', 'ChevronLeft')}
  <button data-action="garage"><small>${!unlocked(car) ? 'Locked' : critical(profile.damage[car]) ? '<em>Repair required</em>' : cars[car].category}</small><b>${cars[car].name}</b></button>
  ${ib('next', 'Next car', 'ChevronRight')}</div>`
}
export function page(title: string, html: string, cls = '', back = 'home') {
  ui.innerHTML = `<main class="sub ${cls} show"><div class="shade"></div>
  <div class="pagehead">${ib(back, 'Back', 'ArrowLeft')}<h1>${title}</h1></div>
  ${account()}<section class="pane">${html}</section></main>`
}
let toastId = 0
export function toast(message: string) {
  const n = $('#toast')
  n.textContent = message
  n.className = 'open'
  clearTimeout(toastId)
  toastId = window.setTimeout(() => (n.className = ''), 2800)
}
export function loading(text: string) {
  const l = $('#loading')
  l.style.display = 'grid'
  l.style.opacity = '1'
  l.textContent = text
}
export function ready() {
  const l = $('#loading')
  l.style.opacity = '0'
  setTimeout(() => {
    if (l.style.opacity === '0') l.style.display = 'none'
  }, 350)
}
window.addEventListener('storageError', () => toast('Storage unavailable. Changes last only this session.'))
