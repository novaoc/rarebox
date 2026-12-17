import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildRecordedChartSeries, defaultHistorySeries, getVariantLabel } from '../../src/services/priceHistory.js'
import { exactSeries, shelfWindow } from '../../src/utils/portfolioHistory.js'
import { sealedDetailHistoryItem, sealedSearchHistoryItem } from '../../src/utils/searchHistory.js'

const history = {
  variants: {
    holofoil: [{ date: '2026-12-01', price: 1900 }, { date: '2026-12-15', price: 2090.74 }],
    normal: [{ date: '2026-12-02', price: 0 }],
  },
}
assert.deepEqual(buildRecordedChartSeries(history, 'holofoil').series, [
  { x: Date.parse('2026-12-01'), y: 1900 },
  { x: Date.parse('2026-12-15'), y: 2090.74 },
])
assert.deepEqual(buildRecordedChartSeries(history, 'normal').series, [{ x: Date.parse('2026-12-02'), y: 0 }])
const view=readFileSync(new URL('../../src/components/PriceChart.vue', import.meta.url), 'utf8')
assert.match(view, /buildRecordedChartSeries\(rawHistory\.value, selectedVariant\.value\)/)
assert.doesNotMatch(view, /\{ x: cutoff|p\.x - DAY/)
console.log('PASS printing-specific recorded dates and price points')

const { resolveHistoryKey, fetchPriceHistory, itemHistoryRef } = await import('../../src/services/priceHistory.js')
const onePiece = { game: 'one-piece', setId: 'OP-13', number: 'OP13-118' }
const manga = 'OP13-118#super-alternate-art'
const red = 'OP13-118#red-super-alternate-art'
const sample = {
  'OP13-118': { foil: [[20802, 6.54]] },
  [manga]: { foil: [[20800, 2280.05]] },
  [red]: { foil: [[20799, 87499.50]] },
}
globalThis.fetch = async url => {
  assert.match(String(url), /one-piece\/OP-13\.json$/)
  return { ok: true, json: async () => ({ cards: sample }) }
}
for (const [cardId, record] of Object.entries(sample)) {
  const ref = itemHistoryRef({ game: 'one-piece', cardId, cardData: { set: { id: 'OP-13' }, number: 'OP13-118' } })
  assert.equal(resolveHistoryKey(ref).cardKey, cardId)
  const actual = await fetchPriceHistory(ref)
  assert.equal(buildRecordedChartSeries(actual, 'foil').series[0].y, record.foil[0][1])
}
assert.equal(resolveHistoryKey({ ...onePiece, number: manga }).cardKey, manga)
assert.equal(resolveHistoryKey({ ...onePiece, cardId: 'OP13-118#118' }).cardKey, 'OP13-118')
assert.equal(resolveHistoryKey({ ...onePiece, cardId: 'OP13-118#SPR' }).cardKey, 'OP13-118#sp')
assert.equal(resolveHistoryKey({ ...onePiece, cardId: 'OP13-119#parallel' }), null)
assert.equal(resolveHistoryKey({ ...onePiece, cardId: manga, lang: 'ja' }), null)
assert.equal(await fetchPriceHistory({ ...onePiece, cardId: 'OP13-118#unknown' }), null)
console.log('PASS One Piece chart uses the exact printing, never a different or base series')
globalThis.fetch = async url => String(url).includes('/pokemon/base2.json')
  ? { ok: true, json: async () => ({ cards: { '1': {
      '1st edition': [[20802, 17]], '1st edition normal': [[20800, 16]],
      'unlimited': [[20800, 8]], '1st edition holofoil': [[20800, 75]],
    } } }) }
  : { ok: false, status: 404 }
const vintage = await fetchPriceHistory('base2-1')
assert.deepEqual(vintage.variants['1stEditionNormal'].map(p => p.price), [16, 17])
assert.deepEqual(vintage.variants.unlimitedNormal.map(p => p.price), [8])
assert.deepEqual(vintage.variants['1stEditionHolofoil'].map(p => p.price), [75])
console.log('PASS bare Pokémon edition labels resolve to the same exact spot and chart printing')
assert.deepEqual(buildRecordedChartSeries(history, 'reverseHolofoil').series, [])
const conflicts = buildRecordedChartSeries({ variants: { holofoil: [
  { date:'2026-11-01', price:61.23 }, { date:'2026-11-01', price:1250 },
  { date:'2026-11-02', price:62 }, { date:'2026-11-02', price:62 },
  { date:'2026-11-03', price:64 },
] } }, 'holofoil')
assert.equal(conflicts.conflictDays, 1)
assert.deepEqual(conflicts.series.map(p=>p.y), [62, 64])
console.log('PASS unavailable printings and conflicting archive dates are not mispriced')

// Subset of the real Evolving Skies #215 endpoints, pinned for offline tests:
// Rarebox swsh7.json holofoil records; TCGdex en/swsh7/215.tcgplayer.json
// with independent good and near-mint prices from the frozen source.
const current = { '215': { holofoil: [[19761, 540.24], [20803, 2069.14]] } }
const frozen = {
  'holo-good': { history: { '2022-11-12': { avg: 43912 }, '2024-09-23': { avg: 72500 } } },
  'holo-nearmint': { history: { '2024-05-24': { avg: 91598 }, '2024-09-24': { avg: 109000 } } },
}
globalThis.fetch = async url => ({ ok: true, json: async () =>
  String(url).endsWith('.tcgplayer.json') ? { data: frozen } : { cards: current } })
const evolved = await fetchPriceHistory('swsh7-215')
assert.deepEqual(Object.keys(evolved.variants), ['holofoil', 'tcgdex:holo-good', 'tcgdex:holo-nearmint'])
assert.equal(defaultHistorySeries(evolved), 'holofoil')
assert.equal(defaultHistorySeries(evolved, 'reverseHolofoil'), 'reverseHolofoil')
assert.equal(getVariantLabel('tcgdex:holo-nearmint'), 'Holofoil · Near Mint (TCGdex archive)')
const now = Date.parse('2026-12-16T21:00:00Z')
const market = buildRecordedChartSeries(evolved, 'holofoil').series
const legacy = buildRecordedChartSeries(evolved, 'tcgdex:holo-good').series
assert.deepEqual(shelfWindow(market, 'all', now), [
  { x: Date.parse('2024-02-08'), y: 540.24 }, { x: Date.parse('2026-12-16'), y: 2069.14 },
])
assert.equal(shelfWindow(legacy, 'all', now)[0].x, Date.parse('2022-11-12'))
assert.equal(shelfWindow(legacy, '3y', now).length, 1)
assert.deepEqual(shelfWindow(legacy, '7d', now), [])
assert.deepEqual(exactSeries(evolved, 'holofoil'), market)
assert.deepEqual(exactSeries({ variants: { 'tcgdex:holo-good': evolved.variants['tcgdex:holo-good'] } }), [])
assert.deepEqual(exactSeries(evolved, 'tcgdex:holo-good'), [])
assert.match(view, /label: 'All', value: 'all'/)
assert.match(view, /shelfWindow\(allSeries/)
console.log('PASS All ranges expose real pre-3Y history separately and never mix conditions into a shelf')

const sealed = {
  game: 'pokemon', id: '91594', sealed: true,
  image: 'https://tcgplayer-cdn.tcgplayer.com/product/91594_200w.jpg',
}
assert.deepEqual(sealedSearchHistoryItem(sealed), {
  type: 'sealed', game: 'pokemon', _lang: 'en', tcgplayerId: '91594',
})
assert.equal(sealedSearchHistoryItem({ ...sealed, image: 'https://www.pricecharting.com/91594.jpg' }), null)
assert.equal(sealedDetailHistoryItem({ type: 'sealed', pcProductId: '91594' }), null)
assert.equal(sealedDetailHistoryItem({ type: 'graded', tcgplayerId: '91594' }), null)
assert.equal(sealedDetailHistoryItem({ type: 'sealed', tcgplayerId: '91594', _lang: 'en', cardData: { _lang: 'ja' } }), null)
console.log('PASS individual history chart only accepts canonical sealed identity, never slabs or guessed SKUs')

let releaseSet
const sharedFetch = new Promise(resolve => { releaseSet = resolve })
const requests = []
globalThis.fetch = async (url, { signal } = {}) => {
  assert(signal instanceof AbortSignal, 'history network requests have a timeout')
  requests.push(String(url))
  if (String(url).endsWith('/fixture-history-pool.json')) return sharedFetch
  return { ok: false, status: 404 }
}
const firstCard = fetchPriceHistory('fixture-history-pool-1')
const secondCard = fetchPriceHistory('fixture-history-pool-2')
assert.equal(requests.filter(url => url.endsWith('/fixture-history-pool.json')).length, 1)
assert.equal(requests.filter(url => url.endsWith('.tcgplayer.json')).length, 2,
  'independent legacy routes do not wait for the shared market file')
releaseSet({ ok: true, json: async () => ({ cards: {
  '1': { normal: [[20803, 10.20]] }, '2': { normal: [[20803, 12.30]] },
} }) })
assert.equal((await firstCard).variants.normal[0].price, 10.20)
assert.equal((await secondCard).variants.normal[0].price, 12.30)
console.log('PASS raw histories share bounded set requests without serial legacy loading')
