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
