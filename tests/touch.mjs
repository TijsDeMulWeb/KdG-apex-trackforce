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
} catch (e) {
  await snap('touch-error')
  console.error(e, errors)
  process.exitCode = 1
} finally {
  await browser.close()
}
