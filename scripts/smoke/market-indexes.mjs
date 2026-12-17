import assert from 'node:assert/strict'
import puppeteer from 'puppeteer-core'
import { preview } from 'vite'
import snapshot from '../../src/features/marketIndexes/market-index-data.js'
import segments from '../../src/features/marketIndexes/pokemon-segments.js'

const server = await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
const origin = 'http://127.0.0.1:' + server.httpServer.address().port
let browser
try {
  assert.ok(snapshot.games.length > 1)
  for (const game of [...snapshot.games, ...segments.games]) {
    assert.ok(game.points.length > 1, game.id)
    assert.ok(game.points.every(([date, value, count], i) =>
      (!i || game.points[i - 1][0] < date) && value > 0 && count > 0), game.id)
  }
  browser = await puppeteer.launch({ executablePath: process.env.PUPPETEER_EXECUTABLE_PATH, headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] })
  const page = await browser.newPage()
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  const click = async selector => {
    await page.$eval(selector, el => el.scrollIntoView({ block: 'center' }))
    await page.locator(selector).click()
  }
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true })
  await page.evaluateOnNewDocument(() => localStorage.setItem('rarebox_card_db_ready', '1'))
  await page.goto(origin + '/')
  await page.locator('.workspace-trigger').click()
  await page.locator('dialog a[href="/market-indexes"]').click()
  await page.waitForFunction(() => location.pathname === '/market-indexes' && Number.isFinite(parseFloat(document.querySelector('#index-level')?.textContent)))
  await click('[data-period="all"]')
  assert.ok(await page.$eval('#index-line', e => (e.getAttribute('d').match(/M/g) || []).length === 1))
  assert.ok(await page.$$eval('#index-observations tr', rows => rows.length > 2))
  await click('#market-games button:nth-child(2)')
  await page.waitForFunction(name => document.querySelector('#index-name')?.textContent === name, {}, segments.games[0].name)
  await click('#index-basket-detail summary')
  const name = await page.$eval('#index-basket li strong', e => e.textContent)
  await page.type('#basket-find',name)
  assert.ok(await page.$eval('#index-basket li strong', e => e.textContent.includes(name)))
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  await click('#market-games button:nth-child(3)')
  await page.waitForFunction(name => document.querySelector('#index-name')?.textContent === name, {}, segments.games[1].name)
  await click('[data-period="30"]')
  await page.waitForSelector('[data-period="30"][aria-pressed="true"]')
  assert.match(await page.$eval('#index-move', el => el.textContent), /Not enough recorded points/)
  assert.match(await page.$eval('#slab-index-title + p', el => el.textContent), /Not enough dated grades/)
  await page.goto(origin + '/market-indexes#' + segments.games[0].id)
  await page.waitForFunction(name => document.querySelector('#index-name')?.textContent === name, {}, segments.games[0].name)
  for (const width of [280, 1280]) {
    await page.setViewport({ width, height: 844, isMobile: width < 600, hasTouch: width < 600 })
    await page.waitForFunction(() => !!document.querySelector('#market-games button'))
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  }
  assert.deepEqual(errors, [])
  console.log('PASS Market Indexes mobile workspace link, continuous chart, periods, games, basket search and 280–1280px layouts')
} finally {
  await browser?.close()
  if (server.httpServer.listening) await new Promise(resolve => { server.httpServer.close(resolve); server.httpServer.closeAllConnections() })
}
