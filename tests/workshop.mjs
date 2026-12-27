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
const drag = async (x, y, x2, y2) => {
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x2, y2, { steps: 4 })
  await page.mouse.up()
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
      // Later fixtures travel in window.name. A file:// reload on a busy machine can come up
      // with empty storage, so they are written before the game reads it.
      if (window.name) {
        localStorage.setItem(slot, window.name)
        window.name = ''
      }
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

  // Browsing the garage only previews. "Select car" is what changes the race car.
  const fixture = await data()
  Object.assign(fixture, { car: 0, credits: 50000, colors: [0, 1, 2], career: [0, 0, 0, 0, 0] })
  for (const d of fixture.damage) for (const k in d) d[k] = 0
  for (const p of fixture.parts) for (const k in p) p[k] = 0
  fixture.damage[0].engine = 0.9
  const garageSave = async (overrides = {}) => {
    await page.evaluate((json) => (window.name = json), JSON.stringify({ ...fixture, ...overrides }))
    await page.reload()
    await loaded()
  }
  const count = (s) => page.locator(s).count()
  const inPane = (action) =>
    page.locator('.pane [data-action=' + action + ']').evaluate((n) => {
      const box = n.getBoundingClientRect(),
        pane = n.closest('.pane').getBoundingClientRect()
      return box.top >= pane.top && box.bottom <= pane.bottom + 1
    })
  const shownCar = () => page.locator('.garselect h2').textContent()
  const homeCar = () => page.locator('.carswitch b').textContent()
  const credits = () => page.locator('.funds').textContent()
  const racingIn = async () => {
    await loaded()
    await page.keyboard.press('Escape')
    await page.locator('.sheet').waitFor()
    const text = await page.locator('.sheet small').first().textContent()
    await act('exit')
    return text
  }
  await page.setViewportSize({ width: 1440, height: 810 })
  await garageSave()
  await act('garage')
  assert.match(await page.locator('.carstate').textContent(), /Selected/)
  assert.equal(await count('[data-action=select-car]'), 0)
  await act('next')
  assert.equal(await shownCar(), 'Strada GT')
  assert.equal((await data()).car, 0)
  assert.equal(await count('.pane [data-action=play], .pane [data-action=rejoin]'), 0)
  const compare = await page.locator('.compare').textContent()
  assert.match(compare, /Compared with Veloce R/)
  assert.match(compare, /-41/)
  assert.match(await page.locator('.condition').textContent(), /No damage/)
  await act('car-0')
  assert.match(await page.locator('.condition').textContent(), /Engine 90%.*CR 1,670/s)
  await act('car-1')
  assert.match(await page.locator('[data-action=car-0]').textContent(), /Selected.*CR 1,670/s)
  assert.doesNotMatch(await page.locator('[data-action=car-1]').textContent(), /CR/)
  await snap('garage-compare')
  await page.setViewportSize({ width: 390, height: 844 })
  await snap('garage-compare-narrow')
  await page.setViewportSize({ width: 1440, height: 810 })
  await act('home')
  assert.equal(await homeCar(), 'Veloce R')
  assert.equal((await data()).car, 0)
  await act('garage')
  assert.equal(await shownCar(), 'Veloce R')

  await act('car-2')
  assert.match(await page.locator('.pane').textContent(), /Win Summit Sprint to unlock/)
  assert.equal(await count('[data-action=select-car], .shop-tabs, .job, .pane [data-action=play]'), 0)
  assert.equal(await count('.swatches button:disabled'), 12)
  const untouched = await data()
  await page.locator('[data-action=paint-4]').click({ force: true })
  await page.locator('[data-action=paint-4]').dispatchEvent('click')
  assert.deepEqual(await data(), untouched)
  await snap('garage-locked')
  await act('home')
  assert.equal(await homeCar(), 'Veloce R')
  console.log('Preview, locked preview and leaving keep the selected car passed')

  await act('garage')
  await act('car-1')
  await act('tab-style')
  await act('paint-4')
  await act('tab-upgrades')
  const grip = await page.locator('.compare').textContent()
  await act('install-tires')
  const bought = await data()
  assert.deepEqual(bought.colors, [0, 4, 2])
  assert.equal(bought.parts[1].tires, 1)
  assert.equal(bought.parts[0].tires, 0)
  assert.equal(bought.credits, 50000 - 3200)
  assert.equal(bought.car, 0)
  assert.equal(await credits(), 'CR 46,800')
  assert.notEqual(await page.locator('.compare').textContent(), grip)
  await page.reload()
  await loaded()
  assert.equal(await homeCar(), 'Veloce R')
  await act('garage')
  await act('car-1')
  await act('select-car')
  assert.equal((await data()).car, 1)
  assert.match(await page.locator('.carstate').textContent(), /Selected/)
  await page.reload()
  await loaded()
  assert.equal(await homeCar(), 'Strada GT')
  await act('play')
  await act('quick')
  assert.match(await racingIn(), /Strada GT/)
  console.log('Purchase targeting, explicit selection, reload and race start passed')

  // A damaged car hands a blocked race to the garage and resumes it after repairs.
  await garageSave()
  await act('play')
  await act('quick')
  await page.locator('.garage .health.urgent').waitFor()
  assert.ok(await inPane('repair-all'), 'the repair action needs no scrolling')
  await act('car-1')
  assert.equal(await count('[data-action=rejoin]'), 0)
  await act('car-0')
  await act('repair-all')
  assert.ok(await inPane('rejoin'), 'the start action needs no scrolling')
  await act('car-1')
  assert.equal(await count('[data-action=rejoin]'), 0)
  assert.equal((await data()).car, 0)
  await act('car-0')
  await act('rejoin')
  assert.match(await racingIn(), /Veloce R/)
  await garageSave()
  await act('play')
  await act('quick')
  await act('car-1')
  await act('select-car')
  await act('rejoin')
  assert.match(await racingIn(), /Strada GT/)
  assert.equal((await data()).damage[0].engine, 0.9)
  console.log('Repair and car swap before resuming a race passed')

  // Keyboard and gamepad reach the selector and confirm without a pointer.
  const focused = () => page.evaluate(() => document.activeElement?.dataset?.action)
  const frames = () =>
    page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
  const tap = async (button) => {
    for (const pressed of [true, false]) {
      await page.evaluate(([i, v]) => (window.pad.buttons[i].pressed = v), [button, pressed])
      await frames()
    }
  }
  const walk = async (action, step) => {
    for (let i = 0; i < 24 && (await focused()) !== action; i++) await step()
    assert.equal(await focused(), action)
  }
  const devices = {
    keyboard: {
      down: () => page.keyboard.press('ArrowDown'),
      right: () => page.keyboard.press('ArrowRight'),
      select: () => page.keyboard.press('Enter'),
    },
    gamepad: { down: () => tap(13), right: () => tap(15), select: () => tap(0) },
  }
  for (const [name, device] of Object.entries(devices)) {
    await garageSave()
    for (let i = 0; i < 4; i++) await device.down()
    await device.select()
    await page.locator('.garage').waitFor()
    await walk('car-0', device.down)
    await device.right()
    assert.equal(await shownCar(), 'Strada GT', name)
    assert.equal(await focused(), 'car-1', name)
    assert.equal(
      await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle),
      'solid',
      name
    )
    assert.equal((await data()).car, 0, name)
    await walk('select-car', device.down)
    await device.select()
    assert.equal((await data()).car, 1, name)
    assert.equal(await focused(), 'play', name)
  }
  console.log('Keyboard and gamepad preview and confirmation passed')

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await garageSave({ quality: 1 })
  await act('garage')
  assert.equal(await page.locator('.garage .pane').evaluate((n) => getComputedStyle(n).animationName), 'none')
  await page.mouse.move(1100, 420)
  const model = () => page.screenshot({ clip: { x: 640, y: 200, width: 760, height: 440 } })
  await page.waitForTimeout(400)
  const still = await model()
  await page.waitForTimeout(1200)
  assert.ok(still.equals(await model()), 'reduced motion holds the garage camera still')
  await drag(1100, 420, 900, 420)
  await page.waitForTimeout(200)
  assert.ok(!still.equals(await model()), 'dragging rotates the car')
  assert.equal(await page.locator('#view').evaluate((n) => getComputedStyle(n).cursor), 'grab')
  assert.deepEqual(errors, [])
  console.log('Reduced motion and drag to rotate passed')
} catch (error) {
  console.error(error, errors)
  await snap('workshop-failure')
  process.exitCode = 1
} finally {
  await browser.close()
}
