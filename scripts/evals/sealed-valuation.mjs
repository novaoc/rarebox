import assert from 'node:assert/strict'
import { exactSealedGuide, sealedQuote } from '../../src/services/sealedIndex.js'
import { matchSealedPriceCharting, sealedGuideTime, sealedPackageAgrees, sealedPriceSource,
  manualSealedValue, sealedPriceUpdate } from '../../src/utils/sealedValuation.js'
import { estimatedTotal, observedAtSource } from '../../src/utils/shelfValuation.js'

const start = Date.now
const fetcher = globalThis.fetch
const goodStamp = '2026-12-16T20:06:25+0000'
let now = Date.parse('2026-12-17T03:00:00Z')
const docs = {
  pokemon: { stamp: goodStamp, rows: [[100, 'Fixture Booster Box', 'Fixture', '', 300.21],
    [101, 'Fixture Booster Box Case of 10', 'Fixture', '', 3000.21],
    [102, 'Fixture Booster Pack', 'Fixture', '', 0], [103, 'Broken Booster Box', 'Fixture', '', 44.4456],
    [104, 'Duplicate Booster Box', 'Fixture', '', 32], [104, 'Duplicate Booster Box', 'Fixture', '', 54]] },
  'pokemon-jp': { stamp: goodStamp, rows: [[105, 'Japanese Fixture Booster Box', 'Fixture', '', 222.34]] },
  'one-piece': { stamp: goodStamp, rows: [[106, 'Japanese Fixture Box', 'Fixture', '', 277.84],
    [107, 'English Fixture Box', 'Fixture', '', 42.89]] },
}
const item = (sku, payload = {}) => ({ tcgplayerId: String(sku), type: 'sealed', game: 'pokemon',
  name: 'Fixture Booster Box', setName: 'Fixture', quantity: 2, purchasePrice: 100, ...payload })
const attempted = []
globalThis.fetch = async url => {
  attempted.push(url)
  const [, game] = /^\/sealed-index\/(pokemon|pokemon-jp|one-piece)\.json$/.exec(url) || []
  assert(game, 'SKU, name and user data are not passed to the index endpoint')
  return Response.json(docs[game])
}
Date.now = () => now
try {
  const live = await sealedQuote(item(100))
  assert.equal(live.price, 300.21)
  assert.equal(live.priceStamp, goodStamp)
  assert.equal(await sealedQuote(item(101)), null, 'Box must not use case SKU')
  assert.equal(await sealedQuote(item(100, { setName: 'Other fixture' })), null, 'Known set mismatch cannot use the saved SKU')
  assert.equal(await sealedQuote(item(101, { name: 'Fixture Booster Box Case of 6' })), null, 'Case size may not change')
  assert.equal((await sealedQuote(item(101, { name: 'Fixture Booster Box Case of 10' }))).price, 3000.21)
  assert.equal(await sealedQuote(item(102, { name: 'Fixture Booster Pack' })), null)
  assert.equal(await sealedQuote(item(103)), null)
  assert.equal(await sealedQuote(item(104)), null)
  assert.equal((await sealedQuote(item(105, { cardData: { _lang: 'ja' } }))).price, 222.34)
  assert.equal(await sealedQuote(item(105, { _lang: 'en', cardData: { _lang: 'ja' } })), null)
  assert.equal(await sealedQuote(item(106, { game: 'one-piece', _lang: 'en' })), null)
  assert.equal((await sealedQuote(item(106, { game: 'one-piece', _lang: 'ja' }))).price, 277.84)
  assert.equal(await sealedQuote(item(107, { game: 'one-piece', _lang: 'ja' })), null)
  assert.deepEqual(await exactSealedGuide({ game: 'pokemon', lang: 'en', sku: '100' }), { price: 300.21, priceStamp: goodStamp })
  assert.deepEqual(attempted, ['/sealed-index/pokemon.json', '/sealed-index/pokemon-jp.json', '/sealed-index/one-piece.json'])
  for (const bad of ['', '2026-12-16', '2026-02-30T00:00:00Z', '2026-12-18T00:00:00Z', '2026-12-16T20:05:00']) {
    assert.equal(sealedGuideTime(bad), null)
    docs.pokemon.stamp = bad
    now += 6 * 60000
    assert.equal(await sealedQuote(item(100)), null)
  }

  const legacy = item(100, { currentValue: 731 })
  assert.equal(sealedPriceUpdate(legacy, live), null)
  assert.match(sealedPriceSource(legacy), /saved estimate/i)
  const adopted = sealedPriceUpdate(legacy, live, { explicit: true })
  assert.deepEqual([adopted.currentValue, adopted.lastPriceUpdate, adopted.marketObservation.y], [300.21, goodStamp, 300.21])
  assert.equal(estimatedTotal({ ...legacy, ...adopted }), 600.42)
  assert.equal({ ...legacy, ...adopted }.purchasePrice, 100)
  const override = { ...legacy, ...manualSealedValue(0) }
  assert.equal(sealedPriceUpdate(override, live), null)
  assert.equal(estimatedTotal(override), 0)
  assert.equal(override.lastPriceUpdate, null)
  assert.equal(sealedPriceSource(override), 'Manual estimate')
  const imported = { ...legacy, sealedPriceMode: 'imported-market' }
  assert.equal(sealedPriceUpdate(imported, live).currentValue, 300.21)
  const newer = { ...legacy, marketObservation: observedAtSource(legacy, legacy.currentValue, '2026-12-17T01:00:00Z') }
  assert.equal(sealedPriceUpdate(newer, live, { explicit: true }), null)
  const sameDayConflict = { ...legacy, marketObservation: observedAtSource(legacy, legacy.currentValue, goodStamp) }
  assert.equal(sealedPriceUpdate(sameDayConflict, live, { explicit: true }), null)
  assert.equal(sealedPackageAgrees('Fixture Booster Box Case of 6', 'Fixture Booster Box Case of 10'), false)

  const pcItem = { type: 'sealed', game: 'magic', _lang: 'en', name: 'Fixture Collector Booster Box', setName: 'Fixture' }
  const near = { id: '201', productName: 'Collector Booster Box Case', consoleName: 'Magic Fixture', price1: '$1,883.66' }
  const wrongSet = { id: '202', productName: 'Collector Booster Box', consoleName: 'Magic Other Set', price1: '1900' }
  const actual = { id: '203', productName: 'Collector Booster Box', consoleName: 'Magic Fixture', price1: '$235.30' }
  assert.equal(matchSealedPriceCharting(pcItem, [near, wrongSet], { discover: true }), null)
  assert.equal(matchSealedPriceCharting(pcItem, [actual, actual], { discover: true }), null)
  const pc = matchSealedPriceCharting(pcItem, [near, wrongSet, actual], { discover: true })
  assert.equal(pc.price, 235.30)
  assert.match(pc.product_url, /203$/)
  assert.equal(matchSealedPriceCharting({ ...pcItem, pcUrl: 'https://www.pricecharting.com/game/201' }, [near,actual]), null)
  assert.equal(matchSealedPriceCharting({ ...pcItem, pcUrl: 'https://example.com/game/203' }, [actual]), null)
  assert.equal(matchSealedPriceCharting({ ...pcItem, name: 'Fixture Collector Boostar Box' }, [actual], { discover: true }), null)
  const pcApplied = sealedPriceUpdate(pcItem, pc, { explicit: true })
  assert.equal(pcApplied.lastPriceUpdate, null)
  assert.equal(pcApplied.marketObservation, null)
  assert.match(sealedPriceSource({ ...pcItem, ...pcApplied }), /source date unavailable/)
} finally {
  Date.now = start
  globalThis.fetch = fetcher
}
console.log('PASS dated exact sealed prices, stale/conflicting guide rejection, EN/JP, cases and sizes, manual/imported estimates, exact PriceCharting scope.')
