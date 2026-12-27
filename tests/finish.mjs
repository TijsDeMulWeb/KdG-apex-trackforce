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
  // Exercise the standalone game as a player.
  await installAutopilot(page)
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
  const unlocks = await page.locator('.unlocks').innerText()
  assert.match(unlocks, /Personal best/)
  assert.equal(/First victory/.test(unlocks), data.career[0] === 1)
  await act('exit')
  if (data.career[0] === 1) assert.ok(await page.locator('[data-action="event-1"]').isEnabled())
  console.log('Career lap, race position, lap record and rewards verified.')

  await act('driver')
  const panel = page.locator('.profile .pane')
  assert.match(
    await panel.innerText(),
    new RegExp((1000 - (data.stars % 1000)).toLocaleString('en-US') + ' XP')
  )
  assert.equal(await panel.locator('.badge.earned').count(), data.career[0] === 1 ? 2 : 1)
  assert.match(await panel.locator('.badge.locked').last().innerText(), /Champion/)
  assert.equal(await panel.locator('[data-action="settings"]').count(), 1)
  await page.waitForTimeout(400)
  await snap('profile')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(400)
  await snap('profile-portrait')
  await panel.locator('[data-action="settings"]').scrollIntoViewIfNeeded()
  await snap('profile-portrait-end')
  await page.setViewportSize({ width: 1366, height: 768 })

  // Racing the same event again unlocks nothing new.
  await act('home')
  await act('career')
  await act('event-0')
  await page.locator('.results').waitFor({ timeout: 130000 })
  const repeat = await page.evaluate(() => JSON.parse(localStorage.getItem('apex-trackforge-v1')))
  assert.equal(repeat.stars > data.stars, true)
  if (data.career[0] === 1) assert.equal(await page.locator('.unlocks').count(), 0)
  console.log('Driver profile and one-time badges verified.')
} catch (e) {
  console.error(e)
  await snap('finish-error')
  process.exitCode = 1
} finally {
  await browser.close()
}
