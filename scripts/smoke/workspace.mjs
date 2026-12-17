// Integration test: production route components + isolated browser profile.
// Never hit live providers, ask for camera permission or write real holdings.
import assert from 'node:assert/strict'
import { preview } from 'vite'
import puppeteer from 'puppeteer-core'

const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH
assert(executablePath, 'Workspace smoke needs PUPPETEER_EXECUTABLE_PATH')
const server = await preview({ preview: { host: '127.0.0.1', port: 5486 }, logLevel: 'error' })
let browser
try {
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port
  browser = await puppeteer.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  const page = await browser.newPage()
  page.setDefaultTimeout(8000)
  await page.setBypassServiceWorker(true)
  const errors = []
  page.on('requestfailed', req => { if (new URL(req.url()).origin === origin) console.warn('Local request failure:', req.url(), req.failure()) })
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', msg => { if (/\[vue error\]|\[App\] Error|\[unhandled rejection\]/.test(msg.text())) errors.push(msg.text()) })
  await page.setRequestInterception(true)
  page.on('request', req => {
    const url = new URL(req.url())
    if (url.origin === origin || url.protocol === 'data:') return req.continue()
    if (req.resourceType() === 'image') {
      return req.respond({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="63" height="88"><rect width="63" height="88" fill="teal"/></svg>' })
    }
    return req.respond({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '{}' })
  })
  const visit = async (path, selector) => {
    await page.goto(origin + path, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector(selector, { visible: true })
  }
  const widths = async name => {
    for (const width of [280, 390, 820, 1024, 1440]) {
      await page.setViewport({ width, height: 840 })
      await new Promise(r => setTimeout(r, 500))
      const bad = await page.evaluate(() => [...document.querySelectorAll('body, .topbar, .rail-nav, .main-content, .dashboard, .welcome, .show-view, .booth-page, .rail-dialog[open]')]
        .filter(el => el.scrollWidth > el.clientWidth + 1)
        .map(el => [el.className, el.scrollWidth, el.clientWidth]))
      if (process.env.RB_SCREENSHOTS && [280,390,1440].includes(width)) {
        await page.screenshot({ path: process.env.RB_SCREENSHOTS + '/' + name + '-' + width + '.png' })
      }
      if (bad.length) console.log(await page.evaluate(() => [...document.querySelectorAll('.dashboard *')].filter(el => el.getBoundingClientRect().right > innerWidth+1).slice(0,8).map(el => [el.tagName, el.className, el.getBoundingClientRect().right])))
      assert.deepEqual(bad, [], name + ' overflows at ' + width + ': ' + JSON.stringify(bad))
    }
    await page.setViewport({ width: 390, height: 840 })
    await new Promise(r => setTimeout(r, 160))
    console.log('✓ ' + name + ' fits 280, 390, 820, 1024 and 1440')
  }
  const wait = selector => page.waitForSelector(selector, { visible: true })
  const pref = () => page.evaluate(() => JSON.parse(localStorage.getItem('rarebox_workspace_v1')))
  await visit('/search?q=Moonbreon', '.search-input')
  assert.equal(await page.$('.loader-overlay'), null)
  assert.equal(await page.$eval('.search-input', el => el.value), 'Moonbreon')
  await page.click('.search-input')
  assert(await page.$eval('.search-input', el => document.activeElement === el))
  await visit('/', '.welcome')
  await widths('Welcome')
  assert.equal(await page.$('.loader-overlay'), null)
  assert.equal(await page.$$eval('.display img', imgs => imgs.filter(img => img.src.startsWith('https://') && img.complete).length), 3)
  await page.setOfflineMode(true)
  await page.waitForFunction(() => [...document.querySelectorAll('.display img')].every(img => img.src.startsWith('data:image/svg')))
  await page.setOfflineMode(false)
  await page.waitForFunction(() => [...document.querySelectorAll('.display img')].every(img => img.src.startsWith('https://')))
  await page.click('.welcome [data-role="collector"]')
  await wait('.loader-overlay')
  await page.click('.loader-start')
  await page.waitForSelector('.loader-overlay', { hidden: true })
  await wait('.start-shelf')
  assert.equal((await pref()).role, 'collector')
  await widths('Binder')
  const has = async (selector, href) => assert(await page.$(selector + '[href="' + href + '"]'), 'Missing ' + href)
  for (const path of ['/sets', '/sets?tab=master', '/search?add=sealed', '/search?add=graded', '/decks', '/decks/meta', '/show', '/trade/analyzer?from=binder']) {
    await has('.binder-paths a', path)
  }
  await has('.rail-nav a', '/search')
  await page.click('.theme-btn')
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
  await page.click('.binder-paths [href="/show"]')
  await wait('.show-plan form')
  await widths('Show planner')
  await page.click('.show-plan form .btn-primary')
  await wait('.show-plan > button')
  await visit('/', '.show-view')
  assert.equal(new URL(page.url()).pathname, '/show')
  await has('.rail-nav a', '/trade/analyzer?from=show')
  await visit('/sets?tab=master', '.browse-view')
  assert.equal(new URL(page.url()).search, '?tab=master')
  await visit('/show', '.show-plan > button')
  await page.click('.show-plan > button')
  await wait('.start-shelf')
  assert.equal((await pref()).event, null)
  await page.click('.workspace-trigger')
  await wait('.rail-dialog[open]')
  await widths('Workspace switcher')
  await page.click('.roles button:nth-child(2)')
  await wait('.booth-title')
  assert.equal((await pref()).role, 'vendor')
  await visit('/', '.booth-title')
  assert.equal(new URL(page.url()).pathname, '/booth')
  assert.match(await page.$eval('.booth-title', el => el.textContent), /inventory/i)
  await widths('Vendor')
  await has('.rail-nav a', '/search')
  await has('.rail-nav a', '/trade/analyzer?from=booth')
  await page.click('.workspace-trigger')
  await page.click('.roles button:first-child')
  await wait('.start-shelf')
  await page.evaluate(async () => {
    const store = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('portfolio')
    const id = store.activePortfolio.id
    store.addItem(id, { name: 'Box', type: 'sealed', quantity: 2, currentValue: 20, purchasePrice: 10 })
    const itemId = store.activePortfolio.items[0].id
    store.snapshots[id] = [7, 1, 0].map(days => ({ date: new Date(Date.now() - days * 86400000).toISOString().slice(0, 10), values: { [itemId]: 20 - days } }))
    await store.persistNow()
  })
  await wait('.hero-card .apexcharts-svg')
  assert.equal(await page.$eval('.hero-value', el => el.textContent), '$40.00')
  await widths('Populated Binder')
  assert((await page.$eval('.hero-card .apexcharts-svg', el => el.getBoundingClientRect().height)) >= 280)
  assert.equal(await page.$('.hero-card .portfolio-value'), null)
  await page.click('.rail-nav .highlight')
  await wait('.rail-dialog[open] .rail-links button:nth-child(3)')
  await page.click('.rail-dialog[open] .rail-links button:nth-child(3)')
  await wait('.modal-overlay .modal')
  assert.equal(new URL(page.url()).search, '?add=sealed')
  assert.deepEqual(errors, [])
  console.log('✓ First use, dark theme, offline sleeves, show-day start/end and persistence, deep links, vendor, shelf totals, chart and direct sealed add')
} finally {
  await browser?.close()
  await server.close()
}
