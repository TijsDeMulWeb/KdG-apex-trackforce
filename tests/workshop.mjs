import { chromium } from 'playwright'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'

// Straight section with a solid barrier. Only the player's old save and normal
// gamepad inputs are provided. Contact and damage come from actual driving.
const course = {
  name: 'Impact park',
  biome: 'circuit',
  weather: 'clear',
  surface: 'asphalt',
  hour: 14,
  width: 14,
  scenery: 0.14,
  terrain: 0.2,
  walls: true,
  start: 0,
  points: [
    [0, 0],
    [0, -160],
    [0, -240],
    [70, -290],
    [165, -245],
    [165, 80],
    [80, 150],
    [0, 120],
    [0, 60],
  ].map(([x, z]) => ({ x, z, h: 0 })),
  props: [{ kind: 'barrier', x: 0, z: -124, h: 0, yaw: 0, scale: 4 }],
}
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
  headless: true,
  args: ['--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
})
await mkdir('.test', { recursive: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 810 } })
page.setDefaultTimeout(15000)
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text())
})
const slot = 'apex-trackforge-v1'
const act = (id) =>
  page
    .locator('[data-action="' + id + '"]')
    .first()
    .click()
const snap = async (name) => {
  await page.waitForTimeout(330)
  await page.screenshot({ path: '.test/' + name + '.jpg', quality: 94 })
}
const loaded = () => page.locator('#loading').waitFor({ state: 'hidden', timeout: 24000 })
const data = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), slot)
const reserve = async () => parseFloat(await page.locator('#reserve').innerText())
const crash = async () => {
  await page.keyboard.down('w')
  await page.waitForFunction(() => document.querySelector('#damage.urgent'))
  await page.keyboard.up('w')
  await page.keyboard.press('Escape')
  await page.locator('.sheet').waitFor()
}
try {
  await page.addInitScript(
    ({ slot, course }) => {
      if (!localStorage.getItem(slot))
        localStorage.setItem(
          slot,
          JSON.stringify({
            credits: 50000,
            driver: 'Senne',
            car: 0,
            colors: [0, 1, 2],
            wheels: [2, 0, 1],
            quality: 1,
            upgrades: [2, 0, 1],
            career: [1, 0, 0, 0, 0],
            pb: { Park: 41 },
            tracks: [course],
          })
        )
      window.pad = {
        connected: true,
        axes: [0, 0],
        buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })),
      }
      Object.defineProperty(navigator, 'getGamepads', { value: () => [window.pad] })
    },
    { slot, course }
  )
  await page.goto(pathToFileURL(resolve('dist/index.html')).href)
  await loaded()
  await act('garage')
  await act('tab-upgrades')
  for (const key of ['engine', 'turbo', 'tires', 'gearbox', 'brakes', 'suspension', 'nitro'])
    await act('install-' + key)
  const before = await data()
  assert.equal(before.driver, 'Senne')
  assert.equal(before.credits, 50000 - 16000 - 4250 - 3200 - 2800 - 2150 - 2650 - 3500)
  assert.deepEqual(before.parts[0], {
    engine: 3,
    turbo: 1,
    tires: 1,
    gearbox: 1,
    brakes: 1,
    suspension: 1,
    nitro: 1,
  })
  assert.equal(before.parts[2].engine, 1)
  assert.equal(before.pb.Park, 41)
  assert.deepEqual(before.tracks[0], course)
  assert.equal(await page.locator('[data-action="install-engine"]').isDisabled(), true)
  await snap('upgrades')
  await act('play')
  await act('free')
  await page.locator('[data-field=track]').selectOption({ label: '★ ' + course.name })
  await act('launch')
  await loaded()
  assert.equal(await reserve(), 5.5)
  await page.keyboard.down('Shift')
  await page.waitForTimeout(220)
  assert.equal(await reserve(), 5.5)
  await page.keyboard.down('w')
  await page.locator('#boost.firing').waitFor()
  await snap('boost')
  await page.keyboard.up('Shift')
  await page.keyboard.up('w')
  await page.locator('#boost.firing').waitFor({ state: 'hidden' })
  const balance = await reserve()
  assert.ok(balance > 0 && balance < 5.5)
  await page.keyboard.press('r')
  await page.waitForTimeout(250)
  assert.equal(await reserve(), balance)
  await page.evaluate(() => {
    window.pad.buttons[7].value = 1
    window.pad.buttons[1].pressed = true
  })
  await page.locator('#boost.firing').waitFor()
  await page.waitForTimeout(250)
  await page.evaluate(() => {
    window.pad.buttons[7].value = 0
    window.pad.buttons[1].pressed = false
  })
  await page.locator('#boost.firing').waitFor({ state: 'hidden' })
  assert.ok((await reserve()) < balance)
  await crash()
  const after = await data()
  assert.ok(after.damage[0].front > 0.85 && after.damage[0].body >= 0.85)
  assert.deepEqual(after.damage[1], before.damage[1])
  assert.equal(await page.locator('[data-action=restart]').count(), 0)
  await snap('impact')
  await act('service')
  await snap('repairs')
  await page.reload()
  await loaded()
  await act('play')
  await act('quick')
  await page.locator('.garage .health.urgent').waitFor()
  assert.equal(await page.locator('.hud').count(), 0)
  assert.deepEqual((await data()).damage, after.damage)
  await act('home')
  await act('forge')
  await act('library')
  await act('load-0')
  await act('test')
  await loaded()
  assert.equal(await page.locator('#damage').textContent(), '')
  await crash()
  await act('exit')
  await act('leave')
  assert.deepEqual((await data()).damage, after.damage)
  await act('play')
  await act('quick')
  await act('repair-body')
  const partial = await data()
  assert.ok(!partial.damage[0].body && !partial.damage[0].front)
  assert.equal(partial.damage[0].engine, after.damage[0].engine)
  assert.equal(partial.credits, before.credits - 1250)
  await act('repair-all')
  const fixed = await data()
  assert.deepEqual(fixed.damage, before.damage)
  assert.ok(fixed.credits < partial.credits)
  assert.deepEqual(fixed.parts, before.parts)
  await snap('repaired')
  await act('rejoin')
  await loaded()
  await page.locator('#pos').waitFor()
  await page.keyboard.press('Escape')
  await act('exit')
  console.log(
    'Legacy migration, purchases, Shift and gamepad boost, impact, persistence, lockout, test drive isolation, repairs and event return passed'
  )
  await page.evaluate((slot) => {
    const p = JSON.parse(localStorage.getItem(slot))
    p.credits = 0
    for (const d of p.damage) d.engine = 0.9
    localStorage.setItem(slot, JSON.stringify(p))
  }, slot)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  await loaded()
  await act('garage')
  await snap('roadside')
  await act('assistance')
  const aided = await data()
  assert.equal(aided.credits, 0)
  assert.equal(aided.damage[0].engine, 0.4)
  assert.equal(aided.damage[1].engine, 0.9)
  await act('next')
  assert.equal(await page.locator('[data-action=assistance]').count(), 0)
  await act('prev')
  await act('tab-upgrades')
  await act('install-gearbox')
  assert.deepEqual((await data()).parts, fixed.parts)
  assert.deepEqual(errors, [])
  console.log('Emergency service with zero credits, insufficient funds, and per-car isolation passed')
} catch (error) {
  console.error(error, errors)
  await snap('workshop-failure')
  process.exitCode = 1
} finally {
  await browser.close()
}
