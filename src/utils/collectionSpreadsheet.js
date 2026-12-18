import * as XLSX from 'xlsx'
import { convertRow, parseCsvRows } from './collectrImport.js'
import { parseGradedGuideRef } from './gradedGuide.js'

const COLORS = ['#58a6ff', '#f5a623', '#3fb950', '#da3633', '#a371f7']
const TYPES = new Map([
  ['card', 'card'], ['raw', 'card'], ['single', 'card'], ['raw card', 'card'],
  ['sealed', 'sealed'], ['sealed product', 'sealed'],
  ['graded', 'graded'], ['graded slab', 'graded'], ['slab', 'graded'],
])
const GAMES = new Map([
  ['pokemon', 'pokemon'], ['pokemon tcg', 'pokemon'],
  ['magic', 'magic'], ['mtg', 'magic'], ['magic the gathering', 'magic'],
  ['yugioh', 'yugioh'], ['yu gi oh', 'yugioh'], ['lorcana', 'lorcana'], ['disney lorcana', 'lorcana'],
  ['one piece', 'one-piece'], ['one piece card game', 'one-piece'], ['one piece tcg', 'one-piece'],
  ['riftbound', 'riftbound'], ['riftbound league of legends tcg', 'riftbound'],
])
const ALIASES = {
  name: ['name', 'card name', 'product name'], game: ['game', 'tcg', 'category'],
  shelf: ['shelf', 'shelf name', 'portfolio', 'portfolio name'],
  type: ['type', 'product type'], quantity: ['quantity', 'qty'],
  language: ['language', 'lang'], set: ['set', 'set name'], setId: ['set id'],
  number: ['card', 'card number', 'collector number'],
  variant: ['finish variant', 'finish', 'variant', 'variance'],
  condition: ['condition', 'card condition'], grader: ['grader', 'grading company'], grade: ['grade'],
  cardId: ['card id'], sku: ['tcgplayer product id', 'tcgplayer id', 'sku'],
  pcId: ['pricecharting product id'], pcGuide: ['pricecharting guide'], upc: ['upc'],
  paid: ['purchase price each', 'purchase price', 'price paid', 'cost', 'average cost paid'],
  value: ['current estimate each', 'current estimate', 'current price', 'market price'],
  purchased: ['purchase date', 'date added'], added: ['added at'], updated: ['estimate updated at'],
  notes: ['notes'], shelfId: ['shelf id'],
}
const cellText = value => value == null ? '' : String(value).trim()
const isFilled = value => cellText(value) !== ''
const normalize = value => cellText(value).replace(/^\uFEFF/, '').normalize('NFD').replace(/\p{M}/gu, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const isHeader = (headers, ...keys) => keys.every(key => headers.includes(key))
const valuesAt = (row, headers) => Object.fromEntries(headers.map((h, i) => [h, row[i] ?? '']))
const looksRarebox = h => isHeader(h, 'shelf', 'type', 'name', 'game', 'shelf id', 'purchase price each', 'current estimate each')
const looksProvider = h => isHeader(h, 'portfolio name', 'category', 'product name', 'card number')
const canMap = h => ALIASES.name.some(k => h.includes(k)) && ALIASES.game.some(k => h.includes(k))
const error = message => { throw new Error(message) }

function usd(value) {
  if (!isFilled(value)) return null
  if (typeof value !== 'number' && !/^\$?\s*(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(cellText(value))) {
    error('Use a non-negative USD amount.')
  }
  const n = typeof value === 'number' ? value : Number(cellText(value).replace(/[$,\s]/g, ''))
  if (!Number.isFinite(n) || n < 0 || n > Number.MAX_SAFE_INTEGER / 100) error('Use a non-negative USD amount.')
  return n
}
function quantity(value) {
  if (!isFilled(value)) return 1
  const n = Number(cellText(value))
  if (!/^\d+$/.test(cellText(value)) || !Number.isSafeInteger(n) || n < 1) error('Quantity must be a positive whole number.')
  return n
}
function numericId(value, label) {
  if (!isFilled(value)) return undefined
  const id = cellText(value)
  if (!/^\d+$/.test(id) || (typeof value === 'number' && !Number.isSafeInteger(value))) error(label + ' must be an exact numeric identifier.')
  return id
}
function dateText(value, dateOnly = false) {
  if (!isFilled(value)) return null
  if (typeof value === 'number') {
    const d = XLSX.SSF.parse_date_code(value)
    if (d && d.y && d.m && d.d) value = new Date(Date.UTC(d.y, d.m - 1, d.d, d.H, d.M, d.S))
  }
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) error('Use a valid date.')
    return dateOnly ? value.toISOString().slice(0, 10) : value.toISOString()
  }
  const raw = cellText(value)
  const isoPrefix = /^\d{4}-\d{2}-\d{2}/.exec(raw)?.[0]
  const day = isoPrefix && Date.parse(isoPrefix + 'T00:00:00Z')
  if (isoPrefix && (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== isoPrefix)) error('Use a valid date.')
  if (dateOnly && isoPrefix) return isoPrefix
  if (!Number.isFinite(Date.parse(raw))) error('Use a valid date.')
  return raw
}
function language(value) {
  const t = normalize(value)
  if (!t) return undefined
  const aliases = { jp: 'ja', japanese: 'ja', english: 'en', french: 'fr', german: 'de', spanish: 'es',
    italian: 'it', korean: 'ko', chinese: 'zh', portuguese: 'pt' }
  return aliases[t] || t.replace(/ /g, '-')
}
function readGrade(grader, grade) {
  const raw = cellText(grade)
  const combined = /^([a-z]+)\s+(\d+(?:\.\d+)?)$/i.exec(raw)
  const company = (cellText(grader) || combined?.[1] || '').toUpperCase()
  const label = combined?.[2] || raw
  if (!['PSA', 'BGS', 'CGC', 'ACE'].includes(company) || !/^\d+(?:\.\d+)?$/.test(label)
    || Number(label) < 1 || Number(label) > 10 || (combined && company !== combined[1].toUpperCase())) {
    error('A graded holding needs a supported grader and grade (1–10).')
  }
  return { gradingCompany: company, grade: label }
}
function readGuide(value) {
  const raw = cellText(value)
  if (!raw) return ''
  const ref = parseGradedGuideRef(raw.startsWith('/game/') ? 'https://www.pricecharting.com' + raw : raw)
  if (!ref) error('The price guide link must identify a supported pricing product.')
  return ref.path || '/game/' + ref.id
}
function itemOf(row, headers) {
  const get = key => {
    const match = ALIASES[key].map(label => headers.indexOf(label)).find(i => i >= 0)
    return match == null ? undefined : row[match]
  }
  const name = cellText(get('name'))
  const game = GAMES.get(normalize(get('game')))
  if (!name || !game) error('A name and a supported game are required.')
  const rawType = normalize(get('type'))
  const hadGrade = isFilled(get('grader')) || (isFilled(get('grade')) && normalize(get('grade')) !== 'ungraded')
  const type = rawType ? TYPES.get(rawType) : hadGrade ? 'graded' : 'card'
  if (!type || (hadGrade && type !== 'graded')) error('Use Card, Sealed, or Graded Slab for Type.')
  const lang = language(get('language'))
  const setName = cellText(get('set'))
  const setId = cellText(get('setId'))
  const number = cellText(get('number'))
  const cardId = cellText(get('cardId'))
  const variant = cellText(get('variant'))
  const paid = usd(get('paid'))
  const value = usd(get('value'))
  const pcGuide = readGuide(get('pcGuide'))
  const item = {
    id: crypto.randomUUID(), type, game, quantity: quantity(get('quantity')),
    purchasePrice: paid ?? 0, purchasePriceRecorded: paid !== null,
    purchaseDate: dateText(get('purchased'), true), notes: cellText(get('notes')),
    addedAt: dateText(get('added')) || new Date().toISOString(),
    lastPriceUpdate: value !== null ? dateText(get('updated')) : null,
    tcgplayerId: numericId(get('sku'), 'TCGplayer Product ID'),
    pcProductId: numericId(get('pcId'), 'PriceCharting Product ID'),
    upc: cellText(get('upc')) || undefined,
  }
  if (lang) item._lang = lang
  if (isFilled(get('condition'))) item.condition = cellText(get('condition'))
  if (type === 'sealed') {
    return Object.assign(item, {
      name, setName, setId: setId || undefined, variant: variant || undefined, currentValue: value,
      pcUrl: pcGuide ? 'https://www.pricecharting.com' + pcGuide : '', imageUrl: '',
    })
  }
  const cardData = { name, number, set: { name: setName, ...(setId ? { id: setId } : {}) },
    ...(lang ? { _lang: lang } : {}), ...(cardId ? { id: cardId } : {}), images: { small: '', large: '' } }
  Object.assign(item, { cardId: cardId || undefined, cardData, priceVariant: variant || null })
  if (type === 'graded') return Object.assign(item, readGrade(get('grader'), get('grade')), {
    currentValue: value, pcGuidePath: pcGuide || undefined, slabPriceMode: 'manual',
  })
  return Object.assign(item, { currentMarketPrice: value })
}
function providerItem(row, headers, rawHeaders) {
  const raw = Object.fromEntries(rawHeaders.map((header, i) => [cellText(header), cellText(row[i])]))
  const normalized = valuesAt(row, headers)
  const category = normalize(normalized.category)
  const game = GAMES.get(category) || GAMES.get(category.replace(/\s+(?:japan|japanese|jp|english|en)$/, ''))
  if (!cellText(normalized['product name']) || !game) {
    error('A name and a supported game are required.')
  }
  // Supply the native importer’s exact column aliases, including stamped prices.
  for (const key of ['Portfolio Name', 'Category', 'Set', 'Product Name', 'Card Number', 'Rarity', 'Variance',
    'Grade', 'Card Condition', 'Average Cost Paid', 'Quantity', 'Price Override', 'Date Added', 'Notes']) {
    raw[key] = cellText(normalized[normalize(key)])
  }
  // Some apps append a game abbreviation or the word TCG to the category.
  raw.Category = game === 'one-piece' ? 'one piece' : game
  const { item } = convertRow(raw)
  const paid = usd(normalized['average cost paid'])
  const marketName = headers.find(h => h === 'market price' || h.startsWith('market price '))
  const override = usd(normalized['price override'])
  const estimate = override ?? usd(normalized[marketName])
  Object.assign(item, {
    game, purchasePrice: paid ?? 0, purchasePriceRecorded: paid !== null, quantity: quantity(normalized.quantity),
    lastPriceUpdate: null, purchaseDate: dateText(normalized['date added'], true),
  })
  const lang = language(normalized.language)
    || ((game === 'pokemon' || game === 'one-piece') && /(?:\b(?:Japanese|Japan)\b|\(JP\)|\bjp$)/i.test(
      [raw['Product Name'], raw.Set, category].join(' ')) ? 'ja' : undefined)
  if (lang) item._lang = lang
  const sku = numericId(normalized['tcgplayer product id'], 'TCGplayer Product ID')
  if (sku) item.tcgplayerId = sku
  if (item.type === 'card') item.currentMarketPrice = estimate
  else item.currentValue = estimate
  if (item.type === 'sealed' && estimate != null) item.sealedPriceMode = override != null ? 'manual' : 'imported-market'
  return item
}
const rowsOf = (workbook, name) => workbook?.Sheets?.[name]
  ? XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, defval: '', blankrows: false, raw: true })
  : []

export function readSpreadsheet({ workbook, csv } = {}) {
  const sheets = workbook ? workbook.SheetNames.flatMap((name, i) => workbook.Workbook?.Sheets?.[i]?.Hidden
    ? [] : [{ name, load: () => rowsOf(workbook, name) }])
    : [{ name: null, load: () => parseCsvRows(String(csv || '').replace(/^\uFEFF/, '')) }]
  let source, rows, kind
  if (workbook?.SheetNames.includes('Items')) {
    const canonical = rowsOf(workbook, 'Items')
    if (looksRarebox((canonical[0] || []).map(normalize))) {
      rows = canonical; source = 'Items'; kind = 'Rarebox workbook'
    }
  }
  if (!rows) {
    for (const sheet of sheets) {
      const candidate = sheet.load()
      const headers = (candidate[0] || []).map(normalize)
      if (!canMap(headers)) continue
      rows = candidate; source = sheet.name
      kind = looksProvider(headers) ? 'Portfolio export' : 'Spreadsheet'
      break
    }
  }
  if (!rows) error('No compatible sheet found. Use the template with Name and Game columns, or select a portfolio export.')
  const keys = (rows[0] || []).map(normalize).filter(Boolean)
  if (new Set(keys).size !== keys.length) error('Duplicate column headers. Use one column for each field.')
  const headers = rows[0].map(normalize)
  const groups = new Map()
  const add = (name, oldId = '') => {
    const key = oldId ? 'id:' + oldId : 'name:' + name
    if (!groups.has(key)) groups.set(key, { id: crypto.randomUUID(), name, color: COLORS[groups.size % COLORS.length],
      createdAt: new Date().toISOString(), items: [] })
    return groups.get(key)
  }
  if (kind === 'Rarebox workbook') {
    const overview = rowsOf(workbook, 'Overview')
    const names = (overview[0] || []).map(normalize)
    if (isHeader(names, 'shelf', 'shelf id', 'sheet', 'holdings')) {
      for (const row of overview.slice(1)) {
        const id = cellText(row[names.indexOf('shelf id')])
        const name = cellText(row[names.indexOf('shelf')])
        if (id && name) add(name, id)
      }
    } else if (rows.length === 1) {
      const summary = rowsOf(workbook, 'Summary')
      if (normalize(summary[0]?.[0]) === 'shelf summary') {
        const name = cellText(summary.find(row => normalize(row[0]) === 'shelf name')?.[1])
        if (name) add(name)
      }
    }
  }
  let skipped = 0
  const issues = []
  for (const [i, row] of rows.slice(1).entries()) {
    if (!row.some(isFilled)) continue
    try {
      const map = valuesAt(row, headers)
      const item = kind === 'Portfolio export' ? providerItem(row, headers, rows[0]) : itemOf(row, headers)
      const name = ALIASES.shelf.map(h => cellText(map[h])).find(Boolean) || 'Imported collection'
      add(name, kind === 'Rarebox workbook' ? cellText(map['shelf id']) : '').items.push(item)
    } catch (err) {
      skipped++
      if (issues.length < 5) issues.push('Row ' + (i + 2) + ': ' + err.message)
    }
  }
  const portfolios = [...groups.values()]
  if (!portfolios.length) error(issues[0] || 'No holdings found in the selected sheet.')
  return { portfolios, kind, source, count: portfolios.reduce((n, p) => n + p.items.length, 0), skipped, issues }
}
export async function parseCollectionFile(file) {
  if (!file?.size) error('Choose a non-empty spreadsheet.')
  if (file.size > 25_000_000) error('This file is larger than 25 MB. Split it into smaller files first.')
  const ext = (file.name || '').split('.').pop().toLowerCase()
  if (ext === 'csv') return readSpreadsheet({ csv: await file.text() })
  if (ext !== 'xlsx' && ext !== 'xls') error('Choose an Excel workbook (.xlsx or .xls) or CSV.')
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true })
  return readSpreadsheet({ workbook })
}

export function downloadSpreadsheetTemplate() {
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[
    'Shelf', 'Name', 'Game', 'Type', 'Quantity', 'Language', 'Set', 'Card #', 'Finish / Variant', 'Condition',
    'Grader', 'Grade', 'Card ID', 'TCGplayer Product ID', 'Purchase Price (each)', 'Current Estimate (each)', 'Notes',
  ]]), 'Collection')
  XLSX.writeFile(wb, 'rarebox-import-template.xlsx')
}
