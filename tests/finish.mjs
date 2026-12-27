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
