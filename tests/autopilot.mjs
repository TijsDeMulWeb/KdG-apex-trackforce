/** Drives through a mock gamepad, reading only the on-screen minimap and speedometer.
 * No game state, physics or clocks are patched. */
export const installAutopilot = (page) =>
  page.addInitScript(() => {
    const pad = {
      connected: true,
      axes: [0, 0],
      buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })),
    }
    const clamp = (n) => Math.max(0, Math.min(1, n))
    let car,
      xy,
      heading,
      poly,
      scale = 1
    Object.defineProperty(navigator, 'getGamepads', {
      value: () => {
        const dot = document.getElementById('racer0')
        if (!dot || document.querySelector('.modal')) {
          pad.axes[0] = pad.buttons[6].value = pad.buttons[7].value = 0
          return [pad]
        }
        const x = +dot.getAttribute('cx'),
          z = +dot.getAttribute('cy')
        if (dot !== car) {
          car = dot
          const line = document.querySelector('polygon')
          const length = line.getTotalLength()
          scale = length / 1390
          poly = Array.from({ length: Math.round(length / scale) }, (_, i) =>
            line.getPointAtLength(i * scale)
          )
          heading = 0
          xy = [x, z]
        }
        const dx = x - xy[0],
          dz = z - xy[1]
        if (Math.hypot(dx, dz) > 0.15 * scale) {
          heading = Math.atan2(dx, -dz)
          xy = [x, z]
        }
        let best = Infinity,
          index = 0
        for (let i = 0; i < poly.length; i++) {
          const d = (poly[i].x - x) ** 2 + (poly[i].y - z) ** 2
          if (d < best) {
            best = d
            index = i
          }
        }
        const speed = +document.getElementById('speed').innerText / 3.6
        const pt = (i) => poly[(index + i + poly.length) % poly.length]
        const angle = (a, b) => Math.atan2(b.x - a.x, a.y - b.y)
        const target = pt(Math.round(9 + 0.35 * speed))
        let desired = 40
        for (let j = 0; j < 90; j += 6) {
          const curve = Math.abs(Math.sin(angle(pt(j - 9), pt(j)) - angle(pt(j), pt(j + 9)))) / 9
          desired = Math.min(desired, Math.sqrt(9.4 / (curve + 0.0001) + 14 * j))
        }
        const steer = Math.sin(Math.atan2(target.x - x, z - target.y) - heading) * 2.65
        pad.axes[0] = Math.sign(steer) * (0.12 + 0.88 * clamp(Math.abs(steer)))
        pad.buttons[7].value = clamp((desired - speed) * 0.55)
        pad.buttons[6].value = clamp((speed - desired) * 0.34)
        return [pad]
      },
    })
  })
