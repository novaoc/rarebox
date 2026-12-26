// Built app, bundled Pokémon index and variant asset; replay only catalog metadata and guide responses.
import assert from 'node:assert/strict'
import puppeteer from 'puppeteer-core'
import { preview } from 'vite'

const editions = [
  { label: 'Unlimited Holofoil', variant: 'unlimitedHolofoil', query: 'Lugia Neo Genesis #9 unlimited PSA 10',
    id: '762330', path: '/game/pokemon-neo-genesis/lugia-9', psa10: 32100 },
  { label: '1st Edition Holofoil', variant: '1stEditionHolofoil', query: 'Lugia Neo Genesis 1st edition PSA 10',
    id: '2324884', path: '/game/pokemon-neo-genesis/lugia-1st-edition-9', psa10: 378200 },
]
const components = [139, 140, 141, 142].map(n => ({ number: 'SWSH' + n, psa10: n + .5,
  path: '/game/pokemon-celebrations/pikachu-v-union-swsh' + n }))
const sets = [{ id: 'neo1', name: 'Neo Genesis', printedTotal: 111 }, { id: 'swshp', name: 'SWSH Black Star Promos' }]
const server = await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
const base = 'http://127.0.0.1:' + server.httpServer.address().port
const browser = await puppeteer.launch({ executablePath: process.env.PUPPETEER_EXECUTABLE_PATH,
  headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] })

async function exercise(width) {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  let priceChange = 0
  const requests = []
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.setViewport({ width, height: 900, isMobile: width < 500, hasTouch: width < 500 })
  await page.setBypassServiceWorker(true)
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem('rarebox_card_db_ready', '1')
    localStorage.setItem('rarebox_workspace_v1', JSON.stringify({ role: 'vendor' }))
    if (!localStorage.getItem('rarebox_booths')) {
      localStorage.setItem('rarebox_booths', JSON.stringify([{ id: 'demo', name: 'Demo', syncShelf: true, items: [], binders: [] }]))
    }
  })
  await page.setRequestInterception(true)
  page.on('request', req => {
    const url = new URL(req.url())
    const json = (data, status = 200) => req.respond({ status, contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(data) })
    if (url.origin === base && url.pathname === '/api/pricecharting_grades') {
      const ref = url.searchParams.get('id') || url.searchParams.get('path')
      requests.push(ref)
      const guide = [...editions, ...components].find(g => g.path === ref || g.id === ref)
      return guide ? json({ product_url: 'https://www.pricecharting.com' + guide.path,
        prices: { psa10: guide.psa10 + priceChange, ungraded: 1 } }) : json({}, 404)
    }
    if (url.origin === base || url.protocol === 'data:') return req.continue()
    if (url.pathname.endsWith('/catalog/pokemon/sets.json')) return json(sets)
    const set = sets.find(s => url.pathname.endsWith('/catalog/pokemon/sets/' + s.id + '.json'))
    if (set) {
      const rows = set.id === 'neo1' ? [{ number: '9', name: 'Lugia' }]
        : components.map(c => ({ number: c.number, name: 'Pikachu V-UNION' }))
      return json(rows.map(row => ({ ...row, set, images: {}, id: set.id + '-' + row.number })))
    }
    return req.abort()
  })

  async function search(query) {
    await page.locator('.search-input').fill(query)
    await page.keyboard.press('Enter')
    await page.waitForFunction(q => document.querySelector('.search-meta')?.textContent.includes('“' + q + '”'), {}, query)
    assert.equal(await page.$eval('.type-button[aria-pressed=true]', el => el.textContent), 'Slabs')
    return page.$$eval('.card-result', rows => rows.map(row => row.innerText))
  }
  async function openQuotedDetail(guide, row) {
    const target = row || await page.$('.card-result')
    await target.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
    await page.waitForFunction(el => {
      const r = el.getBoundingClientRect()
      return !el.closest('[inert]') && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
    }, {}, target)
    await target.click()
    await page.waitForFunction(price => document.querySelector('.detail-price')?.textContent === '$' + price.toFixed(2), {}, guide.psa10)
    assert.ok(requests.includes(guide.id || guide.path), guide.path)
  }
  async function closeDetail() {
    await page.click('[aria-label="Close card"]')
    await page.waitForSelector('.card-detail-panel', { hidden: true })
  }
  try {
    await page.goto(base + '/search')
    await page.waitForSelector('.type-button')
    await page.locator('button::-p-text(Slabs)').click()
    const broad = await search('Pikachu V-UNION PSA 10')
    for (const { number } of components) assert.ok(broad.some(row => row.includes('#' + number)), broad)
    for (const guide of components) {
      const rows = await search('Pikachu V-UNION ' + guide.number + ' PSA 10')
      assert.equal(rows.length, 1, guide.number + ': ' + rows)
      assert.ok(rows[0].includes('#' + guide.number))
      await openQuotedDetail(guide)
      await closeDetail()
    }
    for (const n of [138, 143, 999]) assert.deepEqual(await search('Pikachu V-UNION SWSH' + n + ' PSA 10'), [])
    assert.equal((await search('Pikachu V-UNION SWSH139 CGC Pristine 10')).length, 1)
    await page.click('.card-result')
    await page.waitForFunction(() => document.querySelector('.panel-card-info [role=status]')?.textContent === 'No verified guide available')
    await closeDetail()

    const choices = await search('Lugia Neo Genesis #9 PSA 10')
    assert.equal(choices.length, 2, choices)
    for (const e of editions) assert.ok(choices.some(row => row.includes(e.label)))
    for (const edition of editions) {
      const rows = await search(edition.query)
      assert.equal(rows.length, 1, edition.query + ': ' + rows)
      assert.ok(rows[0].includes('#9') && rows[0].includes(edition.label), rows)
      if (edition.variant === 'unlimitedHolofoil') {
        await search('Lugia Neo Genesis #9 PSA 10')
        const selected = await page.waitForFunction(label => [...document.querySelectorAll('.card-result')].find(e => e.innerText.includes(label)), {}, edition.label)
        await openQuotedDetail(edition, selected.asElement())
      } else {
        await openQuotedDetail(edition)
      }
      await page.click('.panel-actions a')
      await page.waitForSelector('.search-row .slab-tools')
      const matches = await page.$$('.search-row')
      assert.equal(matches.length, 1)
      assert.ok((await matches[0].evaluate(el => el.innerText)).includes(edition.label))
      await page.click('.slab-tools summary')
      await page.click('.slab-tools .btn-secondary')
      await page.waitForFunction(p => document.querySelector('.slab-tools [role=status]')?.textContent === '$' + p.toFixed(2), {}, edition.psa10)
      await page.click('.slab-tools .btn-primary')
      await page.waitForFunction(v => JSON.parse(localStorage.getItem('rarebox_booths'))[0].items.some(i => i.priceVariant === v), {}, edition.variant)
      await page.goBack()
      await page.waitForSelector('.search-input')
    }
    await page.goto(base + '/booth/demo')
    await page.reload()
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('rarebox_booths'))[0].items)
    assert.equal(saved.length, 2)
    for (const e of editions) {
      const item = saved.find(i => i.priceVariant === e.variant)
      assert.deepEqual([item.cardId, item.number, item.gradingCompany, item.grade, item.qty, item.market, item.pcGuidePath],
        ['neo1-9', '9', 'PSA', '10', 1, e.psa10, e.path])
      assert.equal(item.pcProductId, e.id)
    }
    await page.goto(base + '/booth/demo/table')
    await page.waitForSelector('.bt-item')
    const table = await page.$$eval('.bt-item', rows => rows.map(row => row.innerText))
    assert.equal(table.length, 2)
    for (const e of editions) assert.ok(table.some(row => row.includes(e.variant)), table)

    // Visiting the synced shelf refreshes both saved products. A different
    // quote proves that the visible value came from the pinned guide again.
    const shelfId = await page.evaluate(() => JSON.parse(localStorage.getItem('rarebox_booths'))[0].shelfId)
    const beforeRefresh = requests.length
    priceChange = 1
    await page.goto(base + '/portfolio/' + shelfId)
    for (const e of editions) {
      const value = (e.psa10 + priceChange).toLocaleString('en-US', { style: 'currency', currency: 'USD' })
      await page.waitForFunction(amount => [...document.querySelectorAll('tr, .mobile-item-card')].some(el => el.innerText.includes(amount)), {}, value)
      assert.ok(requests.slice(beforeRefresh).includes(e.id), 'refresh ' + e.id)
    }
    assert.deepEqual(errors, [])
    console.log('PASS ' + width + 'px Search → Slabs → detail, four components, three absent numbers, missing grade, both Lugia editions and independent Booth saves, Table mode and synced shelf refresh')
  } finally { await context.close() }
}

try {
  for (const width of [390, 1280]) await exercise(width)
} finally {
  await browser.close()
  await new Promise(resolve => server.httpServer.close(resolve))
}
