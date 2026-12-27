import { chromium } from 'playwright'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { mkdir, readFile } from 'node:fs/promises'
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

  // Stunt pieces: preview, export and import, one undo step, and a blocked ramp.
  const accept = (dialog) => dialog.accept()
  page.on('dialog', accept)
  const newest = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('apex-trackforge-v1')).tracks.at(-1))
  const importTrack = async (track) => {
    await act('library')
    const chooser = page.waitForEvent('filechooser')
    await act('import')
    await (
      await chooser
    ).setFiles({
      name: 'circuit.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(track)),
    })
    await page.waitForFunction(
      (name) => document.querySelector('[data-field=name]')?.value === name,
      track.name
    )
  }
  const orbit = async (dx, dy) => {
    await page.keyboard.down('Shift')
    await drag(700, 420, 700 + dx, 420 + dy)
    await page.keyboard.up('Shift')
  }
  await act('pieces')
  await act('starter')
  for (const id of ['climb', 'jump', 'loop']) {
    await act('piece-' + id)
    assert.ok(await place.isEnabled(), id + ' can be placed')
    assert.equal(await nodes(), 5)
    if (id === 'climb') assert.match(await page.locator('#forge-join').innerText(), /Ends at 8 m/)
    await shot('stunt-' + id)
  }
  await act('piece-descent')
  assert.match(await page.locator('#forge-join').innerText(), /below ground/)
  assert.ok(await place.isDisabled())
  for (const id of ['loop', 'right', 'right', ...Array(7).fill('straight'), 'right', 'right']) {
    await act('piece-' + id)
    await act('commit')
  }
  assert.match(await status(), /Ready to drive/)
  await field('name').fill('Stunt Loop')
  await act('save')
  const loop = await newest()
  assert.ok(loop.points.some((p) => p.type === 'loop'))
  await act('library')
  const download = page.waitForEvent('download')
  await act('export')
  const exported = JSON.parse(await readFile(await (await download).path(), 'utf8'))
  assert.deepEqual(exported, loop)
  await act('dismiss')
  await act('new')
  // A shared file must not carry a link to an account circuit.
  await importTrack({ ...exported, cloud: { id: 1, revision: 1 } })
  assert.match(await status(), /Ready to drive/)
  await act('save')
  assert.deepEqual(await newest(), loop, 'A loop survives export and import')

  // View the loop and its approach from the side.
  await act('toggle')
  await orbit(262, -175)
  for (let i = 0; i < 4; i++) await act('in')
  await shot('loop-side')
  await act('toggle')

  await act('pieces')
  await act('starter')
  await act('piece-right')
  await act('commit')
  await act('place')
  await act('obj-checkpoint')
  await page.mouse.click(640, 430)
  await field('name').fill('Gate and Ramp')
  await act('save')
  const level = await newest()
  assert.equal(level.props[0].kind, 'checkpoint')
  await act('pieces')
  const flat = await nodes()
  await act('piece-climb')
  await act('commit')
  assert.equal(await nodes(), flat + 3)
  await act('undo')
  assert.equal(await nodes(), flat)
  await act('save')
  assert.deepEqual(await newest(), level, 'Undo restores the height and the gate')

  // A split bend: both lanes in the preview, one undo step for road and barriers, export and import.
  await act('pieces')
  await act('starter')
  await field('name').fill('Two Ways')
  const objects = async () => Number(/(\d+) objects/.exec(await status())[1])
  await act('piece-splitRight')
  assert.ok(await place.isEnabled())
  assert.match(await page.locator('.inspector').innerText(), /Yellow marks the tight inside lane/)
  assert.deepEqual([await nodes(), await objects()], [5, 0])
  await shot('split-preview')
  await act('commit')
  const barriers = await objects()
  assert.deepEqual([await nodes(), barriers > 10], [11, true])
  await act('undo')
  assert.deepEqual([await nodes(), await objects()], [5, 0], 'Undo removes the road and its barriers')
  await act('redo')
  assert.deepEqual([await nodes(), await objects()], [11, barriers])
  for (const id of ['right', 'straight', 'straight', 'straight', 'right', 'straight', 'right']) {
    await act('piece-' + id)
    await act('commit')
  }
  assert.match(await status(), /Ready to drive/)
  await act('fit')
  await shot('split-placed')
  await act('save')
  const splitTrack = await newest()
  assert.equal(splitTrack.name, 'Two Ways')
  assert.equal(splitTrack.props.filter((o) => o.kind === 'barrier').length, barriers)
  await act('new')
  await importTrack(splitTrack)
  await act('save')
  assert.deepEqual(await newest(), splitTrack, 'A split survives import')
  await act('test')
  await loaded()
  await page.keyboard.down('w')
  await page.waitForFunction(() => document.querySelector('#time').innerText >= '00:04.700')
  await page.keyboard.up('w')
  await shot('split-drive')
  await page.keyboard.press('Escape')
  await act('exit')

  const high = structuredClone(level)
  high.name = 'High Line'
  high.props = []
  high.points.forEach((p) => (p.h = 76))
  await importTrack(high)
  await act('pieces')
  await act('piece-climb')
  assert.match(await page.locator('.inspector').innerText(), /above 80 m/)
  assert.match(await page.locator('#forge-join').innerText(), /above 80 m/)
  assert.ok(await place.isDisabled())
  await orbit(205, -105)
  await shot('ramp-rejected')
  await page.keyboard.press('Enter')
  assert.equal(await nodes(), high.points.length)
  await act('save')
  page.off('dialog', accept)
  await act('library')
  await act('load-0')
  await page.setViewportSize({ width: 390, height: 844 })
  await act('fit')
  await shot('mobile')
  await act('pieces')
  await act('starter')
  await act('piece-left')
  await shot('pieces-mobile')
  await act('piece-jump')
  const button = await place.boundingBox(),
    inspector = await page.locator('.inspector').boundingBox()
  assert.ok(button.y + button.height <= inspector.y + inspector.height, 'Place piece is on screen')
  await shot('stunt-mobile')
  await act('piece-splitLeft')
  const placeSplit = await place.boundingBox(),
    panel = await page.locator('.inspector').boundingBox()
  assert.ok(placeSplit.y + placeSplit.height <= panel.y + panel.height, 'Place split is on screen')
  await shot('split-mobile')
  assert.deepEqual(errors, [])
  console.log(
    'Trackforge drawing, preview, insertion, drag, checkpoints, transforms, pieces, stunts, splits, test drive, history and reload passed.'
  )
} catch (error) {
  console.error(error, errors)
  await shot('failure')
  process.exitCode = 1
} finally {
  await browser.close()
}
