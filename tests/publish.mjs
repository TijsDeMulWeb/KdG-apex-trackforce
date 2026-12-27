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
let guest
try {
  await installAutopilot(page)
  await page.goto(url + '/register')
  await page.fill('[name=name]', 'Proof')
  await page.fill('[name=email]', `proof-${Date.now()}@example.com`)
  for (const field of ['password', 'password_confirmation']) await page.fill(`[name=${field}]`, 'proof-lap-5')
  await page.getByRole('button', { name: 'Create account' }).click()
  await loaded(page)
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
  await guest.locator('[data-action=shared]').click()
  await guest.locator('.hud').waitFor()

  await act('unpublish-')
  await page.locator('.published').waitFor({ state: 'detached' })
  assert.equal((await guest.goto(link)).status(), 404)
  assert.equal(await page.locator('[data-action^=cloud-]').count(), 1)
  console.log('Publication lap, share link, guest view and unpublishing verified.')
} catch (error) {
  console.error(error)
  await page.screenshot({ path: '.test/publish-error.png' })
  process.exitCode = 1
} finally {
  await browser.close()
}
