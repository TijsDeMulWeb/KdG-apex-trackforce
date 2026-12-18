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
const page = await browser.newPage({ viewport: { width: 1440, height: 810 } })
await mkdir('.test', { recursive: true })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text())
})
const act = (id) =>
  page
    .locator('[data-action="' + id + '"]')
    .first()
    .click()
const snap = async (name) => page.screenshot({ path: '.test/' + name + '.jpg', quality: 94 })
const ready = () => page.locator('#loading').waitFor({ state: 'hidden', timeout: 24000 })
const profile = async () =>
  page.evaluate(async () => {
    const canvas = document.querySelector('canvas'),
      gl = canvas.getContext('webgl2')
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const frames = []
    const start = performance.now()
    await new Promise((resolve) => {
      const sample = (t) => {
        frames.push(t)
        if (t - start > 2800) resolve()
        else requestAnimationFrame(sample)
      }
      requestAnimationFrame(sample)
    })
    const times = frames
      .slice(1)
      .map((t, i) => t - frames[i])
      .sort((a, b) => a - b)
    return {
      renderer: ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),
      width: canvas.width,
      height: canvas.height,
      fps: Math.round(((frames.length - 1) * 1000) / (frames.at(-1) - frames[0])),
      p95: times[Math.floor(times.length * 0.95)],
    }
  })
try {
  await page.goto(pathToFileURL(resolve('dist/index.html')).href)
  await ready()
  console.log('Home', await profile())
  await snap('start')
  await act('forge')
  await act('library')
  await act('template-5')
  await act('test')
  await ready()
  await page.keyboard.down('w')
  console.log('Test drive', await profile())
  await snap('orbit')
  await page.waitForFunction(
    () => document.querySelector('#time').innerText >= '00:09.000',
    {},
    { timeout: 20000 }
  )
  await snap('vertical')
  await page.waitForTimeout(3300)
  await page.keyboard.up('w')
  assert.ok(+(await page.locator('#speed').innerText()) > 55)
  await page.keyboard.press('Escape')
  await act('exit')
  await act('leave')
  await act('custom')
  await page.locator('[data-field=opponents]').selectOption('7')
  await page.locator('[data-field=weather]').selectOption('rain')
  await act('launch')
  await ready()
  await page.waitForTimeout(600)
  await snap('rain')
  console.log('Full grid, rain', await profile())
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
