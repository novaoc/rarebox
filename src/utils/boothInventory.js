// A listing's ask, acquisition cost and observed market are three different
// numbers. A frozen QR carries the ask only, never a guide or cost basis.
export function moneyOrNull(n) {
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null
}

// A report-only ID distinguishes physically separate copies of the same SKU.
// The share format is a public allow-list and does not contain this field.
const reportIdPattern = /^lot-[a-z0-9-]+$/i
export function ensureReportLotId(listing, used = null) {
  if (!listing) return null
  if (!reportIdPattern.test(listing.reportLotId || '') || used?.has(listing.reportLotId)) {
    const token = globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now().toString(36)
    listing.reportLotId = 'lot-' + token
  }
  used?.add(listing.reportLotId)
  return listing.reportLotId
}
export function ensureBoothReportLotIds(booth) {
  const used = new Set()
  let changed = false
  for (const item of booth.items || []) {
    const prior = item.reportLotId
    if (ensureReportLotId(item, used) !== prior) changed = true
  }
  return changed
}

export function saveListingAsk(item) {
  const amount = moneyOrNull(item.price)
  item.askingPriceRecorded = amount != null
  item.price = amount ?? 0
}

export function lotIdentity(item) {
  // These fields stay local by default. The QR has its own public allow-list.
  const out = {}
  for (const field of ['grade', 'gradingCompany', 'certNumber', 'priceVariant', 'sealedType',
    'pcProductId', 'pcGuidePath', 'slabPriceMode', 'tcgplayerId', 'upc', '_lang', 'setId', 'rarity']) {
    if (item[field] != null && item[field] !== '') out[field] = item[field]
  }
  return out
}

export function lotLabel(item) {
  const kind = item.type === 'graded'
    ? [item.gradingCompany, item.grade].filter(Boolean).join(' ') || 'Graded'
    : item.type === 'sealed' ? 'Sealed' : ''
  return [kind, item.priceVariant, (item._lang || item.cardData?._lang)?.toUpperCase(),
    item.setName || item.cardData?.set?.name, (item.number || item.cardData?.number) && '#' + (item.number || item.cardData?.number)]
    .filter(Boolean).join(' · ')
}

// Vue must recreate the picker when the catalog ID stays the same but
// the finish or requested grade changes. Each picker owns its checked quote.
export function boothSearchRowKey(card) {
  return JSON.stringify([card.graded ? 'graded' : card.sealed ? 'sealed' : 'card',
    card.game, card.id, card.set, card.number, card._lang, card.priceVariant, card.tcgplayerId,
    card.selectedGrade?.gradingCompany, card.selectedGrade?.grade])
}

export function catalogListing(c) {
  const type = c.graded ? 'graded' : c.sealed ? 'sealed' : 'card'
  const market = moneyOrNull(c.price)
  return {
    type, game: c.game || 'pokemon', ...lotIdentity(c),
    // PriceCharting product IDs are not single-card catalog IDs.
    cardId: type === 'graded' && !c.catalogSlab ? '' : String(c.id ?? ''),
    ...(type === 'graded' && !c.catalogSlab ? { pcProductId: String(c.id) } : {}),
    ...(type === 'sealed' ? { tcgplayerId: String(c.id), sealedType: 'sealed' } : {}),
    name: c.name || '', setName: c.set || '', number: c.number || '', qty: 1,
    img: c.image || '', price: market ?? 0, market, priceStamp: c.priceStamp,
  }
}

export function shelfListing(item) {
  const market = moneyOrNull(item.type === 'card' ? item.currentMarketPrice : item.currentValue)
  return {
    type: item.type || 'card', game: item.game || 'pokemon',
    ...lotIdentity(item), _lang: item._lang || item.cardData?._lang || null,
    cardId: item.cardId || item.cardData?.id || (item.type === 'sealed' && item.tcgplayerId) || '',
    name: item.cardData?.name || item.name || 'Item',
    setName: item.cardData?.set?.name || item.setName || '',
    setId: item.cardData?.set?.id || '', number: item.cardData?.number || '',
    qty: item.quantity || 1, price: market ?? 0, market,
    priceStamp: item.lastPriceUpdate, img: item.cardData?.images?.small || item.imageUrl || '',
  }
}

export function listingToShelfItem(it, { purchasePrice = 0, qty = null } = {}) {
  const type = ['graded', 'sealed'].includes(it.type) ? it.type : 'card'
  const market = moneyOrNull(it.market)
  const base = {
    type, ...lotIdentity(it), game: it.game || 'pokemon',
    cardId: it.cardId || undefined, quantity: qty ?? (it.qty || 1),
    purchasePrice, purchaseDate: new Date().toISOString().slice(0, 10), notes: '',
    lastPriceUpdate: market == null ? null : it.priceStamp || new Date().toISOString(),
  }
  if (type === 'sealed') {
    return {
      ...base, name: it.name, setName: it.setName, imageUrl: it.img,
      sealedType: it.sealedType || 'sealed', currentValue: market,
    }
  }
  return {
    ...base,
    cardData: {
      name: it.name || '', number: it.number || '',
      set: { id: it.setId, name: it.setName || '' },
      images: { small: it.img || '' }, _lang: it._lang || null, rarity: it.rarity || '',
    },
    ...(type === 'graded' ? { currentValue: market } : { currentMarketPrice: market }),
  }
}
