// Run from the app root: PUPPETEER_EXECUTABLE_PATH=/path/to/chrome node scripts/smoke/deck-builder-smoke.mjs
// Uses checked-in published deck JSON, stocks a test shelf, and blocks all third-party requests.
import assert from 'node:assert/strict'
import puppeteer from 'puppeteer-core'
import snapshot from '../../public/meta-decks/pokemon.json' with { type: 'json' }
import { createServer } from 'vite'

assert(process.env.PUPPETEER_EXECUTABLE_PATH, 'PUPPETEER_EXECUTABLE_PATH must point to Chrome')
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
  page.on('pageerror', error => errors.push(error.message))
  page.on('dialog', async dialog => {
    errors.push(dialog.message())
    await dialog.dismiss()
  })
  await page.setRequestInterception(true)
  page.on('request', req => req.url().startsWith(base) || req.url().startsWith('data:') ? req.continue() : req.abort())
  const read = selector => page.$eval(selector, el => el.innerText)
  const visibleText = (selector, contains) => page.waitForFunction((sel, txt) => document.querySelector(sel)?.innerText.includes(txt), {}, selector, contains)
  // Use a DOM click for this logic-focused smoke: mobile tap geometry is covered
  // by the broader UI suite, and scrolling/link nav shouldn't gate data assertions.
  const click = selector => page.$eval(selector, el => el.click())

  await page.goto(base + 'decks/meta', { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.meta-card')
  const published = Date.parse(snapshot.generatedAt)
  if (Number.isFinite(published) && published <= Date.now()) {
    const date = await page.evaluate(t => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' }).format(t), published)
    assert.ok((await read('.meta-header')).includes('Snapshot generated ' + date))
  } else assert.match(await read('.meta-header'), /snapshot date unavailable/i)
  assert.match(await read('.meta-card'), /played list/i)
  assert.match(await read('.meta-card'), /60 cards/i)
  assert.match(await read('.meta-card'), /2026-12-03/)
  assert.equal(await page.$eval('.meta-card a[href*="/30015"]', el => el.href), 'https://www.limitlesstcg.com/decks/list/30015')
  await click('.meta-card-actions button')
  await visibleText('.deck-meta', '25 unique cards · 60 total')
  assert.match(await read('.deck-note'), /does not check current format legality/i)
  assert.match(await read('.deck-stat-pill.cost'), /priced copies only/i)
  assert.equal(await page.$$eval('.deck-card-owned', els => els.filter(el => /^unmatched$/i.test(el.innerText)).length), 3)
  const played = await page.evaluate(() => JSON.parse(localStorage.getItem('rarebox_decks'))[0])
  assert.equal(played.cards.filter(card => card.identityStatus === 'source-only').reduce((n, card) => n + card.quantity, 0), 9)
  await page.goto(base + 'decks/meta', { waitUntil: 'domcontentloaded' })
  await visibleText('.meta-card', 'Las Vegas Regional')
  assert.equal(await page.$$eval('.meta-card', elements => elements.length), 10)
  for (const [game, label] of ['MTG', 'Lorcana', 'One Piece', 'Riftbound', 'Yu-Gi-Oh'].entries()) {
    await page.$$eval('.game-filter-bar button', (buttons, index) => buttons[index].click(), game + 1)
    await visibleText('.meta-header', 'No published tournament snapshot')
    assert.match(await read('.meta-card'), /sample only/i, label)
    assert.doesNotMatch(await read('.meta-header'), /just now|live tournament data/i, label)
  }
  await page.$$eval('.game-filter-bar button', buttons => buttons[0].click())
  await visibleText('.meta-card:nth-of-type(2)', 'Dragapult ex')
  assert.match(await read('.meta-card:nth-of-type(2)'), /core cards only/i)
  await click('.meta-card:nth-of-type(2) .meta-card-actions button')
  await page.waitForSelector('.deck-stats-bar')
  assert.match(await read('.deck-meta'), /16 unique cards · 39 total/i)
  assert.match(await read('.deck-note'), /imported core cards only/i)
  const core = snapshot.decks.find(d => d.name === 'Dragapult ex')
  const cents = core.cards.reduce((sum, c) => sum + Math.round(c.price * 100) * c.quantity, 0)
  assert.ok((await read('.cost')).includes('$' + (cents / 100).toFixed(2)))
  const stock = await page.evaluate(() => JSON.parse(localStorage.getItem('rarebox_decks')).find(d=>d.listKind==='core').cards[0])
  assert(stock.quantity >= 2)
  await page.waitForFunction(() => document.querySelector('#app')?.__vue_app__?.config.globalProperties.$pinia._s.get('portfolio')?.initialized)
  await page.evaluate(async card => {
    const store = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('portfolio')
    for (let n = 0; n < 2; n++) {
      const shelf = store.createPortfolio('Smoke Test Shelf ' + n)
      store.addItem(shelf.id, { type: 'card', cardId: card.cardId, name: card.name, quantity: 1 })
      store.addItem(shelf.id, { type: 'card', cardId: 'unrelated-printing-' + n, name: card.name, quantity: 10 })
    }
    await store.persistNow()
    const decks = JSON.parse(localStorage.getItem('rarebox_decks'))
    const core = decks.find(d => d.listKind === 'core')
    core.cards[0].price = null
    core.cards[1].price = 0
    localStorage.setItem('rarebox_decks', JSON.stringify(decks))
  }, stock)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await visibleText('.deck-stat-pill.owned', '2')
  assert.match(await read('.deck-stat-pill.needed'), /37/)
  assert.match(await read('.deck-stat-pill.cost'), /priced copies only/i)
  assert.match(await read('.deck-note + .deck-stats-bar + .deck-note'), /missing cop/i)
  assert.equal(await page.$eval('.pill-progress', e => e.getAttribute('aria-valuenow')), '5')
  assert(await page.$$eval('.deck-card-price', els => els.some(el => el.innerText === '$0.00')))
  const unpriced = await page.evaluate(() => {
    const decks = JSON.parse(localStorage.getItem('rarebox_decks'))
    const core = decks.find(d => d.listKind === 'core')
    for (const card of core.cards) card.price = null
    localStorage.setItem('rarebox_decks', JSON.stringify(decks))
    return core.id
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await visibleText('.deck-stat-pill.cost', '—')
  assert.doesNotMatch(await read('.deck-stat-pill.cost'), /\$0\.00/)
  assert.equal(await page.$eval('.deck-builder', el => el.ownerDocument.location.pathname), '/decks/' + unpriced)

  assert.deepEqual(errors, [])
  console.log('PASS six-game snapshot/example honesty, real 60-card played deck, published 39-copy core import, exact counts across shelves, priced subtotal, genuine $0, no quote, and reload')
} finally {
  await browser?.close()
  await server.close()
}
