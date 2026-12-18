import { chromium } from 'playwright'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
  headless: true,
  args: ['--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
})
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
await mkdir('.test', { recursive: true })
const snap = (name) => page.screenshot({ path: '.test/' + name + '.jpg', quality: 94 })
const act = (id) =>
  page
    .locator('[data-action="' + id + '"]')
    .first()
    .click()
page.on('pageerror', console.error)
page.on('console', (m) => {
  if (m.type() !== 'debug') console.log(m.text().substring(0, 1200))
})
try {
  // Exercise the standalone game as a player. The driver reads the on-screen
  // minimap and speedometer only. No game state, physics or clocks are patched.
  await page.addInitScript(() => {
    const pad = {
      connected: true,
      axes: [0, 0],
      buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })),
    }
    const clamp = (n) => Math.max(0, Math.min(1, n))
    let xy,
      heading = 0,
      poly,
      scale = 1
    Object.defineProperty(navigator, 'getGamepads', {
      value: () => {
        const dot = document.getElementById('racer0')
        if (!dot) return [pad]
        if (!poly) {
          const line = document.querySelector('polygon')
          const length = line.getTotalLength()
          scale = length / 1390
          poly = Array.from({ length: Math.round(length / scale) }, (_, i) =>
            line.getPointAtLength(i * scale)
          )
        }
        const x = +dot.getAttribute('cx'),
          z = +dot.getAttribute('cy')
        if (!xy) xy = [x, z]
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
  await page.goto(pathToFileURL(resolve('dist/index.html')).href)
  await page.locator('#loading').waitFor({ state: 'hidden', timeout: 20000 })
  await page.waitForTimeout(360)
  await snap('finish-home')
  await act('career')
  await act('event-0')
  await page.locator('#loading').waitFor({ state: 'hidden' })
  await page.waitForTimeout(200)
  await snap('lineup')
  await page.waitForTimeout(7000)
  await snap('pace')
  await page.waitForTimeout(9400)
  await snap('corner')
  await page.locator('.results').waitFor({ timeout: 110000 })
  await page.waitForTimeout(300)
  await snap('victory')
  const result = await page.locator('.sheet').innerText()
  console.log(result)
  const data = await page.evaluate(() => JSON.parse(localStorage.getItem('apex-trackforge-v1')))
  assert.ok(data.career[0] > 0 && data.credits > 12500 && Object.values(data.pb)[0] > 0)
  await act('exit')
  if (data.career[0] === 1) assert.ok(await page.locator('[data-action="event-1"]').isEnabled())
  console.log('Career lap, race position, lap record and rewards verified.')
} catch (e) {
  console.error(e)
  await snap('finish-error')
  process.exitCode = 1
} finally {
  await browser.close()
}
