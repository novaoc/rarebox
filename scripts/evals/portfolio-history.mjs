import assert from 'node:assert/strict'
import { DAY, exactSeries, observedWindow, sharedHistory } from '../../src/utils/portfolioHistory.js'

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
