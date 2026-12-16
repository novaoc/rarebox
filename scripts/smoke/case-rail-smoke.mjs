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
  'collector.css', 'collector.js', 'public-catalog.js'].map(name => [base + name, {
  contentType: { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css' }[name.split('.').pop()],
  body: readFileSync(new URL(name, dir)),
}]))
const image = {
  contentType: 'image/svg+xml',
  body: '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="84"><rect width="60" height="84"/></svg>',
}
const local = 'rarebox_case_rail_public_collector_v1'
const shared = 'rarebox_case_rail_public_demo_v1'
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
  page.on('pageerror', error => errors.push(error.message))
  await page.setRequestInterception(true)
  page.on('request', async req => {
    const url = new URL(req.url())
    if (url.protocol === 'data:' && req.resourceType() === 'image') return req.continue()
    const fixture = files.get(url.origin + url.pathname)
    if (fixture) return req.respond(fixture)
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
  await page.click('[data-range="90"]')
  assert.equal(await page.$eval('[data-range="90"]', el => el.ariaPressed), 'true')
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

  await navigate('a[href$="show.html"]')
  assert.match(await text('main'), /no camera or live booth lookup/i)
  await page.click('#sample-qr')
  assert.equal(await text('#match-heading'), '2 exact matches')
  assert.equal(await page.$$eval('#match-list .demo-ask', els => els.length), 2)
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
