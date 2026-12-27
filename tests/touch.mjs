import { chromium } from 'playwright'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { installAutopilot } from './autopilot.mjs'
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
  headless: true,
  args: ['--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
})
const page = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true })
const cdp = await page.context().newCDPSession(page)
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text())
})
const ready = () => page.locator('#loading').waitFor({ state: 'hidden', timeout: 24000 })
const act = (id) =>
  page
    .locator('[data-action="' + id + '"]')
    .first()
    .tap()
const points = async () =>
  page.evaluate(() =>
    Object.fromEntries(
      Array.from(document.querySelectorAll('.touchpad button')).map((el, id) => {
        const box = el.getBoundingClientRect()
        return [el.dataset.drive, { x: box.x + box.width / 2, y: box.y + box.height / 2, id }]
      })
    )
  )
const start = (...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints })
const release = () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
await mkdir('.test', { recursive: true })
const snap = (name) => page.screenshot({ path: '.test/' + name + '.jpg', quality: 94 })
try {
  await page.goto(pathToFileURL(resolve('dist/index.html')).href)
  await ready()
  await act('quick')
  await ready()
  await act('pause')
  await act('exit')
  await act('wars')
  await page.locator('.home').waitFor({ state: 'detached' })
  await page.reload()
  await ready()
  // Every home action stays on screen and on top, in both orientations and on a small phone.
  for (const [width, height] of [
    [844, 390],
    [390, 844],
    [360, 640],
  ]) {
    await page.setViewportSize({ width, height })
    const blocked = await page.evaluate(() =>
      Array.from(document.querySelectorAll('.home button'))
        .filter((n) => {
          const box = n.getBoundingClientRect()
          const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
          const inside = box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight
          return !inside || !n.contains(top)
        })
        .map((n) => n.dataset.action)
    )
    assert.deepEqual(blocked, [], width + 'x' + height)
  }
  await page.setViewportSize({ width: 844, height: 390 })
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('apex-trackforge-v1')) ?? {}
    saved.damage = [{ engine: 0.9 }]
    saved.career = [1, 1, 1, 1, 1]
    window.name = JSON.stringify(saved)
  })
  await page.addInitScript(() => {
    if (!window.name) return
    localStorage.setItem('apex-trackforge-v1', window.name)
    window.name = ''
  })
  await page.reload()
  await ready()
  await act('trial')
  await page.locator('.garage .health.urgent').waitFor()
  assert.equal(await page.locator('[data-action=repair-all]').count(), 1)
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await ready()
  await act('play')
  await act('free')
  await act('launch')
  await ready()
  const controls = await points()
  await start(controls.ShiftLeft)
  await page.waitForFunction(
    () => document.querySelector('#boost.firing') && +document.querySelector('#speed').textContent >= 92
  )
  await snap('touch-boost')
  await release()
  await start(controls.KeyA, controls.Space)
  await page.waitForFunction(() => document.querySelector('#angle').textContent.startsWith('Drift'), null, {
    timeout: 4000,
  })
  await snap('touch-drift')
  await release()
  await page.waitForFunction(
    () => !document.querySelector('.pressed') && !document.querySelector('#boost.firing')
  )
  await page.setViewportSize({ width: 360, height: 780 })
  await page.waitForTimeout(300)
  for (const [name, p] of Object.entries(await points())) {
    assert.equal(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.dataset.drive, p), name)
  }
  await snap('touch-portrait')
  await act('pause')
  await act('exit')

  assert.deepEqual(errors, [])
  console.log('Touch boost, multi-touch drift, release and portrait layout passed')

  const car = () => page.evaluate(() => JSON.parse(localStorage.getItem('apex-trackforge-v1'))?.car ?? 0)
  const reachable = async () => {
    for (const el of await page.locator('.pane button:enabled').all()) {
      await el.scrollIntoViewIfNeeded()
      const hit = await el.evaluate((n) => {
        const box = n.getBoundingClientRect()
        const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
        return { action: n.dataset.action, ok: n.contains(top), height: box.height }
      })
      assert.ok(hit.ok && hit.height >= 26, JSON.stringify(hit))
    }
    assert.ok(await page.locator('.pane').evaluate((n) => n.scrollWidth <= n.clientWidth))
    await page.locator('.pane').evaluate((n) => (n.scrollTop = 0))
  }
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 390, height: 844 })
  await act('garage')
  await act('car-1')
  assert.equal(await page.locator('.garselect h2').textContent(), 'Strada GT')
  assert.equal(await car(), 0)
  await reachable()
  for (const chip of await page.locator('.carpick button').all())
    assert.ok((await chip.boundingBox()).height >= 40)
  await page.waitForTimeout(400)
  await snap('garage-narrow')
  const model = () => page.screenshot({ clip: { x: 40, y: 150, width: 310, height: 200 } })
  const before = await model()
  const swipe = (type, x) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === null ? [] : [{ x, y: 260, id: 0 }] })
  await swipe('touchStart', 300)
  for (const x of [260, 200, 140, 90]) await swipe('touchMove', x)
  await swipe('touchEnd', null)
  await page.waitForTimeout(300)
  assert.ok(!before.equals(await model()), 'a swipe rotates the car')
  assert.equal(await car(), 0)
  await act('select-car')
  assert.equal(await car(), 1)
  await act('car-2')
  await reachable()
  await snap('garage-narrow-locked')
  await act('car-1')
  await page.setViewportSize({ width: 844, height: 390 })
  await page.waitForTimeout(300)
  await reachable()
  await act('car-0')
  await reachable()
  await snap('garage-landscape')
  // Leave this page as the driving test did, so the garage is not rendering during the trial.
  await page.emulateMedia({ reducedMotion: null })
  await act('home')
  assert.deepEqual(errors, [])
  console.log('Touch garage preview, selection, rotation and narrow layout passed')

  const trial = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true })
  trial.on('pageerror', (e) => errors.push(String(e)))
  await installAutopilot(trial)
  await trial.goto(pathToFileURL(resolve('dist/index.html')).href)
  const loaded = () => trial.locator('#loading').waitFor({ state: 'hidden', timeout: 24000 })
  await loaded()
  for (const id of ['play', 'trial', 'launch'])
    await trial
      .locator('[data-action="' + id + '"]')
      .first()
      .tap()
  await loaded()
  const sizes = { landscape: [844, 390], portrait: [360, 780] }
  const clear = async (name, shape) => {
    // Let the entrance finish before measuring and capturing it.
    await trial.waitForTimeout(350)
    const covered = await trial.evaluate(() => {
      const box = document.querySelector('#split').getBoundingClientRect()
      const others = '.topinfo, .racebuttons, .warning, .signal, .minimap, .cluster, .touchpad button'
      const outside = box.left < 0 || box.right > innerWidth || box.top < 0 || box.bottom > innerHeight
      return [
        ...(outside || !box.height ? ['viewport'] : []),
        ...Array.from(document.querySelectorAll(others))
          .filter((el) => {
            const o = el.getBoundingClientRect()
            const apart =
              o.left >= box.right || o.right <= box.left || o.top >= box.bottom || o.bottom <= box.top
            return o.width && o.height && !apart
          })
          .map((el) => el.className || el.ariaLabel),
      ]
    })
    await trial.screenshot({ path: '.test/split-' + name + '-' + shape + '.jpg', quality: 94 })
    assert.deepEqual(covered, [], name + ' ' + shape)
  }
  const splitOn = async (lap, sector, shape) => {
    await trial.setViewportSize({ width: sizes[shape][0], height: sizes[shape][1] })
    await trial.waitForFunction(
      ([lap, sector]) =>
        document.querySelector('#lap').textContent === lap &&
        document.querySelector('#split').textContent.startsWith('Sector ' + sector),
      [String(lap), sector],
      { timeout: 90000 }
    )
    return trial.locator('#split').innerText()
  }
  // A split only stays up briefly, so each one is measured in a single shape.
  // Crossing the line shows the lap time banner and the last split together.
  for (const [lap, sector, shape, name] of [
    [1, 1, 'landscape', 'baseline'],
    [2, 3, 'portrait', 'lapline'],
    [2, 1, 'portrait', 'delta'],
    [2, 2, 'landscape', 'delta'],
    [3, 3, 'landscape', 'lapline'],
  ]) {
    const text = await splitOn(lap, sector, shape)
    if (name === 'delta') assert.match(text, /Faster|Slower|Even/i)
    if (name === 'lapline') assert.match(await trial.locator('#warning').innerText(), /^Lap/i)
    await clear(name, shape)
  }
  assert.deepEqual(errors, [])
  console.log('Sector split stays clear of the touch HUD')
} catch (e) {
  await snap('touch-error')
  console.error(e, errors)
  process.exitCode = 1
} finally {
  await browser.close()
}
