// Synthetic, production-shaped Binder shelf rail regression; no provider writes.
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import puppeteer from 'puppeteer-core'

const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH
assert(executablePath, 'Set PUPPETEER_EXECUTABLE_PATH to run Binder rail smoke')
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
let browser
try {
  await server.listen()
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port
  browser = await puppeteer.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  const page = await browser.newPage()
  page.setDefaultTimeout(10000)
  await page.setBypassServiceWorker(true)
  await page.setRequestInterception(true)
  page.on('request', req => {
    const url = new URL(req.url())
    if (url.origin === origin || url.protocol === 'data:') return req.continue()
    return req.respond({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '{}' })
  })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.evaluateOnNewDocument(() => {
    if (location.protocol !== 'http:') return
    localStorage.setItem('rarebox_card_db_ready', '1')
    localStorage.setItem('rarebox_workspace_v1', JSON.stringify({ role: 'collector' }))
  })
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true })
  await page.goto(origin, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.querySelector('#app').__vue_app__?.config.globalProperties.$pinia._s.get('portfolio')?.initialized)
  await page.evaluate(async () => {
    const store = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('portfolio')
    for (let n = 1; n <= 9; n++) {
      const label = n === 9 ? 'Very long example shelf with unopened products and several words' : 'Example collection shelf ' + n
      const shelf = store.createPortfolio(label)
      store.addItem(shelf.id, { name: 'Example box ' + n, type: 'sealed', quantity: n, currentValue: 12 })
    }
    await store.persistNow()
  })
  await page.waitForSelector('.shelf-chips .shelf-chip:last-child', { visible: true })
  const devtools = await page.createCDPSession()
  // Use Chromium's real env(safe-area-inset-top) simulation, not a fixed CSS top.
  async function setInsets(top) {
    await devtools.send('Emulation.setSafeAreaInsetsOverride', {
      insets: { top, topMax: top, left: 0, right: 0, bottom: 0 },
    })
  }
  const settle = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
  const boxes = () => page.evaluate(() => {
    const toBox = e => {
      const r = e.getBoundingClientRect()
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height }
    }
    const h = document.querySelector('.topbar')
    const rail = document.querySelector('.shelf-picker') || document.querySelector('.shelf-chips')
    const scroll = document.querySelector('.shelf-chips')
    return {
      header: toBox(h), rail: toBox(rail), scroller: toBox(scroll), left: scroll.scrollLeft,
      maxScroll: scroll.scrollWidth - scroll.clientWidth, globalWidth: document.documentElement.scrollWidth,
      top: scrollY, railPosition: getComputedStyle(rail).position,
    }
  })
  for (const [width, inset] of [[280, 20], [390, 47], [430, 59]]) {
    await page.setViewport({ width, height: 844, isMobile: true, hasTouch: true })
    await setInsets(inset)
    await page.evaluate(() => {
      window.scrollTo(0, 0)
      document.querySelector('.shelf-chips').scrollLeft = 0
    })
    await settle()
    const start = await boxes()
    assert.ok(start.rail.top > start.header.bottom, 'starts in flow')
    assert.ok(start.maxScroll > 200, 'fixture horizontally overflows only the scroller')
    assert.ok(start.globalWidth <= width + 1, 'page itself does not horizontally scroll')
    assert.equal(start.header.height, 56 + inset, 'safe-area inset should be real on this viewport')
    const overlapY = Math.round(start.rail.top - start.header.bottom + start.rail.height / 2)
    await page.evaluate(y => window.scrollTo(0, y), overlapY)
    await settle()
    const overlap = await boxes()
    assert.ok(Math.abs(overlap.rail.top - overlap.header.bottom) < 1, 'rail visible at the former clipping point')
    await page.evaluate(() => window.scrollTo(0, 340))
    await settle()
    const scrolled = await boxes()
    console.log(width, 'safe inset', inset, 'header bottom', scrolled.header.bottom, 'scrolled rail top', scrolled.rail.top)
    assert.ok(Math.abs(scrolled.rail.top - scrolled.header.bottom) < 1, 'rail sticks directly below the header')
    assert.equal(scrolled.railPosition, 'sticky')
    const hit = await page.evaluate(() => {
      const first = document.querySelector('.shelf-chip')
      const r = first.getBoundingClientRect()
      return document.elementFromPoint(r.left + 10, r.top + 10)?.closest('.shelf-chip') === first
    })
    assert.ok(hit, 'header does not conceal the first chip')
    const x = Math.round(scrolled.scroller.right - 22)
    const y = Math.round(scrolled.scroller.top + 25)
    await page.touchscreen.touchStart(x, y)
    for (const distance of [20,40,68,100,140]) await page.touchscreen.touchMove(x-distance, y)
    await page.touchscreen.touchEnd()
    await page.waitForFunction(() => document.querySelector('.shelf-chips').scrollLeft > 20)
    // Keyboard reaches later buttons and scrolls horizontally without dropping focus.
    await page.focus('.shelf-chip')
    const count = (await page.$$('.shelf-chip')).length
    for (let i = 1; i < count; i++) await page.keyboard.press('Tab')
    await settle()
    const focused = await page.evaluate(() => {
      const last = document.querySelector('.shelf-chip:last-child')
      const scroll = last.parentElement
      const r = last.getBoundingClientRect()
      const viewport = scroll.getBoundingClientRect()
      return {
        last: document.activeElement === last,
        indicator: last.matches(':focus-visible') && getComputedStyle(last).outlineStyle !== 'none',
        name: last.textContent.trim(),
        inside: r.left >= viewport.left - 1 && r.right <= viewport.right + 1,
        bounds: [r.left, r.right, viewport.left, viewport.right, scroll.scrollLeft, scroll.scrollWidth - scroll.clientWidth],
        top: r.top, bottom: document.querySelector('.topbar').getBoundingClientRect().bottom,
      }
    })
    assert.ok(focused.last && focused.indicator && focused.inside && focused.top >= focused.bottom, JSON.stringify(focused))
    assert.match(focused.name, /unopened products/)
    await page.keyboard.press('Enter')
    assert.equal(await page.$eval('.shelf-chip:last-child', e => e.getAttribute('aria-pressed')), 'true')
    assert.equal(await page.$eval('.hero-label', e => e.textContent.trim()), focused.name)
    await page.keyboard.press('Enter')
    assert.equal(await page.$eval('.shelf-chip:first-child', e => e.getAttribute('aria-pressed')), 'true')
  }
  await page.setViewport({ width: 1280, height: 600, isMobile: false, hasTouch: false })
  await setInsets(0)
  await page.waitForSelector('.shelf-chips')
  await page.evaluate(() => window.scrollTo(0, 0))
  await settle()
  const desktopStart = await boxes()
  await page.evaluate(() => window.scrollTo(0, 240))
  await settle()
  const desktop = await boxes()
  assert.equal(desktop.railPosition, 'static')
  assert.ok(desktop.top > 0 && Math.abs(desktopStart.rail.top - desktop.rail.top - desktop.top) < 1, 'desktop still scrolls in normal flow')
  assert.ok(desktop.globalWidth <= 1281, 'desktop layout still fits')
  assert.deepEqual(errors, [])
  console.log('Binder rail: 280/390/430px inset geometry, touch and keyboard; desktop remains static')
} finally {
  await browser?.close()
  await server.close()
}
