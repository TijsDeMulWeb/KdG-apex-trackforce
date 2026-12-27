import './style.css'
import { choosing } from './account/dialog'
import { askWhenIdle, openProgress } from './account/progress'
import { Engine } from './engine'
import { Forge } from './forge'
import { account as cloud } from './forge/cloudLibrary'
import { Input } from './input'
import { Race, type EventSpec } from './race'
import { Menu } from './menu'
import { copyLink } from './shareLink'
import { shared, withdrawn } from './publication'
import { Sound } from './sound'
import { profile, save } from './save'
import { mod } from './types'
import { critical } from './parts'
import { TrackWars } from './trackWars/trackWars'
import { homeMenu, loading, ready, ui, $, account, toast } from './ui'

async function start() {
  await openProgress()
  const engine = new Engine(),
    sound = new Sound()
  let race: Race | null = null,
    busy = true
  const input = new Input(command)
  const menu = new Menu(
    engine,
    raceStart,
    () => forge.open(),
    () => trackWars.open()
  )
  const forge = new Forge(
    engine,
    () => menu.home(),
    (track) => raceStart({ mode: 'Test drive', track, laps: 0, opponents: 0, difficulty: 0 }),
    raceStart
  )
  const trackWars = new TrackWars(engine, input, raceStart, () => menu.play())
  const driving = () => !!race && !race.paused && !race.done
  const locked = () => busy || !!race?.paused || !!race?.done
  askWhenIdle(() => !busy && !race && !forge.active && !trackWars.active)
  await Promise.all([engine.load(), cloud?.refresh()])
  if (shared) menu.shared(shared)
  else if (withdrawn) menu.community.withdrawn()
  else homeMenu(0)
  engine.render(0)
  ready()
  busy = false
  let last = performance.now()
  function raceStart(spec: EventSpec) {
    if (spec.mode !== 'Test drive' && !spec.turn && !spec.server && critical(profile.damage[profile.car])) {
      service(spec)
      return
    }
    busy = true
    input.clear()
    loading(spec.track.name.toUpperCase())
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        try {
          race = new Race(
            engine,
            sound,
            spec,
            input.touch(),
            () => {
              race = null
              input.clear()
              if (spec.turn) return
              if (spec.mode === 'Test drive') forge.enter()
              else if (spec.mode === 'Ranked lap') menu.shared(menu.circuit!)
              else if (spec.server) {
                forge.enter()
                forge.showLibrary()
              } else {
                menu.home()
                if (spec.mode === 'Career') menu.career()
                if (spec.community) menu.community.show()
              }
            },
            () => raceStart(spec),
            () => service(spec)
          )
          engine.render(0)
          input.poll(true)
        } catch (err) {
          console.error(err)
          race = null
          if (spec.turn) trackWars.show()
          else if (spec.mode === 'Ranked lap') menu.shared(menu.circuit!)
          else if (spec.server) forge.enter()
          else menu.home()
          toast('Race could not load. Check the circuit and try again.')
        } finally {
          busy = false
          last = performance.now()
          ready()
        }
      })
    )
  }
  function service(spec: EventSpec) {
    race = null
    input.clear()
    menu.service(spec)
  }
  function action(id: string) {
    if (busy) return
    if (id !== 'cam') $('#toast').className = ''
    sound.play('click')
    if (id === 'mute') {
      profile.mute = !profile.mute
      save()
      $('.account').outerHTML = account()
      if (!race && !forge.active && menu.view === 'home') menu.highlight(menu.current)
      return
    }
    if (id.startsWith('copylink-')) return void copyLink(id.slice(9))
    if (race) {
      race.action(id)
      return
    }
    if (forge.active) {
      forge.action(id)
      return
    }
    if (trackWars.active) {
      trackWars.action(id)
      return
    }
    if (engine.mode === 'garage' && (id === 'career' || id === 'play')) engine.home()
    menu.action(id)
  }
  function command(id: string) {
    if (busy || choosing()) return
    if (driving() || ['pause', 'cam', 'respawn'].includes(id)) {
      race?.action(id)
      return
    }
    if (id === 'back') {
      if (forge.active) action($('.modal') ? 'dismiss' : 'leave')
      else action('back')
      return
    }
    if (!race && !forge.active && menu.view === 'home') {
      if (id === 'up' || id === 'down') {
        ;(document.activeElement as HTMLElement)?.blur()
        menu.highlight(menu.current + (id === 'up' ? -1 : 1))
        sound.play('hover')
      } else if (id === 'select') $('.home [data-nav].current').click()
      else if (id === 'left' || id === 'right') action(id === 'left' ? 'prev' : 'next')
      return
    }
    const root = $('.modal') || $('.pane') || ui
    const list = Array.from(
      root.querySelectorAll<HTMLElement>('button:not(:disabled), select, input')
    ).filter((n) => !!n.offsetHeight)
    if (!list.length) return
    const active = document.activeElement as HTMLElement,
      index = list.indexOf(active)
    if (id === 'select') {
      ;(list[index] || list[0]).click()
      return
    }
    const dir = id === 'up' || id === 'left' ? -1 : 1
    if (id === 'left' || id === 'right') {
      if (active instanceof HTMLSelectElement) {
        active.selectedIndex = mod(active.selectedIndex + dir, active.options.length)
        active.dispatchEvent(new Event('change', { bubbles: true }))
        return
      }
      if (active instanceof HTMLInputElement && active.type === 'range') {
        if (dir > 0) active.stepUp()
        else active.stepDown()
        active.dispatchEvent(new Event('change', { bubbles: true }))
        return
      }
      if (menu.view === 'garage' && !race && !forge.active) {
        action(dir > 0 ? 'next' : 'prev')
        return
      }
    }
    list[mod(index === -1 ? (dir > 0 ? 0 : -1) : index + dir, list.length)].focus()
    sound.play('hover')
  }
  function field(ev: Event, live: boolean) {
    const t = ev.target as HTMLInputElement
    const key = t.dataset.field
    if (!key || (live && t.type !== 'range' && !(key === 'name' && forge.active))) return
    if (forge.active) forge.field(key, t.value, live)
    else menu.field(key, t.value)
  }
  ui.addEventListener('change', (ev) => field(ev, false))
  ui.addEventListener('input', (ev) => field(ev, true))
  ui.addEventListener('click', (ev) => {
    const button = (ev.target as Element).closest<HTMLButtonElement>('[data-action]')
    if (button) action(button.dataset.action!)
  })
  ui.addEventListener('pointerover', (ev) => {
    const n = (ev.target as Element).closest('button')
    if (!n || n.contains(ev.relatedTarget as Node | null)) return
    if (n.matches('.home [data-nav]'))
      menu.highlight(Array.from(ui.querySelectorAll('[data-nav]')).indexOf(n))
    if (!race) sound.play('hover')
  })
  document.addEventListener('pointerdown', () => sound.unlock(), { capture: true })
  document.addEventListener('keydown', () => sound.unlock(), true)
  window.addEventListener('keydown', (ev) => {
    if (ev.defaultPrevented || busy || driving()) return
    const t = ev.target
    if (t instanceof HTMLInputElement || t instanceof HTMLSelectElement) {
      if (ev.key === 'Escape' || ev.key === 'Enter') t.blur()
      return
    }
    if (forge.active) {
      forge.key(ev)
      return
    }
    if (ev.key === 'Escape') {
      ev.preventDefault()
      command('back')
      return
    }
    const nav: Record<string, string> = {
      ArrowDown: 'down',
      ArrowUp: 'up',
      ArrowLeft: 'left',
      ArrowRight: 'right',
      Enter: 'select',
    }
    if (ev.code === 'Enter' && t instanceof HTMLButtonElement && t.matches(':focus-visible')) return
    if (nav[ev.code] && (!ev.repeat || ev.code !== 'Enter')) {
      ev.preventDefault()
      command(nav[ev.code])
    }
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) race?.flushDamage()
    if (document.hidden && driving()) race?.action('pause')
    sound.tick(race?.sim.player ?? null, document.hidden || !!race?.paused || !!race?.done)
    last = performance.now()
  })
  window.addEventListener('pagehide', () => race?.flushDamage())
  engine.canvas.addEventListener('webglcontextlost', (ev) => {
    ev.preventDefault()
    if (driving()) race?.action('pause')
    loading('Restoring graphics')
  })
  engine.canvas.addEventListener('webglcontextrestored', () => {
    engine.capture(engine.vehicles[0]?.root.position ?? engine.camera.position)
    ready()
  })
  function frame(t: number) {
    const dt = Math.max(0, Math.min(0.11, (t - last) / 1000))
    last = t
    const control = input.poll(driving() && !busy)
    if (!busy) {
      if (race) race.step(dt, control)
      sound.tick(race?.sim.player ?? null, document.hidden || !!race?.paused || !!race?.done)
      if (!race || !locked()) engine.render(dt)
    }
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}
start().catch((e) => {
  console.error(e)
  loading('Unable to start • ' + e.message)
})
