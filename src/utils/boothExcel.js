/**
 * Private, local vendor report. Inventory is the current table, Sales is cash
 * sales only, and Ledger retains every recorded movement without aggregating
 * separate copies. Asking prices and recorded cash are not profit.
 */
import * as XLSX from 'xlsx'
import { KINDS, todayEntries } from './boothJournal'

const amountFormat = '#,##0.00;[Red]-#,##0.00;0.00'
const text = value => typeof value === 'string' || typeof value === 'number' ? String(value) : null
const cents = value => Number.isFinite(value) && Number.isSafeInteger(Math.round(value * 100)) ? Math.round(value * 100) : null
// Old rows coalesced blank inputs to zero. Only newer rows distinguish them.
const loggedCents = (entry, field) => entry[field] === 0 && entry.explicitAmounts !== true ? null : cents(entry[field])
const amount = value => value == null ? null : value / 100
const positiveQty = value => Number.isSafeInteger(value) && value > 0 ? value : null
const moveQty = entry => entry.quantity == null ? 1 : positiveQty(entry.quantity) // legacy journal: one movement per entry
const available = item => item.qty == null ? 1 : positiveQty(item.qty)
const ask = item => item.price > 0 || item.price === 0 && item.askingPriceRecorded === true ? cents(item.price) : null
const date = ts => Number.isFinite(ts) && Number.isFinite(new Date(ts).valueOf()) ? new Date(ts).toISOString() : null

function losslessCents(values) {
  if (!values.length) return 0
  const known = values.filter(value => value != null)
  return known.length ? known.reduce((a, b) => a + b, 0) : null
}

function append(wb, name, headers, rows, widths, amountColumns = []) {
  const data = headers ? [headers, ...rows] : rows
  const ws = XLSX.utils.aoa_to_sheet(data)
  ws['!cols'] = widths.map(wch => ({ wch }))
  if (headers) ws['!autofilter'] = { ref: ws['!ref'] }
  for (let r = headers ? 1 : 0; r < data.length; r++) {
    for (const c of amountColumns) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })]
      if (cell?.t === 'n') cell.z = amountFormat
    }
  }
  XLSX.utils.book_append_sheet(wb, ws, name)
}

const inventoryColumns = [
  'Stock row', 'Lot reference', 'Item', 'Set', 'Card number', 'Game', 'Type', 'Finish', 'Language',
  'Grader', 'Grade', 'Quantity available', 'Asking price / unit', 'Asking price × quantity',
  'Card ID', 'TCGplayer product ID', 'PriceCharting product ID',
]

function stockRows(items) {
  return items.map((item, index) => {
    const price = ask(item), qty = available(item)
    return [
      index + 1, text(item.reportLotId), text(item.name), text(item.setName), text(item.number), text(item.game),
      text(item.type), text(item.priceVariant), text(item._lang), text(item.gradingCompany), text(item.grade),
      qty, amount(price), qty == null || price == null ? null : amount(qty * price),
      text(item.cardId), text(item.tcgplayerId), text(item.pcProductId),
    ]
  })
}

const identityColumns = ['Item', 'Set', 'Card number', 'Game', 'Type', 'Finish', 'Language', 'Grader', 'Grade', 'Card ID', 'TCGplayer product ID', 'PriceCharting product ID']

function identity(entry) {
  return [
    entry.name, entry.setName, entry.number, entry.game, entry.type, entry.priceVariant, entry._lang,
    entry.gradingCompany, entry.grade, entry.cardId, entry.tcgplayerId, entry.pcProductId,
  ].map(text)
}

function summaryRows(booth, items, entries, now) {
  const today = todayEntries(entries, booth.id, now)
  const asks = items.map(item => {
    const qty = available(item), price = ask(item)
    return qty == null || price == null ? null : qty * price
  })
  const summarize = rows => {
    const sales = rows.filter(e => e.kind === 'sale')
    const buys = rows.filter(e => e.kind === 'buy')
    const cash = rows.map(e => loggedCents(e, 'cash'))
    return [
      sales.reduce((sum, e) => sum + (moveQty(e) ?? 0), 0),
      amount(losslessCents(sales.map(e => loggedCents(e, 'cash')))),
      buys.reduce((sum, e) => sum + (moveQty(e) ?? 0), 0),
      amount(losslessCents(buys.map(e => loggedCents(e, 'cash')).map(value => value == null ? null : -value))),
      new Set(rows.filter(e => e.kind === 'trade-out' || e.kind === 'trade-in').map(e => e.tradeId || e.id).filter(Boolean)).size,
      amount(losslessCents(cash.map(value => value == null ? null : Math.max(0, value)))),
      amount(losslessCents(cash.map(value => value == null ? null : Math.max(0, -value)))),
      amount(losslessCents(cash)),
      cash.filter(value => value == null).length,
    ]
  }
  const all = summarize(entries), local = summarize(today)
  const labels = ['Units sold', 'Recorded sale proceeds', 'Units purchased', 'Recorded purchase payments', 'Trades logged',
    'Recorded cash in (all deal types)', 'Recorded cash out (all deal types)', 'Recorded net cash (not profit)', 'Entries without a cash amount']
  return [
    ['Booth', text(booth.name)],
    ['Venue', text(booth.venue)],
    ['Table', text(booth.table)],
    ['Event date', text(booth.date)],
    ['Report generated (UTC)', date(now.valueOf())],
    [],
    ['Inventory', 'Current'],
    ['Listings', items.length],
    ['Units available (known quantities)', items.reduce((sum, item) => sum + (available(item) ?? 0), 0)],
    ['Listings without known quantity', items.filter(item => available(item) == null).length],
    ['Asking price subtotal', amount(losslessCents(asks))],
    ['Listings excluded from asking subtotal', asks.filter(value => value == null).length],
    [],
    ['Activity', 'All saved records', 'Today (device time)'],
    ...labels.map((label, i) => [label, all[i], local[i]]),
    [],
    ['Blank = unknown or not applicable, including ambiguous zero amounts in old records.'],
    ['Inventory covers current booth listings only. Asking prices are not sales.'],
    ['Recorded cash is not profit and may exclude older or missing entries. No currency conversion.'],
  ]
}

export function buildBoothWorkbook(booth, journal, now = new Date()) {
  const items = Array.isArray(booth.items) ? booth.items : []
  const entries = journal.filter(entry => entry.boothId === booth.id)
    .sort((a, b) => (b.ts || 0) - (a.ts || 0))
  const wb = XLSX.utils.book_new()
  append(wb, 'Summary', null, summaryRows(booth, items, entries, now), [41, 23, 23])
  append(wb, 'Inventory', inventoryColumns, stockRows(items),
    [10, 24, 31, 22, 13, 13, 11, 13, 11, 11, 7, 13, 18, 22, 19, 20, 22], [12, 13])

  const salesRows = entries.filter(e => e.kind === 'sale').map(e => {
    const qty = moveQty(e), proceeds = loggedCents(e, 'cash')
    const after = Number.isSafeInteger(e.stockAfter) && e.stockAfter >= 0 ? e.stockAfter : null
    return [date(e.ts), text(e.id), text(e.reportLotId), ...identity(e), qty,
      qty != null && proceeds != null ? amount(Math.round(proceeds / qty)) : null, amount(proceeds), after]
  })
  append(wb, 'Sales', ['Sold at (UTC)', 'Sale ID', 'Lot reference', ...identityColumns, 'Quantity sold', 'Proceeds / unit', 'Sale proceeds', 'Stock after'],
    salesRows, [26, 22, 24, 32, 22, 13, 13, 11, 13, 11, 11, 7, 18, 20, 22, 14, 16, 16, 12], [16, 17])

  const movementRows = entries.map(e => {
    const cash = loggedCents(e, 'cash')
    return [
      date(e.ts), KINDS[e.kind]?.label || text(e.kind), text(e.id), text(e.tradeId), text(e.reportLotId), ...identity(e),
      moveQty(e), amount(loggedCents(e, 'price')), amount(cash),
      Number.isSafeInteger(e.stockAfter) && e.stockAfter >= 0 ? e.stockAfter : null,
    ]
  })
  append(wb, 'Ledger', ['Recorded at (UTC)', 'Action', 'Movement ID', 'Trade group', 'Lot reference', ...identityColumns,
    'Quantity moved', 'Logged item amount', 'Cash movement (+in / −out)', 'Stock after'],
    movementRows, [26, 16, 22, 22, 24, 32, 22, 13, 13, 11, 13, 11, 11, 7, 18, 20, 22, 15, 18, 24, 12], [18, 19])
  return wb
}

export function exportBoothLedger(booth, entries) {
  const now = new Date()
  const stem = (booth.name || 'booth').replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '').toLowerCase().slice(0, 65)
  XLSX.writeFile(buildBoothWorkbook(booth, entries, now), `${stem || 'booth'}_inventory_and_sales_${now.toISOString().slice(0, 10)}.xlsx`, { compression: true })
}
