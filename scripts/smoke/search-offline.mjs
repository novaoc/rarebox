import assert from 'node:assert/strict'
import { createReadStream, existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, resolve } from 'node:path'
import puppeteer from 'puppeteer-core'

const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH
assert.ok(executablePath, 'Offline search smoke requires PUPPETEER_EXECUTABLE_PATH')
const dist = resolve(process.argv[2] || 'dist')
assert.ok(existsSync(resolve(dist, 'sw.js')), 'Run npm run build before this smoke')
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml' }
const server = createServer((req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname
  const file = resolve(dist, '.' + (extname(pathname) ? pathname : '/index.html'))
  if (!file.startsWith(dist + '/') || !existsSync(file)) {
    res.writeHead(404)
    return res.end()
  }
  // The only available offline assets must come from the actual installed SW.
  res.writeHead(200, { 'Content-Type': mime[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' })
  return createReadStream(file).pipe(res)
})
await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok))
const base = 'http://127.0.0.1:' + server.address().port
const browser = await puppeteer.launch({
  executablePath, headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-background-networking',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
})
let open = true
const stopServer = async () => {
  if (!open) return
  open = false
  await new Promise(resolve => {
    server.close(resolve)
    server.closeAllConnections()
  })
}
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.setRequestInterception(true)
  page.on('request', request => {
    if (request.url() === 'https://api.scryfall.com/sets') {
      return request.respond({ status: 200, contentType: 'application/json', headers: {
        'access-control-allow-origin': '*',
      }, body: JSON.stringify({ data: [
        { code: 'punk', name: 'Prismatic Pride', card_count: 10 },
        { code: 'big', name: 'The Big Score', card_count: 35 },
        { code: 'neo', name: 'Kamigawa: Neon Dynasty', card_count: 302 },
      ] }) })
    }
    return request.continue()
  })
  await page.setViewport({ width: 390, height: 520, isMobile: true, hasTouch: true })
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem('rarebox_card_db_ready', '1')
    // Reproduce the real MEW code collision even with network blocked.
    localStorage.setItem('rarebox_en_sets', JSON.stringify([
      { id: 'sv3pt5', name: '151', ptcgoCode: 'MEW', total: 207 },
      { id: 'sv2', name: 'Paldea Evolved', ptcgoCode: 'PAL', total: 279 },
      { id: 'sv4pt5', name: 'Paldean Fates', ptcgoCode: 'PAF', total: 245 },
      { id: 'swsh7', name: 'Evolving Skies', ptcgoCode: 'EVS', total: 237 },
    ]))
    localStorage.setItem('rarebox_en_sets_ts', String(Date.now()))
  })
  await page.goto(base + '/', { waitUntil: 'load' })
  await page.waitForFunction(() => navigator.serviceWorker.controller, { timeout: 15000 })
  await page.goto(base + '/search', { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.search-input')

  const cases = [
    ['Moonbreon', 'Cards', [['Umbreon VMAX', '#215']]],
    ['Bubble Mew', 'Cards', [['Mew ex', '#232']]],
    ['BubbleMew', 'Cards', [['Mew ex', '#232']]],
    ['Mew ex', 'Cards', [['Mew ex', '#232'], ['Mew ex', '#151']]],
    ['Mew ex JP', 'Cards', [['Mew ex', '#347 · JP'], ['Mew ex', '#076 · JP']]],
    ['Mew ex PAF #232 JP', 'Cards', []],
    ['Mew ex 232/091', 'Cards', [['Mew ex', '#232']]],
    ['EN MEW EX #232', 'Cards', [['Mew ex', '#232']]],
    ['Pal Pad', 'Cards', [['Pal Pad', '#182'], ['Pal Pad', '#172']]],
    ['Punk Helmet', 'Cards', [['Punk Helmet', '#92'], ['Punk Helmet', '#121']]],
    ['Big Air Balloon', 'Cards', [['Big Air Balloon', '#155']]],
    ['Neo Upper Energy', 'Cards', [['Neo Upper Energy', '#162']]],
    ['Zaun Punk Riftbound', 'Cards', [['Zaun Punk', '#160']]],
    ['Ice Age One Piece', 'Cards', [['Ice Age', 'OP02-117']]],
    ['Big Air Balloon 151 #155', 'Cards', [['Big Air Balloon', '#155']]],
    ['Moonbreon PSA 10', 'Slabs', [['Umbreon VMAX', '#215']]],
    ['Riftbound Origins booster box', 'Sealed', [['Origins - Booster Display', '#635368'], ['Origins - Booster Display Case', '#635369']]],
    ['Terastal Fest ex #217', 'Cards', [['Umbreon ex', '#217 · JP']]],
    ['Teemo Origins #307*', 'Cards', [['Teemo - Swift Scout (Signature)', '#307*']]],
    ['Gengar vmax JP', 'Cards', [['Gengar VMAX', '#002 · JP'], ['Gengar VMAX', '#020 · JP']]],
    ['Gengar VMAX sGG #020 JP', 'Cards', [['Gengar VMAX', '#020 · JP']]],
  ]
  const checkCases = async () => {
    for (const [query, kind, wanted] of cases) {
      const input = await page.$('.search-input')
      await input.focus()
      await input.evaluate(el => el.select())
      await page.keyboard.press('Backspace')
      await page.type('.search-input', query)
      await page.keyboard.press('Enter')
      await page.waitForFunction((q, k, rows) => document.querySelector('.search-meta')?.textContent.includes(q)
        && document.querySelector('.type-button[aria-pressed=true]')?.textContent === k
        && (rows.length > 0 || document.querySelector('.search-meta')?.textContent.includes('0 results'))
        && rows.every(([name, number]) => [...document.querySelectorAll('.card-result')]
          .some(el => el.querySelector('.card-name')?.textContent === name && el.querySelector('.card-printing')?.textContent.includes(number))),
      { timeout: 20000 }, query, kind, wanted).catch(async err => {
        const detail = await page.evaluate(() => [document.querySelector('.search-input')?.value,
          document.querySelector('.type-button[aria-pressed=true]')?.textContent,
          document.querySelector('.search-meta')?.textContent,
          [...document.querySelectorAll('.card-result')].slice(0, 3).map(el => el.innerText)])
        throw new Error(query + ': ' + JSON.stringify(detail), { cause: err })
      })
      if (['Pal Pad', 'Punk Helmet', 'Big Air Balloon', 'Neo Upper Energy'].includes(query)) {
        assert(!((await page.$eval('.search-hint', el => el.textContent).catch(() => ''))).includes('Set:'))
      }
      if (wanted.length && query.toLowerCase().includes('mew')) {
        const [cards, hint] = await page.evaluate(() => [
          [...document.querySelectorAll('.card-result')].map(el => ({
            text: el.innerText, printing: el.querySelector('.card-printing')?.textContent,
            image: el.querySelector('img')?.getAttribute('src') || '',
          })),
          document.querySelector('.search-hint')?.textContent || '',
        ])
        if (query === 'Mew ex JP') {
          assert(cards.length >= 2 && cards.every(card => card.printing?.includes('JP')), JSON.stringify(cards))
          assert(!cards.some(card => /sv4pt5|Paldean Fates/i.test(card.text + ' ' + card.image)), JSON.stringify(cards))
        } else {
          const exact = cards.some(card => /sv4pt5|Paldean Fates/i.test(card.text + ' ' + card.image) && card.printing?.includes('#232'))
          assert.ok(exact, query + ' must surface exact Paldean Fates #232: ' + JSON.stringify(cards))
        }
        assert(!hint.includes('Set: 151'), query + ' must not reinterpret the card name as a set')
      }
    }
  }
  await checkCases()
  const cached = await page.evaluate(async () => (await (await caches.open('rarebox-runtime-v1')).keys())
    .map(req => new URL(req.url)).filter(url => !url.search).map(url => url.pathname))
  for (const path of ['/name-index.json', '/jp-index.json', '/sealed-index/riftbound.json', '/riftbound-printings.json']) {
    assert.ok(cached.includes(path), path + ' warmed in the actual service worker')
  }
  await stopServer()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.search-input')
  await checkCases()
  assert.deepEqual(errors, [])
  console.log('PASS offline PWA reload preserves exact English, Japanese, Slab and Sealed matches after Enter')
} finally {
  await browser.close()
  await stopServer()
}
