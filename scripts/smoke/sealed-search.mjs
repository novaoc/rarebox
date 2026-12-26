// Run with PUPPETEER_EXECUTABLE_PATH set. Uses the actual checked-in sealed catalogs.
import assert from 'node:assert/strict'
import puppeteer from 'puppeteer-core'
import { preview } from 'vite'

const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH
assert.ok(executablePath, 'Sealed search smoke requires PUPPETEER_EXECUTABLE_PATH')
const server = await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
const base = 'http://127.0.0.1:' + server.httpServer.address().port
const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
try {
  for (const width of [390, 1280]) {
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.setViewport({ width, height: 900, isMobile: width < 500, hasTouch: width < 500 })
    await page.evaluateOnNewDocument(() => localStorage.setItem('rarebox_card_db_ready', '1'))
    await page.setRequestInterception(true)
    page.on('request', req => req.url().startsWith(base + '/') || req.url().startsWith('data:') ? req.continue() : req.abort())
    try {
      const cases = [
        ['Riftbound Origins sealed boxes', ['Origins - Booster Display', 'Origins - Booster Display Case'], null],
        ['Riftbound', ['Origins - Booster Display']],
        ['Riftbound OGN booster box', ['Origins - Booster Display']],
        ['Origins booster box', ['Origins - Booster Display']],
        ['Riftbound Origins', ['Origins - Booster Display', 'Origins - Booster Display Case']],
        ['Riftbound Origins booster display case', ['Origins - Booster Display Case'], 'sealed', ['Origins - Booster Display']],
        ['Terastal Festival of Japanese Pokemon', ['Terastal Fest ex Booster Box (JP)']],
        ['Mega Evolution booster box in hands', ['Mega Evolution Booster Box', 'Mega Evolution Enhanced Booster Box']],
        ['Riftbound worlds signed bundle', ['T1 Worlds Champion Signature Edition Bundle'], null],
        ['T1 signature', ['T1 Worlds Champion Signature Edition Bundle'], null],
        ['Magic Spider Man collector booster box', ["Marvel's Spider-Man - Collector Booster Display"]],
        ['Yu-Gi-Oh! Quarter Century Stampede booster box', ['Quarter Century Stampede Booster Box']],
        ['Lorcana The First Chapter booster box', ['Disney Lorcana: The First Chapter Booster Box']],
        ['Lorcana The First Chapter booster box case', ['Disney Lorcana: The First Chapter Booster Box Case'], 'sealed', ['Disney Lorcana: The First Chapter Booster Box']],
        ['ST28 Yamato display', ['Starter Deck 28: GREEN/YELLOW Yamato Display'], null, ['Starter Deck 28: GREEN/YELLOW Yamato']],
        ['One Piece OP10 Royal Blood booster box case', ['Royal Blood Booster Box Case'], 'sealed', ['Royal Blood Booster Box']],
        ['Costco Evolving Skies ETB tin', ['Costco Pokemon TCG 2-Pack: Evolving Skies Elite Trainer Box (Vaporeon, Espeon, Glaceon & Sylveon) + Galarian Slowbro V Tin'], 'sealed', ['Evolving Skies Elite Trainer Box [Glaceon/Vaporeon/Sylveon/Espeon]']],
        ['820650808944', ['Evolving Skies Elite Trainer Box [Glaceon/Vaporeon/Sylveon/Espeon]', 'Evolving Skies Elite Trainer Box [Flareon/Jolteon/Umbreon/Leafeon]'], null],
        ['8 20650 80894 4', ['Evolving Skies Elite Trainer Box [Glaceon/Vaporeon/Sylveon/Espeon]', 'Evolving Skies Elite Trainer Box [Flareon/Jolteon/Umbreon/Leafeon]'], null],
      ]
      for (const [query, expected, kind = 'sealed', excluded = []] of cases) {
        await page.goto(base + '/search' + (kind ? '?add=' + kind : ''), { waitUntil: 'domcontentloaded' })
        await page.waitForSelector('.search-input')
        await page.type('.search-input', query)
        await page.keyboard.press('Enter')
        await page.waitForFunction((wanted, q) => document.querySelector('.search-meta')?.textContent.includes(q)
          && wanted.every(name => [...document.querySelectorAll('.card-name')].some(el => el.textContent === name)),
        { timeout: 15000 }, expected, query)
        const found = await page.$$eval('.card-name', elems => elems.map(el => el.textContent))
        for (const name of excluded) assert.ok(!found.includes(name), query)
        if (query === 'Riftbound Origins sealed boxes') assert.deepEqual(found.slice(0, 2), expected)
        assert.equal(await page.$eval('.type-button[aria-pressed=true]', el => el.textContent), 'Sealed')
        if (query === 'Riftbound') {
          const next = await page.waitForSelector('.pagination button:last-child')
          await next.click()
          await page.waitForFunction(() => document.querySelector('.pagination span')?.textContent.includes('Page 2'))
          assert.ok((await page.$$eval('.card-name', elems => elems.map(el => el.textContent))).some(name => !found.includes(name)))
        }
        if (query === 'Origins booster box') assert.equal(found[0], 'Origins - Booster Display')
        console.log(`PASS ${width}px typed “${query}”`)
      }
      assert.deepEqual(errors, [])
    } finally { await page.close() }
  }
} finally {
  await browser.close()
  await new Promise(resolve => server.httpServer.close(resolve))
}
