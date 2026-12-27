import type { Engine } from './engine'
import type { Sound } from './sound'
import { Course } from './course'
import { Simulation, type Controls } from './sim'
import { cars, clock, mod, clamp, type Track } from './types'
import { profile, recordKey, save, escapeText } from './save'
import { ib, btn, ui, $, toast, money } from './ui'
import { components, critical, damageKeys, estimate, noDamage, percent, stockParts, worst } from './parts'
import { breakdown } from './racing/breakdown'
import { lapAttempt } from './racing/lapAttempt'
import { maxTicks, Recorder, steady } from './racing/replay'
import { SplitDisplay } from './racing/splitDisplay'
import { badge } from './profile/panel'
import { earnedMilestones, newMilestones } from './profile/summary'
import './race.css'

export type EventMode =
  | 'Quick race'
  | 'Custom race'
  | 'Career'
  | 'Time trial'
  | 'Free drive'
  | 'Test drive'
  | 'Track Wars'
  | 'Publication lap'
  | 'Ranked lap'
/** One driver's lap in a shared match. It runs in a stock car and never touches the profile. */
export type MatchTurn = {
  driver: string
  round: number
  car: number
  /** The time to beat, or 0. */
  target: number
  /** Receives the finish time, or null for a retired turn. */
  done: (time: number | null) => void
}
/** What came of a lap that was sent to the server. */
export type LapCheck = {
  title: string
  /** Plain text. */
  message?: string
  /** Trusted markup. */
  html?: string
  /** The same lap may be sent again. */
  resend: boolean
}
/** A lap the server drives again. It runs in a stock car and never touches the profile. */
export type ServerLap = {
  send: (replay: string) => Promise<LapCheck>
  /** What the server does with the lap, shown while it checks. */
  checking: string
  /** What the driver has to do, shown when paused. */
  goal: string
  /** The label of the way back to where the lap started. */
  exit: string
}
export type EventSpec = {
  track: Track
  mode: EventMode
  laps: number
  opponents: number
  difficulty: number
  round?: number
  turn?: MatchTurn
  /** Started from the Community list, which is where leaving the race returns to. */
  community?: boolean
  server?: ServerLap
}
export const cameraNames = ['Chase', 'Close chase', 'Hood', 'Cockpit']
export const units = (speed: number) => Math.round(speed * (profile.units === 'mph' ? 0.621371 : 1))
export function diagram(course: Course, drivers = 0) {
  const pts = course.samples
  const xs = pts.map((p) => p.x),
    zs = pts.map((p) => p.z),
    l = Math.min(...xs),
    r = Math.max(...xs),
    t = Math.min(...zs),
    b = Math.max(...zs)
  const scale = 172 / Math.max(1, r - l, b - t)
  const project = (x: number, z: number) => [100 + (x - (r + l) / 2) * scale, 100 + (z - (b + t) / 2) * scale]
  const d = pts
    .filter((_, i) => !(i % 3))
    .map((p) =>
      project(p.x, p.z)
        .map((x) => x.toFixed(1))
        .join(',')
    )
    .join(' ')
  const [x, y] = project(pts[0].x, pts[0].z)
  const svg = `<svg class="map" viewBox="0 0 200 200" fill="none" stroke-linejoin="round"><polygon points="${d}" stroke="#0a111bbb" stroke-width="10"/><polygon points="${d}" stroke="#fffc" stroke-width="4"/><path d="M${x - 4} ${y - 4}h8v8h-8Z" fill="#ff5117" stroke="white"/>${Array.from(
    { length: drivers },
    (_, i) => drivers - 1 - i
  )
    .map(
      (i) =>
        `<circle id="racer${i}" r="${i ? 4.5 : 6.7}" fill="${i ? '#fbfeff' : '#ff5513'}" stroke="${i ? '#182331' : 'white'}" stroke-width="2"/>`
    )
    .join('')}</svg>`
  return { svg, project }
}
export class Race {
  sim: Simulation
  private count = 3
  private record = ''
  private best = 0
  private previous = 0
  private lapTimes: number[] = []
  // Taken at the start, because a lap record is saved before the finish.
  private held = earnedMilestones(profile)
  private split: SplitDisplay | null = null
  private gate = 0
  private feedback = 0
  private dirty = false
  private lastSave = -1
  private recorder?: Recorder
  private map: ReturnType<typeof diagram>
  private fields: Record<string, HTMLElement> = {}
  paused = false
  done = false
  constructor(
    private e: Engine,
    private sound: Sound,
    public event: EventSpec,
    touch: string,
    private close: () => void,
    private restart: () => void,
    private service: () => void
  ) {
    const c = new Course(event.track)
    const { turn } = event
    const car = turn ? turn.car : profile.car,
      parts = turn ? stockParts() : profile.parts[car]
    this.sim = event.server
      ? lapAttempt(c)
      : new Simulation(c, {
          ...event,
          car,
          upgrade: parts.engine,
          parts,
          damage: this.isolated ? noDamage() : profile.damage[car],
        })
    if (event.server) this.recorder = this.sim.recorder = new Recorder()
    this.map = diagram(c, this.sim.drivers.length)
    this.record = recordKey(event.track)
    this.best = this.previous = (turn ? turn.target : event.server ? 0 : profile.pb[this.record]) || 0
    e.race(this.sim)
    if (!event.laps) this.count = 0
    else {
      sound.play('count')
      e.follow(this.sim, 0, this.count)
    }
    ui.innerHTML = `<main class="hud show">
      <div class="topinfo">
        ${event.opponents ? `<div class="stat"><small>Position</small><b id="pos">1</b><span> / ${event.opponents + 1}</span></div>` : ''}
        <div class="stat"><small>${turn ? 'Round ' + turn.round : event.laps ? 'Lap' : event.mode}</small>${turn ? `<strong>${escapeText(turn.driver)}</strong>` : event.laps ? `<b id="lap">1</b><span> / ${event.laps}</span>` : `<strong>${escapeText(event.track.name)}</strong>`}</div>
        <div class="times"><small>Lap time</small><b id="time">00:00.000</b><div>${turn ? 'TO BEAT' : 'BEST'} &nbsp;<span id="best">${this.best ? clock(this.best) : '--:--.---'}</span></div></div>
      </div>
      <div class="racebuttons">${ib('cam', 'Camera (C)', 'Camera')}${ib('pause', 'Pause (Esc)', 'Pause')}</div>
      <div class="signal" id="signal"></div><div class="warning" id="warning"></div>
      ${event.laps ? '<div class="split" id="split" role="status"></div>' : ''}
      <div class="minimap">${this.map.svg}<small id="gates"></small></div>
      <div class="cluster">
        <div class="slide-angle" id="angle"></div>
        <div class="reading"><b id="speed">0</b><div><span id="gear">1</span><small>${profile.units}</small></div></div>
        <div class="revs"><i id="rpm"></i></div><div class="dial"><span id="revcount">0 RPM</span><span id="damage"></span></div>
        <div id="boost" class="boost"><div><b>N₂O</b><div class="tank"><i id="nitro"></i></div><strong id="reserve"></strong></div></div>
      </div>
      <div id="racingtips" class="racingtips"><kbd>WASD</kbd> Drive &nbsp; <kbd>Space</kbd> Drift &nbsp; <kbd>Shift</kbd> Nitro &nbsp; <kbd>C</kbd> Camera &nbsp; <kbd>R</kbd> Recover</div>
      ${touch}</main>`
    ui.querySelectorAll<HTMLElement>('[id]').forEach((n) => (this.fields[n.id] = n))
    if (event.laps) this.split = new SplitDisplay(this.fields.split)
    this.hud()
  }
  private put(id: string, value: string | number) {
    const el = this.fields[id]
    if (el && el.textContent !== String(value)) el.textContent = String(value)
  }
  private hud() {
    const sim = this.sim,
      d = sim.player,
      event = this.event
    this.put('pos', sim.position)
    this.put('lap', sim.lap)
    this.put('time', clock(sim.lapTime))
    this.put('gear', d.gear === -1 ? 'R' : d.gear)
    this.put('speed', units(Math.abs(d.speed) * 3.6))
    this.put('revcount', Math.round(d.rpm / 10) * 10 + ' RPM')
    const key = worst(d.condition),
      value = d.condition[key]
    const angle = Math.round((Math.abs(d.sideslip) * 180) / Math.PI)
    this.put(
      'angle',
      d.limping ? 'Limp mode' : angle >= 8 && d.slip > 0.25 && d.impact < 0.1 ? 'Drift  ' + angle + '°' : ''
    )
    this.put('damage', value > 0 ? (d.limping ? 'CRITICAL' : key.toUpperCase()) + ' ' + percent(value) : '')
    this.fields.damage.classList.toggle('urgent', d.limping)
    this.put(
      'reserve',
      d.limping ? 'OFF' : d.nitro > 0 ? (Math.ceil(d.nitro * 10 - 1e-8) / 10).toFixed(1) + ' s' : 'OUT'
    )
    this.fields.nitro.style.transform = 'scaleX(' + d.nitro / d.nitroMax + ')'
    this.fields.boost.classList.toggle('firing', d.boosting)
    this.fields.boost.classList.toggle('empty', d.nitro <= 0 || d.limping)
    this.fields.rpm.style.transform = 'scaleX(' + clamp(d.rpm / 8350, 0.04, 1) + ')'
    this.put(
      'gates',
      event.laps ? 'Checkpoint  ' + sim.nextCheckpoint + ' / ' + sim.checkpoints.length : 'Lap ' + sim.lap
    )
    this.put(
      'warning',
      sim.loopRecovery > 0
        ? 'More speed needed · Keep accelerating'
        : sim.missedCheckpoint
          ? 'Missed gate · R to recover'
          : sim.wrongWay
            ? 'Wrong way'
            : this.feedback > 0
              ? 'Lap  ' + clock(sim.lastLap)
              : ''
    )
    this.put('signal', this.count > 0 ? Math.ceil(this.count) : event.laps && sim.time < 0.72 ? 'GO' : '')
    this.fields.racingtips.style.opacity = sim.time < 5 ? '1' : '0'
    sim.drivers.forEach((d) => {
      const [x, y] = this.map.project(d.x, d.z),
        n = this.fields['racer' + d.index]
      n.setAttribute('cx', String(x))
      n.setAttribute('cy', String(y))
    })
  }
  step(dt: number, input: Controls) {
    if (this.paused || this.done) return
    if (this.count > 0) {
      const prev = Math.ceil(this.count)
      this.count -= dt
      if (this.count <= 0) this.sound.play('go')
      else if (Math.ceil(this.count) !== prev) this.sound.play('count')
    } else {
      const sim = this.sim
      sim.step(dt, this.recorder ? steady(input) : input)
      this.trackDamage()
      this.feedback -= dt
      if (sim.nextCheckpoint !== this.gate) {
        this.gate = sim.nextCheckpoint
        this.fields.gates.animate([{ color: '#71ffbe' }, { color: '#fff' }], 550)
      }
      this.split?.update(sim.sectors.latest, dt)
      if (sim.player.completed > this.lapTimes.length) {
        this.lapTimes.push(sim.lastLap)
        this.feedback = 2.2
        if (this.event.laps && !this.isolated && (!this.best || sim.bestLap < this.best)) {
          this.best = sim.bestLap
          profile.pb[this.record] = this.best
          save()
          this.put('best', clock(this.best))
        }
        if (!sim.finished) this.sound.play('lap')
      }
    }
    this.e.follow(this.sim, dt, this.count)
    this.hud()
    if (this.recorder && (this.sim.recoveries || this.recorder.ticks > maxTicks)) this.discard()
    else if (this.sim.finished) this.finish()
  }
  /** Test drives, server checked laps and match turns start healthy and leave the garage car alone. */
  private get isolated() {
    return this.event.mode === 'Test drive' || !!this.event.turn || !!this.event.server
  }
  private trackDamage() {
    if (this.isolated) return
    const d = this.sim.player
    if (damageKeys.some((k) => profile.damage[d.car][k] !== d.condition[k])) {
      profile.damage[d.car] = { ...d.condition }
      this.dirty = true
    }
    if (this.dirty && this.sim.time - this.lastSave >= 0.5) this.flushDamage()
  }
  flushDamage() {
    if (!this.dirty) return
    this.dirty = false
    this.lastSave = this.sim.time
    save()
  }
  private report(priced = true) {
    const d = this.sim.player.condition
    if (this.event.turn) return '<p>Damage only lasts for this turn. A retired turn scores no points.</p>'
    if (this.event.server) return `<p>${this.event.server.goal}</p>`
    if (this.event.mode === 'Test drive')
      return '<p>Test drive damage stays in Trackforge. Your garage car is safe.</p>'
    const bill = estimate(d)
    if (!bill) return ''
    return `<div class="damage-report ${critical(d) ? 'urgent' : ''}"><strong>${critical(d) ? 'Repairs required before next start' : 'Damage saved'}${priced ? ' · ' + money(bill) : ''}</strong>
      <p>${components
        .filter((k) => d[k] > 0)
        .map((k) => k[0].toUpperCase() + k.slice(1) + ' ' + escapeText(percent(d[k])))
        .join(' · ')}</p></div>`
  }
  private retry() {
    if (this.event.turn) return btn('retire', 'Retire turn', 'Flag')
    if (!this.isolated && critical(this.sim.player.condition))
      return btn(
        'service',
        this.done ? 'Repair in garage' : 'Retire & repair',
        'Wrench',
        this.done ? 'btn primary' : 'btn'
      )
    return btn(
      'restart',
      this.done ? 'Race again' : 'Restart',
      'RotateCcw',
      this.done ? 'btn primary' : 'btn'
    )
  }
  /** A lap with a recovery, or one of over ten minutes, never counts, so stop it right away. */
  private discard() {
    this.done = true
    this.verdict({
      title: 'Lap not counted',
      message: this.sim.recoveries
        ? 'The car was put back on the road. Drive the whole lap without recovering.'
        : 'A lap the server checks can take up to ten minutes.',
      resend: false,
    })
  }
  private verdict({ title, message = '', html = '', resend }: LapCheck) {
    $('.modal')?.remove()
    this.overlay(
      `<small>${escapeText(this.event.track.name)} · ${this.event.mode}</small><h2>${title}</h2>
      ${message && `<p>${escapeText(message)}</p>`}${html}
      <div class="finish-actions">${resend ? btn('resend', 'Send lap again', 'Upload', 'btn primary') : ''}
      ${html ? '' : btn('restart', 'Drive again', 'RotateCcw', resend ? 'btn' : 'btn primary')}
      ${btn('exit', this.event.server!.exit, 'ArrowLeft', html ? 'btn primary' : 'btn')}</div>`,
      'finish'
    )
  }
  private async submit() {
    $('.modal')?.remove()
    this.overlay(
      `<small>${escapeText(this.event.track.name)} · ${this.event.mode}</small><h2>Checking your lap</h2>
      <p class="turn-time">${clock(this.sim.finishTime)}</p><p>${this.event.server!.checking}</p>`,
      'finish'
    )
    const sheet = $('.modal')
    const check = await this.event.server!.send(this.recorder!.encode())
    if (sheet.isConnected) this.verdict(check)
  }
  private finish() {
    this.done = true
    const s = this.sim,
      e = this.event
    this.sound.play('finish')
    if (e.server) return void this.submit()
    if (e.turn) {
      this.overlay(
        `<small>Track Wars · Round ${e.turn.round}</small><h2>${escapeText(e.turn.driver)}</h2>
        <p class="turn-time">${clock(s.finishTime)}</p>${btn('exit', 'Continue', 'ArrowRight', 'btn primary')}`
      )
      return
    }
    const best = !this.previous || s.bestLap < this.previous
    const reward =
      e.mode === 'Career'
        ? s.position === 1
          ? 9500
          : 2400
        : e.mode === 'Time trial'
          ? best
            ? 2000
            : 850
          : Math.round(1000 + 3000 * (1 - (s.position - 1) / s.drivers.length))
    const xp = s.position === 1 ? 500 : 250
    const xpBefore = profile.stars
    profile.credits += reward
    profile.stars += xp
    let extra = ''
    if (e.round !== undefined) {
      const i = e.round,
        old = profile.career[i]
      profile.career[i] = old ? Math.min(old, s.position) : s.position
      extra =
        s.position === 1
          ? old === 1
            ? 'Event won'
            : i === 0
              ? 'Strada series unlocked · Vortex RS added to garage'
              : i === 4
                ? 'Championship complete'
                : 'Next event unlocked'
          : 'Finish first to advance'
    }
    save()
    const unlocks = newMilestones(this.held, profile)
    const result =
      e.mode === 'Time trial'
        ? best
          ? 'New best lap'
          : 'Trial complete'
        : s.position === 1
          ? 'Victory'
          : 'Finish · P' + s.position
    const repair = e.mode === 'Test drive' ? 0 : estimate(s.player.condition)
    const rows = breakdown({
      raceTime: s.finishTime,
      laps: this.lapTimes,
      previousBest: this.previous,
      credits: reward,
      xp: profile.stars - xpBefore,
      repair,
    })
    this.overlay(
      `<small>${escapeText(e.track.name)} · ${e.mode}</small><h2>${result}</h2>
      ${rows}${extra ? '<p>' + extra + '</p>' : ''}${unlocks.length ? `<div class="unlocks"><small>${unlocks.length > 1 ? 'New badges' : 'New badge'}</small><ul class="badges">${unlocks.map(badge).join('')}</ul></div>` : ''}${this.report(false)}
      <div class="finish-actions">${this.retry()}
      ${repair && !critical(s.player.condition) ? btn('service', 'Repair in garage', 'Wrench') : ''}
      ${btn('exit', e.mode === 'Career' ? 'Career' : this.event.community ? 'Back to Community' : 'Main menu', 'ArrowLeft')}</div>`,
      'finish'
    )
  }
  private overlay(html: string, cls = '') {
    ui.insertAdjacentHTML(
      'beforeend',
      `<div class="modal"><section class="sheet ${cls}">${html}</section></div>`
    )
  }
  action(id: string) {
    if (id !== 'cam' && id !== 'respawn') this.flushDamage()
    const { turn } = this.event
    if (turn && ((id === 'retire' && this.paused) || (this.done && ['exit', 'back'].includes(id)))) {
      this.close()
      turn.done(this.done ? this.sim.finishTime : null)
      return
    }
    if (id === 'service' && (this.paused || this.done) && !this.isolated) {
      this.service()
      return
    }
    if (id === 'exit' || (id === 'back' && this.done)) {
      this.close()
      return
    }
    if (id === 'restart') {
      this.restart()
      return
    }
    if (id === 'resend' && this.done) return void this.submit()
    if (this.done) return
    if (id === 'cam') {
      profile.camera = mod(profile.camera + 1, 4)
      save()
      this.e.snap = true
      this.e.follow(this.sim, 0, this.count)
      this.e.render(0)
      this.e.canvas.animate([{ filter: 'brightness(.5) blur(4px)' }, { filter: 'none' }], 210)
      toast(cameraNames[profile.camera])
      return
    }
    if (id === 'respawn') {
      if (this.event.server && this.count > 0) return
      this.sim.respawn()
      this.e.snap = true
      return
    }
    if (id === 'resume' || id === 'pause' || id === 'back') {
      if (this.paused) {
        this.paused = false
        $('.modal')?.remove()
        return
      }
      this.paused = true
      const leave =
        this.event.server?.exit ??
        (this.event.mode === 'Test drive'
          ? 'Return to Trackforge'
          : this.event.mode === 'Career'
            ? 'Back to career'
            : this.event.community
              ? 'Back to Community'
              : 'Main menu')
      this
        .overlay(`<small>${escapeText(this.event.track.name)} · ${cars[this.sim.player.car].name}</small><h2>Paused</h2>
        ${this.report()}${btn('resume', 'Resume', 'Play', 'btn primary')}${this.retry()}${btn('cam', 'Change camera', 'Camera')}${turn ? '' : btn('exit', leave, 'ArrowLeft')}
        <p>WASD or arrows to drive. Hold S to reverse. Tap Space to drift, then countersteer. Hold Shift with throttle for nitro. C changes camera, R recovers your car.</p>`)
    }
  }
}
