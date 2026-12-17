import assert from 'node:assert/strict'
import { compareTradeSide, gradeMultiplier, parseTradeCash, tradeLineCents } from '../../src/utils/tradeComparison.js'

assert.equal(gradeMultiplier('PSA', '10'), 2)
assert.equal(gradeMultiplier('constructor', '10'), 1)
assert.equal(tradeLineCents({ marketPrice: 40, quantity: 2, graded: true, gradeCompany: 'PSA', grade: '10' }), 16000)
assert.equal(tradeLineCents({ marketPrice: null, purchasePrice: 99 }), null, 'Do not replace a missing quote with cost')
assert.equal(tradeLineCents({ marketPrice: 0 }), 0, 'A real $0 quote is still a quote')
assert.equal(tradeLineCents({ currentMarketPrice: 12.34, marketPrice: 99 }), 1234)
assert.equal(tradeLineCents({ marketPrice: .17, quantity: 3 }), 51)
assert.deepEqual(compareTradeSide([]), { cents: 0, missing: 0, hasEntries: false })
assert.deepEqual(compareTradeSide([], 10), { cents: 10, missing: 0, hasEntries: true })
assert.deepEqual(compareTradeSide([{ marketPrice: null }, { marketPrice: 0 }, { marketPrice: 15 }], 175), { cents: 1675, missing: 1, hasEntries: true })
for (const [raw, cents] of [['', 0], ['.75', 75], ['1.25', 125], ['100000', 10000000]]) {
  assert.equal(parseTradeCash(raw), cents)
}
for (const bad of ['Infinity', '-.01', '1e2', '1.005', '100000.01', '1,000', 'NaN']) {
  assert.equal(parseTradeCash(bad), null, bad)
}
console.log('Trade comparison: cash bounds, exact zero, missing prices, grade math and quantities pass')
