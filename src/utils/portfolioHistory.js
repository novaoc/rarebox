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

// If every holding has different recorded dates, choose a fixed subset
// that actually overlaps. No value is carried forward or substituted.
export function comparableHistory(lots, now = Date.now()) {
  const tomorrow = (Math.floor(now / DAY) + 1) * DAY
  const eligible = lots.filter(lot => Number.isSafeInteger(lot.quantity) && lot.quantity > 0).map(lot => ({
    ...lot, series: mergeObservedPrices(lot.series.filter(row => row.x < tomorrow)),
  }))
  const withTotal = result => ({ ...result, total: lots.length })
  const all = sharedHistory(eligible)
  if (all.points.length > 1) return withTotal(all)
  const withHistory = eligible.filter(lot => lot.series.length > 1)
  const history = sharedHistory(withHistory)
  if (history.points.length > 1) return withTotal(history)
  if (!withHistory.length) return withTotal(all)

  const byDay = new Map()
  for (const [index, lot] of withHistory.entries()) {
    for (const { x } of lot.series) {
      if (!byDay.has(x)) byDay.set(x, new Set())
      byDay.get(x).add(index)
    }
  }
  const days = [...byDay.keys()].sort((a, b) => a - b)
  // Bound comparisons for large shelves: consider high-coverage days and
  // spread some candidates through the archive. Each lot's own endpoints
  // also qualify, so two actual observations can never yield a blank chart.
  const dense = [...days].sort((a, b) => byDay.get(b).size - byDay.get(a).size || b - a).slice(0, 32)
  const spaced = Array.from({ length: 32 }, (_, i) => days[Math.round(i * (days.length - 1) / 31)])
  const anchors = [...new Set([...dense, ...spaced])].sort((a, b) => a - b)
  let best = { indexes: [], span: -1, end: -1 }
  const seen = new Set()
  function consider(start, end) {
    if (start >= end) return
    const key = start + ':' + end
    if (seen.has(key)) return
    seen.add(key)
    const first = byDay.get(start), last = byDay.get(end)
    const span = end - start
    if (Math.min(first.size, last.size) < best.indexes.length) return
    const [smaller, larger] = first.size <= last.size ? [first, last] : [last, first]
    const indexes = []
    for (const index of smaller) if (larger.has(index)) indexes.push(index)
    if (indexes.length > best.indexes.length ||
      (indexes.length === best.indexes.length && (span > best.span || (span === best.span && end > best.end)))) {
      best = { indexes, span, end }
    }
  }
  for (const { series } of withHistory) consider(series[0].x, series.at(-1).x)
  for (let i = 0; i < anchors.length; i++) {
    for (let j = i + 1; j < anchors.length; j++) consider(anchors[i], anchors[j])
  }
  return best.indexes.length
    ? withTotal(sharedHistory(best.indexes.map(index => withHistory[index])))
    : withTotal(all)
}
