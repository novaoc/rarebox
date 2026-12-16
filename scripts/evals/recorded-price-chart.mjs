import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildRecordedChartSeries } from '../../src/services/priceHistory.js'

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
