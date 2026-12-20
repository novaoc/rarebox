import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
import { preview } from 'vite'

const exe = process.env.PUPPETEER_EXECUTABLE_PATH
assert(exe, 'Set PUPPETEER_EXECUTABLE_PATH to a Chromium executable')
const local = JSON.parse(readFileSync('public/jp-index.json', 'utf8'))
const pokemonSets = ['M-P', 'SV-P', 'sGG', 'SV8a', 'MC'].map(id => ({
  id, name: local.sets[id.toLowerCase()]?.en || id,
  cardCount: { official: id.endsWith('-P') ? 0 : 300, total: 300 },
}))
const server = await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
const base = 'http://127.0.0.1:' + server.httpServer.address().port
let chrome
try {
  chrome = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  for (const width of [390, 1280]) {
    const context = await chrome.createBrowserContext()
    try {
      const page = await context.newPage()
      await page.setViewport({ width, height: 844, isMobile: width < 500, hasTouch: width < 500 })
      await page.setBypassServiceWorker(true)
      const crashes = [], historyCalls = []
      page.on('pageerror', e => crashes.push(e.message))
      await page.setRequestInterception(true)
      page.on('request', req => {
        const u = new URL(req.url())
        const reply = (body, contentType) => req.respond({ body, status: 200, contentType,
          headers: { 'access-control-allow-origin': '*' } })
        if (u.origin === base || u.protocol === 'data:' || u.protocol === 'blob:') return req.continue()
        if (u.hostname === 'api.tcgdex.net' && u.pathname === '/v2/ja/sets') return reply(JSON.stringify(pokemonSets), 'application/json')
        if (u.hostname === 'tcgplayer-cdn.tcgplayer.com') {
          return reply(Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64'), 'image/gif')
        }
        if (u.pathname.includes('/rarebox-price-history/') && /\/pokemon-ja\/(m-p|sv-p)\.json$/i.test(u.pathname)) historyCalls.push(u.pathname)
        return req.abort()
      })
      await page.evaluateOnNewDocument(() => {
        localStorage.setItem('rarebox_card_db_ready', '1')
        localStorage.setItem('rarebox_workspace_v1', JSON.stringify({ role: 'collector' }))
      })
      await page.goto(base + '/search', { waitUntil: 'domcontentloaded' })
      const input = '.search-view input.search-input'
      await page.waitForSelector(input)
      const run = async query => {
        await page.focus(input)
        await page.keyboard.down('Control')
        await page.keyboard.press('a')
        await page.keyboard.up('Control')
        await page.keyboard.type(query)
        await page.keyboard.press('Enter')
        await page.waitForFunction(q => document.querySelector('.search-meta')?.textContent.includes('“' + q + '”')
          && !document.querySelector('.search-loading'), { timeout: 15000 }, query)
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        return page.$$eval('.card-result', list => list.map(el => ({
          name: el.querySelector('.card-name')?.textContent,
          printing: el.querySelector('.card-printing')?.textContent,
          image: el.querySelector('img')?.src,
          shownPrice: el.querySelector('.card-price-row')?.textContent,
        })))
      }
      for (const {query, sku, number, label} of [
        { query: 'Chikorita GYM JP', sku: 649575, number: '001', label: /Gym/i },
        { query: 'Pikachu McDonalds JP', sku: 649586, number: '020', label: /McDonald/i },
        { query: 'Float Stone Extra Battle Day JP', sku: 587887, number: '138', label: /Extra Battle Day/i },
        { query: 'Pokémon JP SV-P-138', sku: 587887, number: '138', label: /Extra Battle Day/i },
        { query: 'M-P-020', sku: 649586, number: '020', label: /McDonald/i },
        { query: 'Pikachu M-P-020', sku: 649586, number: '020', label: /McDonald/i },
        { query: 'M-P-020 Pikachu McDonalds JP', sku: 649586, number: '020', label: /McDonald/i },
        { query: 'Float Stone SV-P-138', sku: 587887, number: '138', label: /Extra Battle Day/i },
        { query: 'JP M-P-20', sku: 649586, number: '020', label: /McDonald/i },
        { query: 'JP M-P #020', sku: 649586, number: '020', label: /McDonald/i },
      ]) {
        const results = await run(query)
        const i = results.findIndex(row => row.image?.endsWith('/' + sku + '_200w.jpg'))
        assert(i >= 0, query + ' ' + JSON.stringify(results.slice(0, 8)))
        assert.match(results[i].name, label)
        assert.match(results[i].printing, new RegExp('#' + number + '.*JP'))
        assert.match(results[i].shownPrice, /No price/)
        const handles = await page.$$('.card-result')
        await handles[i].click()
        await page.waitForSelector('#result-title')
        await page.waitForFunction(sku => document.querySelector('.panel-card-img')?.src.endsWith('/' + sku + '_400w.jpg'), {}, sku)
        assert.match(await page.$eval('.detail-price', e => e.textContent), /No price/)
        assert.match(await page.$eval('.panel-body',e => e.textContent), /No verified market history/)
        assert.equal(await page.$('.panel-chart, .price-list'), null)
        assert(await page.$('.panel-actions button'))
        await page.click('[aria-label="Close card"]')
        await page.waitForSelector('.card-detail-panel', { hidden: true })
        console.log(width, query, '=>', sku, 'exact image, Japan printing, no quote/history')
      }
      for (const query of ['Charizard M-P-020', 'Float Stone M-P-020 SV-P-138', 'Pikachu EN M-P-020']) {
        assert.deepEqual(await run(query), [], query + ' must not return a substitute')
      }
      const old = await run('Pokémon JP sGG-020')
      assert(old.some(r => r.image?.endsWith('/593931_200w.jpg')))
      const oldQuote = await run('Umbreon ex SV8a #217 JP')
      assert(oldQuote.some(r => /#217/.test(r.printing) && r.shownPrice.includes('$')))
      for (const [query, forbidden] of [
        ['EN M-P-020', /649586/],
        ['Pokémon JP M-P-090', /714049/],
        ['Spritzee M-P #090 JP', /714049/],
        ['Pokémon JP MC-WAT', /#WAT|Basic Water Energy/],
      ]) {
        const found = await run(query)
        assert(found.every(r => !forbidden.test(r.image + ' ' + r.name + ' ' + r.printing)), query + ' ' + JSON.stringify(found.slice(0, 7)))
        console.log(width, query, '=> no unverified slot')
      }
      assert.deepEqual(historyCalls, [], 'Must not fetch number-keyed promo history')
      assert.deepEqual(crashes, [])
    } finally { await context.close() }
  }
} finally {
  await chrome?.close()
  await new Promise(done => server.httpServer.close(done))
}
