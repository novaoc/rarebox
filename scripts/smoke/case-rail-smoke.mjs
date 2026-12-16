// Run separately: PUPPETEER_EXECUTABLE_PATH=/path/to/chrome node scripts/smoke/case-rail-smoke.mjs
// No dev server, network, real collection or payment provider. A missing browser is a failure.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const puppeteer = createRequire(import.meta.url)('puppeteer-core')
const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH
assert(executablePath, 'Set PUPPETEER_EXECUTABLE_PATH to a Chrome or Chromium executable')

const base = 'https://case-rail.invalid/rarebox-lab/case-rail/'
const dir = new URL('../../public/rarebox-lab/case-rail/', import.meta.url)
const files = new Map(['index.html', 'collector.html', 'show.html', 'vendor.html',
  'collector.css', 'collector.js', 'public-catalog.js', 'show-wantlist.css', 'show-wantlist.js'].map(name => [base + name, {
  contentType: { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css' }[name.split('.').pop()],
  body: readFileSync(new URL(name, dir)),
}]))
const image = {
  contentType: 'image/svg+xml',
  body: '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="84"><rect width="60" height="84"/></svg>',
}
const local = 'rarebox_case_rail_public_collector_v1'
const shared = 'rarebox_case_rail_public_demo_v1'
const wants = 'rarebox_case_rail_show_wants_v1'
const productionKeys = ['rarebox_portfolios', 'rarebox_snapshots', 'rarebox_settings', 'pc_api_key', 'rarebox_decks']
const lot = '#holdings [data-lot="lot-ahri-origins-signature-en"]'

const browser = await puppeteer.launch({
  executablePath, headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
})
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(5000)
  await page.setViewport({ width: 390, height: 844 })
  await page.emulateTimezone('UTC')
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }])
  const errors = []
  const nonFixtureRequests = []
  await page.evaluateOnNewDocument(() => {
    const get = Storage.prototype.getItem
    window.storageReads = []
    Storage.prototype.getItem = function (key) {
      if (this === localStorage) window.storageReads.push(key)
      return get.call(this, key)
    }
  })
  page.on('pageerror', error => errors.push(error.message))
  await page.setRequestInterception(true)
  page.on('request', async req => {
    const url = new URL(req.url())
    if (url.protocol === 'data:' && req.resourceType() === 'image') return req.continue()
    const fixture = files.get(url.origin + url.pathname)
    if (fixture) return req.respond(fixture)
    nonFixtureRequests.push(url.href)
    if (req.resourceType() === 'image' && url.protocol === 'https:') return req.respond(image)
    errors.push('Unexpected request: ' + url.origin + url.pathname)
    await req.abort()
  })

  const text = selector => page.$eval(selector, el => el.innerText)
  const value = selector => page.$eval(selector, el => el.value)
  const fill = (selector, input) => page.locator(selector).fill(input)
  const read = key => page.evaluate(k => JSON.parse(localStorage.getItem(k)), key)
  const navigate = selector => Promise.all([page.waitForNavigation(), page.click(selector)])
  const blockWrites = () => page.evaluate(() => {
    // Keep reads working: quota exhaustion must not silently drop input or trap a buyer.
    window.originalSetItem = Storage.prototype.setItem
    Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError') }
  })
  const restoreWrites = () => page.evaluate(() => { Storage.prototype.setItem = window.originalSetItem })

  await page.goto(base + 'index.html')
  const artworkReady = () => page.waitForFunction(() => document.querySelectorAll('.sample-card.has-art img').length === 3)
  await artworkReady()
  await page.click('[data-theme-toggle]')
  assert.equal(await page.$eval('html', el => el.dataset.theme), 'dark')
  await page.setOfflineMode(true)
  await page.waitForFunction(() => !navigator.onLine && !document.querySelector('.sample-card img, .sample-card.has-art'))
  assert.match(await text('[data-art-status]'), /offline/i)
  assert.equal(await page.$$eval('.sample-card .card-name', names => names.filter(el =>
    el.innerText && getComputedStyle(el).visibility === 'visible').length), 3)
  await page.setOfflineMode(false)
  await artworkReady()
  console.log('PASS Landing: theme, online art, offline labels, reconnect')

  await navigate('[data-demo="collector"]')
  assert.equal(await page.$eval('html', el => el.dataset.theme), 'dark')
  assert.match(await text('.hero .tag'), /demo holdings/i)
  assert.match(await text('#price-coverage'), /7 of 7 holdings priced/)
  assert.match(await text('#snapshot-date'), /Rarebox snapshot/)
  assert(await page.$eval('#trend-chart', el => el.dataset.empty === 'false' && el.getBoundingClientRect().height >= 220))
  const chartHeight = () => page.$eval('#trend-chart', el => el.getBoundingClientRect().height)
  const heightBefore = await chartHeight()
  assert.equal(await page.$eval('.chart-movers', el => el.open), false)
  await page.focus('.chart-movers summary')
  await page.keyboard.press('Enter')
  assert.equal(await page.$eval('.chart-movers', el => el.open), true)
  assert.equal(await chartHeight(), heightBefore)
  assert.match(await text('#trend-mover-note'), /current quantities to both archive dates/)
  const cents = amount => Number(amount.replace('−', '-').replace(/[^0-9-]/g, ''))
  for (const [range, count, name, startEnd, impact, change] of [
    [7, 3, 'The One Ring', '$113.94 to $119.22', '+$5.28', '+$6.44'],
    [30, 4, 'Elsa, Spirit of Winter', '$946.27 to $886.73', '−$59.54', '−$25.96'],
    [90, 7, 'Ahri, Nine-Tailed Fox', '$3,624.82 to $3,711.35', '+$259.59', '+$297.24'],
  ]) {
    await page.click('[data-range="' + range + '"]')
    assert.equal(await page.$eval('[data-range="' + range + '"]', el => el.ariaPressed), 'true')
    const rows = await page.$$eval('.chart-mover', lots => lots.map(lot => ({
      name: lot.querySelector('strong').innerText,
      detail: lot.innerText,
      impact: lot.querySelector('.chart-mover-amount b').innerText,
    })))
    assert.equal(rows.length, count)
    assert.equal(rows[0].name, name)
    assert(rows[0].detail.includes(startEnd + ' per copy'))
    assert.equal(rows[0].impact, impact)
    assert((await text('#collection-change')).startsWith('Archive change ' + change))
    assert.equal(rows.reduce((total, row) => total + cents(row.impact), 0), cents(change))
  }
  await page.click('.chart-movers summary')
  console.log('PASS Collector chart: shared-date contributions, stored quantities, keyboard disclosure')
  await page.click('#open-add')
  await fill('#catalog-search', 'Eevee')
  assert.equal(await page.$$eval('#printing-choice option:not([disabled])', els => els.length), 2)
  assert(await page.$eval('#confirm-add', el => el.disabled))
  await page.select('#printing-choice', 'eevee-mirror-en')
  assert.match(await text('#printing-note'), /\$0\.46/)
  await fill('#add-quantity', '2')
  await fill('#add-cost', '0')
  const before = await read(local)
  await blockWrites()
  await page.click('#confirm-add')
  assert(await page.$eval('#add-dialog', el => el.open), 'Save failure closed the form')
  assert.match(await text('#printing-note'), /not added/i)
  assert.deepEqual(await Promise.all(['#printing-choice', '#add-quantity', '#add-cost'].map(value)), ['eevee-mirror-en', '2', '0'])
  assert.deepEqual(await read(local), before)
  await restoreWrites()
  await page.click('#confirm-add')
  await page.reload()
  const added = (await read(local)).extra.filter(item => item.card === 'eevee-mirror-en')
  assert.equal(added.length, 1)
  assert.deepEqual([added[0].quantity, added[0].costCents], [2, 0])
  assert.match(await page.$eval('#holdings [data-lot^="added-"]', el => el.ariaLabel), /Reverse Holofoil.*2 copies/)
  console.log('PASS Collector: exact printing, quota failure, one retry, zero cost, reload')

  await page.click(lot)
  assert(await page.$eval('.detail-history svg', el => el.getBoundingClientRect().height >= 218))
  assert.match(await text('.detail-history'), /90D/)
  assert.doesNotMatch(await text('#detail-content'), /Open estimate source/i)
  await fill('#stage-count', '2')
  await fill('#stage-ask', '25')
  await page.click('#stage-form button')
  const staged = await read(shared)
  assert.deepEqual([staged.lots[0].quantity, staged.stages[0].quantity], [3, 2])
  assert.match(await text('#stage-status'), /2 copies staged/)
  await navigate('#detail-content a[href$="vendor.html"]')
  assert.match(await text('.foot'), /no payments are taken/i)
  await page.click('[data-action="select"]')
  for (const [field, amount] of Object.entries({ amount: '18', cash: '10', external: '8' })) {
    await fill('[name="' + field + '"]', amount)
  }
  await page.click('#tender button.primary')
  assert.equal((await read(shared)).entries.length, 0, 'Review must not record a sale')
  await page.click('#tender button.primary')
  const sold = await read(shared)
  assert.deepEqual([sold.lots[0].quantity, sold.stages[0].quantity, sold.entries.length], [2, 1, 1])
  const sale = sold.entries[0]
  assert.deepEqual([sale.askCents, sale.paidCents, sale.cashCents, sale.externalCents, sale.grossCents],
    [2500, 1800, 1000, 800, 600])
  assert.match(await text('#strip'), /\$50\.00/)
  await page.reload()
  await page.click('nav [data-tab="log"]')
  await page.click('[data-action="reverse"]')
  await page.reload()
  const restored = await read(shared)
  assert.deepEqual(restored.lots, staged.lots)
  assert.deepEqual(restored.stages, staged.stages)
  assert.match(await text('#strip'), /\$40\.00/)
  console.log('PASS Vendor: stage two, review, split $18, cash drawer, undo across reload')

  const demoBeforeShow = await Promise.all([read(local), read(shared)])
  const sentinel = 'synthetic production sentinel'
  await page.evaluate((keys, value) => {
    for (const key of keys) localStorage.setItem(key, value)
  }, productionKeys, sentinel)
  const priorRequests = nonFixtureRequests.length
  await navigate('a[href$="show.html"]')
  assert.match(await text('main'), /no camera or live booth lookup/i)
  const frozenCatalog = await page.evaluate(() => JSON.stringify(window.RAREBOX_PUBLIC_CATALOG))
  await page.click('#sample-qr')
  assert.equal(await text('#match-heading'), '2 exact matches')
  assert.equal(await page.$$eval('#match-list .demo-ask', els => els.length), 2)
  assert.match(await text('#possible-note'), /unknown finish/)
  assert(await page.$eval('#wantlist-choice option[value="eevee-first-en"]', el => el.disabled))
  await page.setOfflineMode(true)
  await page.waitForFunction(() => !navigator.onLine)
  await page.select('#wantlist-choice', 'eevee-mirror-en')
  await page.focus('#wantlist-add')
  await page.keyboard.press('Enter')
  assert.equal(await text('#match-heading'), '3 exact matches')
  assert.deepEqual(await read(wants), ['eevee-first-en', 'ahri-sig-en', 'eevee-mirror-en'])
  await page.click('[data-want-remove="eevee-first-en"]')
  assert.equal(await text('#match-heading'), '2 exact matches')
  assert(await page.$eval('[data-want-remove="ahri-sig-en"]', el => document.activeElement === el))
  await page.click('#matches-only')
  assert.match(await text('#match-list'), /Possible · check finish/i)
  assert.equal(await page.$$eval('#match-list .demo-ask', els => els.length), 5)
  assert.equal(await page.$$eval('[data-view="show"] img', els => els.length), 0)
  const rejectedPayload = 'rarebox-demo:not-a-sample-qr'
  await fill('#qr-input', rejectedPayload)
  await page.click('#qr-form button[type=submit]')
  assert.match(await text('#show-status'), /accepts only the sample/)
  assert.equal(await value('#qr-input'), '')
  assert(await page.$eval('#match-results', el => el.hidden))
  assert(!(await page.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]))).includes(rejectedPayload))
  assert.deepEqual(await Promise.all([read(local), read(shared)]), demoBeforeShow)
  assert.deepEqual(await page.evaluate(keys => window.storageReads.filter(key => keys.includes(key)), productionKeys), [])
  assert(await page.evaluate((keys, marker) => keys.every(key => localStorage.getItem(key) === marker), productionKeys, sentinel))
  assert.equal(await page.evaluate(() => JSON.stringify(window.RAREBOX_PUBLIC_CATALOG)), frozenCatalog)
  assert.deepEqual(nonFixtureRequests.slice(priorRequests), [])
  await page.setOfflineMode(false)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.click('#sample-qr')
  assert.equal(await text('#match-heading'), '2 exact matches')
  await page.click('[data-want-remove="eevee-mirror-en"]')
  await page.click('[data-want-remove="ahri-sig-en"]')
  assert.equal(await text('#match-heading'), '0 exact matches')
  assert.deepEqual(await read(wants), [])
  await page.reload({ waitUntil: 'domcontentloaded' })
  assert.match(await text('#wantlist-empty'), /no cards/i)
  await blockWrites()
  await page.select('#wantlist-choice', 'luffy-std-en')
  await page.click('#wantlist-add')
  assert.match(await text('#wantlist-status'), /only kept in this tab/)
  assert.deepEqual(await read(wants), [])
  await page.click('#sample-qr')
  assert.equal(await text('#match-heading'), '1 exact match')
  await restoreWrites()
  assert.deepEqual(nonFixtureRequests.slice(priorRequests), [])
  console.log('PASS Buyer: offline exact/possible matches, isolated edits/reload, storage quota, zero remote art or QR payload persistence')
  await page.$eval('#show-date', el => { el.value = new Date().toISOString().slice(0, 10) })
  await page.click('#date-form button')
  assert.match(await text('#date-status'), /saved/i)
  await page.goto(base + 'collector.html', { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('#sample-qr')
  await blockWrites()
  await navigate('main [data-exit-show]')
  await page.waitForSelector('#open-add')
  await page.reload()
  assert.match(await text('#title'), /my collection/i)
  assert.match(await page.$eval(lot, el => el.ariaLabel), /3 copies, 2 staged/)
  assert.deepEqual(errors, [])
  console.log('PASS Show: exact sample matches, demo labels, scheduled entry, exit on quota failure')
} finally {
  await browser.close()
}
