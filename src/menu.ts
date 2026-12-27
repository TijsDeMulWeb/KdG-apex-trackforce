import { type Engine } from './engine'
import { purchase, workshop, type Tab } from './workshop'
import { critical } from './parts'
import { Course } from './course'
import { tracks } from './tracks'
import { profile, recordKey, escapeText, save, unlocked } from './save'
import { diagram, cameraNames, type EventMode, type EventSpec } from './race'
import { cars, clock, mod, pad, biomes, type Track } from './types'
import { btn, icon, page, ui, row, select, range, homeMenu, account, $, type Icon } from './ui'
import { profilePanel } from './profile/panel'
import { careerEvents } from './profile/summary'
import { account as cloud } from './forge/cloudLibrary'
import { careerSpec, difficulty, laps, quickRace } from './home/nextEvent'
import { type SharedCircuit } from './publication'
import { rankedLap, rankings, showStandings } from './community/rankings'
import { emailSignIn, logout, register, session, signIn } from './account/session'
import { CommunityLibrary } from './community/library'
import './menu.css'

const numbered = (arr: string[]) => Object.fromEntries(arr.map((name, i) => [i, name]))
const strip = (id: string, title: string, subtitle: string, ico: Icon, active = false) => `
  <button data-action="${id}" class="choice ${active ? 'lead' : ''}">
    ${icon(ico)}<div><h3>${title}</h3><span>${subtitle}</span></div>${icon('ChevronRight')}
  </button>`
const carSelect = () =>
  row('Vehicle', select('car', profile.car, numbered(cars.filter((_, i) => unlocked(i)).map((v) => v.name))))
const startButton = (label = 'Start race') => btn('launch', label, 'Play', 'btn primary')
export class Menu {
  view = 'home'
  current = 0
  private tab: Tab = 'style'
  private pending?: EventSpec
  displayed = profile.car
  route = 0
  selection: EventMode = 'Custom race'
  laps = 2
  opponents = 4
  difficulty = 0
  weather: Track['weather'] = 'clear'
  hour = 16.6
  private orbitX = 0
  private dragging = false
  /** The published circuit that is open, from a link or from Community. */
  circuit: SharedCircuit | null = null
  readonly community = new CommunityLibrary(this, (spec) => this.launch(spec))
  constructor(
    private e: Engine,
    private launch: (ev: EventSpec) => void,
    private forge: () => void,
    private trackWars: () => void
  ) {
    const c = e.canvas
    c.addEventListener('pointerdown', (ev) => {
      if (e.mode !== 'garage') return
      this.dragging = true
      this.orbitX = ev.clientX
      c.setPointerCapture(ev.pointerId)
    })
    c.addEventListener('pointermove', (ev) => {
      if (e.mode === 'garage' && this.dragging) {
        e.orbit -= (ev.clientX - this.orbitX) * 0.009
        this.orbitX = ev.clientX
      }
    })
    c.addEventListener('pointerup', () => (this.dragging = false))
    c.addEventListener('pointercancel', () => (this.dragging = false))
    const reconnect = () => this.view === 'driver' && this.driver()
    window.addEventListener('online', reconnect)
    window.addEventListener('offline', reconnect)
  }
  get available() {
    return [...tracks, ...profile.tracks, ...(cloud?.circuits.map((c) => c.track) ?? [])]
  }
  get selected() {
    return this.available[this.route] ?? tracks[0]
  }
  home() {
    this.view = 'home'
    if (this.e.mode !== 'menu') this.e.home()
    this.displayed = profile.car
    homeMenu(this.current)
  }
  highlight(i: number) {
    const items = ui.querySelectorAll('[data-nav]')
    this.current = mod(i, items.length)
    items.forEach((el, j) => el.classList.toggle('current', j === this.current))
  }
  private driver() {
    this.view = 'driver'
    page('Driver profile', profilePanel(), 'events profile')
  }
  private show(car: number) {
    this.displayed = car
    this.e.displayCar(car)
  }
  private commit(car: number) {
    if (!unlocked(car)) return
    profile.car = car
    save()
  }
  changeCar(car: number) {
    this.commit(car)
    this.show(car)
  }
  private preview(car: number) {
    this.show(car)
    this.garage()
  }
  action(id: string) {
    const a = Number(id.split('-')[1])
    if (id === 'home' || id === 'back') {
      if (this.view === 'shared' && this.community.previewing) this.community.show()
      else if (this.view === 'setup' && this.selection !== 'Custom race') this.play()
      else this.home()
    } else if (id === 'play') this.play()
    else if (id === 'garage') {
      if (this.view !== 'garage') {
        this.pending = undefined
        this.tab = critical(profile.damage[profile.car]) ? 'repairs' : 'style'
        this.e.home(true)
        this.displayed = profile.car
      }
      this.garage()
    } else if (id === 'career') this.career()
    else if (id === 'forge') this.forge()
    else if (id === 'wars') this.trackWars()
    else if (id === 'settings') {
      if (this.e.mode !== 'menu') this.e.home()
      this.settings()
    } else if (id === 'driver') {
      if (this.e.mode !== 'menu') this.e.home()
      this.driver()
    } else if (id === 'sign-in') signIn()
    else if (id === 'email-login') emailSignIn()
    else if (id === 'register') register()
    else if (id === 'logout') logout()
    else if (id === 'prev' || id === 'next') {
      const delta = id === 'prev' ? -1 : 1
      let car = mod(this.displayed + delta, cars.length)
      if (this.view === 'garage') this.preview(car)
      else {
        if (!unlocked(car)) car = mod(car + delta, cars.length)
        this.changeCar(car)
        this.home()
      }
    } else if (id === 'community' || id.startsWith('community-')) this.community.action(id)
    else if (id === 'shared') this.community.drivePreview()
    else if (id === 'ranked') this.launch(rankedLap(this.circuit!))
    else if (id === 'quick') this.launch(quickRace())
    else if (id === 'trial' && this.view === 'home' && critical(profile.damage[profile.car]))
      // The setup screen would only delay the repairs this car needs before any start.
      this.launch({ mode: 'Time trial', track: tracks[0], laps: 3, opponents: 0, difficulty: 0 })
    else if (['custom', 'trial', 'free'].includes(id)) {
      this.selection = id === 'custom' ? 'Custom race' : id === 'trial' ? 'Time trial' : 'Free drive'
      this.route = 0
      this.weather = this.selected.weather
      this.hour = this.selected.hour
      this.setup()
    } else if (id === 'launch') {
      const custom = this.selection === 'Custom race'
      const track = structuredClone(this.selected)
      if (custom) {
        track.weather = this.weather
        track.hour = this.hour
      }
      this.launch({
        mode: this.selection,
        track,
        laps: custom ? this.laps : this.selection === 'Time trial' ? 3 : 0,
        opponents: custom ? this.opponents : 0,
        difficulty: this.difficulty,
      })
    } else if (id.startsWith('event-')) {
      if (!a || profile.career[a - 1] === 1) this.launch(careerSpec(a))
    } else if ((id.startsWith('paint-') || id.startsWith('rim-')) && unlocked(this.displayed)) {
      const data = id.startsWith('rim') ? profile.wheels : profile.colors
      data[this.displayed] = a
      save()
      this.e.displayCar(this.displayed)
      this.garage()
    } else if (id === 'rejoin' && this.pending && this.displayed === profile.car) {
      this.launch(this.pending)
    } else if (this.view === 'garage') {
      if (id.startsWith('car-')) this.preview(a)
      else if (id === 'select-car') {
        this.commit(this.displayed)
        this.garage()
      } else if (id === 'tab-upgrades' || id === 'tab-style' || id === 'tab-repairs') {
        this.tab = id.slice(4) as Tab
        this.garage()
      } else if (purchase(this.displayed, id)) {
        this.e.vehicles[0].setDamage(profile.damage[this.displayed])
        this.garage()
      }
    }
  }
  field(key: string, value: string) {
    const n = Number(value)
    if (key === 'driver') {
      profile.driver = value.trim().slice(0, 14) || 'Player 01'
      $('.account').outerHTML = account()
    }
    if (key === 'car') this.changeCar(n)
    if (key === 'track') {
      this.route = n
      this.weather = this.selected.weather
      this.hour = this.selected.hour
      this.setup()
    }
    if (key === 'laps' || key === 'opponents' || key === 'difficulty' || key === 'hour') this[key] = n
    if (key === 'weather') this.weather = value as Track['weather']
    if (key === 'weather' || key === 'hour') this.review()
    if (key === 'volume' || key === 'music' || key === 'camera' || key === 'quality') profile[key] = n
    if (key === 'quality') this.e.resize()
    if (key === 'cycle') profile.cycle = !!n
    if (key === 'units') profile.units = value
    save()
  }
  play() {
    if (this.e.mode !== 'menu') this.e.home()
    this.view = 'play'
    page(
      'Play',
      `
      <small>Choose your event</small>
      ${strip('quick', 'Quick race', 'Summit Park · 1 lap · 3 rivals', 'Flag', true)}
      ${strip('trial', 'Time trial', 'Three laps to set a personal best', 'Timer')}
      ${strip('free', 'Free drive', 'Explore a circuit at your own pace', 'Route')}
      ${strip('custom', 'Custom race', 'Choose a circuit and race conditions', 'Settings2')}
      ${strip('wars', 'Track Wars', 'Build and race together · 2 to 4 players', 'Users')}
      <div class="rule"></div>${carSelect()}
    `,
      'events'
    )
  }
  private review() {
    this.e.preview({ ...this.selected, hour: this.hour, weather: this.weather })
  }
  /** The page behind a public link. */
  shared(circuit: SharedCircuit) {
    this.circuit = circuit
    const { track, seconds } = circuit
    this.view = 'shared'
    this.e.preview(track)
    const course = new Course(track)
    page(
      'Shared circuit',
      `<div class="coursecard">${diagram(course).svg}<div><small>${biomes[track.biome]}</small><h2>${escapeText(track.name)}</h2>
      <p>${(course.length / 1000).toFixed(2)} km · ${track.surface}</p><p>Creator's test lap &nbsp; ${clock(seconds)}</p></div></div>
      ${btn('shared', 'Drive this circuit', 'Play', 'btn primary')}${rankings()}`,
      'setup'
    )
    showStandings(circuit)
  }
  setup() {
    this.view = 'setup'
    this.review()
    const t = this.selected,
      c = new Course(t),
      custom = this.selection === 'Custom race'
    const pb = profile.pb[recordKey(t)]
    page(
      this.selection,
      `
      <div class="coursecard">${diagram(c).svg}<div><small>${biomes[t.biome]}</small><h2>${escapeText(t.name)}</h2>
      <p>${(c.length / 1000).toFixed(2)} km · ${t.surface}</p>
      ${custom ? '' : '<p>Best lap &nbsp; ' + (pb ? clock(pb) : '—') + '</p>'}</div></div>
      <div class="group">
      ${row('Circuit', select('track', this.route, numbered(this.available.map((v, i) => (i >= tracks.length ? '★ ' : '') + v.name))))}
      ${carSelect()}
      ${
        custom
          ? `
        ${row('Laps', select('laps', this.laps, { 1: '1', 2: '2', 3: '3', 5: '5', 10: '10' }))}
        ${row('Opponents', select('opponents', this.opponents, numbered(Array.from({ length: 8 }, (_, i) => String(i)))))}
        ${row('Difficulty', select('difficulty', this.difficulty, difficulty))}
        ${row('Weather', select('weather', this.weather, { clear: 'Clear', rain: 'Rain', mist: 'Mist' }))}
        ${row('Lighting', select('hour', this.hour, { [t.hour]: 'Circuit default', 6.3: 'Dawn', 12: 'Noon', 17.5: 'Sunset', 22: 'Night' }))}
      `
          : `<p>${this.selection === 'Time trial' ? 'Three timed laps. Your fastest valid lap is saved on this device.' : 'Unlimited laps. Pause whenever you want to leave.'}</p>`
      }
      </div>${startButton(custom ? 'Start race' : this.selection === 'Time trial' ? 'Start trial' : 'Drive')}`,
      'setup',
      custom ? 'home' : 'play'
    )
  }
  career() {
    this.view = 'career'
    page(
      'Career',
      `<small>Championship &nbsp; / &nbsp; ${profile.career.filter((v) => v === 1).length} of 5 victories</small>
      ${careerEvents
        .map((name, i) => {
          const c = careerSpec(i),
            open = !i || profile.career[i - 1] === 1,
            win = profile.career[i] === 1
          return `<button data-action="event-${i}" class="choice ${open && !win ? 'lead' : ''}" ${open ? '' : 'disabled'}>
        <b>${pad(i + 1)}</b><div><h3>${name}</h3><span>${c.track.name} · ${laps(c.laps)} · ${difficulty[c.difficulty as 0 | 1 | 2]}</span></div>
        ${icon(win ? 'Trophy' : open ? 'ChevronRight' : 'Lock')}</button>`
        })
        .join('')}
      <p>Win each event to advance. ${unlocked(2) ? 'Vortex RS unlocked.' : 'First victory unlocks the Vortex RS.'}</p>${carSelect()}`,
      'events career'
    )
  }
  service(spec: EventSpec) {
    this.e.home(true)
    this.displayed = profile.car
    this.pending = spec
    this.tab = 'repairs'
    this.garage()
  }
  garage() {
    const refresh = this.view === 'garage' && !!$('.garage .pane')
    const previous = refresh ? $('.pane').scrollTop : 0
    let id =
      refresh && document.activeElement?.matches(':focus-visible')
        ? (document.activeElement as HTMLElement).dataset.action
        : ''
    if (id?.startsWith('car-')) id = 'car-' + this.displayed
    this.view = 'garage'
    page('Garage', workshop(this.displayed, this.tab, !!this.pending), 'garage')
    ui.querySelector('main')!.insertAdjacentHTML(
      'beforeend',
      '<small class="orbit-tip">Drag to rotate</small>'
    )
    if (refresh) {
      $('.garage').classList.remove('show')
      $('.pane').style.animation = 'none'
      $('.pane').scrollTop = previous
      if (id) this.refocus(id)
    }
  }
  private refocus(id: string) {
    const find = (s: string) => ui.querySelector<HTMLElement>(s)
    let target = find('[data-action="' + id + '"]:not(:disabled)')
    // "Select car" removes itself. Move on to driving, never to a button that spends credits.
    if (!target && id === 'select-car')
      target =
        find('.pane [data-action=play], .pane [data-action=rejoin]') ??
        find('[data-action="car-' + this.displayed + '"]')
    target?.focus()
  }
  settings() {
    this.view = 'settings'
    page(
      'Settings',
      `
      <div class="group">
      ${session?.name ? '' : row('Driver', `<input data-field="driver" maxlength="14" value="${escapeText(profile.driver)}">`)}
      ${row('Graphics', select('quality', profile.quality, { 0: 'Performance', 1: 'Balanced', 2: 'High' }))}
      ${row('Camera', select('camera', profile.camera, numbered(cameraNames)))}
      ${row('Speed units', select('units', profile.units, { 'km/h': 'km/h', mph: 'mph' }))}
      ${row('Day / night cycle', select('cycle', Number(profile.cycle), { 0: 'Fixed', 1: '12-minute day' }))}
      ${row('Master volume', range('volume', profile.volume, 0, 1, 0.01))}
      ${row('Menu music', range('music', profile.music, 0, 1, 0.01))}
      </div>
      <div class="rule"></div>
      <div class="control-list"><h3>${icon('Keyboard')} Keyboard</h3><p>WASD or arrows to drive. Hold brake to reverse. Tap Space to drift. Hold Shift with throttle for nitro. C switches camera, R recovers your car, Esc pauses.</p>
      <h3>${icon('Gamepad2')} Gamepad</h3><p>Steer with the left stick. RT accelerates, LT brakes, A drifts, B boosts with throttle, X switches camera, Y recovers and Start pauses.</p></div>
    `,
      'settings'
    )
  }
}
