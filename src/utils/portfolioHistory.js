import { buildRecordedChartSeries } from '../services/priceHistory.js'

export const DAY = 86400000

// Do not silently substitute a normal printing for a foil, or vice versa.
export function exactSeries(history, variant) {
  if (!variant && Object.keys(history?.variants || {}).length !== 1) return []
  return buildRecordedChartSeries(history, variant || null).series
}

// Compare today's quantities only on dates shared by every participating
// lot. Missing prices are not $0; carry-forward would hide gaps in the feed.
export function sharedHistory(lots) {
  let totals = null
  let covered = 0
  for (const { quantity, series } of lots) {
    if (!Number.isSafeInteger(quantity) || quantity < 1) continue
    const prices = new Map()
    for (const { x, y } of series) {
      if (!Number.isFinite(x) || !Number.isFinite(y) || y < 0) continue
      const date = Math.floor(x / DAY) * DAY
      prices.set(date, Math.round(y * 100) * quantity)
    }
    if (!prices.size) continue
    covered++
    if (!totals) totals = prices
    else for (const [day, total] of totals) {
      if (!prices.has(day)) totals.delete(day)
      else totals.set(day, total + prices.get(day))
    }
  }
  const points = Array.from(totals || [], ([x, cents]) => ({ x, y: cents / 100 })).sort((a, b) => a.x - b.x)
  return { points, covered, total: lots.length }
}
