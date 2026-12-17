// Run after npm run build. Reopens physical downloads from an isolated Binder.
import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import * as XLSX from 'xlsx'
import puppeteer from 'puppeteer-core'
import { preview } from 'vite'

assert(process.env.PUPPETEER_EXECUTABLE_PATH, 'Collector export smoke needs Chromium')
const dir = await mkdtemp(join(tmpdir(), 'rarebox-excel-'))
const server = await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
let browser
const closeServer = async () => {
  if (!server.httpServer?.listening) return
  await new Promise(resolve => {
    server.httpServer.close(resolve)
    server.httpServer.closeAllConnections()
  })
}
try {
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port
  browser = await puppeteer.launch({ executablePath: process.env.PUPPETEER_EXECUTABLE_PATH, headless: true, args: [
    '--no-sandbox', '--disable-dev-shm-usage', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
  ] })
  const page = await browser.newPage()
  page.setDefaultTimeout(15000)
  await page.evaluateOnNewDocument(() => {
    if (location.protocol !== 'http:') return
    localStorage.setItem('rarebox_card_db_ready', '1')
    localStorage.setItem('rarebox_workspace_v1', JSON.stringify({ role: 'collector' }))
  })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const goto = path => page.goto(origin + path, { waitUntil: 'domcontentloaded' })
  await page.setViewport({ width: 1280, height: 900 })
  await goto('/')
  await page.waitForFunction(() => document.querySelector('#app').__vue_app__?.config.globalProperties.$pinia._s.get('portfolio')?.initialized)
  await page.evaluate(async () => {
    const store = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('portfolio')
    const first = store.portfolios[0]
    store.updatePortfolio(first.id, { name: 'Overview' })
    store.addItem(first.id, {
      type: 'card', game: 'pokemon', cardId: 'example-jp-025', _lang: 'ja',
      cardData: { name: 'Synthetic example card', number: '025', set: { id: 'example-jp', name: 'Synthetic Japanese Set' } },
      priceVariant: 'masterball', tcgplayerId: '00000250', quantity: '3',
      purchasePrice: 4.25, currentMarketPrice: 12.345, purchaseDate: '2025-09-12',
      lastPriceUpdate: '2026-06-06T13:15:00Z', notes: '=text only',
    })
    const second = store.createPortfolio('overview')
    store.addItem(second.id, {
      type: 'sealed', game: 'one-piece', name: 'Example box case', setName: 'Synthetic sealed set', setId: 'OP-test',
      quantity: 2, purchasePrice: 7, currentValue: null, tcgplayerId: '0000091', upc: '0012345',
    })
    const third = store.createPortfolio('Invalid/name [demo]')
    store.addItem(third.id, {
      type: 'graded', game: 'riftbound', cardData: { name: 'Synthetic slab', number: '000' }, currentValue: 0,
      purchasePrice: 0, purchasePriceRecorded: true, slabPriceMode: 'manual', pcProductId: '000010',
    })
    store.createPortfolio('History')
    store.createPortfolio('Items')
    store.createPortfolio('Repeated worksheet name with an identical prefix A')
    store.createPortfolio('Repeated worksheet name with an identical prefix B')
    if (!await store.persistNow()) throw new Error('Synthetic shelf setup did not save')
  })
  await page.waitForSelector('.binder-export')
  const client = await page.createCDPSession()
  const tick = delay => new Promise(resolve => setTimeout(resolve, delay))
  const download = async (selector, extension) => {
    const destination = await mkdtemp(join(dir, 'download-'))
    await client.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: destination })
    await page.locator(selector).click()
    for (let i = 0; i < 150; i++) {
      const file = (await readdir(destination)).find(name => name.endsWith(extension))
      if (file) return readFile(join(destination, file))
      await tick(75)
    }
    throw new Error('No ' + extension + ' download from ' + selector)
  }
  const book = bytes => XLSX.read(bytes, { type: 'buffer', cellNF: true })
  const rows = (wb, tab) => XLSX.utils.sheet_to_json(wb.Sheets[tab], { defval: null })
  const quote = wb => {
    const line = rows(wb, 'Items').find(row => row.Name === 'Synthetic example card')
    assert.equal(line.Shelf, 'Overview')
    assert.equal(line.Language, 'JA')
    assert.equal(line['Card #'], '025')
    assert.equal(line['Set ID'], 'example-jp')
    assert.equal(line['Finish / Variant'], 'masterball')
    assert.equal(line['Card ID'], 'example-jp-025')
    assert.equal(line['TCGplayer Product ID'], '00000250')
    assert.equal(line.Quantity, 3)
    assert.equal(line['Purchase Price (each)'], 4.25)
    assert.equal(line['Current Estimate (each)'], 12.345)
    assert.equal(line['Total Estimate'], 37.04)
    assert.equal(line['Estimated Gain/Loss'], 24.29)
    assert.equal(line['Purchase Date'], '2025-09-12')
    assert.match(line['Added At'], /^\d{4}-\d{2}-\d{2}T/)
    assert.equal(line['Estimate Updated At'], '2026-06-06T13:15:00Z')
    assert.equal(line.Notes, '=text only')
    // User text beginning with an Excel formula marker never turns into a formula.
    const cells = Object.values(wb.Sheets.Items)
    assert(cells.some(cell => cell?.v === '=text only' && cell.t === 's' && !cell.f))
  }
  const verifyAll = wb => {
    assert.equal(wb.SheetNames.length, 9)
    assert.equal(new Set(wb.SheetNames.map(name => name.toLowerCase())).size, wb.SheetNames.length)
    assert(wb.SheetNames.every(name => name.length <= 31 && !/[\\/:?*\[\]]/.test(name)))
    const overview = rows(wb, 'Overview')
    assert.equal(overview.length, 8)
    assert.equal(overview[0].Holdings, 3)
    assert.equal(overview[0].Quantity, 6)
    assert.equal(overview[0]['Recorded Purchase Cost (USD)'], 26.75)
    assert.equal(overview[0]['Estimated Value (USD)'], 37.04)
    assert.equal(overview[0]['Comparable Holdings'], 2)
    assert.equal(overview[0]['Comparable Cost (USD)'], 12.75)
    assert(overview.slice(1).every(row => overview[0].Sheet !== row.Sheet && wb.SheetNames.includes(row.Sheet)))
    const items = rows(wb, 'Items')
    assert.equal(items.length, 3)
    assert.equal(new Set(items.map(i => i['Shelf ID'])).size, 3)
    const sealed = items.find(row => row.Type === 'Sealed')
    assert.equal(sealed.Shelf, 'overview')
    assert.equal(sealed['TCGplayer Product ID'], '0000091')
    assert.equal(sealed.UPC, '0012345')
    assert.equal(sealed['Total Estimate'], null)
    assert.equal(sealed['Total Cost'], 14)
    assert.equal(sealed['Purchase Date'], null)
    assert.equal(sealed['Estimate Updated At'], null)
    const slab = items.find(row => row.Type === 'Graded Slab')
    assert.equal(slab['PriceCharting Product ID'], '000010')
    assert.equal(slab['Total Estimate'], 0)
    assert.equal(slab['Total Cost'], 0)
    assert.equal(slab.Grader, null)
    assert.equal(slab.Grade, null)
    quote(wb)
  }

  verifyAll(book(await download('.binder-export', '.xlsx')))
  await page.click('.shelf-chips .shelf-chip:nth-child(2)')
  await page.waitForSelector('.binder-export[aria-label="Export this shelf to Excel"]')
  const selected = book(await download('.binder-export', '.xlsx'))
  assert.deepEqual(selected.SheetNames, ['Summary', 'Items'])
  assert.equal(rows(selected, 'Items').length, 1); quote(selected)
  console.log('PASS Binder desktop: actual all-shelves and selected-shelf workbooks round-trip')

  await goto('/settings')
  const settingsSection = () => page.evaluate(() => [...document.querySelectorAll('.settings-section')].find(h => h.querySelector('h3')?.textContent.trim() === 'Export')?.setAttribute('data-excel-smoke', ''))
  await page.waitForSelector('.settings-section')
  await settingsSection()
  quote(book(await download('[data-excel-smoke] .settings-item:first-of-type button', '.xlsx')))
  verifyAll(book(await download('[data-excel-smoke] .settings-item:last-of-type button', '.xlsx')))
  const json = JSON.parse(await download('button::-p-text(↓ Download)', '.json'))
  assert(json.data.portfolios, 'Settings still downloads a JSON backup')
  await page.locator('button::-p-text(Transfer)').click()
  await page.waitForSelector('.modal .sync-tabs', { visible: true })
  assert.match(await page.$eval('.modal .modal-header h3', e => e.innerText), /Send to Device/)
  console.log('PASS Settings single/all Excel, JSON backup download and transfer entry')

  const singleShelfId = rows(selected, 'Items')[0]['Shelf ID']
  await goto('/portfolio/' + singleShelfId)
  await page.waitForSelector('.portfolio-header-actions')
  quote(book(await download('.portfolio-header-actions button::-p-text(↓ Export)', '.xlsx')))
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true })
  await goto('/portfolio/' + singleShelfId)
  await page.locator('.shelf-more-actions-btn').click()
  quote(book(await download('.dropdown-menu button::-p-text(Export Excel)', '.xlsx')))
  console.log('PASS existing desktop and mobile shelf export downloads')
  await goto('/')
  await page.waitForSelector('.binder-export')
  // The built app has already installed, so the new Excel chunk can come
  // from its precache even after a fresh document starts fully offline.
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  await closeServer()
  await assert.rejects(() => fetch(origin))
  await page.setOfflineMode(true)
  const offline = await goto('/?excel-offline')
  assert(offline.fromServiceWorker(), 'a stopped origin cannot serve this cold navigation')
  await page.waitForSelector('.binder-export')
  verifyAll(book(await download('.binder-export', '.xlsx')))
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  await page.click('.shelf-chips .shelf-chip:nth-child(2)')
  await page.waitForSelector('.binder-export[aria-label="Export this shelf to Excel"]')
  quote(book(await download('.binder-export', '.xlsx')))
  assert.deepEqual(errors, [])
  console.log('PASS 390px offline precached PWA: genuine single/all .xlsx downloads')
} finally {
  await browser?.close()
  await closeServer()
  if (process.env.RB_KEEP_EXCEL_SMOKE === '1') console.log('Local smoke downloads: ' + dir)
  else await rm(dir, { recursive: true, force: true })
}
