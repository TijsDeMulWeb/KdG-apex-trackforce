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
page.setDefaultTimeout(7500)
const errors = []
page.on('pageerror', (err) => errors.push(err.message))
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text())
})
const act = (id) =>
  page
    .locator('[data-action="' + id + '"]')
    .first()
    .click()
const field = (id) => page.locator('[data-field="' + id + '"]')
const status = () => page.locator('#forge-status').innerText()
const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('apex-trackforge-v1')).tracks[0])
const shot = (name) => page.screenshot({ path: '.test/editor-' + name + '.jpg', quality: 92 })
const drag = async (x, y, x2, y2) => {
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x2, y2, { steps: 4 })
  await page.mouse.up()
}
const loaded = () => page.locator('#loading').waitFor({ state: 'hidden', timeout: 30000 })
await mkdir('.test', { recursive: true })
try {
  await page.goto(pathToFileURL(resolve(process.argv[2] || 'dist/index.html')).href)
  await loaded()
  await act('forge')
  await shot('template')
  await act('new')
  await act('test')
  assert.match(await page.locator('#toast').innerText(), /3 to 120/)
  for (const [x, y] of [
    [420, 480],
    [430, 265],
    [715, 240],
  ])
    await page.mouse.click(x, y)
  await page.mouse.move(883, 375)
  assert.match(await page.locator('#forge-tip').innerText(), /Node 4/)
  await shot('preview')
  for (const [x, y] of [
    [883, 375],
    [780, 611],
    [580, 591],
  ])
    await page.mouse.click(x, y)
  await page.mouse.click(420, 480)
  assert.equal(await page.locator('.tool.active').innerText(), 'Move')
  assert.match(await status(), /6 nodes.*Ready to drive/)
  await act('draw')
  await act('insert')
  await page.mouse.click(610, 390)
  assert.match(await status(), /6 nodes/)
  let inserted = false
  for (let x = 380; x <= 450; x += 8) {
    await page.mouse.move(x, 360)
    if ((await page.locator('#forge-tip').innerText()).includes('Insert after 1')) {
      await page.mouse.click(x, 360)
      inserted = true
      break
    }
  }
  assert.ok(inserted, 'Road section under cursor can be split')
  assert.match(await status(), /7 nodes/)
  await page.keyboard.press('Control+z')
  assert.match(await status(), /6 nodes/)
  await page.keyboard.press('Control+y')
  assert.match(await status(), /7 nodes/)
  await act('undo')
  await act('move')
  await page.mouse.click(430, 265)
  await field('type').selectOption('loop')
  assert.match(await status(), /Loop after node 2/)
  await act('focus-1')
  assert.equal(
    await page
      .locator('.inspector h3')
      .innerText()
      .then((s) => s.toLowerCase()),
    'node 2'
  )
  await act('undo')
  await act('fit')
  page.once('dialog', (dialog) => dialog.accept())
  await act('new')
  for (const [x, y] of [
    [420, 480],
    [430, 265],
    [715, 240],
    [883, 375],
    [780, 611],
    [580, 591],
  ])
    await page.mouse.click(x, y)
  await page.keyboard.press('Enter')
  assert.equal(await page.locator('.tool.active').innerText(), 'Move')
  await act('place')
  await act('obj-checkpoint')
  await page.mouse.click(410, 360)
  await act('save')
  const initial = await saved()
  assert.equal(initial.props[0].kind, 'checkpoint')
  await act('move')
  await drag(430, 265, 515, 264)
  await act('save')
  const moved = await saved()
  assert.ok(moved.points[1].x > initial.points[1].x)
  assert.ok(moved.props[0].x > initial.props[0].x + 5, 'Timing gate moved with the section')
  assert.equal(moved.points[1].x % 5 || 0, 0)
  await act('undo')
  await act('save')
  assert.deepEqual(await saved(), initial)
  await act('redo')
  await act('save')
  assert.deepEqual(await saved(), moved)
  await act('place')
  await act('obj-tree')
  await page.mouse.click(636, 415)
  await act('move')
  await drag(636, 415, 661, 415)
  await act('rotate')
  await drag(661, 415, 713, 415)
  await act('scale')
  await drag(661, 415, 697, 415)
  await act('save')
  const tree = (await saved()).props[1]
  assert.equal(tree.kind, 'tree')
  assert.ok(tree.yaw > 0.6)
  assert.ok(tree.scale > 1.2)
  await act('in')
  await act('out')
  await page.keyboard.press('f')
  await act('test')
  await loaded()
  await page.keyboard.press('Escape')
  await act('exit')
  assert.match(await status(), /6 nodes.*2 objects.*Ready to drive/)
  await act('undo')
  await act('save')
  assert.equal((await saved()).props[1].scale, 1)
  await act('leave')
  await page.reload()
  await loaded()
  await act('forge')
  await act('library')
  await act('load-0')
  assert.match(await status(), /6 nodes.*2 objects.*Ready to drive/)
  await act('pieces')
  assert.match(await page.locator('.inspector').innerText(), /circuit is ready/)
  await act('new')
  await act('pieces')
  await act('starter')
  const tests = page.locator('[data-action=test]')
  const saves = page.locator('[data-action=save]')
  const place = page.locator('[data-action=commit]')
  const nodes = async () => Number(/(\d+) nodes/.exec(await status())[1])
  assert.match(await status(), /5 nodes.*Unfinished/)
  assert.ok((await tests.isDisabled()) && (await saves.isDisabled()))
  await act('piece-right')
  await shot('bend-preview')
  assert.equal(await nodes(), 5, 'A preview does not change the design')
  await page.keyboard.press('Escape')
  assert.equal(await place.count(), 0)
  await act('piece-left')
  await act('pieces')
  assert.equal(await place.count(), 0, 'Reopening the palette clears the preview')
  assert.equal(await nodes(), 5)
  await act('piece-right')
  await act('commit')
  assert.equal(await nodes(), 9)
  assert.ok(await saves.isEnabled())
  await field('name').fill('Piece by Piece')
  await act('save')
  const bend = await page.evaluate(() => JSON.parse(localStorage.getItem('apex-trackforge-v1')).tracks[1])
  assert.equal(bend.name, 'Piece by Piece')
  assert.equal(bend.start, 2)
  await act('piece-straight')
  await page.keyboard.press('Enter')
  assert.equal(await nodes(), 11)
  await act('undo')
  assert.equal(await nodes(), 9)
  await act('cancel')
  await act('save')
  const undone = await page.evaluate(() => JSON.parse(localStorage.getItem('apex-trackforge-v1')).tracks[1])
  assert.deepEqual(undone, bend, 'Undo removes exactly one piece')
  for (const id of ['right', 'right']) {
    await act('piece-' + id)
    await act('commit')
  }
  const before = await nodes()
  await act('piece-straight')
  assert.match(await page.locator('.inspector').innerText(), /overlaps the road near node/)
  assert.ok(await place.isDisabled())
  await shot('blocked')
  await page.keyboard.press('Enter')
  assert.equal(await nodes(), before, 'A blocked join leaves the design intact')
  await act('undo')
  await act('undo')
  assert.equal(await nodes(), 9)
  for (const id of ['straight', 'right', 'straight', 'straight', 'right', 'straight', 'right']) {
    await act('piece-' + id)
    await act('commit')
  }
  assert.match(await status(), /28 nodes.*Ready to drive/)
  await shot('pieces-complete')
  await act('test')
  await loaded()
  await shot('pieces-drive')
  await page.keyboard.press('Escape')
  await act('exit')
  await act('save')
  await act('leave')
  await page.reload()
  await loaded()
  await act('forge')
  await act('library')
  await act('load-1')
  assert.equal(await page.locator('.tool.active').innerText(), 'Move')
  assert.match(await status(), /28 nodes.*Ready to drive/)
  await shot('pieces-reopened')
  await act('library')
  await act('load-0')
  await page.setViewportSize({ width: 390, height: 844 })
  await act('fit')
  await shot('mobile')
  await act('pieces')
  await act('starter')
  await act('piece-left')
  await shot('pieces-mobile')
  assert.deepEqual(errors, [])
  console.log(
    'Trackforge drawing, preview, insertion, drag, checkpoints, transforms, pieces, test drive, history and reload passed.'
  )
} catch (error) {
  console.error(error, errors)
  await shot('failure')
  process.exitCode = 1
} finally {
  await browser.close()
}
