import assert from 'node:assert/strict'
import { DAY, exactSeries, sharedHistory } from '../../src/utils/portfolioHistory.js'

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
console.log('✓ Printing identity, quantities, zero prices and calendar intersection')
