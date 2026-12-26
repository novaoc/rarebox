import assert from 'node:assert/strict'
import { createReadStream, existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, resolve, sep } from 'node:path'
import puppeteer from 'puppeteer-core'

const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH
assert.ok(executablePath, 'Offline search smoke requires PUPPETEER_EXECUTABLE_PATH')
const dist = resolve(process.argv[2] || 'dist')
assert.ok(existsSync(resolve(dist, 'sw.js')), 'Run npm run build before this smoke')
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml' }
let upgrade = false
const server = createServer((req, res) => {
  const { pathname, searchParams } = new URL(req.url, 'http://localhost')
  if (pathname === '/sw.js' && upgrade) {
    res.writeHead(200, { 'Content-Type': 'application/javascript', 'Cache-Control': 'no-store' })
    return res.end(readFileSync(resolve(dist, 'sw.js'), 'utf8').replace(/const VERSION = '[^']+'/, "const VERSION = 'smoke-next'"))
  }
  if (searchParams.has('status')) {
    return setTimeout(() => {
      res.writeHead(Number(searchParams.get('status')), { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
      res.end('<title>network fixture</title>')
    }, Number(searchParams.get('delay') || 0))
  }
  const file = resolve(dist, '.' + (extname(pathname) ? pathname : '/index.html'))
  if (!file.startsWith(dist + sep) || !existsSync(file)) {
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
  page.on('console', message => {
    if (message.type() === 'error' && message.text().includes('[App] Error captured')) errors.push(message.text())
  })
  await page.setViewport({ width: 390, height: 520, isMobile: true, hasTouch: true })
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem('rarebox_card_db_ready', '1')
    // Only stub set metadata. Intercepting every browser request also
    // interferes with navigation status checks through the service worker.
    const fetch = window.fetch.bind(window)
    window.fetch = (input, options) => {
      if ((input.url || String(input)) !== 'https://api.scryfall.com/sets') return fetch(input, options)
      return Promise.resolve(new Response(JSON.stringify({ data: [
        { code: 'punk', name: 'Prismatic Pride', card_count: 10 },
        { code: 'big', name: 'The Big Score', card_count: 35 },
        { code: 'neo', name: 'Kamigawa: Neon Dynasty', card_count: 302 },
      ] }), {
        headers: { 'content-type': 'application/json' },
      }))
    }
    // Reproduce the real MEW code collision even with network blocked.
    localStorage.setItem('rarebox_en_sets', JSON.stringify([
      { id: 'sv3pt5', name: '151', ptcgoCode: 'MEW', total: 207 },
      { id: 'sv2', name: 'Paldea Evolved', ptcgoCode: 'PAL', total: 279 },
      { id: 'sv4pt5', name: 'Paldean Fates', ptcgoCode: 'PAF', total: 245 },
      { id: 'swsh7', name: 'Evolving Skies', ptcgoCode: 'EVS', total: 237 },
    ]))
    localStorage.setItem('rarebox_en_sets_ts', String(Date.now()))
  })
  const visit = path => page.goto(base + path, { waitUntil: 'domcontentloaded' })
  assert.equal((await visit('/settings?status=503')).status(), 503, 'cold response')
  await page.goto(base + '/', { waitUntil: 'load' })
  await page.waitForFunction(() => navigator.serviceWorker.controller, { timeout: 15000 })
  await page.goto(base + '/search', { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.search-input')

  // Supersede a cold graded query while its worker is still preparing
  // the catalog. A late result must never change the product category.
  await page.evaluate(async () => {
    const input = document.querySelector('.search-input')
    function submit(text) {
      input.value = text
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.form.requestSubmit()
    }
    submit('Moonbreon PSA 10')
    await new Promise(resolve => setTimeout(resolve, 90))
    submit('Riftbound Origins booster box')
  })
  await page.waitForFunction(() => document.querySelector('.search-meta')?.textContent.includes('Riftbound Origins booster box')
    && document.querySelector('.card-result')?.textContent.includes('Origins'))
  await page.waitForFunction(() => document.querySelector('.type-button[aria-pressed=true]')?.textContent === 'Sealed')
  assert.ok(!await page.evaluate(() => document.querySelector('.card-result')?.textContent.includes('Umbreon')))

  // Editing a completed search must immediately disable the old result,
  // including the debounce interval before the next request starts.
  assert.ok(await page.evaluate(async () => {
    const input = document.querySelector('.search-input')
    input.value = 'Moonbreon'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await Promise.resolve()
    const previous = document.querySelector('.card-result')
    return !previous || !!previous.closest('[inert]')
  }), 'stale results were actionable while typing')

  const cases = [
    ['Moonbreon', 'Cards', [['Umbreon VMAX', '#215']]],
    ['Moonbreon ES #215', 'Cards', [['Umbreon VMAX', '#215']]],
    ['Umbreon ES #215', 'Cards', [['Umbreon VMAX', '#215']]],
    ['Umbreon VMAX 215 ES', 'Cards', [['Umbreon VMAX', '#215']]],
    ['Moonbreon ES #214', 'Cards', []],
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
    ['Teemo Origins #307', 'Cards', [['Teemo - Swift Scout (Overnumbered)', '#307'], ['Teemo - Swift Scout (Signature)', '#307*']]],
    ['Teemo OGN-307*', 'Cards', [['Teemo - Swift Scout (Signature)', '#307*']]],
    ['Jinx OGN-030a', 'Cards', [['Jinx - Demolitionist (Alternate Art)', '#030a']]],
    ['Jinx OGN-030zz', 'Cards', []],
    ['ST28 Yamato display', 'Sealed', [['Starter Deck 28: GREEN/YELLOW Yamato Display', '#627680']]],
    ['Costco Evolving Skies ETB tin', 'Sealed', [['Costco Pokemon TCG 2-Pack: Evolving Skies Elite Trainer Box (Vaporeon, Espeon, Glaceon & Sylveon) + Galarian Slowbro V Tin', '#737995']]],
    ['820650808944', 'Sealed', [['Evolving Skies Elite Trainer Box [Glaceon/Vaporeon/Sylveon/Espeon]', '#242443'], ['Evolving Skies Elite Trainer Box [Flareon/Jolteon/Umbreon/Leafeon]', '#242434']]],
    ['8 20650 80894 4', 'Sealed', [['Evolving Skies Elite Trainer Box [Glaceon/Vaporeon/Sylveon/Espeon]', '#242443'], ['Evolving Skies Elite Trainer Box [Flareon/Jolteon/Umbreon/Leafeon]', '#242434']]],
    ['Gengar vmax JP', 'Cards', [['Gengar VMAX', '#002 · JP'], ['Gengar VMAX', '#020 · JP']]],
    ['Gengar VMAX sGG #020 JP', 'Cards', [['Gengar VMAX', '#020 · JP']]],
    ['Gengar VMAX JP sGG 002/019', 'Cards', [['Gengar VMAX', '#002 · JP']]],
    ['Gengar VMAX JP sGG 020/019', 'Cards', [['Gengar VMAX', '#020 · JP']]],
    ['593913', 'Cards', [['Gengar VMAX', '#002 · JP']]],
    ['593931', 'Cards', [['Gengar VMAX', '#020 · JP']]],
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
  for (const code of [403, 404]) {
    assert.equal((await visit('/settings?status=' + code)).status(), code)
  }
  assert.equal((await visit('/unlisted?status=503')).status(), 503)
  await visit('/settings?status=200&delay=450')
  assert.equal(await page.title(), 'network fixture')
  await visit('/settings?status=503')
  await page.waitForSelector('.settings-view')
  const start = Date.now()
  await visit('/settings?status=200&delay=3500')
  await page.waitForSelector('.settings-view')
  assert.ok(Date.now() - start < 3000)
  await page.evaluate(async () => {
    const prior = (await caches.keys()).find(k => k.startsWith('rarebox-shell-'))
    await (await caches.open(prior)).put('/assets/smoke-old.js', new Response('old build'))
  })
  upgrade = true
  await page.evaluate(async () => {
    const changed = new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, {once:true}))
    await (await navigator.serviceWorker.ready).update()
    await changed
  })
  assert.equal(await page.evaluate(async () => (await fetch('/assets/smoke-old.js')).text()), 'old build')
  await visit('/search')
  await page.waitForSelector('.search-input')
  await stopServer()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.search-input')
  await checkCases()
  const chart = await page.evaluate(async () => {
    const cache = await caches.open('rarebox-shell-smoke-next')
    const chunk = (await cache.keys()).find(req => req.url.includes('vue3-apexcharts'))
    return chunk && (await fetch(chunk)).ok
  })
  assert.equal(chart, true, 'lazy chart chunk available in installed app')
  console.log('PASS cold, healthy, 403/404, transient and delayed routes, previous shell and offline chart chunk')
  assert.deepEqual(errors, [])
  console.log('PASS offline PWA reload preserves exact English, Japanese, Slab and Sealed matches after Enter')
} finally {
  await browser.close()
  await stopServer()
}
