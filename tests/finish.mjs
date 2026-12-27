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
const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('apex-trackforge-v1')))
const ready = () => page.locator('#loading').waitFor({ state: 'hidden', timeout: 24000 })
const row = (name) => page.locator('[data-row="' + name + '"] b').innerText()
const digits = (text) => Number(text.replace(/\D/g, ''))
const lapClock = (t) => new Date(Math.floor(t * 1000)).toISOString().slice(14, 23)
const splitOn = async (lap, sector) => {
  await page.waitForFunction(
    ([lap, sector]) =>
      document.querySelector('#lap').textContent === lap &&
      document.querySelector('#split')?.textContent.startsWith('Sector ' + sector),
    [String(lap), sector],
    { timeout: 110000 }
  )
  return page.locator('#split').innerText()
}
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

  // A saved dent makes the repair estimate part of the breakdown.
  await page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem('apex-trackforge-v1'))
    p.damage[p.car] = { body: 0.2, engine: 0.1 }
    p.pb = {}
    localStorage.setItem('apex-trackforge-v1', JSON.stringify(p))
  })
  await page.reload()
  await ready()
  await act('play')
  await act('trial')
  const before = await stored()
  await act('launch')
  await ready()
  assert.match(await splitOn(1, 1), /\d\d:\d\d\.\d{3}\s+Baseline/i)
  await page.waitForTimeout(350)
  await snap('split-baseline')
  const delta = await splitOn(2, 1)
  await page.waitForTimeout(350)
  await snap('split-desktop')
  console.log('Second lap split:', delta.replace(/\s+/g, ' '))
  assert.match(delta, /(−\d+\.\d{3}\s+Faster|\+\d+\.\d{3}\s+Slower|±0\.000\s+Even)/i)

  await page.locator('.results').waitFor({ timeout: 220000 })
  await page.waitForTimeout(400)
  await snap('breakdown-desktop')
  console.log(await page.locator('.sheet').innerText())
  const after = await stored()
  const laps = await page.locator('[data-row^="lap-"] b').allInnerTexts()
  assert.equal(laps.length, 3)
  const [record] = Object.values(after.pb)
  assert.equal([...laps].sort()[0], lapClock(record))
  assert.equal(await row('previous'), 'None yet')
  assert.equal(digits(await row('credits')), after.credits - before.credits)
  assert.equal(digits(await row('xp')), after.stars - before.stars)
  const d = after.damage[after.car]
  const bill = Object.entries({ body: 1250, engine: 1850, tires: 650, suspension: 1050 }).reduce(
    (sum, [part, price]) => sum + Math.ceil((d[part] * price) / 10) * 10,
    0
  )
  assert.ok(bill > 0)
  assert.equal(digits(await row('repair')), bill)

  for (const [name, width, height] of [
    ['landscape', 844, 390],
    ['portrait', 360, 780],
  ]) {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(400)
    await snap('breakdown-' + name)
    const layout = await page.evaluate(() => {
      const sheet = document.querySelector('.sheet')
      const box = sheet.getBoundingClientRect()
      return {
        inside: box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight,
        sideways: sheet.scrollWidth - sheet.clientWidth,
        hidden: sheet.scrollHeight - sheet.clientHeight,
      }
    })
    assert.deepEqual(layout, { inside: true, sideways: 0, hidden: 0 }, name)
  }
  await page.setViewportSize({ width: 1366, height: 768 })

  await page.locator('[data-action="restart"], [data-action="service"]').first().click()
  await ready()
  assert.equal(await page.locator('#lap').innerText(), '1')
  assert.equal(await page.locator('#split').innerText(), '')
  assert.match(await splitOn(1, 1), /Baseline/i)
  const retried = await stored()
  assert.equal(retried.credits, after.credits)
  assert.equal(retried.stars, after.stars)
  console.log('Sector deltas, finish breakdown and retry verified.')
} catch (e) {
  console.error(e)
  await snap('finish-error')
  process.exitCode = 1
} finally {
  await browser.close()
}
