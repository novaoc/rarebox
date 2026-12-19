import assert from 'node:assert/strict'
import fs from 'node:fs'
import * as XLSX from 'xlsx'
import { buildPortfolioWorkbook, buildAllPortfoliosWorkbook } from '../../src/utils/excel.js'
import { readSpreadsheet } from '../../src/utils/collectionSpreadsheet.js'

const name = 'Synthetic full shelf name: family collection edition'
const shelf = { id: 'original-1', name, items: [
  { type: 'card', game: 'pokemon', _lang: 'ja', cardId: 'sv2a-151',
    cardData: { name: 'Sample Card', number: '151', set: { id: 'sv2a', name: 'Sample 151' } },
    priceVariant: 'masterBall', quantity: 3, purchasePrice: 0, purchasePriceRecorded: true,
    currentMarketPrice: 5.1234, condition: 'Near Mint', notes: 'One cell\nTwo lines', purchaseDate: '2026-11-10' },
  { type: 'sealed', name: 'Sample JP Box', game: 'pokemon', _lang: 'ja',
    setName: 'Sample 151', tcgplayerId: '565243', upc: '001234560000',
    purchasePrice: 100, quantity: 1, currentValue: 220.64 },
  { type: 'graded', game: 'riftbound', cardData: { name: 'Sample Signature', number: '299', set: { name: 'Origins', id: 'ogn' } },
    tcgplayerId: '123450', pcProductId: '444101', pcGuidePath: '/game/riftbound-origins/sample-signature-299',
    priceVariant: 'Signature', gradingCompany: 'PSA', grade: '10', quantity: 1, currentValue: 0 },
] }
const twins = { id: 'other-id-same-name', name, items: [
  { ...shelf.items[0], quantity: 1, purchasePrice: 11.415, notes: 'Different holding, same printing' },
] }
const empty = { id: 'empty-1', name: 'Empty shelf', items: [] }
const single = buildPortfolioWorkbook(shelf)
const all = buildAllPortfoliosWorkbook([shelf, twins, empty])
const csv = 'Portfolio Name,Category,Set,Product Name,Card Number,Rarity,Variance,Grade,Card Condition,Average Cost Paid,Quantity,Market Price (As of 2026-12-16),Price Override,Date Added,Notes\n'
  + 'Expo,Pokemon,151,Fixture AP,025,Rare,Reverse Holo,,Near Mint,0,2,47,0,2026-10-13,"first line\nsecond ""quoted"" line"\n'
  + 'Expo,Riftbound,Origins,Fixture Signature,299,Signature,Signature,PSA 10,Near Mint,900,1,1200,,2026-11-20,\n'
  + 'Keep Sealed,Pokemon,151,Fixture Booster Box (JP),,,,,,100,1,150,,,\n'
  + 'Expo,Pokemon,151,Fixture Unknown Grade,998,Rare,,PSA,Near Mint,10,1,,,,\n'
const providerWorkbook = XLSX.read(csv, { type: 'string', raw: true })
const generic = XLSX.utils.book_new()
XLSX.utils.book_append_sheet(generic, XLSX.utils.aoa_to_sheet([
  ['Name', 'Game', 'Shelf', 'Type', 'Qty', 'Set ID', 'Card #', 'Grade', 'Cost', 'Market Price'],
  ['Synthetic card', 'Magic: The Gathering', 'Teaching', 'Card', 2, 'tst', '007', '', 3.25, 19.50],
  ['Synthetic slab', 'Lorcana', 'Teaching', 'Graded Slab', 1, 'tst', '1', 'CGC 9.5', '', 0],
  ['Synthetic unknown game', 'Nonsense', 'Teaching', 'Card', 1, '', '', '', '', ''],
]), 'Collection')

const roundTrip = wb => XLSX.read(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer', cellDates: true })
const verify = readSpreadsheet({ workbook: roundTrip(single) })
assert.equal(verify.count, 3)
assert.equal(verify.portfolios[0].name, name)
assert.notEqual(verify.portfolios[0].id, shelf.id)
const [card, sealed, slab] = verify.portfolios[0].items
assert.deepEqual([card.type, card._lang, card.cardId, card.cardData.set.id, card.priceVariant, card.quantity,
  card.purchasePriceRecorded, card.purchasePrice, card.currentMarketPrice, card.purchaseDate, card.notes],
['card', 'ja', 'sv2a-151', 'sv2a', 'masterBall', 3, true, 0, 5.1234, '2026-11-10', 'One cell\nTwo lines'])
assert.deepEqual([sealed.type, sealed._lang, sealed.tcgplayerId, sealed.upc, sealed.currentValue], ['sealed', 'ja', '565243', '001234560000', 220.64])
assert.deepEqual([slab.type, slab.game, slab.gradingCompany, slab.grade, slab.currentValue, slab.purchasePriceRecorded,
  slab.tcgplayerId, slab.pcProductId, slab.pcGuidePath], ['graded', 'riftbound', 'PSA', '10', 0, false, '123450', '444101',
  '/game/riftbound-origins/sample-signature-299'])
const verifiedAll = readSpreadsheet({ workbook: roundTrip(all) })
assert.equal(verifiedAll.count, 4)
assert.deepEqual(verifiedAll.portfolios.map(p => p.name), [name, name, 'Empty shelf'])
assert.deepEqual(verifiedAll.portfolios.map(p => p.items.length), [3, 1, 0])
assert.equal(verifiedAll.portfolios[1].items[0].purchasePrice, 11.415)
const provider = readSpreadsheet({ csv })
assert.equal(readSpreadsheet({ workbook: roundTrip(providerWorkbook) }).count, 4)
assert.equal(provider.kind, 'Portfolio export')
assert.equal(provider.count, 4)
assert.equal(provider.portfolios[0].items[0].notes, 'first line\nsecond "quoted" line')
assert.equal(provider.portfolios[0].items[0].purchasePriceRecorded, true)
assert.equal(provider.portfolios[0].items[0].currentMarketPrice, 0)
assert.equal(provider.portfolios[0].items[1].grade, '10')
assert.deepEqual([provider.portfolios[0].items[2].type, provider.portfolios[0].items[2].gradingCompany, provider.portfolios[0].items[2].grade], ['graded', 'PSA', null], 'a missing number must not invent PSA 10')
assert.equal(provider.portfolios[1].items[0]._lang, 'ja')
assert.equal(provider.portfolios[1].items[0].sealedPriceMode, 'imported-market')
assert.equal(provider.portfolios[1].items[0].lastPriceUpdate, null)
const overridden = readSpreadsheet({ csv: csv.replace('100,1,150,,,', '100,1,150,125,,') }).portfolios[1].items[0]
assert.equal(overridden.sealedPriceMode, 'manual')
assert.equal(overridden.currentValue, 125)
assert.equal(overridden.lastPriceUpdate, null)
const importedGeneric = readSpreadsheet({ workbook: roundTrip(generic) })
assert.equal(importedGeneric.count, 2)
assert.equal(importedGeneric.skipped, 1)
assert.equal(importedGeneric.portfolios[0].items[0].cardData.number, '007')
assert.equal(importedGeneric.portfolios[0].items[1].gradingCompany, 'CGC')
assert.throws(() => readSpreadsheet({ csv: 'Summary,Total\nAll shelves,36' }), /No compatible sheet/)
assert.throws(() => readSpreadsheet({ csv: 'Name,Name,Game\nThing,Other,Lorcana' }), /Duplicate column/)
if (process.argv[2]) {
  const dir = process.argv[2]
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(dir + '/single.xlsx', XLSX.write(single, { type: 'buffer', bookType: 'xlsx' }))
  fs.writeFileSync(dir + '/all-shelves.xlsx', XLSX.write(all, { type: 'buffer', bookType: 'xlsx' }))
  fs.writeFileSync(dir + '/generic.xlsx', XLSX.write(generic, { type: 'buffer', bookType: 'xlsx' }))
  fs.writeFileSync(dir + '/portfolio-export.csv', csv)
  fs.writeFileSync(dir + '/portfolio-export.xlsx', XLSX.write(providerWorkbook, { type: 'buffer', bookType: 'xlsx' }))
}
console.log('PASS Excel single/all round-trip without duplicate tabs, exact SKU/language/grade and zero/blank costs, provider CSV and generic preview');
