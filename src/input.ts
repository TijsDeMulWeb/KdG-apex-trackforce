import type { Controls } from './sim'

const hotkeys: Record<string, string> = {
  Escape: 'pause',
  KeyP: 'pause',
  KeyR: 'respawn',
  KeyC: 'cam',
}
const drivingKeys = new Set([
  'KeyW',
  'KeyS',
  'KeyA',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
  'ShiftLeft',
  'ShiftRight',
])

/** Shares a single driving state across keyboard, touch and standard browser gamepads. */
export class Input {
  private driving = false
  private keys = new Set<string>()
  private down = new Set<string>()
  private stale = new Set<string>()
  private touches = new Map<number, HTMLButtonElement>()
  private previous = 0
  private held = ''
  private repeatAt = 0

  constructor(private command: (cmd: string) => void) {
    window.addEventListener(
      'keydown',
      (e) => {
        this.down.add(e.code)
        if (!this.driving || e.ctrlKey || e.altKey || e.metaKey) return
        const action = hotkeys[e.code]
        if (!action && !drivingKeys.has(e.code)) return
        e.preventDefault()
        e.stopPropagation()
        if (action) {
          if (!e.repeat) this.command(action)
        } else if (!this.stale.has(e.code)) this.keys.add(e.code)
      },
      true
    )
    window.addEventListener(
      'keyup',
      (e) => {
        for (const codes of [this.keys, this.down, this.stale]) codes.delete(e.code)
      },
      true
    )
    window.addEventListener('blur', () => {
      this.down.clear()
      this.stale.clear()
      this.clear()
    })
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.clear()
    })
    document.addEventListener('pointerdown', (e) => {
      if (!this.driving || !(e.target instanceof Element)) return
      const key = e.target.closest<HTMLButtonElement>('.touchpad [data-drive]')
      if (!key) return
      e.preventDefault()
      key.setPointerCapture(e.pointerId)
      this.touches.set(e.pointerId, key)
      key.classList.add('pressed')
      if (key.dataset.drive === 'respawn') this.command('respawn')
    })
    const release = (e: PointerEvent) => {
      const key = this.touches.get(e.pointerId)
      if (!key) return
      this.touches.delete(e.pointerId)
      if (!Array.from(this.touches.values()).includes(key)) key.classList.remove('pressed')
    }
    document.addEventListener('pointercancel', release)
    document.addEventListener('pointerup', release)
    document.addEventListener('lostpointercapture', release)
  }

  clear() {
    this.keys.clear()
    this.touches.forEach((key) => key.classList.remove('pressed'))
    this.touches.clear()
    this.held = ''
  }

  /** Drops everything the previous driver still holds. A held key only counts again once released. */
  handOver() {
    this.clear()
    this.stale = new Set(this.down)
  }

  poll(driving: boolean): Controls {
    if (this.driving !== driving) {
      this.driving = driving
      if (!driving) this.clear()
    }
    const input: Controls = { steer: 0, throttle: 0, brake: 0, handbrake: false }
    let pad: Gamepad | undefined
    try {
      pad = navigator.getGamepads?.().find((p) => p?.connected) ?? undefined
    } catch {
      /* Embedded pages may disable the Gamepad API. */
    }
    if (pad) {
      const buttons = pad.buttons
      const down = (i: number) => !!buttons[i]?.pressed
      const axis = pad.axes[0] || 0,
        vertical = pad.axes[1] || 0
      // Remember button edges across mode changes. Holding Select must not
      // immediately activate another item when a new menu appears.
      const pressed = (i: number) => down(i) && !(this.previous & (1 << i))
      const action = driving
        ? pressed(9)
          ? 'pause'
          : pressed(2)
            ? 'cam'
            : pressed(3)
              ? 'respawn'
              : ''
        : pressed(0)
          ? 'select'
          : pressed(1)
            ? 'back'
            : ''
      this.previous = 0
      for (const i of [0, 1, 2, 3, 9]) if (down(i)) this.previous |= 1 << i
      if (action) this.command(action)
      if (driving) {
        const analog = (Math.sign(axis) * Math.max(0, Math.abs(axis) - 0.12)) / 0.88
        input.steer = down(14) ? -1 : down(15) ? 1 : analog
        input.throttle = buttons[7]?.value || 0
        input.brake = buttons[6]?.value || 0
        input.handbrake = down(0)
        input.nitro = down(1)
        this.held = ''
      } else {
        const direction =
          down(12) || vertical < -0.55
            ? 'up'
            : down(13) || vertical > 0.55
              ? 'down'
              : down(14) || axis < -0.55
                ? 'left'
                : down(15) || axis > 0.55
                  ? 'right'
                  : ''
        const now = performance.now()
        if (!action && direction && (direction !== this.held || now >= this.repeatAt)) {
          this.repeatAt = now + (direction === this.held ? 145 : 420)
          this.command(direction)
        }
        this.held = direction
      }
    } else {
      this.previous = 0
      this.held = ''
    }
    if (driving) {
      const held = (code: string, alias?: string) => {
        if (this.keys.has(code) || (alias && this.keys.has(alias))) return true
        for (const key of this.touches.values()) if (key.dataset.drive === code) return true
        return false
      }
      if (held('KeyW', 'ArrowUp')) input.throttle = 1
      if (held('KeyS', 'ArrowDown')) input.brake = 1
      if (held('Space')) input.handbrake = true
      if (held('ShiftLeft', 'ShiftRight')) input.nitro = true
      // On phones, keep one thumb free to steer while using the boost pad.
      for (const button of this.touches.values()) if (button.dataset.drive === 'ShiftLeft') input.throttle = 1
      const left = held('KeyA', 'ArrowLeft'),
        right = held('KeyD', 'ArrowRight')
      if (left || right) input.steer = Number(right) - Number(left)
    }
    return input
  }

  touch() {
    const key = (code: string, text: string, label: string) =>
      `<button data-drive="${code}" aria-label="${label}" tabindex="-1">${text}</button>`
    return `<style>
      .touchpad{display:none}
      @media(pointer:coarse),(hover:none){
        .touchpad{position:absolute;inset:auto max(2vw,env(safe-area-inset-right)) max(12px,env(safe-area-inset-bottom)) max(2vw,env(safe-area-inset-left));display:flex;justify-content:space-between;align-items:end;pointer-events:none}
        .touchpad>div{display:flex;gap:clamp(4px,1vw,12px);align-items:end}
        .touchpad button{pointer-events:auto;touch-action:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;background:#0a101ac7;border:1px solid #ffffff70;border-radius:8px;font:italic 700 clamp(13px,3.8vw,20px) var(--heading);width:clamp(39px,14vw,76px);height:clamp(50px,14vh,68px)}
        .touchpad button[data-drive="KeyW"],.touchpad button.pressed{background:#ff5217cf}
        .touchpad button.pressed{border-color:white;box-shadow:inset 0 0 0 2px #fff9}
        .touchpad button[data-drive="respawn"]{width:clamp(30px,8vw,48px);font:700 22px Barlow}
        .touchpad button[data-drive="ShiftLeft"]{background:#0874d2dd;border-color:#81e7ff}
        .touchpad button[data-drive="ShiftLeft"].pressed{background:#00bbff;box-shadow:0 0 16px #009dff}
        @media (max-width:560px){
          .touchpad button{width:12.45vw;font-size:3.3vw}
          .touchpad>div{gap:0.9vw}
        }
        .touchpad>div:first-child button:not([data-drive="respawn"]){font:700 35px Barlow}
      }
    </style>
    <div class="touchpad">
      <div>${key('KeyA', '‹', 'Steer left')}${key('KeyD', '›', 'Steer right')}${key('respawn', '↻', 'Recover')}</div>
      <div>${key('Space', 'DRIFT', 'Handbrake')}${key('KeyS', 'BRAKE', 'Brake and reverse')}${key('ShiftLeft', 'N₂O', 'Nitro')}${key('KeyW', 'GAS', 'Accelerate')}</div>
    </div>`
  }
}
