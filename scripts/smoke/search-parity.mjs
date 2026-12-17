// PUPPETEER_EXECUTABLE_PATH=/path/to/chrome node scripts/smoke/search-parity.mjs
// Serve real Vue views and checked-in indexes, with all outside hosts stubbed.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
import { createServer } from 'vite'

const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH
assert.ok(executablePath, 'Search parity requires PUPPETEER_EXECUTABLE_PATH')
const read = path => JSON.parse(readFileSync(path, 'utf8'))
const { cards } = read('public/name-index.json')
const asset = read('public/en-prices.json')
const sets = [
  ['swsh7', 'Evolving Skies'], ['swsh9tg', 'Brilliant Stars Trainer Gallery'],
  ['me1', 'Mega Evolution'], ['sv1', 'Scarlet & Violet'], ['sv2', 'Paldea Evolved'],
  ['sv8', 'Surging Sparks'],
].map(([id, name]) => ({ id, name }))
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
let browser
try {
  await server.listen()
  const base = 'http://127.0.0.1:' + server.httpServer.address().port
  browser = await puppeteer.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  const page = await browser.newPage()
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.setRequestInterception(true)
  page.on('request', req => {
    const { origin, pathname } = new URL(req.url())
    if (origin === base || req.url().startsWith('data:')) return req.continue()
    const reply = data => req.respond({ status: 200, contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(data) })
    if (pathname.endsWith('/catalog/pokemon/sets.json')) return reply(sets)
    const sid = pathname.match(/\/catalog\/pokemon\/sets\/([\w-]+)\.json$/)?.[1]
    if (sid) return reply(cards.filter(c => c[0] === 'pokemon' && c[1] === sid)
      .map(([, , number, name, id]) => ({ id, name, number, set: sets.find(s => s.id === sid) || { id: sid, name: sid } })))
    if (pathname.endsWith('/allSets/')) return reply([{ set_id: 'OP-05', set_name: 'Awakening of the New Era' }])
    if (pathname.endsWith('/allSetCards/')) return reply([])
    if (pathname.endsWith('/cardsets.php')) return reply([
      { set_name: 'Metal Raiders', set_code: 'MRD', num_of_cards: 100, tcg_date: '2002-01-01' },
      { set_name: 'Exact provider code', set_code: 'SB02', num_of_cards: 2, tcg_date: '2002-01-01' },
    ])
    return req.abort()
  })
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem('rarebox_card_db_ready', '1')
    localStorage.setItem('rarebox_workspace_v1', JSON.stringify({ role: 'vendor' }))
    localStorage.setItem('rarebox_booths', JSON.stringify([{ id: 'test', name: 'Sample', items: [] }]))
  })
  const open = async (query, width = 390) => {
    await page.setViewport({ width, height: 844 })
    await page.goto(base + '/search?' + query, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('.search-view input')
    await page.waitForSelector('.search-meta, .query-suggestion')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'No horizontal overflow')
  }
  const title = selector => page.$eval(selector, e => e.innerText)
  await open('q=Moonbreon', 280)
  assert.equal((await page.$$('.card-result')).length, 1)
  assert.match(await title('.card-result'), /#215/)
  assert.ok((await title('.card-result')).includes('$' + asset.variants['swsh7-215'].holofoil.market.toFixed(2)))
  await page.click('.card-result')
  await page.waitForSelector('.price-list')
  assert.match(await title('.price-list'), /Holofoil/)
  assert.equal(await page.$eval('.panel-actions a', a => a.getAttribute('href')), '/booth/test?q=Moonbreon')
  const parsed = await page.evaluate(async () => {
    const { parseQuery, searchIntelReady, smartSearch } = await import('/src/utils/searchIntel.js')
    await searchIntelReady()
    const qs = ['SB01', 'SB02', 'sv01', 'SV-02', 'me01', 'pikachu SV8 ENG', 'luffy op5 manga', 'Blue-Eyes MRD', 'Umbreon', 'Pikachu #001/165 JP SAR']
    const rows = await Promise.all(qs.map(q => parseQuery(q)))
    const moon = await smartSearch('Moonbreon')
    return { rows, hit: moon.cards[0]?._raw?.id }
  })
  assert.equal(parsed.hit, 'swsh7-215')
  const [sb1, sb2, sv1, sv2, me, en, op, ygo, plain, jp] = parsed.rows
  assert.equal(sb1.suggestion, 'SV01')
  assert.equal(sb2.suggestion, null)
  assert.equal(sb2.sets[0].game, 'yugioh', 'a real provider code must win over suggestions')
  assert.deepEqual([sv1, sv2, me].map(p => p.sets[0].setId), ['sv1', 'sv2', 'me1'])
  assert.deepEqual([en.clean, en.lang, en.sets[0].setId], ['pikachu', 'en', 'sv8'])
  assert.deepEqual([op.clean, op.rarity, op.sets[0].setId], ['luffy', 'manga', 'OP-05'])
  assert.equal(ygo.sets[0].name, 'Metal Raiders')
  assert.equal(plain.clean, 'Umbreon')
  assert.deepEqual([jp.lang, jp.rarity, jp.number], ['ja', 'sar', '001'])
  console.log('PASS native aliases, codes, languages, numbers, rarity, exact prices, booth handoff')
  await open('q=SB01')
  assert.equal((await page.$$('.card-result')).length, 0)
  await page.click('.query-suggestion button')
  await page.waitForSelector('.card-result')
  assert.match(await title('.card-result'), /Scarlet & Violet/)
  await open('q=ME01')
  assert.match(await title('.card-result'), /Mega Evolution/)
  await open('q=Umbreon&add=graded')
  assert.ok((await page.$$('.card-result')).length > 1)
  assert.equal(await page.$('.card-price'), null)
  await page.click('.card-result')
  await page.waitForSelector('.panel-actions button')
  await page.locator('.panel-actions button').click()
  await page.waitForSelector('.pc-fetch-section')
  assert.equal(await page.$('.card-preview-price'), null)
  await open('q=Surging+Sparks+ETB&add=sealed')
  await page.waitForSelector('.card-result')
  assert.match(await title('.card-result'), /Elite Trainer Box/i)
  await page.click('.card-result')
  await page.waitForSelector('.panel-actions button')
  await page.waitForSelector('.panel-chart')
  assert.match(await title('.panel-chart'), /Price history/i)
  await page.locator('.panel-actions button').click()
  await page.waitForSelector('.sealed-selected')
  assert.deepEqual(errors, [])
  console.log('PASS search deep links, explicit correction, broad name search, grade separation and sealed SKU handoff')
} finally {
  await browser?.close()
  await server.close()
}
