import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { searchSealed } from '../../src/services/sealedIndex.js'

const previous = globalThis.fetch
const calls = []
globalThis.fetch = async route => {
  calls.push(route)
  assert.match(route, /^\/sealed-index\/[a-z-]+\.json$/)
  return new Response(await readFile(new URL('../../public' + route, import.meta.url)))
}
try {
  const ids = a => a.map(x=>x.id)
  for (const text of ['riftbound origins sealed boxes','origins booster box','RIFTBOUND Origins Booster Displays']) {
    const entries = await searchSealed(text, { games: ['riftbound'], limit: 12 })
    assert.equal(entries[0].id, '635368', text)
    assert.equal(entries[0].name, 'Origins - Booster Display')
    assert.ok(ids(entries).includes('635369'), text)
    assert.ok(!ids(entries).includes('635460') || text.includes('sealed boxes'), text)
    assert.ok(entries.every(x=>x.game==='riftbound'))
  }
  const explicit = await searchSealed('Riftbound Origins sealed boxes')
  assert.equal(explicit[0].id, '635368')
  assert.deepEqual([...new Set(calls)], ['/sealed-index/riftbound.json'], 'explicit game constrains the catalogue fetch')
  assert.deepEqual(ids(await searchSealed('riftbound origins booster display case')), ['635369'])
  assert.ok(!(await searchSealed('riftbound origins booster pack')).some(x=>x.id==='635368'))
  assert.deepEqual(await searchSealed('riftbound origins sealed boxes',{games:['pokemon']}),[])
  globalThis.fetch = async () => new Response('', { status: 503 })
  await assert.rejects(searchSealed('Lorcana booster box', { throwIfUnavailable: true }), /sealed_catalog_unavailable/)
  globalThis.fetch = async route => new Response(await readFile(new URL('../../public' + route, import.meta.url)))
  const found = async (query, mustHave, game, options) => {
    const results = await searchSealed(query, options)
    for (const id of mustHave) assert.ok(ids(results).includes(id), `${query} must contain ${id}: ${ids(results)}`)
    if (game) assert.ok(results.every(item => item.game === game))
    return results
  }
  const riftboundBrowse = await found('Riftbound', ['635368'], 'riftbound', { limit: Infinity })
  assert.ok(riftboundBrowse.length > 30)
  assert.equal((await found('Origins booster box', ['635368']))[0].id, '635368')
  assert.equal((await found('Riftbound OGN booster box', ['635368'], 'riftbound'))[0].id, '635368')
  assert.equal((await found('Riftbound Origins', ['635368', '635369'], 'riftbound'))[0].id, '635368')
  assert.equal((await found('Terastal Festival of Japanese Pokemon', ['603428', '603429'], 'pokemon'))[0]._lang, 'ja')
  for (const query of ['Mega Evolution booster box', 'Mega Evolution booster box in hands', 'ME01 booster box']) {
    const results = await found(query, ['644298', '644300'])
    assert.deepEqual(new Set(ids(results).slice(0, 2)), new Set(['644298', '644300']))
  }
  assert.deepEqual(ids(await searchSealed('OGN booster box')), ['635368', '635369'])
  assert.deepEqual(ids(await searchSealed('Riftbound worlds signed bundle')), ['716008'])
  assert.deepEqual(ids(await searchSealed('World Champion Signature Edition bundles')), ['716008'])
  assert.deepEqual(ids(await searchSealed('T1 signature')), ['716008'])
  assert.ok(ids(await searchSealed('T1 Worlds')).includes('716008'))
  await found('Magic Spider Man collector booster box', ['621110'], 'mtg')
  await found('Yu-Gi-Oh Quarter Century Stampede booster box', ['605103'], 'yugioh')
  await found('Yu-Gi-Oh! Quarter Century Stampede booster box', ['605103'], 'yugioh')
  const mini = await found('Blazing Dominion mini booster box', ['694069'], 'yugioh')
  assert.ok(!ids(mini).includes('678156'))
  const pokemon = await searchSealed('Phantasmal Flames Elite Trainer Box Case',{games:['pokemon']})
  assert.ok(ids(pokemon).includes('654170'))
  assert.ok(!ids(pokemon).includes('654136'))
} finally {
  globalThis.fetch=previous
}
console.log('PASS exact Riftbound sealed search wording, display/case ranking, and game scope')


// Run the public worker protocol against the same real snapshots. No synthetic
// prices or product rows. Browser smoke separately exercises an actual Worker.
const { createCatalogWorkerHandler } = await import('../../src/lib/search-engine/protocol.js')
const { exactSealedGuide } = await import('../../src/services/sealedIndex.js')
const { sealedSearchHistoryItem } = await import('../../src/utils/searchHistory.js')
const OriginalWorker = globalThis.Worker
let transferred = 0
globalThis.Worker = class extends EventTarget {
  constructor() {
    super()
    this.handle = createCatalogWorkerHandler(data => queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', { data }))))
  }
  postMessage(message) {
    if (message.action === 'initialize') {
      assert.ok(message.records.every(row => !('price' in row) && !('priceStamp' in row) && !('_lang' in row)))
      transferred += message.records.length
    }
    queueMicrotask(() => this.handle(message))
  }
  terminate() {}
}
try {
  const ids = rows => rows.map(row => row.id)
  const exact = [
    ['10196214124810', '654170'],
    ['0196 2141 2481 3', '654136'],
    ['MTG JP Final Fantasy collector display', '628315'],
    ['Riftbound Origins single booster box', '635368'],
    ['One Piece OP10 royalty blood booster box case', '586673'],
    ['MTG Final Fantasy JP Basic Booster Display', '673083'],
    ['ST28 Yamato display', '627680'],
    ['One Piece ST28 Yamato starter display', '627680'],
    ['One Piece ST-28 Yamato starter displays', '627680'],
    ['One Piece ST09 Yamato starter display case', '502980'],
    ['Riftbound OGN Viktor champion deck display', '635373'],
  ]
  for (const [needle, id] of exact) assert.deepEqual(ids(await searchSealed(needle)), [id], needle)
  // Publisher titles may contain several format words and tokens that
  // happen to be game aliases. A complete label stays an exact SKU.
  const mtgJapaneseTitle = 'Secret Lair x FINAL FANTASY: Weapons - JP Rainbow Foil Edition'
  const literal = [
    ['Costco Pokemon TCG 2-Pack: Evolving Skies Elite Trainer Box (Jolteon, Flareon, Umbreon & Leafeon) + Mew V Tin', 'pokemon', '738012'],
    ['Special DON!! Card Pack DP-12', 'one-piece', '737871'],
    ['Secrets of Strixhaven 60-Card Theme Deck Display', 'mtg', '675581'],
    ["Magic Ruler Booster Box [Unlimited Edition North American English]", 'yugioh', '57173'],
    ['Paradox Rift Elite Trainer Boxes [Set of 2]', 'pokemon', '512834'],
    ['Theros Beyond Death - Collector Booster Pack Display', 'mtg', '202302'],
    ['2025 World Championship Deck: Yuyu Okita (JP Raging Bolt)', 'pokemon', '696638'],
    ['Trainer Battle Deck - Misty of Cerulean City Gym (JP Pokemon Center Exclusive)', 'pokemon', '272000'],
    [mtgJapaneseTitle, 'mtg', '637476'],
  ]
  for (const [needle, game, id] of literal)
    assert.deepEqual(ids(await searchSealed(needle, { games: [game] })), [id], needle)
  const ambiguousLiteral = literal[3][0]
  assert.deepEqual(ids(await searchSealed(ambiguousLiteral)), ['57173'])
  assert.deepEqual(ids(await searchSealed(ambiguousLiteral, { games: ['mtg'] })), [])
  assert.deepEqual(ids(await searchSealed('MTG ' + ambiguousLiteral)), [])
  assert.deepEqual(ids(await searchSealed('MTG EN ' + mtgJapaneseTitle)), [])
  const bundleQueries = ['Costco Evolving Skies ETB tin', 'Evolving Skies Elite Trainer Box and Tin Bundle']
  const catalogBundles = JSON.parse(await readFile(new URL('../../public/sealed-index/pokemon.json', import.meta.url))).rows
    .filter(row => /Costco.*Evolving Skies Elite Trainer Box.*Tin/i.test(row[1]))
  assert.ok(catalogBundles.length >= 12)
  for (const query of bundleQueries) {
    const items = await searchSealed(query, { limit: Infinity })
    assert.deepEqual(ids(items).sort(), catalogBundles.map(row => String(row[0])).sort(), query)
    assert.ok(items.every(item => item.set === 'Miscellaneous Cards & Products'))
    assert.ok(!items.some(item => ['242434', '242443'].includes(item.id)))
  }
  // SKU 610741 no longer exists in TCGCSV's current catalogue. Do not
  // alias any of its twelve separately identified modern entries to it.
  assert.ok((await searchSealed('610741')).every(item => item.id === '610741'))
  assert.deepEqual(ids(await searchSealed('737995')), ['737995'])
  for (const query of ['820650808944', '8 20650 80894 4', '0820650808944']) {
    const items = await searchSealed(query)
    assert.deepEqual(ids(items).sort(), ['242434', '242443'])
    assert.ok(items.every(item => item.set === 'SWSH07: Evolving Skies'))
  }
  assert.deepEqual(await searchSealed('820650808945'), [])
  assert.deepEqual(await searchSealed('MTG 820650808944'), [])
  assert.deepEqual(await searchSealed('JP 820650808944'), [])
  assert.ok(transferred >= 86, 'the browser protocol must be exercised')
  const [japanese] = await searchSealed('MTG Final Fantasy JP Basic Booster Display')
  assert.equal(japanese.upc, '195166301167')
  assert.equal(japanese.catalogLanguage, 'ja')
  const guide = await exactSealedGuide({ game: 'mtg', sku: japanese.id, lang: 'en' })
  assert.equal(japanese.price, guide.price, 'hydrate the exact dated original row')
  assert.equal(japanese.priceStamp, guide.priceStamp)
  assert.deepEqual(sealedSearchHistoryItem(japanese), { type: 'sealed', game: 'mtg', _lang: 'en', tcgplayerId: '673083' })
  assert.deepEqual(ids(await searchSealed('One Piece English Japanese ST28 Yamato starter display')), [])
  assert.deepEqual(ids(await searchSealed('One Piece ST28 Yamato booster case')), [])
  assert.deepEqual(ids(await searchSealed('MTG Final Fantasy EN Basic Booster Display')), [])
  assert.deepEqual(ids(await searchSealed('10196214124810', { games: ['mtg'] })), [])
  assert.deepEqual(ids(await searchSealed('Riftbound OGN booster box')), ['635368', '635369'])
  assert.equal((await searchSealed('Riftbound Origins'))[0]?.id, '635368')
  assert.equal((await searchSealed('Riftbound', { limit: Infinity })).length, 86)
  assert.deepEqual(ids(await searchSealed('Mega Evolution booster box')), ['644298', '644300'])
  const abort = new AbortController()
  abort.abort()
  await assert.rejects(searchSealed('Riftbound Origins', { signal: abort.signal }), { name: 'AbortError' })

  // Language is an explicit product attribute; a shared UPC is not enough
  // to choose one SKU automatically across languages. Conflicting source
  // rows for the same SKU are not accepted for price hydration.
  const { searchSealed: duplicateFixture } = await import('../../src/services/sealedIndex.js?shared-barcode-eval')
  globalThis.fetch = async () => Response.json({
    stamp: '2026-12-16T20:06:25Z',
    rows: [[89001, 'Synthetic Booster Display (English)', 'Fixture', '0196214124813', 0],
      [89002, 'Synthetic Booster Display (Japanese)', 'Fixture', '0196214124813', 2.50],
      [89003, 'Conflicting Booster Display (Japanese)', 'Fixture', '0196214124813', 3],
      [89003, 'Conflicting Booster Display (English)', 'Fixture', '0196214124813', 9]],
  })
  assert.deepEqual(ids(await duplicateFixture('0196 2141 2481 3', { games: ['mtg'] })), ['89001', '89002'])
  const quotes = rows => rows.map(row => [row.id, row.price])
  assert.deepEqual(quotes(await duplicateFixture('MTG JP 0196 2141 2481 3')), [['89002', 2.50]])
  assert.deepEqual(quotes(await duplicateFixture('MTG EN 0196 2141 2481 3')), [['89001', null]])
} finally {
  globalThis.fetch = previous
  globalThis.Worker = OriginalWorker
}
console.log('PASS worker sealed barcode, verified language and SKU, packages, quotes, and canonical case/display distinction')
