import assert from 'node:assert/strict'
import { createPinia, setActivePinia } from 'pinia'
import { usePortfolioStore } from '../../src/stores/portfolio.js'
import { catalogListing, listingToShelfItem, shelfListing } from '../../src/utils/boothInventory.js'
import { canMoveListing, linkedLot, moveFromCurated, reclaimFromSource, restoreLot, returnToSource, shelfAdd, shelfRemove } from '../../src/utils/boothShelf.js'
import { addEntry, journalTotals } from '../../src/utils/boothJournal.js'
import { encodeBoothBytes, decodeBoothBytes } from '../../src/utils/booth.js'
import { gunzip } from '../../src/utils/qrTransfer.js'
import { itemMatchesWant } from '../../src/utils/wantlist.js'
import { searchSealed, sealedQuote } from '../../src/services/sealedIndex.js'
import { gradedQuote } from '../../src/services/priceServer.js'

// No initialization, browser storage or network. Distinct physical lots
// can share a printing, a guide product, or even exactly the same ask.
setActivePinia(createPinia())
const store = usePortfolioStore()
const src = store.createPortfolio('Test')
const booth = { syncShelf: true, items: [], wl: [] }
const slab = {
  type: 'graded', cardId: 'a', game: 'riftbound', gradingCompany: 'BGS',
  grade: '9.5', certNumber: 'LOCAL-CERT', priceVariant: 'foil', _lang: 'ja',
  purchasePrice: 45, notes: 'LOCAL-NOTE', quantity: 1, currentValue: 0,
  cardData: { name: 'Test', number: '1', set: { name: 'Sample' } },
}
const plain = { type: 'card', cardId: 'a', cardData: slab.cardData, priceVariant: 'normal', quantity: 1, purchasePrice: 12 }
for (const data of [plain, { ...plain, priceVariant: 'reverse', purchasePrice: 75 }, slab, { ...slab, grade: '10', certNumber: 'SECOND' }]) {
  const original = store.addItem(src.id, data)
  const listing = shelfListing(original)
  Object.assign(listing, moveFromCurated(booth, src.id, original))
  booth.items.push(listing)
  assert.equal(linkedLot(booth, listing).id, original.id)
}
assert.equal(new Set(booth.items.map(i => i.shelfItemId)).size, 4)
assert.equal(src.items.length, 0)
const row = booth.items[2]
assert.equal(row.market, 0)
assert.ok(canMoveListing(booth, row))
assert.ok(!canMoveListing(booth, { ...row, shelfItemId: 'missing' }))
const undo = shelfRemove(booth, row)
assert.equal(linkedLot(booth, row), null)
assert.equal(linkedLot(booth, booth.items[3]).grade, '10')
assert.ok(restoreLot(booth, undo))
assert.deepEqual(JSON.parse(JSON.stringify(linkedLot(booth, row))), undo)
assert.ok(returnToSource(booth, row))
assert.equal(src.items[0].certNumber, slab.certNumber)
assert.equal(src.items[0].purchasePrice, slab.purchasePrice)
assert.ok(reclaimFromSource(booth, row))
assert.equal(linkedLot(booth, row).id, undo.id)
const incoming = catalogListing({ game: 'pokemon', id: '123', name: 'Test #1', graded: true, grade: '10', gradingCompany: 'CGC', price: null })
assert.equal(incoming.cardId, '')
assert.equal(incoming.pcProductId, '123')
assert.equal(listingToShelfItem(incoming, { purchasePrice: 60 }).currentValue, null)

const oldFetch = globalThis.fetch
globalThis.fetch = async path => {
  if (path === '/api/pricecharting_grades?id=123') return Response.json({ prices: { psa10: 1000, grade9_5: 0 } })
  assert.ok(['/sealed-index/pokemon.json', '/sealed-index/pokemon-jp.json'].includes(path), path)
  return Response.json({ stamp: '2026-01-01T20:00:00Z', rows: path.endsWith('-jp.json')
    ? [[901, 'Box', 'Base', '00123', 110], [902, 'Box', 'Base', '', 0]]
    : [[911, 'Box', 'Base', '', 250]] })
}
try {
  assert.equal(await gradedQuote('123', 'cgc10'), null)
  assert.equal((await gradedQuote('123', 'grade9_5')).price, 0)
  const rows = await searchSealed('Box', { games: ['pokemon'] })
  const box = catalogListing(rows.find(r => r.id === '901'))
  box.price = 145
  box.qty = 2
  shelfAdd(booth, box, { purchasePrice: 81 })
  booth.items.push(box)
  const stock = linkedLot(booth, box)
  assert.equal(stock._lang, 'ja')
  assert.equal(stock.name, 'Box (JP)')
  assert.equal(stock.tcgplayerId, '901')
  assert.equal(stock.currentValue, 110)
  assert.equal(stock.currentMarketPrice, undefined)
  assert.equal(stock.purchasePrice, 81)
  assert.equal(stock.quantity, 2)
  assert.equal((await sealedQuote(stock)).price, 110)
  assert.equal(await sealedQuote({ ...stock, tcgplayerId: '902' }), null)
  assert.equal(await sealedQuote({ ...stock, tcgplayerId: '911' }), null)
  const undoOne = shelfRemove(booth, box)
  assert.equal(linkedLot(booth, box).quantity, 1)
  assert.ok(restoreLot(booth, undoOne))
  assert.equal(linkedLot(booth, box).quantity, 2)
  const bytes = await encodeBoothBytes(booth)
  const packed = await gunzip(bytes)
  for (const secret of ['LOCAL-CERT', 'LOCAL-NOTE', undo.id, 'purchasePrice', 'certNumber']) assert.ok(!packed.includes(secret))
  const read = await decodeBoothBytes(bytes)
  const graded = read.items[2]
  assert.equal(graded.grade, '9.5')
  assert.equal(graded.gradingCompany, 'BGS')
  assert.equal(graded.priceVariant, 'foil')
  assert.equal(read.items[4].tcgplayerId, '901')
  assert.equal(listingToShelfItem(read.items[4]).currentValue, null)
  assert.ok(!itemMatchesWant(graded, { name: 'Test', type: 'card' }))
  const journal = []
  addEntry(journal, { kind: 'buy', cash: -81, type: 'sealed', listing: box, purchasePrice: 81 })
  addEntry(journal, { kind: 'trade-in', cash: 0, type: 'graded', listing: row, tradeId: 'test' })
  addEntry(journal, { kind: 'trade-out', cash: 15, type: 'sealed', listing: box, tradeId: 'test' })
  assert.equal(journal[1].grade, '9.5')
  assert.equal(journal[0].tcgplayerId, '901')
  assert.equal(journalTotals(journal).cashNet, -66)
} finally { globalThis.fetch = oldFetch }
console.log('PASS independent lots, undo, sealed SKUs, graded tiers, private QR fields and ledger')
