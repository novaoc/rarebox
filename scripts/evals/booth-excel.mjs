import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

// Run from the Rarebox repository root with the normal npm install complete.
// No browser, network, file download, user data, or extra dependencies.
const require = createRequire(resolve('package.json'))
const XLSX = require('xlsx')
const { createServer } = await import(pathToFileURL(require.resolve('vite')).href)
const vite = await createServer({ configFile: false, server: { middlewareMode: true, ws: false }, appType: 'custom' })
try {
  const { buildBoothWorkbook } = await vite.ssrLoadModule('/src/utils/boothExcel.js')
  const { ensureBoothReportLotIds } = await vite.ssrLoadModule('/src/utils/boothInventory.js')
  const { addEntry } = await vite.ssrLoadModule('/src/utils/boothJournal.js')
  const lot = { name: 'Fixture Twin', type: 'card', game: 'pokemon', number: '030/149', _lang: 'en', tcgplayerId: '9876543210987654' }
  const a = { ...lot, qty: 2, price: 44.75, certNumber: 'never-export-cert', shelfItemId: 'never-export-shelf-lot' }
  const b = { ...lot, qty: 1, price: 73 }
  const booth = { id: 'a', name: 'Fixture', remoteSecret: 'never-export-relay', items: [
    a, b, { name: 'Unset price', qty: 2, price: 0 }, { name: 'Free listing', qty: 1, price: 0, askingPriceRecorded: true },
    { name: '=Literal card name', qty: 1, price: 7.25 },
  ] }
  assert.equal(ensureBoothReportLotIds(booth), true)
  assert.equal(ensureBoothReportLotIds(booth), false)
  assert.notEqual(a.reportLotId, b.reportLotId)
  const now = new Date()
  const rows = [
    { id: 'old-blank', ts: now.valueOf(), boothId: 'a', kind: 'sale', name: 'Old blank', price: 0, cash: 0 },
    { id: 'foreign', ts: now.valueOf(), boothId: 'b', kind: 'sale', name: 'never-export-other-booth', price: 800, cash: 800 },
  ]
  addEntry(rows, { boothId: 'a', kind: 'sale', listing: a, name: a.name, price: 44.75, cash: 44.75, stockAfter: 2 })
  addEntry(rows, { boothId: 'a', kind: 'trade-out', listing: b, name: b.name, tradeId: 'one-trade', price: 73, cash: -4 })
  addEntry(rows, { boothId: 'a', kind: 'trade-in', name: 'Other card', tradeId: 'one-trade', price: 80, cash: 0 })
  const bytes = XLSX.write(buildBoothWorkbook(booth, rows, new Date()), { type: 'buffer', bookType: 'xlsx' })
  const wb = XLSX.read(bytes)
  assert.deepEqual(wb.SheetNames, ['Summary', 'Inventory', 'Sales', 'Ledger'])
  const sheet = name => XLSX.utils.sheet_to_json(wb.Sheets[name], { defval: null })
  const inventory = sheet('Inventory')
  assert.deepEqual(inventory.slice(0, 2).map(row => row['Lot reference']), [a.reportLotId, b.reportLotId])
  assert.equal(inventory[0]['TCGplayer product ID'], '9876543210987654')
  assert.equal(inventory[2]['Asking price / unit'], null)
  assert.equal(inventory[3]['Asking price / unit'], 0)
  assert.equal(wb.Sheets.Inventory.C6.t, 's')
  assert.equal(wb.Sheets.Inventory.C6.f, undefined)
  const sales = sheet('Sales')
  const sold = sales.find(row => row.Item === lot.name)
  assert.equal(sold['Sale proceeds'], 44.75)
  assert.equal(sold['Quantity sold'], 1)
  assert.equal(sold['Stock after'], 2)
  assert.equal(sold['Card number'], '030/149')
  assert.equal(sold['Lot reference'], a.reportLotId)
  assert.equal(sales.find(row => row.Item === 'Old blank')['Sale proceeds'], null)
  const trade = sheet('Ledger').filter(row => row['Trade group'] === 'one-trade')
  assert.deepEqual(trade.map(row => row['Cash movement (+in / −out)']).sort((a, b) => a - b), [-4, 0])
  const summary = new Map(XLSX.utils.sheet_to_json(wb.Sheets.Summary, { header: 1 }))
  assert.equal(summary.get('Recorded net cash (not profit)'), 40.75)
  assert.equal(summary.get('Trades logged'), 1)
  assert.doesNotMatch(JSON.stringify(wb.Sheets), /never-export-/)
  const empty = buildBoothWorkbook(booth, [])
  assert.equal(empty.Sheets.Sales['!ref'], 'A1:S1')
  assert.equal(empty.Sheets.Ledger['!ref'], 'A1:U1')
  console.log('✓ Booth workbook round-trip: independent lots, stock and actual sales, signed trade cash, legacy missing vs. explicit zero, private fields, and inventory-only export')
} finally {
  await vite.close()
}
