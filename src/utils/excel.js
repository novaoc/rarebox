import * as XLSX from 'xlsx'
import { compareShelfCosts, estimatedTotal, estimatedUnit, lotGain, lotGainPct, lotQuantity, paidTotal, paidUnit } from './shelfValuation.js'

const moneyFormat = '"$"#,##0.00;[Red]("$"#,##0.00)'
const unitFormat = '"$"#,##0.00##'
const percentFormat = '0.00%'
const itemsOf = shelf => Array.isArray(shelf?.items) ? shelf.items : []
const text = value => value == null || value === '' ? null : String(value)
const first = (...values) => values.find(value => value != null && value !== '')
const percent = value => value == null ? null : value / 100
const totalQuantity = items => items.reduce((sum, item) => sum + lotQuantity(item), 0)
const games = { pokemon: 'Pokémon', mtg: 'Magic: The Gathering', magic: 'Magic: The Gathering',
  yugioh: 'Yu-Gi-Oh!', lorcana: 'Lorcana', 'one-piece': 'One Piece', riftbound: 'Riftbound' }
const types = { card: 'Card', sealed: 'Sealed', graded: 'Graded Slab' }

function uniqueSheetName(name, used) {
  // Excel treats sheet titles case-insensitively, also after truncation.
  // Preserve the full original labels in the workbook rows, not in tab titles.
  const base = String(name || '').normalize('NFC')
    .replace(/[\\/:?*\[\]\x00-\x1f]/g, ' ').trim().replace(/^'+|'+$/g, '').trim() || 'Shelf'
  const clip = (length) => base.slice(0, length).replace(/[\uD800-\uDBFF]$/, '').replace(/[ '\s]+$/, '') || 'Shelf'
  let candidate = clip(31)
  for (let n = 2; used.has(candidate.toLowerCase()); n++) {
    const suffix = ' (' + n + ')'
    candidate = clip(31 - suffix.length) + suffix
  }
  used.add(candidate.toLowerCase())
  return candidate
}

function append(wb, name, rows, widths, formats = {}, filter = false) {
  // AOA strings remain string cells (including user notes starting with "=").
  // Missing values are blank cells; numeric 0 remains a real number.
  const sheet = XLSX.utils.aoa_to_sheet(rows)
  sheet['!cols'] = widths.map(wch => ({ wch }))
  if (filter) sheet['!autofilter'] = { ref: sheet['!ref'] }
  for (const [column, format] of Object.entries(formats)) {
    for (let row = 1; row < rows.length; row++) {
      const cell = sheet[XLSX.utils.encode_cell({ r: row, c: Number(column) })]
      if (cell?.t === 'n') cell.z = format
    }
  }
  XLSX.utils.book_append_sheet(wb, sheet, name)
}

function appendItems(wb, tab, portfolios, predicate = () => true) {
  const headers = ['Shelf', 'Type', 'Name', 'Game', 'Language', 'Set', 'Set ID', 'Card #', 'Finish / Variant',
    'Condition', 'Grader', 'Grade', 'Card ID', 'TCGplayer Product ID', 'PriceCharting Product ID',
    'PriceCharting guide', 'UPC', 'Quantity', 'Purchase Price (each)', 'Current Estimate (each)', 'Total Cost',
    'Total Estimate', 'Estimated Gain/Loss', 'Return %', 'Purchase Date', 'Added At', 'Estimate Updated At', 'Notes', 'Shelf ID']
  const rows = portfolios.flatMap(shelf => itemsOf(shelf).filter(predicate).map(item => {
    const card = item.cardData || {}
    const game = item.game || card.game || 'pokemon'
    const unit = estimatedUnit(item)
    const language = first(item._lang, card._lang, item.lang, card.lang)
    return [
      text(shelf.name), types[item.type] || text(item.type),
      text(item.type === 'sealed' ? first(item.name, card.name) : first(card.name, item.name)),
      games[game] || text(game), text(language)?.toUpperCase() ?? null,
      text(first(card.set?.name, item.setName)), text(first(card.set?.id, item.setId)),
      text(first(card.number, item.number)), text(first(item.priceVariant, item.variant)),
      text(item.condition), text(item.gradingCompany), text(item.grade), text(first(item.cardId, card.id)),
      text(first(item.tcgplayerId, card.tcgplayerId, card.tcgplayer_id)), text(item.pcProductId),
      text(first(item.pcGuidePath, item.pcUrl)), text(item.upc), lotQuantity(item),
      paidUnit(item), unit, paidTotal(item), estimatedTotal(item), lotGain(item), percent(lotGainPct(item)),
      text(item.purchaseDate), text(item.addedAt), unit == null ? null : text(item.lastPriceUpdate), text(item.notes),
      text(shelf.id),
    ]
  }))
  append(wb, tab, [headers, ...rows],
    [24, 15, 34, 22, 12, 24, 16, 11, 20, 16, 14, 9, 22, 22, 24, 28, 16,
      10, 20, 23, 16, 17, 23, 14, 16, 25, 25, 34, 24],
    { 18: unitFormat, 19: unitFormat, 20: moneyFormat, 21: moneyFormat, 22: moneyFormat, 23: percentFormat }, true)
}

export function buildSummarySheet(portfolio) {
  const items = itemsOf(portfolio)
  const stats = compareShelfCosts(items)
  return [
    ['Shelf Summary', ''],
    ['Shelf Name', portfolio.name],
    ['Total Items', items.length],
    ['Total Quantity', totalQuantity(items)],
    ['Holdings with an Estimate', stats.priced],
    ['Holdings with Recorded Cost', stats.costed],
    ['Recorded Purchase Cost', stats.recordedPaid],
    ['Estimated Value', stats.estimated],
    ['Holdings with Cost and Estimate', stats.comparable],
    ['Recorded Cost (Comparable Holdings)', stats.paid],
    ['Estimated Value (Comparable Holdings)', stats.compareEstimated],
    ['Estimated Gain/Loss', stats.gain],
    ['Return % (Comparable Holdings)', percent(stats.gainPct)],
    ['Currency', 'USD'],
    ['Export Date (UTC)', new Date().toISOString().slice(0, 10)],
  ]
}

export function buildPortfolioWorkbook(portfolio) {
  const wb = XLSX.utils.book_new()
  const rows = buildSummarySheet(portfolio)
  const ws = XLSX.utils.aoa_to_sheet(rows)
  ws['!cols'] = [{ wch: 41 }, { wch: 26 }]
  for (const index of [6, 7, 9, 10, 11, 12]) {
    const cell = ws[XLSX.utils.encode_cell({ r: index, c: 1 })]
    if (cell?.t === 'n') cell.z = index === 12 ? percentFormat : moneyFormat
  }
  XLSX.utils.book_append_sheet(wb, ws, 'Summary')
  appendItems(wb, 'Items', [portfolio])
  const items = itemsOf(portfolio)
  if (items.some(i => i.type === 'card') && items.some(i => i.type !== 'card')) {
    appendItems(wb, 'Cards', [portfolio], item => item.type === 'card')
  }
  return wb
}

export function buildAllPortfoliosWorkbook(portfolios) {
  const wb = XLSX.utils.book_new()
  const used = new Set(['overview', 'items', 'history'])
  const tabs = portfolios.map(shelf => uniqueSheetName(shelf.name, used))
  const overviewRow = (name, tab, id, items) => {
    const s = compareShelfCosts(items)
    return [name, tab, id, s.count, totalQuantity(items), s.priced, s.costed, s.recordedPaid, s.estimated,
      s.comparable, s.paid, s.compareEstimated, s.gain, percent(s.gainPct)]
  }
  const headers = ['Shelf', 'Sheet', 'Shelf ID', 'Holdings', 'Quantity', 'Priced Holdings', 'Holdings with Recorded Cost',
    'Recorded Purchase Cost (USD)', 'Estimated Value (USD)', 'Comparable Holdings', 'Comparable Cost (USD)',
    'Comparable Estimate (USD)', 'Estimated Gain/Loss (USD)', 'Return %']
  append(wb, 'Overview', [headers, overviewRow('All shelves', 'Items', null, portfolios.flatMap(itemsOf)),
    ...portfolios.map((shelf, i) => overviewRow(text(shelf.name), tabs[i], text(shelf.id), itemsOf(shelf)))],
    [28, 28, 24, 12, 12, 18, 27, 29, 24, 23, 24, 27, 26, 13],
    { 7: moneyFormat, 8: moneyFormat, 10: moneyFormat, 11: moneyFormat, 12: moneyFormat, 13: percentFormat })
  appendItems(wb, 'Items', portfolios)
  portfolios.forEach((shelf, i) => appendItems(wb, tabs[i], [shelf]))
  return wb
}

export function exportPortfolioToExcel(portfolio, filename = null) {
  const stem = (portfolio.name || '').normalize('NFC').replace(/[^\p{L}\p{N}_-]+/gu, '_')
    .slice(0, 80).replace(/^_+|_+$/g, '') || 'collection'
  XLSX.writeFile(buildPortfolioWorkbook(portfolio), filename || stem + '_shelf.xlsx')
}

export function exportAllPortfolios(portfolios, filename = 'all_shelves.xlsx') {
  XLSX.writeFile(buildAllPortfoliosWorkbook(portfolios), filename)
}
