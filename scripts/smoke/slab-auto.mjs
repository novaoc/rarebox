// After npm run build; use an isolated Chromium profile and public-price fixtures.
import assert from 'node:assert/strict'
import puppeteer from 'puppeteer-core'
import { preview } from 'vite'

const id = 'swsh8-271'
const card = { id, name: 'Gengar VMAX', number: '271', set: { id: 'swsh8', name: 'Fusion Strike' },
  rarity: 'Rare Rainbow', images: { small: '' } }
const path = '/game/pokemon-fusion-strike/gengar-vmax-271'
const url = 'https://www.pricecharting.com' + path
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
const base = 'http://127.0.0.1:' + server.httpServer.address().port
const browser = await puppeteer.launch({ executablePath: process.env.PUPPETEER_EXECUTABLE_PATH,
  headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] })

try {
  const page = await browser.newPage()
  page.setDefaultTimeout(12000)
  const requests = []
  const errors = []
  let pendingReply
  let holdFirstQuote = true
  await page.setViewport({ width: 390, height: 844 })
  page.on('pageerror', error => errors.push(error.message))
  await page.setRequestInterception(true)
  page.on('request', req => {
    const u = new URL(req.url())
    const reply = (data, status = 200) => req.respond({ status, contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(data) })
    if (u.origin === base && u.pathname === '/api/pricecharting_grades') {
      requests.push(req.url())
      const exact = u.searchParams.get('id') === '2771297'
      const send = () => reply({ product_url: exact ? url : url.replace('-271', '-157'),
        prices: { ungraded: 720, grade9: 889, psa10: 2025 } })
      if (holdFirstQuote) { pendingReply = send; return }
      return send()
    }
    if (u.origin === base || u.protocol === 'data:') return req.continue()
    if (u.hostname === 'www.pricecharting.com') {
      requests.push(req.url())
      return reply({}, 403)
    }
    if (u.pathname.endsWith('/catalog/pokemon/sets.json')) return reply([card.set])
    if (u.pathname.endsWith('/catalog/pokemon/sets/swsh8.json')) return reply([card])
    return req.abort()
  })
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem('rarebox_card_db_ready', '1')
    localStorage.setItem('rarebox_workspace_v1', JSON.stringify({ role: 'collector' }))
  })

  async function readWriteShelf(extra = null) {
    return page.evaluate(async added => {
      const db = await new Promise((resolve, reject) => {
        const r = indexedDB.open('Rarebox'); r.onsuccess = () => resolve(r.result); r.onerror = reject
      })
      try {
        return await new Promise((resolve, reject) => {
          const tx = db.transaction('state', 'readwrite')
          const state = tx.objectStore('state')
          const req = state.get('app_state')
          let info
          req.onsuccess = () => {
            const row = req.result
            const shelf = row.value.portfolios[0]
            if (added) { shelf.items.push(added); state.put(row) }
            info = { id: shelf.id, items: shelf.items }
          }
          tx.oncomplete = () => resolve(info)
          tx.onerror = reject
        })
      } finally { db.close() }
    }, extra)
  }

  // Real add path at 390px. Initial save succeeds while the provider is pending.
  await page.goto(base + '/search?add=graded&q=Gengar+VMAX+%23271')
  await page.waitForSelector('.card-result', { visible: true })
  const candidate = await page.waitForFunction(() => [...document.querySelectorAll('.card-result')]
    .find(el => el.innerText.includes('Gengar VMAX') && el.innerText.includes('#271')))
  await candidate.asElement().click()
  await page.waitForSelector('.panel-actions button')
  await page.click('.panel-actions button')
  await page.waitForSelector('.modal .slab-guide-picker')
  const grade9 = await page.waitForFunction(() =>
    [...document.querySelectorAll('.modal button[aria-pressed]')].find(e => e.textContent.trim() === '9'))
  await grade9.asElement().click()
  await page.click('.modal .modal-footer .btn-primary')
  await page.waitForSelector('.modal', { hidden: true })
  assert.equal((await readWriteShelf()).items[0].currentValue, null, 'saves immediately while quote is pending')
  for (let i = 0; !pendingReply && i < 100; i++) await new Promise(r => setTimeout(r, 25))
  assert.ok(pendingReply, 'lookup starts automatically after adding')
  holdFirstQuote = false
  await pendingReply()
  let store
  for (let i = 0; i < 100; i++) {
    store = await readWriteShelf()
    if (store.items[0].currentValue != null) break
    await new Promise(r => setTimeout(r, 25))
  }
  assert.equal(store.items[0].currentValue, 889, 'user-picked grade 9, not PSA 10 or raw')
  assert.equal(store.items[0].pcProductId, '2771297')
  assert.equal(store.items[0].pcGuidePath, path)
  assert.equal(requests.length, 1, 'new add needs a single same-origin guide request')
  assert.match(requests[0], /pricecharting_grades\?id=2771297$/)

  // Old unlinked exact row is backfilled when visiting its shelf. A historical
  // and a deliberately saved zero both retain their separate manual values.
  // Leave the app before writing synthetic IndexedDB fixtures so its pagehide
  // flush cannot overwrite a seeded holding from the harness itself.
  await page.goto(base + '/robots.txt')
  const legacy = { id: 'before-auto', cardId: id, type: 'graded', game: 'pokemon', grade: '10',
    gradingCompany: 'PSA', cardData: card, purchasePrice: 30, currentValue: null, quantity: 1 }
  await readWriteShelf(legacy)
  await readWriteShelf({ ...legacy, id: 'manual-zero', grade: '8', slabPriceMode: 'manual', currentValue: 0 })
  await readWriteShelf({ ...legacy, id: 'manual-blank', grade: '4', slabPriceMode: 'manual' })
  await page.goto(base + '/portfolio/' + store.id)
  await page.waitForSelector('.mobile-item-card', { visible: true })
  await page.waitForFunction(() => [...document.querySelectorAll('.mobile-item-card')].some(r => r.innerText.includes('$2,025.00')))
  const legacyRow = await page.waitForFunction(() => [...document.querySelectorAll('.mobile-item-card')]
    .find(row => row.innerText.includes('$2,025.00')))
  await legacyRow.asElement().click()
  await page.waitForSelector('.item-detail-panel .slab-guide-picker', { visible: true })
  assert.match(await page.$eval('.item-detail-panel .guide-help', e => e.innerText), /Tracking this PriceCharting printing/)
  assert.ok(requests.every(r => r.endsWith('/api/pricecharting_grades?id=2771297')), 'no fuzzy product search or raw requests')
  await page.waitForFunction(() => !document.body.innerText.includes('Refreshing prices…'))
  const persisted = await readWriteShelf()
  assert.equal(persisted.items.find(item => item.id === 'before-auto').pcProductId, '2771297')
  // The refresh API may be cached per preview navigation; verify actual
  // rendered values, not a synthetic quote or purchase-cost fallback.
  const rows = await page.$$eval('.mobile-item-card', nodes => nodes.map(n => n.innerText))
  assert.ok(rows.some(row => row.includes('PSA 8') && row.includes('$0.00')))
  assert.ok(rows.some(row => row.includes('PSA 4') && row.includes('Not priced')))
  assert.deepEqual(errors, [])
  console.log('PASS Gengar #271 chosen grade new add, no provider wait, old unlinked shelf recovery, manual zero/blank preserved')
} finally {
  await browser.close()
  await new Promise(resolve => server.httpServer.close(resolve))
}
