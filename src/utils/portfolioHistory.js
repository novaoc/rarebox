import { buildRecordedChartSeries, isLegacyHistorySeries } from '../services/priceHistory.js'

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

// Binder ranges describe the calendar ending today, not the last date
// the old all-time subset happened to share.
export function shelfWindow(points, range, now = Date.now()) {
  const valid = observedWindow(points, 'all', now)
  if (range === 'all') return valid
  const today = Math.floor(now / DAY) * DAY
  return valid.filter(p => p.x >= today - ((RANGE_DAYS[range] || 7) - 1) * DAY)
}

export function savedShelfEstimates(rows, itemId) {
  if (!itemId) return []
  const values = []
  for (const row of rows || []) {
    if (typeof row?.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(row.date)) continue
    const x = Date.parse(row.date + 'T00:00:00Z')
    if (!Number.isFinite(x) || new Date(x).toISOString().slice(0, 10) !== row.date) continue
    if (!row.values || !Object.hasOwn(row.values, itemId)) continue
    const y = row.values[itemId]
    // Legacy zero may mean missing. Old saved positive amounts are still
    // usable as shelf estimates, but never as market observations.
    if (Number.isFinite(y) && (y > 0 || (y === 0 && row.valuesKind === 'estimate-v1'))) values.push({ x, y })
  }
  return mergeObservedPrices(values)
}

// Do not silently substitute a normal printing for a foil, or vice versa.
export function exactSeries(history, variant) {
  // Legacy condition averages are available in item charts, but a shelf
  // lot's saved finish isn't an exact identity for one of those averages.
  const keys = Object.keys(history?.variants || {})
  const match = variant || (keys.length === 1 ? keys[0] : null)
  if (!match || isLegacyHistorySeries(match) || history?.sources?.[match] === 'tcgdex') return []
  return buildRecordedChartSeries(history, match).series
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

// Published sealed guides are the reference for dates they cover.
// A differing local refresh must not erase an archived observation.
export function mergeSealedObservations(published, ...local) {
  const references = mergeObservedPrices(published)
  const publishedDates = new Set(references.map(({ x }) => x))
  return mergeObservedPrices(references, local.flat().filter(point =>
    !publishedDates.has(Math.floor(point?.x / DAY) * DAY)))
}

// Settle holdings independently with bounded concurrency. An inaccessible
// or malformed holding cannot hold back the other slots in its old batch.
export async function readHistoryLots(lots, read, onSettled, isCurrent = () => true) {
  let cursor = 0
  async function worker() {
    while (isCurrent() && cursor < lots.length) {
      const slot = cursor++
      let rows = null
      try { rows = await read(lots[slot]) } catch { /* leave this one holding unfilled */ }
      if (!isCurrent()) return
      onSettled(slot, rows)
    }
  }
  await Promise.all(Array.from({ length: Math.min(lots.length, 5) }, worker))
}

// If every holding has different recorded dates, choose a fixed subset
// that actually overlaps. No value is carried forward or substituted.
export function comparableHistory(lots, now = Date.now()) {
  const tomorrow = (Math.floor(now / DAY) + 1) * DAY
  const eligible = lots.filter(lot => Number.isSafeInteger(lot.quantity) && lot.quantity > 0).map(lot => ({
    ...lot, series: mergeObservedPrices(lot.series.filter(row => row.x < tomorrow)),
  }))
  const withTotal = result => ({ ...result, total: lots.length })
  const pricedValue = lots => lots.reduce((sum, lot) => sum + (Number.isSafeInteger(lot.currentCents) && lot.currentCents > 0 ? lot.currentCents : 0), 0)
  const resultFor = members => ({
    ...withTotal(sharedHistory(members)),
    coveredCents: pricedValue(members.filter(lot => lot.series.length)),
  })
  const all = resultFor(eligible)
  if (all.points.length > 1) return all
  const withHistory = eligible.filter(lot => lot.series.length > 1)
  const history = resultFor(withHistory)
  if (history.points.length > 1) return history
  if (!withHistory.length) {
    if (all.points.length) return all
    let date = -Infinity
    for (const lot of eligible) if (lot.series.length) date = Math.max(date, lot.series[0].x)
    return date === -Infinity ? all : resultFor(eligible.filter(lot => lot.series[0]?.x === date))
  }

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
  let best = { indexes: [], cents: -1, span: -1, end: -1 }
  const seen = new Set()
  function consider(start, end) {
    if (start >= end) return
    const key = start + ':' + end
    if (seen.has(key)) return
    seen.add(key)
    const first = byDay.get(start), last = byDay.get(end)
    const span = end - start
    const [smaller, larger] = first.size <= last.size ? [first, last] : [last, first]
    const indexes = []
    for (const index of smaller) if (larger.has(index)) indexes.push(index)
    if (!indexes.length) return
    const cents = pricedValue(indexes.map(index => withHistory[index]))
    if (cents > best.cents || (cents === best.cents && (indexes.length > best.indexes.length ||
      (indexes.length === best.indexes.length && (span > best.span || (span === best.span && end > best.end)))))) {
      best = { indexes, cents, span, end }
    }
  }
  for (const { series } of withHistory) consider(series[0].x, series.at(-1).x)
  for (let i = 0; i < anchors.length; i++) {
    for (let j = i + 1; j < anchors.length; j++) consider(anchors[i], anchors[j])
  }
  return best.indexes.length
    ? resultFor(best.indexes.map(index => withHistory[index]))
    : all
}


// Pick a like-for-like series inside the selected window. A saved-estimate
// line can restore legacy shelf history, but it is never spliced into the
// exact-guide line or used as evidence of a past price for a printing.
export function selectShelfHistory(lots, range, now = Date.now(), basis = 'auto') {
  const choose = (field, source) => ({
    ...comparableHistory(lots.map(lot => ({ ...lot, series: shelfWindow(lot[field] || [], range, now) })), now),
    source,
  })
  const exact = () => choose('exact', 'exact')
  const saved = () => choose('saved', 'saved')
  if (basis === 'exact') return exact()
  if (basis === 'saved') return saved()
  return preferredHistory(exact(), saved())
}

function preferredHistory(exact, saved) {
  const trend = result => Math.min(result.points.length, 2)
  if (trend(saved) !== trend(exact)) return trend(saved) > trend(exact) ? saved : exact
  if (!trend(exact)) return exact
  if (saved.coveredCents > exact.coveredCents ||
      (saved.coveredCents === exact.coveredCents && saved.covered > exact.covered)) return saved
  return exact
}
