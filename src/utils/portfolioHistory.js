import { buildRecordedChartSeries } from '../services/priceHistory.js'

export const DAY = 86400000
const RANGE_DAYS = { '7d': 7, '1m': 30, '6m': 182, '1y': 365, '3y': 1095 }

// A historical window ends at the most recent real observation, not today if
// the feed is stale. Neither the date axis nor the trend gets invented anchors.
export function observedWindow(points, range, now = Date.now()) {
  const tomorrow = (Math.floor(now / DAY) + 1) * DAY
  const valid = points.filter(p => Number.isFinite(p.x) && Number.isFinite(p.y) && p.y >= 0 && p.x < tomorrow)
    .sort((a, b) => a.x - b.x)
  if (!valid.length) return []
  if (range === 'all') return valid
  const end = Math.floor(valid.at(-1).x / DAY) * DAY
  return valid.filter(p => p.x >= end - ((RANGE_DAYS[range] || RANGE_DAYS['3y']) - 1) * DAY)
}

// Do not silently substitute a normal printing for a foil, or vice versa.
export function exactSeries(history, variant) {
  if (!variant && Object.keys(history?.variants || {}).length !== 1) return []
  return buildRecordedChartSeries(history, variant || null).series
}

// Compare today's quantities only on dates shared by every participating
// lot. The plot can connect those dates without inserting values on other days.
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

// A source agreement is at the cent and per exact lot on a UTC date. A
// contradictory reading removes the date for that lot rather than picking a
// winner or using today's price to fill it.
export function mergeObservedPrices(...sources) {
  const merged = new Map()
  for (const point of sources.flat()) {
    if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y) || point.y < 0) continue
    const x = Math.floor(point.x / DAY) * DAY
    const cents = Math.round(point.y * 100)
    if (!merged.has(x)) merged.set(x, cents)
    else if (merged.get(x) !== cents) merged.set(x, null)
  }
  return Array.from(merged, ([x, cents]) => cents === null ? null : { x, y: cents / 100 })
    .filter(Boolean).sort((a, b) => a.x - b.x)
}

// Keep the same holdings for the entire line. If a single recent quote would
// erase a longer comparison, prefer the jointly recorded basket with history;
// the UI tells collectors exactly how many holdings this still represents.
export function comparableHistory(lots, now = Date.now()) {
  const tomorrow = (Math.floor(now / DAY) + 1) * DAY
  const eligible = lots.map(lot => ({
    ...lot, series: lot.series.filter(row => row.x < tomorrow),
  }))
  const all = sharedHistory(eligible)
  if (all.points.length > 1) return all
  const withHistory = sharedHistory(eligible.filter(lot => lot.series.length > 1))
  return withHistory.points.length > 1 ? { ...withHistory, total: lots.length } : all
}
