// Comparison only: no stock, collection or journal mutations.
export const MAX_TRADE_CASH = 10000000 // cents ($100,000)

export function parseTradeCash(raw) {
  const text = String(raw ?? '').trim()
  if (!text) return 0
  if (!/^(?:\d{1,6}(?:\.\d{1,2})?|\.\d{1,2})$/.test(text)) return null
  const cents = Math.round(Number(text) * 100)
  return cents <= MAX_TRADE_CASH ? cents : null
}

export function gradeMultiplier(company, grade) {
  const multipliers = {
    PSA: { '10': 2.0, '9': 1.5, '8': 1.2, '7': 1.0, '6': 0.8, '5': 0.7, '4': 0.5, '3': 0.4, '2': 0.3, '1': 0.2 },
    BGS: { '10': 2.0, '9.5': 1.7, '9': 1.4, '8.5': 1.2, '8': 1.1, '7': 1.0, '6': 0.8, '5': 0.7, '4': 0.5, '3': 0.4, '2': 0.3, '1': 0.2 },
    CGC: { '10': 2.0, '9.5': 1.5, '9': 1.3, '8.5': 1.1, '8': 1.0, '7': 0.8, '6': 0.7, '5': 0.6, '4': 0.5, '3': 0.4, '2': 0.3, '1': 0.2 },
    SGC: { '10': 1.8, '9.5': 1.4, '9': 1.2, '8': 1.0, '7': 0.8, '6': 0.7, '5': 0.6, '4': 0.5, '3': 0.4, '2': 0.3, '1': 0.2 },
  }
  return Object.hasOwn(multipliers, company) && Object.hasOwn(multipliers[company], grade) ? multipliers[company][grade] : 1
}

export function tradeLineCents(item) {
  // An acquisition cost is not a market quote. In particular a new null quote
  // must stay null, without inheriting an unrelated saved purchase price.
  const base = item?.currentMarketPrice ?? item?.marketPrice
  if (!Number.isFinite(base) || base < 0) return null
  const quantity = Number.isSafeInteger(item.quantity) && item.quantity > 0 ? item.quantity : 1
  const multiplier = item.graded ? gradeMultiplier(item.gradeCompany, item.grade) : 1
  const cents = Math.round(base * multiplier * 100) * quantity
  return Number.isSafeInteger(cents) ? cents : null
}

export function compareTradeSide(items, cashCents = 0) {
  let priced = 0
  let cents = cashCents
  for (const item of items) {
    const line = tradeLineCents(item)
    if (line == null) continue
    priced++
    cents += line
  }
  return { cents, missing: items.length - priced, hasEntries: items.length > 0 || cashCents > 0 }
}
