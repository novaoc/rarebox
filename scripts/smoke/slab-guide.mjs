// Run after npm run build. All prices are fixtures, not a live market check.
import assert from 'node:assert/strict'
import puppeteer from 'puppeteer-core'
import { preview } from 'vite'

const path = '/game/pokemon-scarlet-&-violet-151/charizard-ex-199'
const url = 'https://www.pricecharting.com' + path
const card = { id: 'sv3pt5-199', name: 'Charizard ex', number: '199', set: { id: 'sv3pt5', name: 'Scarlet & Violet—151' },
  images: { small: '' }, rarity: 'Special Illustration Rare' }
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
const base = 'http://127.0.0.1:' + server.httpServer.address().port
const browser = await puppeteer.launch({ executablePath: process.env.PUPPETEER_EXECUTABLE_PATH,
  headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] })

try {
  const page = await browser.newPage()
  await page.setViewport({ width: 390, height: 844 })
  const errors = []
  const pendingRequests = []
  let apiMode = 'normal'
  let price = 1055.7
  page.on('pageerror', error => errors.push(error.message))
  await page.setRequestInterception(true)
  page.on('request', req => {
    const u = new URL(req.url())
    const reply = (data, status = 200) => req.respond({ status, contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(data) })
    if (u.origin === base && u.pathname === '/api/pricecharting_grades') {
      pendingRequests.push({ id: u.searchParams.get('id'), path: u.searchParams.get('path') })
      return apiMode === 'offline' ? reply({ error: 'upstream_unavailable' }, 502)
        : reply({ product_url: u.searchParams.get('id') === '777' ? url.replace('charizard-ex-199', 'charizard-ex-223') : url,
            prices: { ungraded: 287.64, psa10: price } })
    }
    if (u.origin === base || u.protocol === 'data:') return req.continue()
    if (u.hostname === 'www.pricecharting.com') return reply({}, 403)
    if (u.pathname.endsWith('/catalog/pokemon/sets.json')) return reply([card.set])
    if (u.pathname.endsWith('/catalog/pokemon/sets/sv3pt5.json')) return reply([card])
    return req.abort()
  })
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem('rarebox_card_db_ready', '1')
    localStorage.setItem('rarebox_workspace_v1', JSON.stringify({ role: 'collector' }))
  })
  const detail = async () => {
    const row = await page.waitForSelector('.mobile-item-card', { visible: true })
    // The tall chart can leave a visible row partially behind the fixed
    // mobile navigation. Scroll like a person and make a real, unobstructed tap.
    await row.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
    await page.waitForFunction(el => {
      const r = el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
    }, {}, row)
    await row.click()
    await page.waitForSelector('.item-detail-panel', { visible: true })
  }
  const fill = (selector, value) => page.locator(selector).fill(value)
  const waitText = (selector, text) => page.waitForFunction((sel, str) =>
    [...document.querySelectorAll(sel)].some(el => el.innerText.includes(str)), {}, selector, text)
  const shelfId = () => page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const r = indexedDB.open('Rarebox'); r.onsuccess = () => resolve(r.result); r.onerror = reject
    })
    const state = await new Promise((resolve, reject) => {
      const r = db.transaction('state').objectStore('state').get('app_state')
      r.onsuccess = () => resolve(r.result.value)
      r.onerror = reject
    })
    db.close()
    return state.portfolios[0].id
  })
  await page.goto(base + '/search?add=graded&q=Charizard+ex+%23199')
  await page.waitForSelector('.card-result', { visible: true })
  const candidate = await page.waitForFunction(() => [...document.querySelectorAll('.card-result')]
    .find(el => el.innerText.includes('Charizard ex') && el.innerText.includes('#199')))
  await candidate.asElement().click()
  await page.waitForSelector('.panel-actions button')
  await page.click('.panel-actions button')
  const input = '.modal .slab-guide-picker input'
  await page.waitForSelector(input)
  await page.waitForFunction(() => document.activeElement === document.querySelector('[role="dialog"]'))
  await page.click('.modal .slab-guide-picker .pc-fetch-btn')
  await waitText('.modal .slab-guide-picker [role="status"]', 'search is unavailable')
  await fill(input, '777')
  await page.click('.modal .slab-guide-picker .pc-fetch-btn')
  await waitText('.modal .slab-guide-picker [role="status"]', 'does not match')
  await fill(input, url)
  await page.click('.modal .slab-guide-picker .pc-fetch-btn')
  await waitText('.modal .pc-result-price-main', '$1055.70')
  await page.click('.modal .pc-apply-btn')
  await waitText('.modal .guide-help', 'Tracking this PriceCharting')
  await page.waitForFunction(() => document.activeElement === document.querySelector('.modal .slab-guide-picker input'))
  await page.waitForFunction(() => document.querySelector('[aria-label="Current graded market value"]').value === '1055.7')
  await page.locator('.modal .modal-footer .btn-primary').click()
  await page.waitForSelector('.modal', { hidden: true })
  assert.ok(pendingRequests.some(r => r.path === path))
  const shelf = '/portfolio/' + await shelfId()
  price = 1225
  await page.goto(base + shelf)
  await detail()
  await waitText('.item-detail-panel .panel-info-grid', '$1225.00')
  await waitText('.item-detail-panel .guide-help', 'Tracking this PriceCharting')

  // Last known guide visible, never raw or cost, across a failed request.
  apiMode = 'offline'
  await page.reload()
  await detail()
  await waitText('.item-detail-panel p', 'Last known guide')
  await waitText('.item-detail-panel .panel-info-grid', '$1225.00')

  // Saving a manual 0 carefully unlinks the guide; no network on reload.
  await fill('#detail-manual-value', '0')
  await page.click('.item-detail-panel label[for="detail-manual-value"] + div button')
  await waitText('.item-detail-panel .guide-help', 'Not tracking')
  await waitText('.item-detail-panel .panel-info-grid', '$0.00')
  await page.waitForFunction(() => !document.querySelector('.item-detail-panel label[for="detail-manual-value"] + div button').disabled)
  const count = pendingRequests.length
  await page.reload()
  await detail()
  await waitText('.item-detail-panel .panel-info-grid', '$0.00')
  await waitText('.item-detail-panel .guide-help', 'Not tracking')
  assert.equal(pendingRequests.length, count)
  assert.deepEqual(errors, [])
  console.log('PASS mobile exact slab guide: blocked search, wrong ID, link, save/reload, fresh and stale quotes, explicit $0 manual')
} finally {
  await browser.close()
  await new Promise(resolve => server.httpServer.close(resolve))
}
