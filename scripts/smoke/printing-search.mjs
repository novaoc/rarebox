// Real /search input, deterministic upstream responses. No live API or
// paid collection fixtures. Exercise both exact and absent printing routes.
import assert from 'node:assert/strict'
import puppeteer from 'puppeteer-core'
import { preview } from 'vite'

const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH
assert.ok(executablePath, 'Printing search smoke requires PUPPETEER_EXECUTABLE_PATH')
const server = await preview({
  build: process.env.RAREBOX_TEST_DIST ? { outDir: process.env.RAREBOX_TEST_DIST } : undefined,
  preview: { host: '127.0.0.1', port: 0 }, logLevel: 'error',
})
const base = 'http://127.0.0.1:' + server.httpServer.address().port
const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
const title = 'The Lord of the Rings: Tales of Middle-earth'
const set = 'Legend of Blue Eyes White Dragon'
const lotusPrints = [
  ['lea', 'Limited Edition Alpha', '232', null],
  ['leb', 'Limited Edition Beta', '233', '100.00'],
  ['2ed', 'Unlimited Edition', '233', '22.00'],
].map(([code, name, number, price]) => ({
  id: 'lotus-' + code, set: code, set_name: name, collector_number: number,
  name: 'Black Lotus', lang: 'en', finishes: ['nonfoil'], prices: { usd: price },
}))
const ygoRows = [{
  id: 89631139, name: 'Blue-Eyes White Dragon', card_prices: [{ tcgplayer_price: '0.01' }],
  card_sets: [
    { set_name: 'Another Set', set_code: 'ABC-100', set_rarity: 'Common' },
    { set_name: set, set_code: 'LOB-001', set_rarity: 'Ultra Rare', set_price: '2' },
    { set_name: set, set_code: 'LOB-EN001', set_rarity: 'Ultra Rare', set_price: '3' },
    { set_name: set, set_code: 'LOB-EN001', set_rarity: 'Starlight Rare', set_price: '4' },
  ],
}]
const armedDragon = { id: 980973, name: 'Armed Dragon LV3', card_sets: [
  { set_name: 'Dark Revelation Volume 3', set_code: 'DR3-EN013', set_rarity: 'Common' },
  { set_name: 'Dragunity Legion Structure Deck', set_code: 'SDDL-EN018', set_rarity: 'Common' },
  { set_name: 'Maze of Muertos', set_code: 'MZMU-EN063', set_rarity: 'Secret Rare' },
] }
function respond(req) {
  const url = new URL(req.url())
  const json = data => req.respond({ status: 200, contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(data) })
  if (url.origin === base && url.pathname === '/ygo-prices.json') {
    return json({ stamp: new Date().toISOString(), market: {
      'legend-of-blue-eyes-white-dragon|LOB-EN001|ultra-rare': 36,
      'legend-of-blue-eyes-white-dragon|LOB-EN001|starlight-rare': 0,
      'dark-revelation-volume-3|DR3-EN013|common': 1.65,
      'dragunity-legion-structure-deck|SDDL-EN018|common': .50,
      'maze-of-muertos|MZMU-EN063|secret-rare': 2.50,
    } })
  }
  if (url.origin === base || url.protocol === 'data:') return req.continue()
  if (url.hostname === 'api.lorcast.com') {
    const chapter = { code: '1', name: 'The First Chapter' }
    const rows = ['42', '207'].map(number => ({
      id: number === '42' ? 'crd_04bca46a8e2d4e9ba0fbdbfc6c99e51e' : 'crd_cbc18e77d7ec4d50bf19650a9a559686',
      rarity: number === '42' ? 'Legendary' : 'Enchanted', name: 'Elsa', version: 'Spirit of Winter', collector_number: number,
      set: chapter, prices: { usd: number === '42' ? '0.00' : null, usd_foil: '54.12' },
    }))
    if (url.pathname === '/v0/sets') return json({ results: [chapter] })
    if (url.pathname === '/v0/sets/1/cards') return json(rows)
    if (url.pathname === '/v0/sets/9/cards') return json([{ ...rows[0],
      id: 'crd_096f0a6be34a4134aaa682c768cceeec', collector_number: '43', set: { code: '9', name: 'Fabled' },
    }])
    if (/enchanted/i.test(url.searchParams.get('q'))) return json({ results: [] })
    if (/elsa/i.test(url.searchParams.get('q'))) return json({ results: rows })
  }
  if (url.hostname === 'api.scryfall.com') {
    if (url.pathname === '/sets') return json({ data: [{ code: 'ltr', name: title, set_type: 'expansion', card_count: 400 }] })
    // Reproduce the production failure: the broad provider can return an
    // Unlimited printing for the natural Alpha query. The exact lane must not.
    if (url.pathname === '/cards/search') {
      const query = url.searchParams.get('q') || ''
      const exact = lotusPrints.find(card => query === 'set:' + card.set + ' game:paper')
      if (exact) return json({ data: [exact], has_more: false })
      if (/^black lotus alpha$/i.test(query)) return json({ data: [lotusPrints[2]], total_cards: 1 })
      if (/^black lotus$/i.test(query)) return json({ data: lotusPrints, total_cards: lotusPrints.length })
    }
    if (url.pathname === '/cards/ltr/246') return json({ id: 'ring-printing', set: 'ltr', set_name: title, lang: 'en',
      collector_number: '246', name: 'The One Ring', finishes: ['nonfoil', 'foil'], prices: { usd: '0.00', usd_foil: '99.99' } })
  }
  if (url.hostname === 'db.ygoprodeck.com') {
    if (url.pathname.endsWith('/cardsets.php')) return json([{ set_name: set, set_code: 'LOB', num_of_cards: 126, tcg_date: '2002-03-08' },
      { set_name: 'Dark Revelation Volume 3', set_code: 'DR3', num_of_cards: 250, tcg_date: '2007-11-14' }])
    if (url.searchParams.get('cardset') === 'Dark Revelation Volume 3' || /^armed dragon lv3$/i.test(url.searchParams.get('fname') || '') || url.searchParams.get('id') === '980973') {
      return json({ data: [armedDragon] })
    }
    if (url.searchParams.get('cardset') === set || url.searchParams.get('fname') === 'blue-eyes white dragon') {
      return json({ data: ygoRows })
    }
  }
  return req.abort()
}
try {
  for (const width of [390, 1280]) {
    const page = await browser.newPage()
    try {
      const errors = []
      page.on('pageerror', error => errors.push(error.message))
      await page.setViewport({ width, height: 900, isMobile: width < 500, hasTouch: width < 500 })
      await page.evaluateOnNewDocument(() => localStorage.setItem('rarebox_card_db_ready', '1'))
      // Requests from a service worker bypass the replay below.
      await page.setBypassServiceWorker(true)
      await page.setRequestInterception(true)
      page.on('request', respond)
      await page.goto(base + '/search', { waitUntil: 'domcontentloaded' })
      await page.waitForSelector('.search-input')
      const check = async (query, expected, kind = 'Cards') => {
        await page.type('.search-input', query)
        await page.keyboard.press('Enter')
        await page.waitForFunction(q => document.querySelector('.search-meta')?.textContent.includes(q),
          { timeout: 12000 }, query)
        const rows = await page.$$eval('.card-result', cards => cards.map(card => card.innerText))
        assert.equal(await page.$eval('.type-button[aria-pressed=true]', el => el.textContent), kind, query)
        if (kind === 'Slabs') assert.equal(await page.$('.card-price'), null, 'No raw market price in slab results')
        assert.equal(rows.length, expected.length, query)
        for (const terms of expected) {
          assert.ok(rows.some(row => terms.every(term => row.includes(term))), query + ': ' + rows)
        }
        await page.click('.search-clear')
      }
      await check('Black Lotus Alpha', [['Black Lotus', 'Limited Edition Alpha', '#232', 'No price']])
      await check('Black Lotus Alpha #233', [])
      await check('MTG Black Lotus Beta', [['Black Lotus', 'Limited Edition Beta', '#233', '$100.00']])
      await check('Black Lotus Unlimited', [['Black Lotus', 'Unlimited Edition', '#233', '$22.00']])
      await check('Black Lotus', [
        ['Limited Edition Alpha', '#232', 'No price'],
        ['Limited Edition Beta', '#233', '$100.00'],
        ['Unlimited Edition', '#233', '$22.00'],
      ])
      await check('The One Ring LTR #246', [['The One Ring', '#246', '$0.00']])
      await check('MTG LTR-246 foil', [['The One Ring', '#246', '$99.99']])
      await check('the one ring LTR #246 foil mtg', [['The One Ring', '#246', 'foil', '$99.99']])
      await check('LTR 246 etched', [])
      await check('Wrong Name LTR 246', [])
      await check('LTR 999', [])
      await check('LOB-001', [['Blue-Eyes White Dragon', '#LOB-001', 'No price']])
      await check('Yu-Gi-Oh! Blue Eyes White Dragon LOB-EN001', [
        ['#LOB-EN001', 'Ultra Rare', '$36.00'], ['#LOB-EN001', 'Rare', '$0.00'],
      ])
      await check('Blue-Eyes White Dragon LOB-EN001 Starlight Rare', [['#LOB-EN001', 'Starlight Rare', '$0.00']])
      await check('Blue-Eyes White Dragon LOB-EN001 Starlight', [['#LOB-EN001', 'Starlight Rare', '$0.00']])
      await check('Blue-Eyes White Dragon LOB EN001 Starlight', [['#LOB-EN001', 'Starlight Rare', '$0.00']])
      await check('Blue-Eyes White Dragon LOB EN001 Starlight YGO', [['#LOB-EN001', 'Starlight Rare', '$0.00']])
      await check('Blue-Eyes White Dragon LOB EN999 Starlight', [])
      await check('BEWD LOB-EN001 Ultra', [['#LOB-EN001', 'Ultra Rare', '$36.00']])
      await check('BEWD LOB-EN001 Secret', [])
      await check('Blue-Eyes White Dragon LOB-EN001 Ultra Rare', [['#LOB-EN001', 'Ultra Rare', '$36.00']])
      await check('Blue-Eyes White Dragon LOB-EN001 Secret Rare', [])
      await check('YGO 980973', [['#DR3-EN013', 'Common', '$1.65'], ['#SDDL-EN018', 'Common', '$0.50'], ['#MZMU-EN063', 'Secret Rare', '$2.50']])
      await check('YGO Armed Dragon LV3 Common', [['#DR3-EN013', 'Common', '$1.65'], ['#SDDL-EN018', 'Common', '$0.50']])
      await check('YGO Armed Dragon LV3 Secret Rare', [['#MZMU-EN063', 'Secret Rare', '$2.50']])
      await check('YGO Armed Dragon LV3 DR3-EN013 Common', [['#DR3-EN013', 'Common', '$1.65']])
      await check('YGO Armed Dragon LV3 DR3-EN999 Common', [])
      await check('BEWD', [['#ABC-100'], ['#LOB-001'], ['#LOB-EN001', '$36.00'], ['#LOB-EN001', '$0.00']])
      await check('Elsa Spirit of Winter Enchanted', [['Elsa', 'The First Chapter', '#207', 'Enchanted', 'foil', '$54.12']])
      await check('Elsa Spirit of Winter Enchanted foil', [['#207', 'Enchanted', 'foil', '$54.12']])
      await check('Elsa Spirit of Winter Enchanted nonfoil', [])
      await check('Elsa Spirit of Winter #42 Enchanted', [])
      await check('Elsa Spirit of Winter Enchanted JP', [])
      await check('Elsa The First Chapter #207', [['Elsa', '#207', 'Enchanted', 'foil', '$54.12']])
      await check('Lorcana 1 #42', [['Elsa', '#42', '$0.00']])
      await check('Disney Lorcana 1 #207', [['Elsa', '#207', 'foil', '$54.12']])
      await check('Lorcana Elsa #999', [])
      await check('Riftbound OGN-303', [['Overnumbered', '#303'], ['Signature', '#303']])
      await check('OGN-303*-298', [['Signature', '#303']])
      await check('Riftbound Ahri #303★', [['Signature', '#303']])
      await check('One Piece EN Ice Age OP-02 OP02-117', [['Ice Age', 'OP02-117']])
      await check('One Piece EN Ice Age OP-02 OP02-999', [])
      // Every supported game's actual slab search enters the same identity
      // pipeline, and must not show the raw guide or a neighboring edition.
      await check('Moonbreon ES #215 PSA 10', [['Umbreon VMAX', '#215', 'Choose grade']], 'Slabs')
      await check('Gengar VMAX JP sGG 020/019 PSA 10', [['Gengar VMAX', '#020 · JP', 'Choose grade']], 'Slabs')
      await check('MTG The One Ring LTR #246 foil PSA 10', [['The One Ring', '#246', 'foil', 'Choose grade']], 'Slabs')
      await check('YGO Armed Dragon LV3 DR3-EN013 Common PSA 10', [['Armed Dragon LV3', '#DR3-EN013', 'Common', 'Choose grade']], 'Slabs')
      await check('One Piece EN Ice Age OP-02 OP02-117 PSA 10', [['Ice Age', 'OP02-117', 'Choose grade']], 'Slabs')
      await check('Elsa Spirit of Winter Enchanted PSA 10', [['Elsa', '#207', 'Enchanted', 'Choose grade']], 'Slabs')
      await check('Teemo Origins #307* PSA 10', [['Teemo - Swift Scout (Signature)', '#307*', 'Choose grade']], 'Slabs')
      assert.deepEqual(errors, [])
      console.log('PASS ' + width + 'px all six TCG card/slab printing identities, aliases, missing and zero quotes')
    } finally { await page.close() }
  }
} finally {
  await browser.close()
  await new Promise(resolve => server.httpServer.close(resolve))
}
