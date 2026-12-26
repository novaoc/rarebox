// Run after npm run build. Use the production shell and real preview handler;
// only the public game feeds are fixtures, so expiry and network loss are repeatable.
import assert from 'node:assert/strict'
import puppeteer from 'puppeteer-core'
import { preview } from 'vite'
import { deckShareUrl, decodeDeck } from '../../src/utils/deckShare.js'
import played from '../../src/data/pokemonPlayedDeck.json' with { type: 'json' }

const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
const base = new URL(server.resolvedUrls.local[0]).origin
const browser = await puppeteer.launch({ executablePath: process.env.PUPPETEER_EXECUTABLE_PATH,
  headless: true, args: ['--no-sandbox', '--disable-background-networking'] })
const errors = []
const requests = []
const shortTargets = []
const shortLink = 'https://da.gd/deck-smoke'
const roles = ['rarebox_workspace_v1', 'rarebox_tcg_prefs', 'rarebox_card_db_ready', 'rarebox_decks', 'rarebox_booths']
const stamp = new Date().toISOString()
const pokes = played.cards.filter(card => !card.identityStatus)
const sets = [...new Set(pokes.map(c => c.setCode))].map(id => ({ id, name: id, total: 1 }))
const priceKeys = pokes.map(card => card.cardId)
const prices = Object.fromEntries(priceKeys.map((key, i) => [key, i === 0 ? 0 : 1.25]))
const variants = Object.fromEntries(priceKeys.map(k => [k, { normal: { market: prices[k] } }]))
const id = 'f7c854c4-1a13-4758-9470-92f2273c408d'
const mtg = { name: 'Lotus <&> "foil"', game: 'mtg', format: 'Commander', cards: [
  { cardId: id, name: 'Black Lotus', setCode: 'lea', number: '232', quantity: 2, priceVariant: 'foil' },
] }
const singles = {
  lorcana: { cardId: 'crd_' + 'a'.repeat(32), name: 'Elsa — Snow Queen', number: '41', setCode: '1', priceVariant: 'normal' },
  'one-piece': { cardId: 'OP01-001#sp', setCode: 'OP-01', name: 'Luffy (SP)', number: 'OP01-001' },
  yugioh: { cardId: 'ygo-12345', name: 'Test dragon', number: 'LOB-EN001', rarity: 'Ultra Rare', setName: 'Legend' },
  riftbound: { cardId: 'test-1', name: 'Fire Sprite', number: '001', setCode: 'OGN', tcgplayerId: '123456', priceVariant: 'normal' },
}
let unavailable = false
let stale = false
async function fresh(width = 390) {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  page.setDefaultTimeout(20000)
  await page.setViewport({ width, height: 850, isMobile: width < 600, hasTouch: width < 600 })
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', msg => { if (/^\[(vue error|App|unhandled rejection)/.test(msg.text())) errors.push(msg.text()) })
  await page.setRequestInterception(true)
  page.on('request', req => {
    const u = new URL(req.url())
    const json = value => req.respond({ status: 200, contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(value) })
    if (['xhr', 'fetch'].includes(req.resourceType())) {
      requests.push(u.host + u.pathname)
      if (req.headers().referer?.includes('?d=')) errors.push('Leaked deck referrer')
    }
    // Never publish a test snapshot. Simulate a malformed reply, a successful
    // retry, and an actual HTTP redirect to the exact submitted destination.
    if (u.host === 'da.gd' && u.pathname === '/shorten') {
      shortTargets.push(u.searchParams.get('url'))
      if (req.headers().referer) errors.push('Unexpected da.gd referrer')
      return req.respond({ status: 200, contentType: 'text/plain', headers: { 'Access-Control-Allow-Origin': '*' },
        body: shortTargets.length === 1 ? 'https://da.gd/invalid?bad' : shortLink })
    }
    if (u.host === 'da.gd' && u.pathname === '/coshorten/deck-smoke') {
      const target = shortTargets.at(-1)
      return req.respond({ status: 200, contentType: 'text/plain', headers: { 'Access-Control-Allow-Origin': '*' },
        body: shortTargets.length === 2 ? target.slice(0, -1) : target })
    }
    if (u.href === shortLink) return req.respond({ status: 302, headers: { location: shortTargets.at(-1) } })
    if (u.origin === base && u.pathname === '/en-prices.json') {
      return json({ schema: 2, stamp: stale ? '2020-01-01' : stamp, prices, variants })
    }
    if (u.origin === base && u.pathname === '/op-prices.json') {
      const market = { 'OP01-001|sp': 2.50, 'OP01-001|': 99 }
      return json({ market, stamp, prices: market })
    }
    if (u.origin === base && u.pathname === '/ygo-prices.json') {
      return json({ market: { 'legend|LOB-EN001|ultra-rare': 2.50 }, stamp, prices: {} })
    }
    if (u.origin === base && u.pathname === '/riftbound-prices.json') return json({ market: { 123456: { normal: 2.50 } }, stamp })
    if (u.host === 'api.lorcast.com') {
      if (u.pathname.endsWith('/sets')) return json({ results: [{ code: '1', name: 'The First Chapter' }] })
      return json({ results: [{ id: singles.lorcana.cardId, name: 'Elsa', version: 'Snow Queen',
        collector_number: '41', prices: { usd: '2.50', usd_foil: '90' }, lang: 'en' }] })
    }
    if (u.host === 'optcgapi.com') return json([{ card_set_id: 'OP01-001', card_name: 'Luffy (SP)', set_id: 'OP-01' }])
    if (u.host === 'db.ygoprodeck.com') return json({ data: [{ id: 12345, name: 'Test dragon',
      card_sets: [{ set_name: 'Legend', set_code: 'LOB-EN001', set_rarity: 'Ultra Rare' }], card_prices: [{ tcgplayer_price: '100' }] }] })
    if (u.host === 'api.riftcodex.com') {
      if (u.pathname === '/sets') return json({ items: [{ name: 'Origins', set_id: 'OGN' }] })
      return json({ total: 1, items: [{ id: 'test-1', name: 'Fire Sprite', collector_number: '001', tcgplayer_id: 123456,
        set: { set_id: 'OGN', label: 'Origins' } }] })
    }
    if (u.origin === base || ['data:', 'blob:'].includes(u.protocol)) return req.continue()
    if (u.host === 'raw.githubusercontent.com' && u.pathname.includes('/catalog/pokemon/')) {
      if (u.pathname.endsWith('/sets.json')) return json(sets)
      const set = u.pathname.split('/').at(-1).split('.')[0]
      return json(pokes.filter(c => c.setCode === set).map(c => ({ id: c.cardId, set: { id: set, name: set },
        name: c.name, number: c.number, image: '/favicon.svg' })))
    }
    if (u.host === 'api.scryfall.com' && !unavailable) {
      if (u.pathname === '/bulk-data') return json({ data: [{ type: 'oracle_cards', download_uri: 'https://api.scryfall.com/fixture' }] })
      const row = { id, name: 'Black Lotus', set: 'lea', lang: 'en', collector_number: '232',
        finishes: ['nonfoil', 'foil'], prices: { usd: '100', usd_foil: '23.45' } }
      return json(u.pathname === '/fixture' ? [row] : row)
    }
    return req.abort()
  })
  return page
}

const go = async (page, url) => page.goto(url, { waitUntil: 'domcontentloaded' })
const data = page => page.evaluate(keys => keys.map(k => localStorage.getItem(k)), roles)
const waitDeck = async page => {
  await page.waitForSelector('.shared .deck-card-row')
  await page.waitForFunction(() => !document.querySelector('.load-state .spinner'))
  assert.equal(await page.$('.loader-overlay'), null)
}
const shareButton = '.deck-builder-actions > .btn-primary'
const shorten = 'dialog[open] .shorten'
async function share(page, selector = shareButton, testShortLink = false) {
  await page.click(selector)
  const field = 'dialog[open] input[aria-label="Full deck link"]'
  await page.waitForSelector(field, { visible: true })
  const value = await page.$eval(field, el => el.value)
  // Exercise the copy button without overwriting the developer's system clipboard.
  await page.evaluate(() => {
    window.copiedDeck = null
    Object.defineProperty(navigator, 'clipboard', { configurable: true,
      value: { writeText: async url => { window.copiedDeck = url } } })
  })
  await page.click('dialog[open] .modal-footer .btn-primary')
  await page.waitForFunction(() => document.querySelector('dialog[open] .modal-footer .btn-primary')?.textContent === 'Copied!')
  assert.equal(await page.evaluate(() => window.copiedDeck), value)
  if (testShortLink) {
    assert.deepEqual(shortTargets, [])
    assert.match(await page.$eval('dialog[open]', el => el.innerText), /da\.gd/)
    // A malformed code or a valid code pointing to a truncated token must fail closed.
    for (const count of [1, 2]) {
      await page.click(shorten)
      await page.waitForSelector('dialog[open] [role=alert]')
      assert.equal(shortTargets.length, count)
      assert.equal(await page.$eval(field, el => el.value), value)
      assert.equal(await page.$('dialog[open] [aria-label="Short deck link"]'), null)
    }
    await page.click(shorten)
    const shortField = 'dialog[open] [aria-label="Short deck link"]'
    await page.waitForSelector(shortField)
    assert.deepEqual(shortTargets, [value, value, value])
    assert.equal(await page.$eval(shortField, el => el.value), shortLink)
    await page.click('dialog[open] .link-block + .link-block .btn-primary')
    assert.equal(await page.evaluate(() => window.copiedDeck), shortLink)
    assert.equal(await page.$eval(field, el => el.value), value)
  }
  await page.click('dialog[open] .modal-header button')
  return value
}
async function checkNoShelf(page) {
  assert.equal(await page.evaluate(async () => {
    const db = await new Promise((ok, fail) => {
      const req = indexedDB.open('Rarebox')
      req.onsuccess = () => ok(req.result)
      req.onerror = () => fail(req.error)
    })
    const req = db.transaction('state').objectStore('state').get('app_state')
    const exists = await new Promise(ok => { req.onsuccess = () => ok(!!req.result) })
    db.close()
    return exists
  }), false)
}

try {
  const source = await fresh(1280)
  await go(source, base + '/decks/meta')
  await source.waitForSelector('.meta-card')
  const url = await share(source, '.meta-card-actions > button:nth-child(3)')
  assert.deepEqual(url, await deckShareUrl(played, base))
  assert.equal((await data(source))[3], null)
  // Exercise the other Share button from a custom local deck.
  await go(source, base + '/decks')
  await source.waitForSelector('.deck-header-actions button')
  await source.click('.deck-header-actions button')
  await source.waitForSelector('.modal-body input')
  await source.type('.modal-body input', 'My custom list')
  await source.click('.modal-footer .btn-primary')
  await source.waitForSelector('.search-input')
  await source.type('.search-input', 'Dreepy')
  await source.keyboard.press('Enter')
  await source.waitForSelector('.add-btn')
  await source.click('.add-btn')
  await source.click('[aria-label="Increase Dreepy"]')
  const custom = await decodeDeck(new URL(await share(source)).searchParams.get('d'))
  assert.equal(custom.name, 'My custom list')
  assert.equal(custom.cards[0].quantity, 2)
  assert.equal(custom.cards[0].name, 'Dreepy')
  assert.equal(custom.cards[0].price, null)
  await source.browserContext().close()
  const magicUrl = await deckShareUrl(mtg, base)
  for (const [href, title, summary] of [[url, played.name, '60 cards'], [magicUrl, 'Lotus &lt;&amp;&gt; &quot;foil&quot;', '2 cards']]) {
    const response = await fetch(href, { redirect: 'error', headers: { 'User-Agent': 'Discordbot/2.0' } })
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer')
    const html = await response.text()
    assert.ok(html.includes(`<title>${title} — Rarebox Deck Builder</title>`))
    assert.ok(html.includes(`property="og:title" content="${title}`))
    assert.ok(html.includes(`${summary} · View, price, edit`))
    assert.ok(html.includes('rel="canonical" href="' + href.replace(base, 'https://rarebox.io') + '"'))
    assert.ok(html.includes('src="/assets/'))
  }
  console.log('PASS custom and meta shares and two raw Discordbot responses with the built SPA')

  const page = await fresh()
  requests.length = 0
  const invalid = await go(page, base + '/decks/share?d=bad')
  assert.equal(invalid.status(), 400)
  await page.waitForSelector('.shared-deck [role=alert]')
  assert.deepEqual(await data(page), roles.map(() => null))
  assert.deepEqual(requests.filter(r => r.endsWith('.json') || r.includes('githubusercontent')), [])
  await go(page, url)
  await waitDeck(page)
  assert.equal((await page.$$('.deck-card-row')).length, 25)
  assert.match(await page.$eval('.coverage', e => e.innerText), /51 of 60/)
  assert.equal(await page.$eval('.pill-num', e => e.innerText), '$58.75')
  assert.equal(await page.$eval('.deck-card-price', e => e.innerText), '$0.00')
  assert.deepEqual(await data(page), roles.map(() => null))
  await checkNoShelf(page)
  assert.ok(requests.some(r => r.endsWith('/catalog/pokemon/sets.json')))
  assert.deepEqual(requests.filter(r => /scryfall|lorcast|ygo|one-piece|optcg|rift|jp-prices|op-prices/.test(r)), [])
  await page.waitForFunction(() => navigator.serviceWorker.controller)
  await page.setOfflineMode(true)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await waitDeck(page)
  assert.match(await page.$eval('.coverage', e => e.innerText), /51 of 60/)
  await page.click(shareButton)
  await page.waitForSelector(shorten + ':disabled')
  assert.equal(await page.$eval('dialog[open] input', el => el.value), url)
  await page.setOfflineMode(false)
  await page.waitForSelector(shorten + ':enabled')
  await page.click('dialog[open] .modal-header button')
  assert.deepEqual(shortTargets, [])
  await page.click('.edit-title')
  await page.$eval('.name-input', el => el.select())
  await page.keyboard.type('Revised deck')
  await page.keyboard.press('Enter')
  await page.click('[aria-label="Increase Dreepy"]')
  await page.click('[aria-label="Remove Drakloak"]')
  await page.type('.search-input', 'Drakloak')
  await page.keyboard.press('Enter')
  await page.waitForSelector('.add-btn')
  await page.click('.add-btn')
  const edited = await share(page, shareButton, true)
  assert.equal(await share(page), edited)
  assert.equal(shortTargets.length, 3)
  const copy = await decodeDeck(new URL(edited).searchParams.get('d'))
  assert.equal(copy.name, 'Revised deck')
  assert.equal(copy.cards.find(c => c.name === 'Dreepy').quantity, 5)
  assert.equal(copy.cards.find(c => c.name === 'Drakloak').quantity, 1)
  assert.equal(page.url(), url)
  assert.equal((await data(page))[3], null)
  await page.click('.save-draft')
  assert.equal(JSON.parse((await data(page))[3]).length, 1)
  assert.ok(await page.$eval('.save-draft', el => el.disabled))
  await page.reload({ waitUntil: 'domcontentloaded' })
  await waitDeck(page)
  assert.match(await page.$eval('.edit-title', el => el.innerText), /Dragapult/)
  assert.equal(JSON.parse((await data(page))[3]).length, 1)
  await checkNoShelf(page)
  // The dashboard itself requests the release calendar (sets.json). Only
  // individual set files count as re-downloading the Pokémon card catalog.
  const downloads = () => requests.filter(r => r.includes('/catalog/pokemon/sets/')).length
  assert.equal(downloads(), sets.length)
  await page.click('.shared-deck header a')
  await page.waitForSelector('button[data-role=collector]')
  await page.goBack()
  await waitDeck(page)
  await page.goForward()
  await page.waitForSelector('button[data-role=collector]')
  await page.click('button[data-role=collector]')
  await page.waitForSelector('.loader-overlay')
  await page.click('.loader-start')
  await page.waitForFunction(() => localStorage.getItem('rarebox_card_db_ready') === '1')
  assert.deepEqual(JSON.parse((await data(page))[1]), ['pokemon', 'mtg'])
  assert.equal(downloads(), sets.length)
  assert.ok(requests.some(r => r.includes('scryfall.com/bulk-data')))
  await page.browserContext().close()
  console.log('PASS cold editor, one-game cache, offline reload, edit/save/share, history and normal setup')

  const other = await fresh(280)
  stale = true
  await go(other, shortLink)
  await waitDeck(other)
  assert.equal(other.url(), edited)
  assert.equal((await other.$$('.deck-card-row')).length, copy.cards.length)
  assert.deepEqual(await decodeDeck(new URL(await share(other)).searchParams.get('d')), copy)
  assert.equal(shortTargets.length, 3)
  console.log('PASS opt-in shortening, offline, no auto-upload, invalid reply, retry, copy and lossless redirect')
  assert.match(await other.$eval('.edit-title', el => el.innerText), /Revised deck/)
  assert.equal(await other.$eval('.pill-num', e => e.innerText), '—')
  assert.equal(await other.evaluate(() => document.documentElement.scrollWidth), 280)
  assert.equal((await data(other))[3], null)
  await other.browserContext().close()
  console.log('PASS new snapshot in a clean 280px profile and expired price exclusion')

  for (const role of ['vendor', 'collector']) {
    const returning = await fresh(1280)
    await go(returning, base + '/favicon.svg')
    await returning.evaluate((keys, role) => {
      const values = [{ role }, ['one-piece'], 1, [{ id: 'old', name: 'Private', cards: [] }], [{ id: 'shop' }]]
      keys.forEach((k, i) => localStorage.setItem(k, JSON.stringify(values[i])))
    }, roles, role)
    const before = await data(returning)
    requests.length = 0
    unavailable = role === 'vendor'
    await go(returning, magicUrl)
    await waitDeck(returning)
    if (unavailable) {
      assert.equal(await returning.$eval('.pill-num', el => el.innerText), '—')
      assert.match(await returning.$eval('.deck-card-row', e => e.innerText), /Black Lotus/)
      unavailable = false
      await returning.click('.load-state button')
      await waitDeck(returning)
    }
    assert.equal(await returning.$eval('.pill-num', el => el.innerText), '$46.90')
    assert.deepEqual(await data(returning), before)
    assert.deepEqual(requests.filter(r => /optcg|op-prices|en-prices|pokemon/.test(r)), [])
    await checkNoShelf(returning)
    await returning.browserContext().close()
  }
  for (const [game, single] of Object.entries(singles)) {
    const device = await fresh()
    const shared = await deckShareUrl({ name: game, game, cards: [{ ...single, quantity: 3 }] }, base)
    requests.length = 0
    await go(device, shared)
    await waitDeck(device)
    assert.equal(await device.$eval('.pill-num', el => el.innerText), '$7.50', game)
    assert.equal(await share(device), shared)
    assert.deepEqual(await data(device), roles.map(() => null))
    assert.deepEqual(requests.filter(r => /pokemon|en-prices|scryfall/.test(r)), [])
    console.log('PASS ' + game + ' cold load, exact quote and re-share')
    await device.browserContext().close()
  }
  assert.deepEqual(errors, [])
  console.log('PASS collector/vendor preferences, exact foil over default, resilient failure and retry')
} finally {
  await browser.close()
  await server.close()
}
