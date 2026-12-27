/** Publishes a circuit through the real page and opens the link as a guest.
 * Needs APEX_URL. RECORD=1 stores the lap as the fixture for the replay tests. */
import { chromium } from 'playwright'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { installAutopilot } from './autopilot.mjs'

const url = process.env.APEX_URL
const fixture = JSON.parse(await readFile('tests/fixtures/lap.json', 'utf8'))
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
  headless: true,
  args: ['--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
})
await mkdir('.test', { recursive: true })
const viewport = { width: 1366, height: 768 }
const page = await browser.newPage({ viewport })
page.setDefaultTimeout(15000)
page.on('pageerror', console.error)
page.on('dialog', (dialog) => dialog.accept())
const act = (id) =>
  page
    .locator('[data-action^="' + id + '"]')
    .first()
    .click()
const loaded = (tab) => tab.locator('#loading').waitFor({ state: 'hidden', timeout: 30000 })
async function register(tab, name) {
  await tab.goto(url + '/register')
  await tab.fill('[name=name]', name)
  await tab.fill('[name=email]', `${name.toLowerCase()}-${Date.now()}@example.com`)
  for (const field of ['password', 'password_confirmation']) await tab.fill(`[name=${field}]`, 'proof-lap-5')
  await tab.getByRole('button', { name: 'Create account' }).click()
  await loaded(tab)
}
/** Drives a ranked lap, standing still for a while first, and returns what the server said. */
async function rankedLap(tab, button, wait = 0) {
  await tab.locator(`[data-action=${button}]`).click()
  await loaded(tab)
  await tab.locator('.hud').waitFor()
  if (wait) {
    // The autopilot lets go of the pedals while a modal is on screen.
    await tab.evaluate(() =>
      document.body.insertAdjacentHTML('beforeend', '<i class="modal hold" hidden></i>')
    )
    await tab.waitForTimeout(3000 + wait)
    await tab.evaluate(() => document.querySelector('.hold').remove())
  }
  // The check itself can be over before a poll would see its message.
  await tab.locator('.finish-actions').waitFor({ timeout: 155000 })
  return tab.locator('.sheet').innerText()
}
async function standings(tab, drivers) {
  await tab
    .locator('#standings li')
    .nth(drivers - 1)
    .waitFor()
  return tab.locator('#standings li').allInnerTexts()
}
let guest
try {
  await installAutopilot(page)
  await register(page, 'Proof')
  const status = await page.evaluate(async (track) => {
    const { circuitsUrl, csrf, id } = document.querySelector('#session').dataset
    const headers = { Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRF-TOKEN': csrf }
    const body = JSON.stringify({ driver: Number(id), track })
    return (await fetch(circuitsUrl, { method: 'POST', headers, body })).status
  }, fixture.track)
  assert.equal(status, 201)
  await page.reload()
  await loaded(page)
  if (await page.locator('.modal').count()) await page.locator('.modal button').last().click()

  // A recovery ends the lap in the browser already.
  await act('forge')
  await act('library')
  await act('publish-')
  await loaded(page)
  await page.waitForTimeout(6000)
  await page.keyboard.press('r')
  await page.getByText('Lap not counted').waitFor()

  let sent
  // Hold the request back, so the lap time from the browser can be read before the answer.
  await page.route(/publications$/, async (route) => {
    sent = route.request().postDataJSON()
    await page.waitForTimeout(1500)
    await route.continue()
  })
  await act('restart')
  await loaded(page)
  await page.route('**/circuits/*/publications', async (route) => {
    // The check can be over before a poll would see its message.
    await new Promise((done) => setTimeout(done, 2000))
    await route.continue()
  })
  await page.getByText('Checking your lap').waitFor({ timeout: 100000 })
  const driven = await page.locator('.turn-time').innerText()
  await page.locator('.finish-actions').waitFor({ timeout: 45000 })
  console.log(await page.locator('.sheet').innerText())
  assert.match(await page.locator('.sheet').innerText(), /circuit published/i)
  assert.equal(await page.locator('.turn-time').innerText(), driven, 'The server found the same lap time')
  const link = await page.locator('.share input').inputValue()
  await page.waitForTimeout(3200)
  await page.screenshot({ path: '.test/publish-link.png' })
  if (process.env.RECORD) {
    const lap = { ...fixture, clock: driven, replay: sent.replay }
    await writeFile('tests/fixtures/lap.json', JSON.stringify(lap, null, 2) + '\n')
  }
  await act('exit')
  await page.locator('.published').waitFor()
  await page.waitForTimeout(600)
  await page.screenshot({ path: '.test/publish-library.png' })

  guest = await (await browser.newContext({ viewport })).newPage()
  assert.equal((await guest.goto(link)).status(), 200)
  await loaded(guest)
  assert.equal(await guest.locator('#session').getAttribute('data-id'), null)
  const card = await guest.locator('.pane').innerText()
  assert.ok(card.toLowerCase().includes(fixture.track.name.toLowerCase()) && card.includes(driven), card)
  await guest.waitForTimeout(1500)
  await guest.screenshot({ path: '.test/publish-guest.png' })
  assert.match(await guest.locator('#standings').innerText(), /no ranked laps yet/i)
  assert.equal(await guest.locator('[data-action=ranked]').count(), 0)
  await guest.locator('[data-action=shared]').click()
  await guest.locator('.hud').waitFor()

  // Two signed in drivers on the same board. The second one is slower first, then faster.
  const driver = async (name) => {
    const tab = await (await browser.newContext({ viewport })).newPage()
    tab.setDefaultTimeout(15000)
    tab.on('pageerror', console.error)
    await installAutopilot(tab)
    await register(tab, name)
    await tab.goto(link)
    await loaded(tab)
    return tab
  }
  const first = await driver('Ada')
  assert.match(await rankedLap(first, 'ranked', 2000), /lap ranked[\s\S]*rank 1/i)

  const second = await driver('Grace')
  assert.match(await rankedLap(second, 'ranked', 4000), /lap ranked[\s\S]*rank 2/i)
  await second.locator('[data-action=exit]').click()
  const before = await standings(second, 2)
  assert.match(before[0], /Ada/)
  assert.match(before[1], /Grace[\s\S]*you/i)

  assert.match(await rankedLap(second, 'ranked'), /lap ranked[\s\S]*rank 1/i)
  await second.locator('[data-action=exit]').click()
  const after = await standings(second, 2)
  console.log(before, after)
  assert.match(after[0], /Grace[\s\S]*you/i)
  assert.match(after[1], /Ada/)
  assert.equal(await second.locator('#standings li.you').count(), 1)
  await second.waitForTimeout(1500)
  await second.screenshot({ path: '.test/ranked-board.png' })
  await second.setViewportSize({ width: 390, height: 844 })
  await second.waitForTimeout(1500)
  await second.screenshot({ path: '.test/ranked-board-mobile.png' })

  // Leaving a paused ranked lap leads back to the board, and nothing reached the garage or career.
  await second.setViewportSize(viewport)
  await second.locator('[data-action=ranked]').click()
  await loaded(second)
  await second.locator('[data-action=pause]').click()
  assert.match(await second.locator('.sheet').innerText(), /back to circuit/i)
  await second.locator('.sheet [data-action=exit]').click()
  await standings(second, 2)
  const saved = await second.evaluate(() =>
    Object.entries(localStorage)
      .filter(([key]) => key.startsWith('apex-trackforge'))
      .map(([, value]) => JSON.parse(value))
  )
  for (const data of saved) {
    assert.deepEqual(data.pb ?? {}, {})
    assert.ok(!data.stars && (data.credits ?? 12500) === 12500, JSON.stringify(data))
  }

  await guest.goto(link)
  await loaded(guest)
  assert.equal((await standings(guest, 2)).length, 2)
  assert.equal(await guest.locator('#standings li.you').count(), 0)

  await act('unpublish-')
  await page.locator('.published').waitFor({ state: 'detached' })
  assert.equal((await guest.goto(link)).status(), 404)
  assert.equal(await page.locator('[data-action^=cloud-]').count(), 1)
  console.log('Publication lap, share link, guest view, ranked laps and unpublishing verified.')
} catch (error) {
  console.error(error)
  await page.screenshot({ path: '.test/publish-error.png' })
  process.exitCode = 1
} finally {
  await browser.close()
}
