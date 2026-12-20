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
  await page.setViewport({ width: 390, height: 520, isMobile: true, hasTouch: true })
  await page.evaluateOnNewDocument(() => localStorage.setItem('rarebox_card_db_ready', '1'))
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
        && rows.every(([name, number]) => [...document.querySelectorAll('.card-result')]
          .some(el => el.querySelector('.card-name')?.textContent === name && el.querySelector('.card-printing')?.textContent.includes(number))),
      { timeout: 20000 }, query, kind, wanted).catch(async err => {
        const detail = await page.evaluate(() => [document.querySelector('.search-input')?.value,
          document.querySelector('.type-button[aria-pressed=true]')?.textContent,
          document.querySelector('.search-meta')?.textContent,
          [...document.querySelectorAll('.card-result')].slice(0, 3).map(el => el.innerText)])
        throw new Error(query + ': ' + JSON.stringify(detail), { cause: err })
      })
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
