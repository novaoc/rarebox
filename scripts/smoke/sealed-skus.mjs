// Run from the app root with PUPPETEER_EXECUTABLE_PATH set.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
import { createServer } from 'vite'
assert(process.env.PUPPETEER_EXECUTABLE_PATH, 'Set PUPPETEER_EXECUTABLE_PATH')
const server = await createServer({ server: { host: '127.0.0.1', port: 0, watch: null } })
await server.listen()
let browser
try {
  const base = server.resolvedUrls.local[0]
  browser = await puppeteer.launch({
    executablePath: process.env.PUPPETEER_EXECUTABLE_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-background-networking'],
  })
  const page = await browser.newPage()
  await page.setViewport({ width: 390, height: 844 })
  page.setDefaultTimeout(12000)
  const errors = []
  let patchPrice = false
  let priceChartingCalls = 0
  const pokemon = JSON.parse(readFileSync(new URL('../../public/sealed-index/pokemon.json', import.meta.url)))
  const get = id => pokemon.rows.find(row => row[0] === id)
  assert.equal(get(628641)[4], 0, 'Fixture must be the published unknown-price sentinel')
  const latest = { ...pokemon, stamp: new Date().toISOString(), rows: pokemon.rows.map(row =>
    row[0] === 565606 ? [...row.slice(0, 4), 333.21] : row) }
  page.on('pageerror', error => errors.push(error.message))
  await page.setRequestInterception(true)
  page.on('request', req => {
    const url = req.url()
    if (url.startsWith('https://www.pricecharting.com/')) {
      priceChartingCalls++
      return req.abort()
    }
    if (patchPrice && url === base + 'sealed-index/pokemon.json') {
      return req.respond({ contentType: 'application/json', body: JSON.stringify(latest) })
    }
    return url.startsWith(base) || url.startsWith('data:') ? req.continue() : req.abort()
  })
  const click = sel => page.$eval(sel, el => el.click())
  await page.goto(base, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() =>
    document.querySelector('#app')?.__vue_app__?.config.globalProperties.$pinia._s.get('portfolio')?.initialized)
  const shelf = await page.evaluate(async () => {
    const store = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('portfolio')
    const test = store.createPortfolio('Sealed smoke shelf')
    await store.persistNow()
    return test.id
  })
  const readItems = () => page.evaluate(id => {
    const store = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('portfolio')
    return JSON.parse(JSON.stringify(store.portfolios.find(s => s.id === id)?.items ?? []))
  }, shelf)
  async function openAdd() {
    await page.goto(base + 'portfolio/' + shelf + '?add=sealed', { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('[aria-label="Product or card search"]')
  }
  async function add(game, query, name, { extra = false, paid = null } = {}) {
    await openAdd()
    await page.select('[role="dialog"] .modal-body select', game)
    await page.locator('[aria-label="Product or card search"]').fill(query)
    await click('[aria-label="Product or card search"] + button')
    await page.waitForFunction(label => [...document.querySelectorAll('.sealed-result-name')].some(el => el.textContent === label), {}, name)
    await page.$$eval('.sealed-result', (rows, label) => rows.find(row => row.querySelector('.sealed-result-name').textContent === label).click(), name)
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Current market value')
    if (extra) await click('[role="dialog"] [aria-label="Increase quantity"]')
    if (paid != null) await page.locator('[role="dialog"] .form-row input[type="number"]').fill(String(paid))
    await click('.modal-footer .btn-primary')
    await page.waitForSelector('[aria-label="Product or card search"]', { hidden: true })
    const item = (await readItems()).find(i => i.name === name)
    assert(item, 'Saved sealed item was not present: ' + name)
    assert.equal(item.type, 'sealed')
    return item
  }
  const noQuote = await add('pokemon', 'Surging Sparks Fun Pack', get(628641)[1], { paid: 42 })
  assert.deepEqual([noQuote.tcgplayerId, noQuote.currentValue, noQuote.purchasePrice, noQuote.lastPriceUpdate], ['628641', null, 42, null])
  assert.match(await page.$eval('.mobile-item-stats', el => el.innerText), /not priced/i)
  assert.doesNotMatch(await page.$eval('.mobile-item-stats', el => el.innerText), /\$42\.00|\$0\.00/)
  const summary = await page.$eval('.value-summary', el => el.innerText)
  assert.match(summary, /0 of 1 holding priced/i)
  assert.match(summary, /Estimated value\s*—/i)
  assert.match(summary, /Recorded purchase cost\s*\$42\.00/i)
  assert.match(summary, /Estimated gain or loss\s*—/i)

  const box = await add('pokemon', 'Surging Sparks Booster Box', get(565606)[1], { extra: true })
  assert.deepEqual([box.tcgplayerId, box.currentValue, box.quantity, box.lastPriceUpdate], ['565606', get(565606)[4], 2, pokemon.stamp])
  const boxCase = await add('pokemon', 'Surging Sparks Booster Box', get(580708)[1])
  assert.deepEqual([boxCase.tcgplayerId, boxCase.currentValue, boxCase.quantity], ['580708', get(580708)[4], 1])
  const japanese = await add('pokemon', 'Super Electric Breaker Booster Box JP', 'Super Electric Breaker Booster Box (JP)')
  assert.deepEqual([japanese.tcgplayerId, japanese._lang], ['587728', 'ja'])
  const onePiece = await add('one-piece', 'Japanese 1st Anniversary Set', 'One Piece Card Game: Japanese 1st Anniversary Set (Sealed Promotional Bundle)')
  assert.deepEqual([onePiece.tcgplayerId, onePiece.game, onePiece._lang], ['536154', 'one-piece', 'ja'])
  const mtg = await page.evaluate(async () => {
    const { searchSealed, sealedQuote } = await import('/src/services/sealedIndex.js')
    const [candidate] = await searchSealed('collector booster', { games: ['magic'] })
    return candidate && sealedQuote({ tcgplayerId: candidate.id, game: 'magic' })
  })
  assert(mtg?.price > 0, 'The Magic UI alias must read the MTG exact index')
  patchPrice = true
  await page.goto(base + 'portfolio/' + shelf, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(id => {
    const store = document.querySelector('#app')?.__vue_app__?.config.globalProperties.$pinia._s.get('portfolio')
    return store?.portfolios.find(s => s.id === id)?.items.find(i => i.tcgplayerId === '565606')?.currentValue === 333.21
  }, {}, shelf)
  const items = await readItems()
  const itemBySku = sku => (items.find(i => i.tcgplayerId === sku))
  assert.equal(items.length, 5)
  assert.deepEqual([itemBySku('565606').quantity, itemBySku('565606').lastPriceUpdate], [2, latest.stamp])
  assert.equal(itemBySku('580708').currentValue, boxCase.currentValue)
  assert.equal(itemBySku('628641').currentValue, null)
  assert.equal(itemBySku('587728').currentValue, japanese.currentValue)
  assert.equal(itemBySku('536154').currentValue, onePiece.currentValue)
  assert.equal(priceChartingCalls, 0, 'Exact sealed SKUs must not use fuzzy search')
  assert.deepEqual(errors, [])
  console.log('PASS exact sealed box/case, JP Pokémon and One Piece, Magic index, quantity, unknown (not $0), and distinct reload refresh')
} finally {
  await browser?.close()
  await server.close()
}
