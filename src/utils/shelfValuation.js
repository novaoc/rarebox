// Cost and market are separate observations. Legacy add paths stored a blank
// purchase as 0, so only a confirmed zero is a known acquisition cost.
export const finiteMoney = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null
export function lotQuantity(item) {
  const input = item?.quantity
  const quantity = typeof input === 'string' && /^\d+$/.test(input.trim()) ? Number(input) : input
  return Number.isSafeInteger(quantity) && quantity > 0 ? quantity : 1
}
export function paidUnit(item) {
  const paid = finiteMoney(item?.purchasePrice)
  return paid > 0 || (paid === 0 && item.purchasePriceRecorded === true) ? paid : null
}
export const estimatedUnit = item => finiteMoney(item?.type === 'card' ? item.currentMarketPrice : item?.currentValue)
const usd = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol' })
export const money = value => value == null ? '—' : usd.format(value)
export const signedMoney = value => value == null ? '—' : (value > 0 ? '+' : value < 0 ? '−' : '') + money(Math.abs(value))
export const signedPct = value => value == null ? '—' : (value > 0 ? '+' : value < 0 ? '−' : '') + Math.abs(value).toFixed(1) + '%'
const toCents = (amount, quantity) => Math.round(amount * quantity * 100 + 1e-8)
export const paidTotal = item => paidUnit(item) == null ? null : toCents(paidUnit(item), lotQuantity(item)) / 100
export const estimatedTotal = item => estimatedUnit(item) == null ? null : toCents(estimatedUnit(item), lotQuantity(item)) / 100

export function compareShelfCosts(items) {
  let total = 0, priced = 0, comparable = 0, paid = 0, pricedCost = 0, costed = 0, recordedPaid = 0
  for (const item of items) {
    const qty = lotQuantity(item)
    const value = estimatedUnit(item)
    const purchase = paidUnit(item)
    if (purchase != null) {
      costed++
      recordedPaid += toCents(purchase, qty)
    }
    if (value == null) continue
    const cents = toCents(value, qty)
    total += cents
    priced++
    if (purchase == null) continue
    comparable++
    paid += toCents(purchase, qty)
    pricedCost += cents
  }
  return {
    count: items.length, priced, costed, comparable,
    recordedPaid: costed ? recordedPaid / 100 : null,
    estimated: priced ? total / 100 : null,
    compareEstimated: comparable ? pricedCost / 100 : null,
    paid: comparable ? paid / 100 : null,
    gain: comparable ? (pricedCost - paid) / 100 : null,
    gainPct: comparable && paid > 0 ? (pricedCost - paid) / paid * 100 : null,
  }
}

export function lotGain(item) {
  const value = estimatedUnit(item)
  const paid = paidUnit(item)
  const quantity = lotQuantity(item)
  return value == null || paid == null ? null : (toCents(value, quantity) - toCents(paid, quantity)) / 100
}

export function lotGainPct(item) {
  const paid = paidTotal(item)
  const gain = lotGain(item)
  return gain != null && paid > 0 ? gain / paid * 100 : null
}

function quoteKey(item) {
  const game = item.game || 'pokemon'
  const lang = item._lang || item.cardData?._lang || 'en'
  if (item.type === 'graded') {
    const guide = item.pcGuidePath || item.pcProductId
    return guide && item.gradingCompany && item.grade
      ? JSON.stringify(['graded', game, lang, guide, item.gradingCompany, item.grade]) : null
  }
  if (item.type === 'sealed') {
    return /^\d+$/.test(String(item.tcgplayerId || ''))
      ? JSON.stringify(['sealed', game, lang, String(item.tcgplayerId)]) : null
  }
  if (item.type === 'card' && item.cardId) {
    return JSON.stringify(['card', game, lang, item.cardId, item.priceVariant || null, item.cardData?.number || null])
  }
  return null
}

export function observedAtSource(item, price, stamp) {
  const x = typeof stamp === 'string' ? Date.parse(stamp) : NaN
  const key = quoteKey(item)
  return key && finiteMoney(price) != null && Number.isFinite(x) && x <= Date.now()
    ? { key, x, y: price } : null
}

export function exactCurrentObservation(item) {
  const row = item.marketObservation
  if (row && row.key === quoteKey(item) && finiteMoney(row.y) != null
    && Number.isFinite(row.x) && row.x <= Date.now() && row.y === estimatedUnit(item)) return row
  // Existing tracked slabs already pin the exact canonical printing and
  // company/grade. Do not treat standalone manual/inherited prices as guides.
  if (item.type === 'graded' && item.slabPriceMode === 'guide' && item.pcGuidePath) {
    return observedAtSource(item, estimatedUnit(item), item.lastPriceUpdate)
  }
  return null
}

export function matchesSavedObservation(item, quote) {
  return quote && quote.key === quoteKey(item) && finiteMoney(quote.y) != null
    && Number.isFinite(quote.x) && quote.x <= Date.now()
}
