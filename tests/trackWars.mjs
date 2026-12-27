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
await mkdir('.test', { recursive: true })
const errors = []
// Normally only the first round is driven. WARS_FULL=1 drives all ten laps.
const driven = process.env.WARS_FULL ? 5 : 1
const slot = 'apex-trackforge-v1'
// A wrecked, upgraded car and a record show that a match neither uses nor changes them.
const career = {
  driver: 'Alex',
  credits: 4321,
  stars: 750,
  parts: [{ engine: 3, tires: 2 }],
  damage: [{ body: 0.95, engine: 0.9 }],
  pb: { Summit: 61.5 },
  career: [2, 0, 0, 0, 0],
  quality: 0,
}

async function open(options, prepare) {
  const page = await browser.newPage(options)
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  // Deals the same pieces on every run.
  await page.addInitScript(() => {
    let state = 11
    Math.random = () => (state = (state * 48271) % 2147483647) / 2147483647
  })
  await page.addInitScript(([key, saved]) => localStorage.setItem(key, saved), [slot, JSON.stringify(career)])
  await prepare?.(page)
  await page.goto(pathToFileURL(resolve('dist/index.html')).href)
  const act = (id) => page.locator(`[data-action="${id}"]`).first()
  const loaded = () => page.locator('#loading').waitFor({ state: 'hidden', timeout: 24000 })
  const snap = async (name) => {
    await page.waitForTimeout(400)
    await page.screenshot({ path: `.test/${name}.jpg`, quality: 94 })
  }
  await loaded()
  return { page, act, loaded, snap, saved: () => page.evaluate((key) => localStorage.getItem(key), slot) }
}
const text = (page, selector) => page.locator(selector).innerText()

async function fullMatch() {
  const { page, act, loaded, snap, saved } = await open(
    { viewport: { width: 1366, height: 768 } },
    installAutopilot
  )
  const key = (name) => page.keyboard.press(name)
  await act('play').click()
  await act('wars').click()
  const before = await saved()
  await page.locator('[data-player="0"]').fill('Ada')
  await page.locator('[data-player="1"]').fill('ada')
  await act('wars-start').click()
  assert.match(await text(page, '#toast'), /different name/)
  await page.locator('[data-player="1"]').fill('Bo')
  await snap('wars-setup')
  await act('wars-start').click()

  const retire = async () => {
    await act('wars-ready').click()
    await loaded()
    await key('Escape')
    await act('retire').click()
  }
  let heads = 0
  const lap = async () => {
    await act('wars-ready').click()
    await loaded()
    if (!heads++) await snap('wars-lap')
    else if (heads === 2) {
      // The second driver on the way to the barrier that the first one placed.
      await page.waitForFunction(() => document.querySelector('#time').textContent >= '00:03.900')
      await page.screenshot({ path: '.test/wars-barrier-next-driver.jpg', quality: 94 })
    }
    const road = await page.locator('.hud polygon').first().getAttribute('points')
    await page.locator('.turn-time').waitFor({ timeout: 110000 })
    const time = await text(page, '.turn-time')
    await act('exit').click()
    return { road, time }
  }

  const plain = '.choice:not(:has-text("Loop"), :has-text("Jump"))'
  let placed = 0,
    rejected = 0
  // The autopilot cannot back away from a barrier it ran wide into, so give it straight road.
  const drivable = async () => {
    const straight = page.locator('.choice:has-text("Straight"), .choice:has-text("Climb")')
    return (await straight.count()) ? straight.first() : page.locator(plain).first()
  }
  /** Confirms the shown barrier when it is legal and skips otherwise. */
  const barrier = async (round, seat) => {
    assert.match(await text(page, '.pagehead h1'), /add a barrier/i)
    assert.equal(await page.locator('.wars-barrier .choice').count(), 2)
    const confirm = act('wars-block')
    const bad = page.locator('.choice.rejected').first()
    if (await bad.count()) {
      await bad.click()
      assert.ok(await confirm.isDisabled(), 'A rejected place cannot be confirmed')
      assert.match(await text(page, '.choice.rejected.lead'), /not allowed/i)
      if (!rejected++) await snap('wars-barrier-rejected')
      // Neither a forced click nor the keyboard gets it through.
      await confirm.click({ force: true })
      await key('Enter')
      assert.match(await text(page, '.pagehead h1'), /add a barrier/i)
    }
    const good = page.locator('.choice:not(.rejected)')
    // Round 1 is driven, so its second builder skips. That leaves one known barrier.
    if ((await good.count()) && !(round === 1 && seat)) {
      await good.first().click()
      assert.ok(await confirm.isEnabled())
      if (!placed++) await snap('wars-barrier-legal')
      await confirm.click()
    } else await act('wars-skip').click()
  }

  for (let round = 1; round <= 5; round++) {
    const order = round % 2 ? ['Ada', 'Bo'] : ['Bo', 'Ada']
    for (const [i, name] of order.entries()) {
      assert.match(
        await text(page, '.pagehead'),
        new RegExp(`Round ${round} of 5.*Piece ${i + 1} of 2`, 'is')
      )
      assert.match(await text(page, '.pagehead h1'), new RegExp('^' + name, 'i'))
      assert.equal(await page.locator('.wars-draft .choice').count(), 3)
      if (round === 5 && i) await snap('wars-late-draft')
      if (round === 1 && !i) {
        // Keys walk through the cards, preview each one and reach the button.
        await snap('wars-choices')
        await key('ArrowDown')
        await key('ArrowDown')
        assert.equal(await act('wars-pick-1').getAttribute('aria-pressed'), 'true')
        await key('ArrowDown')
        await key('ArrowDown')
        assert.equal(await page.evaluate(() => document.activeElement.dataset.action), 'wars-place')
        // Which pieces are dealt depends on the drawing code too, so choose one that can be driven.
        await (await drivable()).click()
        await act('wars-place').focus()
        await key('Enter')
      } else {
        // A jump or a loop has no room for a barrier, which shows a rejection.
        const stunt = page.locator('.choice:has-text("Loop"), .choice:has-text("Jump")')
        const unfair = round > driven && !rejected && (await stunt.count())
        // The autopilot reads a flat map, so keep driven rounds out of vertical loops.
        await (unfair ? stunt.first() : await drivable()).click()
        await act('wars-place').click()
      }
      await barrier(round, i)
    }
    assert.match(await text(page, '.handoff h2'), new RegExp('to ' + order[0], 'i'))
    if (round <= driven) {
      if (round === 1) await snap('wars-handoff')
      const first = await lap()
      assert.match(await text(page, '.handoff'), new RegExp(`to ${order[1]}.*${first.time}`, 'is'))
      const second = await lap()
      assert.equal(first.road, second.road, 'Both drivers race the same road')
      const times = await page.locator('.scores tbody td:nth-child(3)').allInnerTexts()
      assert.deepEqual(times, [first.time, second.time].sort())
      const points = await page.locator('.scores tbody td:nth-child(4)').allInnerTexts()
      assert.deepEqual(points, first.time === second.time ? ['+5', '+5'] : ['+5', '+3'])
      if (round === 1) await snap('wars-round')
    } else {
      await retire()
      await retire()
      assert.equal(await page.locator('.scores tbody td:text-is("Retired")').count(), 2)
    }
    if (round === 5) await snap('wars-last-round')
    await act('wars-next').click()
  }
  assert.ok(placed >= 2 && rejected, `${placed} barriers placed, ${rejected} rejections seen`)
  assert.match(await text(page, '.final h2'), /wins|share the win/i)
  const totals = await page.locator('.final tbody td:last-child').allInnerTexts()
  const sum = totals.reduce((a, b) => a + Number(b), 0)
  assert.ok(sum >= 8 * driven && sum <= 10 * driven, totals.join())
  await snap('wars-final')
  await act('wars-rematch').click()
  assert.match(await text(page, '.pagehead'), /Round 1 of 5.*Piece 1 of 2.*Ada/is)
  await key('Escape')
  await act('wars-stay').click()
  await key('Escape')
  await act('wars-exit').click()
  assert.ok(await act('quick').isVisible())
  assert.equal(await saved(), before, 'The saved career is unchanged')
  await page.close()
  console.log('Two player match: choices, handoff, laps, points, final standings and rematch passed')
}

async function phoneParty() {
  const { page, act, loaded, snap, saved } = await open(
    { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
    (page) =>
      page.addInitScript(() => {
        const buttons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }))
        window.pad = { connected: false, axes: [0, 0], buttons }
        navigator.getGamepads = () => [window.pad]
      })
  )
  const press = async (button) => {
    for (const down of [true, false]) {
      await page.evaluate(
        ([button, down]) => {
          window.pad.connected = true
          window.pad.buttons[button].pressed = down
          return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
        },
        [button, down]
      )
    }
  }
  const inside = async (selector) => {
    const boxes = await page.locator(selector).evaluateAll((all) =>
      all.map((el) => {
        const { left, right, top, bottom } = el.getBoundingClientRect()
        return left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight
      })
    )
    assert.ok(boxes.length && boxes.every(Boolean), selector + ' fits the phone')
  }
  await act('play').tap()
  await act('wars').tap()
  const before = await saved()
  await act('wars-count-4').tap()
  const names = ['<b>Zoë</b>', 'Bo', 'Cy', 'Di']
  for (const [i, name] of names.entries()) await page.locator(`[data-player="${i}"]`).fill(name)
  await inside('.wars-setup button, .wars-setup input')
  await snap('wars-phone-setup')
  await act('wars-start').tap()
  assert.equal(await page.locator('h1 b').count(), 0, 'Names are shown as text')
  await act('wars-pick-2').tap()
  await inside('.wars-draft .choice, .wars-draft .primary, .pagehead h1')
  await snap('wars-phone-draft')
  await page.setViewportSize({ width: 844, height: 390 })
  await inside('.wars-draft .choice, .wars-draft .primary, .pagehead h1')
  await snap('wars-landscape-draft')
  await page.setViewportSize({ width: 390, height: 844 })
  await act('wars-place').tap()
  await inside('.wars-barrier .choice, .wars-barrier .primary, [data-action="wars-skip"], .pagehead h1')
  await snap('wars-phone-barrier')
  await page.setViewportSize({ width: 844, height: 390 })
  await inside('.wars-barrier .choice, .wars-barrier .primary, [data-action="wars-skip"], .pagehead h1')
  await snap('wars-landscape-barrier')
  await page.setViewportSize({ width: 390, height: 844 })
  await act('wars-skip').tap()
  // The gamepad walks to the second card and then to the button.
  await press(13)
  await press(13)
  assert.equal(await act('wars-pick-1').getAttribute('aria-pressed'), 'true')
  for (const button of [13, 13, 0]) await press(button)
  await act('wars-skip').tap()
  for (const name of ['Cy', 'Di']) {
    assert.match(await text(page, '.pagehead h1'), new RegExp('^' + name, 'i'))
    await act('wars-place').tap()
    await act('wars-skip').tap()
  }

  // The first driver still holds the throttle while handing over.
  await inside('.handoff button')
  await snap('wars-phone-handoff')
  await press(0)
  await loaded()
  const speed = () => page.locator('#speed').innerText().then(Number)
  const started = () => page.waitForFunction(() => document.querySelector('#signal').textContent === 'GO')
  await started()
  await page.keyboard.down('w')
  await page.waitForFunction(() => +document.querySelector('#speed').textContent > 15)
  await page.keyboard.press('Escape')
  await act('retire').tap()
  assert.match(await text(page, '.handoff h2'), /to Bo/i)
  await act('wars-ready').tap()
  await loaded()
  await started()
  await page.keyboard.down('w')
  await page.waitForTimeout(700)
  assert.ok((await speed()) < 2, 'A held key does not carry over to the next driver')
  await page.keyboard.up('w')
  await page.keyboard.down('w')
  await page.waitForFunction(() => +document.querySelector('#speed').textContent > 5)
  await page.keyboard.up('w')
  await page.keyboard.press('Escape')
  await act('retire').tap()
  for (const name of ['Cy', 'Di']) {
    assert.match(await text(page, '.handoff h2'), new RegExp('to ' + name, 'i'))
    await act('wars-ready').tap()
    await loaded()
    await page.keyboard.press('Escape')
    await act('retire').tap()
  }
  assert.equal(await page.locator('.scores tbody td:text-is("Retired")').count(), 4)
  await inside('.scores button, .scores table')
  await snap('wars-phone-scores')
  assert.equal(await saved(), before)
  await act('wars-next').tap()
  assert.match(await text(page, '.pagehead'), /Round 2 of 5.*Bo/is)
  await page.close()
  console.log('Four player round on a phone: names, touch, gamepad and handover passed')
}

try {
  const parts = { match: fullMatch, phone: phoneParty }
  const only = process.argv[2]
  for (const [name, run] of Object.entries(parts)) if (!only || only === name) await run()
  assert.deepEqual(errors, [])
} catch (e) {
  console.error(e, errors)
  for (const [i, page] of browser
    .contexts()
    .flatMap((c) => c.pages())
    .entries())
    await page.screenshot({ path: `.test/wars-error-${i}.jpg` }).catch(() => {})
  process.exitCode = 1
} finally {
  await browser.close()
}
