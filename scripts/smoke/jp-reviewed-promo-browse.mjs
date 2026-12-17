import assert from 'node:assert/strict'
import puppeteer from 'puppeteer-core'
import { preview } from 'vite'

const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH
assert(executablePath, 'Set PUPPETEER_EXECUTABLE_PATH')
const server = await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
const base = 'http://127.0.0.1:' + server.httpServer.address().port
const img = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64')
const apiRoot = 'https://assets.tcgdex.net/ja/SV/SV-P/'
const source = [
  { id: 'SV-P-138', name: 'Generic card brief', localId: '138', image: apiRoot + 'generic' },
  { id: 'SV-P-138-variant', name: 'Different source printing', localId: '138', image: apiRoot + 'other' },
]
let browser
try {
  browser = await puppeteer.launch({ executablePath, headless: true, args: ['--no-sandbox','--disable-dev-shm-usage'] })
  for (const width of [390, 1280]) {
    for (const mode of ['provider', 'dataset']) {
      const context = await browser.createBrowserContext()
      try {
        const page = await context.newPage()
        await page.setViewport({ width, height: 844, isMobile: width < 500, hasTouch: width < 500 })
        await page.setBypassServiceWorker(true)
        const errors = []
        let fallback = 0
        page.on('pageerror', e => errors.push(String(e)))
        await page.setRequestInterception(true)
        page.on('request', req => {
          const u = new URL(req.url())
          const reply = (body, contentType = 'application/json', status = 200) => req.respond({
            body, contentType, status, headers: { 'access-control-allow-origin': '*' },
          })
          if (u.origin === base || u.protocol === 'data:' || u.protocol === 'blob:') return req.continue()
          if (u.hostname === 'api.tcgdex.net' && u.pathname === '/v2/ja/sets') {
            return reply(JSON.stringify([{ id: 'SV-P', name: 'Promo Cards', cardCount: { total: 2, official: 2 } }]))
          }
          if (u.hostname === 'api.tcgdex.net' && u.pathname === '/v2/ja/sets/SV-P') {
            return mode === 'provider' ? reply(JSON.stringify({ name: 'Promo Cards', cards: source }))
              : reply('[]', 'application/json', 404)
          }
          if (u.hostname === 'api.tcgdex.net' && u.pathname === '/v2/ja/cards/SV-P-138-variant') return reply('[]', 'application/json', 404)
          if (u.hostname === 'raw.githubusercontent.com' && u.pathname.endsWith('/catalog/pokemon-ja/sets/SV-P.json')) {
            fallback++
            return reply(JSON.stringify(source.map(r => ({
              id: r.id, name: r.name, number: r.localId, set: { id: 'SV-P', name: 'Promo Cards' },
              _lang: 'ja', image: r.image + '/low.webp',
            }))))
          }
          if (u.hostname === 'tcgplayer-cdn.tcgplayer.com' || u.hostname === 'assets.tcgdex.net') return reply(img, 'image/gif')
          return req.abort()
        })
        await page.evaluateOnNewDocument(() => {
          localStorage.setItem('rarebox_card_db_ready', '1')
          localStorage.setItem('rarebox_workspace_v1', JSON.stringify({ role: 'collector' }))
        })
        await page.goto(base + '/sets', { waitUntil: 'domcontentloaded' })
        await page.waitForSelector('.tcg-grid a[href="/sets/pokemon"]')
        await page.click('.tcg-grid a[href="/sets/pokemon"]')
        await page.waitForSelector('.lang-tab:nth-child(2)')
        await page.click('.lang-tab:nth-child(2)')
        await page.waitForSelector('.set-card')
        await page.click('.set-card')
        await page.waitForFunction(() => [...document.querySelectorAll('.sets-view .card-result')]
          .some(row => row.querySelector('.card-name')?.textContent.includes('Float Stone - 138/SV-P')))
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        const names = await page.$$eval('.sets-view .card-result', list => list.map(row => ({
          title: row.querySelector('.card-name')?.textContent, image: row.querySelector('img')?.src,
          number: row.querySelector('.card-num')?.textContent, priced: !!row.querySelector('.card-price'),
        })))
        const primary = names.filter(row => row.title.includes('Float Stone - 138/SV-P'))
        assert.equal(primary.length, 1)
        assert.match(primary[0].image, /587887_200w\.jpg$/)
        assert.equal(primary[0].number, '#138')
        assert.equal(primary[0].priced, false)
        const other = names.find(row => row.title === 'Different source printing')
        assert(other)
        assert.match(other.image, /\/other\/low\.webp$/)
        assert.equal(other.number, '#138')
        assert.equal(other.priced, false)

        async function detail(title) {
          const row = await page.evaluateHandle(t => [...document.querySelectorAll('.sets-view .card-result')]
            .find(e => e.querySelector('.card-name').textContent.includes(t)), title)
          const card = row.asElement()
          assert(card)
          await card.click()
          if (await page.evaluate(() => !matchMedia('(hover:hover)').matches)) {
            const button = await card.$('.card-overlay button:nth-child(2)')
            await button.click()
          }
          await page.waitForFunction(t => document.querySelector('.card-detail-panel h3')?.textContent.includes(t), {}, title)
        }
        async function saveExpected(title, art) {
          await detail(title)
          assert.match(await page.$eval('.panel-card-img', el => el.src), art)
          assert.equal(await page.$('.price-list'), null)
          await page.click('.panel-actions button')
          await page.waitForSelector('.modal .card-preview')
          assert.match(await page.$eval('.card-preview .card-thumb', el => el.src), art.source.includes('587887') ? /587887_200w\.jpg$/ : art)
          assert.equal(await page.$('.card-preview-price'), null)
          await page.click('.modal-footer .btn-primary')
          await page.waitForSelector('.modal', { hidden: true })
          await page.click('[aria-label="Close panel"]')
          await page.waitForSelector('.card-detail-panel', { hidden: true })
        }
        await saveExpected('Float Stone - 138/SV-P', /587887_400w\.jpg$/)
        // A neighboring native ID can be opened and manually added, but never
        // gets the reviewed product ID, exact marketplace picture or quote.
        await detail('Different source printing')
        assert.match(await page.$eval('.panel-card-img', el => el.src), /\/other\/(?:high|low)\.webp$/)
        assert.equal(await page.$('.price-list'), null)
        await page.click('.panel-actions button')
        await page.waitForSelector('.modal .card-preview')
        assert.match(await page.$eval('.card-thumb', el => el.src), /\/other\/low\.webp$/)
        assert.equal(await page.$('.card-preview-price'), null)
        await page.click('.modal-footer .btn-primary')
        await page.waitForSelector('.modal', { hidden: true })
        const result = await page.waitForFunction(() => new Promise(yes => {
          const request = indexedDB.open('Rarebox')
          request.onerror = () => yes(false)
          request.onsuccess = () => {
            const db = request.result
            const state = db.transaction('state','readonly').objectStore('state').get('app_state')
            state.onerror = () => { db.close(); yes(false) }
            state.onsuccess = () => {
              const items = (state.result?.value?.portfolios || []).flatMap(p => p.items)
              db.close()
              yes(items.length === 2 ? items : false)
            }
          }
        }), { timeout: 12000 })
        const holdings = await result.jsonValue()
        const exc = holdings.find(row => row.cardId === 'SV-P-138')
        const alt = holdings.find(row => row.cardId === 'SV-P-138-variant')
        assert.equal(exc.tcgplayerId, '587887')
        assert.equal(exc._lang, 'ja')
        assert.equal(exc.currentMarketPrice ?? null, null)
        assert.match(exc.cardData.images.small, /587887_200w\.jpg$/)
        assert(alt, 'separate independently sourced native row')
        assert.equal(alt.tcgplayerId ?? null, null)
        assert.equal(alt.currentMarketPrice ?? null, null)
        assert.match(alt.cardData.images.small, /\/other\/low\.webp$/)
        assert.equal(fallback > 0, mode === 'dataset')
        assert.deepEqual(errors, [])
        console.log(width, mode, 'Explore Sets → #138 Details and Add keep SKU 587887; same-number variant remains separate without prices')
      } finally { await context.close() }
    }
  }
} finally {
  await browser?.close()
  await new Promise(done => server.httpServer.close(done))
}
