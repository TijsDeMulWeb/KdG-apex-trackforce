/** Publishes two circuits through the real routes and browses them as a guest. Needs APEX_URL. */
import { chromium } from 'playwright'
import { mkdir, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const url = process.env.APEX_URL
const fixture = JSON.parse(await readFile('tests/fixtures/lap.json', 'utf8'))
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
  headless: true,
  args: ['--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
})
await mkdir('.test', { recursive: true })
const viewport = { width: 1366, height: 768 }
const errors = []
const open = async () => {
  const page = await (await browser.newContext({ viewport })).newPage()
  page.setDefaultTimeout(15000)
  page.on('pageerror', (error) => errors.push(error.message))
  return page
}
const loaded = (page) => page.locator('#loading').waitFor({ state: 'hidden', timeout: 30000 })
const act = (page, id) => page.locator(`[data-action="${id}"]`).first().click()
const cards = (page) => page.locator('.community .circuit')
const card = (page, title) => cards(page).filter({ hasText: title })
const results = (page, count) =>
  page.waitForFunction((n) => document.querySelectorAll('.community .circuit').length === n, count)
const leaveRace = async (page) => {
  await page.locator('.hud').waitFor({ timeout: 30000 })
  await page.keyboard.press('Escape')
  await act(page, 'exit')
}
const shot = async (page, name) => {
  await page.waitForTimeout(1500)
  await page.screenshot({ path: `.test/community-${name}.png` })
}

const run = Date.now().toString(36).slice(-4)
const first = `Harbor <b>Run</b> ${run}`
const second = `Pine & "Ridge" ${run}`
const draft = `Secret draft ${run}`
const published = []
let owner, guest

/** Calls a route of the signed in page the way the game does. */
const send = (page, address, method, body) =>
  page.evaluate(
    async ([address, method, body]) => {
      const { csrf, id } = document.querySelector('#session').dataset
      const headers = { Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRF-TOKEN': csrf }
      const reply = await fetch(address, {
        method,
        headers,
        body: JSON.stringify({ driver: Number(id), ...body }),
      })
      return { status: reply.status, body: await reply.json() }
    },
    [address, method, body]
  )

try {
  owner = await open()
  await owner.goto(url + '/register')
  await owner.fill('[name=name]', 'Proof')
  await owner.fill('[name=email]', `proof-${Date.now()}@example.com`)
  for (const field of ['password', 'password_confirmation'])
    await owner.fill(`[name=${field}]`, 'proof-lap-6')
  await owner.getByRole('button', { name: 'Create account' }).click()
  await loaded(owner)
  const { circuitsUrl, publishUrl, publicationUrl } = await owner
    .locator('#session')
    .evaluate((n) => ({ ...n.dataset }))

  for (const name of [draft, second, first]) {
    const stored = await send(owner, circuitsUrl, 'POST', { track: { ...fixture.track, name } })
    assert.equal(stored.status, 201)
    if (name === draft) continue
    const reply = await send(owner, publishUrl.replace('__id__', stored.body.circuit.id), 'POST', {
      revision: 1,
      replay: fixture.replay,
    })
    assert.equal(reply.status, 201)
    published.push(reply.body.publication)
  }
  const [pine, harbor] = published
  const withdraw = async ({ token }) => {
    const reply = await send(owner, publicationUrl.replace('__token__', token), 'DELETE', {})
    assert.equal(reply.status, 200)
    published.splice(
      published.findIndex((p) => p.token === token),
      1
    )
  }

  guest = await open()
  await guest.goto(url)
  await loaded(guest)
  await act(guest, 'community')
  await card(guest, first).waitFor()
  await card(guest, second).waitFor()
  assert.equal(await card(guest, draft).count(), 0)
  assert.match(await card(guest, first).innerText(), /Proof[\s\S]*km · \d\d:\d\d\.\d{3}/i)
  assert.equal(await guest.locator('.community b').count(), 0, 'Titles are text, not markup')
  await shot(guest, 'list')

  // The board also opens from the list, and a ranked lap leads back to it.
  const ranked = await send(owner, harbor.url + '/ranked-laps', 'POST', {
    revision: 1,
    replay: fixture.replay,
  })
  assert.equal(ranked.status, 201)
  await owner.goto(url)
  await loaded(owner)
  await act(owner, 'community')
  await card(owner, first).locator('[data-action^=community-view-]').click()
  await owner.locator('#standings li.you').waitFor()
  await act(owner, 'ranked')
  await owner.locator('.hud').waitFor({ timeout: 30000 })
  await loaded(owner)
  await act(owner, 'pause')
  await owner.locator('.sheet [data-action=exit]').click()
  await owner.locator('#standings li.you').waitFor()
  assert.equal(await owner.locator('.coursecard h2').textContent(), first)
  await act(owner, 'home')
  await card(owner, first).waitFor()

  const search = guest.locator('.community .search')
  await search.fill('nothing like this')
  await guest.getByText('No circuit has that title.').waitFor()
  await search.fill(`run</b> ${run}`)
  await results(guest, 1)

  await card(guest, first).locator('[data-action^=community-view-]').click()
  await guest.locator('.setup .coursecard').waitFor()
  assert.ok((await guest.locator('.coursecard h2').textContent()) === first)
  await shot(guest, 'preview')
  await act(guest, 'home')
  await results(guest, 1)
  assert.equal(await search.inputValue(), `run</b> ${run}`)

  await card(guest, first).locator('[data-action^=community-drive-]').click()
  await leaveRace(guest)
  await results(guest, 1)

  await card(guest, first).locator('[data-action^=community-view-]').click()
  await act(guest, 'shared')
  await leaveRace(guest)
  await results(guest, 1)

  await guest.route('**/community?*', (route) => route.abort())
  await search.fill('')
  await guest.getByText('Community could not be reached.').waitFor()
  await guest.unroute('**/community?*')
  await act(guest, 'community-retry')
  await card(guest, second).waitFor()

  await guest.setViewportSize({ width: 390, height: 844 })
  await shot(guest, 'mobile')
  assert.ok(await guest.locator('.community .pane').evaluate((n) => n.scrollWidth <= n.clientWidth))
  await act(guest, 'home')
  await shot(guest, 'home-mobile')
  await guest.setViewportSize(viewport)

  const linked = await open()
  assert.equal((await linked.goto(harbor.url)).status(), 200)
  await loaded(linked)
  await act(linked, 'shared')
  await linked.locator('.hud').waitFor({ timeout: 30000 })
  // Driving asks the same link for JSON, which going back must not show.
  await linked.goto(url + '/login')
  await linked.goBack()
  await loaded(linked)

  await act(guest, 'community')
  await card(guest, first).waitFor()
  await withdraw(harbor)
  await card(guest, first).locator('[data-action^=community-drive-]').click()
  await guest.getByText('This circuit was withdrawn by its driver.').waitFor()
  await card(guest, first).waitFor({ state: 'detached' })
  assert.equal(await guest.locator('.hud').count(), 0)

  // The shared page was already open when the circuit was withdrawn.
  await act(linked, 'shared')
  await linked.getByText('This circuit was withdrawn by its driver.').waitFor()
  assert.equal((await linked.goto(harbor.url)).status(), 404)
  await loaded(linked)
  await linked.getByText('This circuit was withdrawn by its driver.').waitFor()
  await shot(linked, 'withdrawn')
  await act(linked, 'community')
  await card(linked, second).waitFor()

  await withdraw(pine)
  assert.deepEqual(errors, [])
  console.log('Community list, search, preview, drive, shared link and withdrawal verified.')
} catch (error) {
  console.error(error, errors)
  await guest?.screenshot({ path: '.test/community-error.png' })
  process.exitCode = 1
} finally {
  await browser.close()
}
