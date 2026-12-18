import assert from 'node:assert/strict'
import { DAY, exactSeries, mergeSealedObservations, observedWindow, readHistoryLots, sharedHistory, shelfWindow, savedShelfEstimates, selectShelfHistory } from '../../src/utils/portfolioHistory.js'

const data = { variants: {
  normal: [{ date: '2026-01-01', price: 11 }],
  holofoil: [{ date: '2026-01-01', price: 18.19 }, { date: '2026-01-02', price: 0 }]
} }
const x = Date.parse('2026-01-02')
assert.deepEqual(exactSeries(data, 'reverseHolofoil'), [])
assert.deepEqual(exactSeries(data, ''), [])
const series = exactSeries(data, 'holofoil')
assert.equal(series[0].y, 18.19)
assert.deepEqual(sharedHistory([
  { quantity: 1, series: [] },
  { quantity: 2, series },
  { quantity: 3, series: [{ x: x + 1, y: 7.01 }, { x: x + DAY, y: 18 }] },
]), { covered: 2, total: 3, points: [{ x, y: 21.03 }] })
assert.deepEqual(sharedHistory([{ quantity: 1, series }, { quantity: 1, series: [{ x: x + DAY, y: 12 }] }]).points, [])
const point = (date, y) => ({ x: Date.parse(date + 'T00:00:00Z'), y })
const normalize = points => exactSeries({ variants: { holofoil: points } }, 'holofoil')
const raw = [
  { date: '2025-12-28', price: 32 }, { date: '2026-01-02', price: 0 },
  { date: '2026-01-03', price: null }, { date: '2026-01-04', price: '' },
  { date: '2026-01-05', price: '0' }, { date: '2026-01-06', price: NaN },
  { date: '2026-01-07', price: 12 }, { date: '2026-01-07', price: 13 },
  { date: '2026-01-24', price: 32 }, { date: '2026-01-28', price: 32 },
  { date: '2026-02-30', price: 25 }, { date: null, price: 99 }, null,
  { date: '2027-03-01', price: 100 },
]
const records = normalize(raw)
assert.deepEqual(records, [point('2025-12-28', 32), point('2026-01-02', 0), point('2026-01-24', 32), point('2026-01-28', 32), point('2027-03-01', 100)])
const stale = Date.parse('2026-12-16T18:00:00Z')
const month = observedWindow(records, '1m', stale)
assert.deepEqual(month, [point('2026-01-02', 0), point('2026-01-24', 32), point('2026-01-28', 32)])
assert.deepEqual(observedWindow(records, '7d', stale), month.slice(-2), 'Windows end on the last observation, not an invented today')
assert.deepEqual(observedWindow([records[1]], '7d', stale), [records[1]], 'One observation remains a single observation')
assert.deepEqual(observedWindow([records.at(-1)], '3y', stale), [], 'Reject future-only values')
assert.deepEqual(observedWindow([], '3y', stale), [])
console.log('✓ Printing identity, quantities, exact zero, missing/conflicting quotes and observed-date windows')

// A mixed shelf with one slab observation and two historic raw holdings uses
// a single stable raw basket, not a last point with a larger membership.
const { comparableHistory, mergeObservedPrices } = await import('../../src/utils/portfolioHistory.js')
const sourceA = [point('2025-01-01', 1), point('2026-01-01', 3), point('2026-01-03', 0)]
const sourceB = [point('2025-01-01', 11), point('2026-01-01', 12), point('2026-01-03', 13)]
const pricedSlab = [point('2026-01-03', 2025)]
const cohort = comparableHistory([
  { quantity: 2, series: sourceA }, { quantity: 3, series: sourceB }, { quantity: 1, series: pricedSlab },
], stale)
assert.equal(cohort.covered, 2)
assert.equal(cohort.total, 3)
assert.deepEqual(cohort.points.map(p => p.y), [35, 42, 39])
assert.deepEqual(observedWindow(cohort.points, 'all', stale), cohort.points)
assert.deepEqual(comparableHistory([{ quantity: 1, series: pricedSlab }], stale).points, pricedSlab)
assert.deepEqual(mergeObservedPrices(sourceA, [point('2026-01-01', 4), point('2026-01-03', 0)]),
  [point('2025-01-01', 1), point('2026-01-03', 0)], 'same-day inconsistency omitted; actual zero retained')

const { compareShelfCosts, paidUnit, exactCurrentObservation, observedAtSource, matchesSavedObservation, lotGain, lotGainPct } =
  await import('../../src/utils/shelfValuation.js')
const grade = { type: 'graded', game: 'pokemon', _lang: 'en', cardId: 'swsh8-271',
  pcGuidePath: '/game/pokemon-fusion-strike/gengar-vmax-271', grade: '10', gradingCompany: 'PSA',
  lastPriceUpdate: '2026-01-03T18:00:00Z', currentValue: 2025, slabPriceMode: 'guide',
  purchasePrice: 0, quantity: 1 }
const known = { type: 'card', cardId: 'swsh8-1', currentMarketPrice: 60, purchasePrice: 50, quantity: 2 }
const unpriced = { type: 'sealed', tcgplayerId: '33', currentValue: null, purchasePrice: 40, quantity: 1 }
const gifted = { type: 'sealed', tcgplayerId: '304', currentValue: 20, purchasePrice: 0, purchasePriceRecorded: true }
const devalued = { type: 'card', cardId: 'a1-32', currentMarketPrice: 0, purchasePrice: 50, quantity: 1 }
assert.equal(paidUnit(grade), null, 'legacy blank-vs-zero must not be inferred')
assert.equal(lotGain(grade), null, '$2,025 alone is not a gain')
assert.equal(lotGain(gifted), 20)
assert.equal(lotGainPct(gifted), null, 'real zero cost has dollar change but no percent')
assert.equal(lotGain(devalued), -50, 'true $0 market is priced')
assert.deepEqual(compareShelfCosts([grade, known, unpriced, gifted]), {
  count: 4, priced: 3, costed: 3, comparable: 2, recordedPaid: 140, estimated: 2165, compareEstimated: 140,
  paid: 100, gain: 40, gainPct: 40
})
assert.equal(compareShelfCosts([{ ...grade, purchasePrice: null }]).gain, null)
const guide = exactCurrentObservation(grade)
assert.equal(guide.y, 2025)
assert.equal(matchesSavedObservation({ ...grade, grade: '9' }, guide), false, 'do not join another grade')
assert.equal(exactCurrentObservation({ ...grade, slabPriceMode: 'manual' }), null)
assert.equal(exactCurrentObservation({ ...gifted }), null, 'undated shelf estimates are not observations')
const sealedQuote = observedAtSource(gifted, 20, '2026-01-03')
assert.equal(exactCurrentObservation({ ...gifted, marketObservation: sealedQuote }).y, 20)
assert.equal(exactCurrentObservation({ ...gifted, _lang: 'ja', marketObservation: sealedQuote }), null)
assert.equal(exactCurrentObservation({ ...gifted, currentValue: 23, marketObservation: sealedQuote }), null)
console.log('PASS single observed cohort, exact dates, separate known-cost estimate, legacy blank and intentional $0')

// Production regression: every lot has history, but not all on the same
// dates. Draw a fixed measured cohort and keep coverage honest.
const mixedLargeShelf = [
  ...Array.from({ length: 160 }, () => ({ quantity: 1, series: sourceB })),
  ...Array.from({ length: 71 }, () => ({ quantity: 3, series: [
    point('2025-01-02', 300), point('2026-01-04', 400),
  ] })),
  { quantity: 1, series: pricedSlab },
]
const fixed = comparableHistory(mixedLargeShelf, stale)
assert.equal(fixed.total, 232)
assert.equal(fixed.covered, 160)
assert.deepEqual(fixed.points.map(p => p.y), [1760, 1920, 2080])
const onDifferentDates = comparableHistory([
  { quantity: 3, series: [point('2026-01-06', 7), point('2026-01-07', 0)] },
  { quantity: 1, series: [point('2026-01-08', 90), point('2026-01-09', 99)] },
], stale)
assert.equal(onDifferentDates.covered, 1)
assert.equal(onDifferentDates.points.length, 2)
assert.deepEqual(comparableHistory([
  { quantity: 1, series: [{ x: x + 20, y: 0 }, { x: x + 500, y: 0 }] },
  { quantity: 2, series: [point('2027-03-01', 5)] },
], stale), { covered: 1, total: 2, coveredCents: 0, points: [{ x, y: 0 }] })
console.log('PASS 232-holding staggered history chooses a fixed observed subset')

const today = Date.parse('2026-12-17T02:12:00Z')
const oldDates = [point('2026-10-22', 4), point('2026-12-10', 6)]
const recent = [point('2026-12-12', 11), point('2026-12-16', 15)]
assert.deepEqual(shelfWindow(oldDates, '7d', today), [])
assert.deepEqual(shelfWindow(oldDates, '1m', today), oldDates.slice(1))
assert.deepEqual(shelfWindow(oldDates, '6m', today), oldDates)
assert.deepEqual(shelfWindow(oldDates, '1y', today), oldDates)
assert.deepEqual(shelfWindow(oldDates, 'all', today), oldDates)
const legacy = savedShelfEstimates([
  { date: '2026-10-22', values: { box: 500 } },
  { date: '2026-12-12', values: { box: 0 } },
  { date: '2026-12-13', values: { box: 600 } },
  { date: '2026-12-16', values: { box: 605 } },
  { date: '2026-12-17', values: { box: 0 }, valuesKind: 'estimate-v1' },
  { date: '2026-02-30', values: { box: 100 } },
], 'box')
assert.deepEqual(legacy.map(p => p.y), [500, 600, 605, 0])
const collections = [
  ...Array.from({ length: 195 }, () => ({ quantity: 1, currentCents: 600, exact: oldDates })),
  ...Array.from({ length: 14 }, () => ({ quantity: 1, currentCents: 1500, exact: recent })),
  ...Array.from({ length: 23 }, () => ({ quantity: 1, currentCents: 60500, exact: [], saved: legacy })),
]
const allRange = selectShelfHistory(collections, 'all', today)
assert.equal(allRange.total, 232)
assert.equal(allRange.covered, 23)
assert.equal(allRange.source, 'saved', 'preserve valuable legacy estimates distinctly from cheap exact-printing history')
assert.equal(allRange.points.length, 4)
const exact7 = selectShelfHistory(collections.slice(0, 209), '7d', today)
assert.equal(exact7.covered, 14, 'reselect a stable basket for each time window')
assert.deepEqual(exact7.points.map(p => p.y), [154, 210])
const exactOne = selectShelfHistory([{ quantity: 1, exact: recent.slice(1) }], '7d', today)
assert.equal(exactOne.points.length, 1)
const unequalDays = selectShelfHistory([
  { quantity: 1, exact: recent.slice(0, 1) },
  { quantity: 2, exact: recent.slice(1) },
], '7d', today)
assert.deepEqual(unequalDays.points, [point('2026-12-16', 30)], 'do not pretend mismatched quotes share a date')
const correctQuantity = compareShelfCosts([{ ...known, quantity: '3', currentMarketPrice: 0.335, purchasePrice: 0.123 }, unpriced])
assert.equal(correctQuantity.estimated, 1.01)
assert.equal(correctQuantity.recordedPaid, 40.37)
assert.equal(correctQuantity.paid, 0.37)
assert.equal(correctQuantity.gain, .64)
const { buildSummarySheet } = await import('../../src/utils/excel.js')
const exported = Object.fromEntries(buildSummarySheet({name:'Sample',items:[{ ...known, quantity: '3', currentMarketPrice: 0.335, purchasePrice: 0.123 }, unpriced]}))
assert.equal(exported['Total Quantity'], 4)
assert.equal(exported['Recorded Purchase Cost'], 40.37)
assert.equal(exported['Estimated Value'], 1.01)
assert.equal(exported['Estimated Gain/Loss'], .64)
console.log('PASS calendar windows, dated legacy values, dollar coverage, totals and Excel')

// Real sealed guides must not be buried by better covered but flat saved
// estimates. The same chart can deliberately display the saved references.
const shelfAsOf = Date.parse('2026-12-17T02:25:00Z')
const flatSaved = [point('2026-10-10', 500), point('2026-12-12', 500), point('2026-12-17', 500)]
const guides = [point('2026-10-10', 475), point('2026-12-11', 480), point('2026-12-16', 510)]
const sealedShelf = [
  ...Array.from({ length: 8 }, () => ({ quantity: 1, currentCents: 50000, saved: flatSaved, exact: guides })),
  ...Array.from({ length: 15 }, () => ({ quantity: 1, currentCents: 50000, saved: flatSaved, exact: [] })),
]
assert.equal(selectShelfHistory(sealedShelf, 'all', shelfAsOf).source, 'saved', 'mixed shelf default still uses best coverage')
const sealedMarket = selectShelfHistory(sealedShelf, 'all', shelfAsOf, 'exact')
assert.equal(sealedMarket.source, 'exact')
assert.equal(sealedMarket.covered, 8)
assert.equal(sealedMarket.total, 23)
assert.deepEqual(sealedMarket.points.map(p => p.y), [3800, 3840, 4080])
assert.deepEqual(selectShelfHistory(sealedShelf, '7d', shelfAsOf, 'exact').points.map(p => p.y), [3840, 4080])
const olderOnly = [{ quantity: 1, saved: flatSaved, exact: guides.slice(0, 1) }]
assert.deepEqual(selectShelfHistory(olderOnly, '7d', shelfAsOf, 'exact').points, [], 'no silent saved fallback for short sealed windows')
assert.equal(selectShelfHistory(sealedShelf, 'all', shelfAsOf, 'saved').covered, 23)
assert.deepEqual(selectShelfHistory(sealedShelf, 'all', shelfAsOf, 'saved').points.map(p => p.y), [11500, 11500, 11500])
console.log('PASS sealed history prioritizes observed guides and preserves saved estimates separately')


assert.deepEqual(mergeSealedObservations([
  point('2026-12-10', 400), point('2026-12-16', 510),
], [point('2026-12-10', 350), point('2026-12-12', 450)], [point('2026-12-16', 1)]),
[point('2026-12-10', 400), point('2026-12-12', 450), point('2026-12-16', 510)],
'Keep published sealed dates even when an older local quote disagrees; still include independently observed unarchived days.')

const asOf = Date.parse('2026-12-17T04:30:00Z')
const dec16 = Date.parse('2026-12-16')
const recoveredGuides = Array.from({ length: 35 }, (_, i) => ({ x: dec16 - (34 - i) * DAY, y: 100 + i * 2 }))
const hybridShelf = [
  ...Array.from({ length: 10 }, (_, i) => ({
    type: 'sealed', quantity: i % 2 === 0 ? 2 : 1, currentCents: 40_000, exact: recoveredGuides,
  })),
  ...Array.from({ length: 13 }, (_, i) => ({
    type: i ? 'sealed' : 'card', quantity: 1, currentCents: 79_000,
    // Current price exists, but exact older guide has no observation in this window.
    exact: i % 2 ? [point('2026-10-10', 650)] : [],
  })),
]
const seven = selectShelfHistory(hybridShelf, '7d', asOf, 'exact')
assert.deepEqual([seven.covered, seven.total, seven.points.length], [10, 23, 6])
assert.equal(seven.points.at(-1).y, 2520, '15 copies, never the headline or 23 copies')
assert.equal(seven.points.at(-1).x, dec16, 'December 17 is not an archive day')
const cohortMonth = selectShelfHistory(hybridShelf, '1m', asOf, 'exact')
assert.deepEqual([cohortMonth.covered, cohortMonth.total, cohortMonth.points.length], [10, 23, 29])
assert.equal(selectShelfHistory(hybridShelf, 'all', asOf, 'exact').points.length, 35)
const missingRelease = hybridShelf.map((lot, i) => ({
  ...lot, exact: i < 10 ? [point('2026-10-10', 150), recoveredGuides.at(-1)] : lot.exact,
}))
const singleDay = selectShelfHistory(missingRelease, '7d', asOf, 'exact')
assert.deepEqual([singleDay.covered, singleDay.total, singleDay.points.length], [10, 23, 1])
assert.equal(singleDay.points[0].y, 2520)
assert(selectShelfHistory(missingRelease, 'all', asOf, 'exact').points.length > 1)

let releaseSlow
const slow = new Promise(resolve => { releaseSlow = resolve })
const seen = new Map()
const queued = readHistoryLots([1, 2, 3, 4, 5, 6], async value => {
  if (value === 1) return slow
  if (value === 2) throw new Error('rejected catalog identity')
  return [value]
}, (index, rows) => seen.set(index, rows))
await new Promise(resolve => setImmediate(resolve))
assert.equal(seen.has(0), false, 'unsettled archive is not plotted')
assert.deepEqual(seen.get(1), null, 'one rejected lot remains unknown')
assert.deepEqual(seen.get(5), [6], 'completed lot renders without waiting for the oldest worker')
releaseSlow([1])
await queued
assert.equal(seen.size, 6, 'every lot eventually settles independently')
console.log('PASS 23-lot calendar cohorts, recorded quantities, singleton fallback and independent archive work')
