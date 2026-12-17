import raw from './market-index-data.js'
import labels from './market-basket-labels.js'
import segments from './pokemon-segments.js'

const DAY = 86_400_000
const fmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 })
const asDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' })
const fmtUsd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const asShortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
export const time = value => Date.parse(value + 'T00:00:00Z')
export const date = value => Number.isFinite(time(value)) ? asDate.format(time(value)) : '—'
export const shortDate = value => Number.isFinite(time(value)) ? asShortDate.format(time(value)) : '—'
export const level = value => Number.isFinite(value) ? fmt.format(value) : '—'
export const usd = value => Number.isFinite(value) ? fmtUsd.format(value) : '—'
export const change = value => Number.isFinite(value)
  ? (value < -0.005 ? '−' : value > 0.005 ? '+' : '') + level(Math.abs(value)) + '%'
  : '—'
export const normalize = value => String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

const games = [
  ['pokemon', 'Pokémon', 'M4 12a8 8 0 1 0 16 0a8 8 0 1 0-16 0M4 12h5m6 0h5m-11 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0'],
  ['mtg', 'Magic', 'm12 3 2 6 6 3-6 3-2 6-2-6-6-3 6-3z'],
  ['magic', 'Magic', 'm12 3 2 6 6 3-6 3-2 6-2-6-6-3 6-3z'],
  ['yugioh', 'Yu-Gi-Oh!', 'm12 3 8 9-8 9-8-9 8-9Zm0 4 4 5-4 5-4-5 4-5Z'],
  ['lorcana', 'Lorcana', 'M15 3c-5 4-8 7-8 11a5 5 0 0 0 10 0c0-2-1-4-2-5m-2 4c-3 2-4 4-2 6'],
  ['one-piece', 'One Piece', 'M3 13c2-2 4-2 6 0s4 2 6 0 4-2 6 0M3 18c2-2 4-2 6 0s4 2 6 0 4-2 6 0M12 4v4m-3 0h6'],
  ['onepiece', 'One Piece', 'M3 13c2-2 4-2 6 0s4 2 6 0 4-2 6 0M3 18c2-2 4-2 6 0s4 2 6 0 4-2 6 0M12 4v4m-3 0h6'],
  ['riftbound', 'Riftbound', 'm14 3-7 10h5l-2 8 7-10h-5l2-8Z'],
]
const stackMark = 'M4 8l8-4 8 4-8 4-8-4Zm0 4 8 4 8-4m-16 4 8 4 8-4'
const finishLabel = value => ({
  normal: 'Normal', holofoil: 'Holofoil', reverseholofoil: 'Reverse Holofoil',
  foil: 'Foil', etched: 'Etched Foil', unlimited: 'Unlimited', '1stedition': '1st Edition',
}[normalize(value).replace(/[-_ ]/g, '')] || String(value || '').replace(/[-_]+/g, ' ').replace(/\S+/g, x => x[0].toUpperCase() + x.slice(1)))

function describe(source) {
  const game = games.find(([slug]) => source.id === slug || source.id.startsWith(slug + '-'))
  const kind = source.kind || (/(^|-)sealed($|-)/.test(source.id) ? 'sealed' : 'singles')
  const sealed = kind === 'sealed'
  const language = /japanese/.test(source.id) ? 'Japanese' : source.id.startsWith('pokemon') || /^one[-]?piece/.test(source.id) ? 'English' : ''
  const subtitle = [language, sealed ? 'Sealed products' : 'Raw singles'].filter(Boolean).join(' · ')
  const basketCount = source.basketSize ?? source.basketCount
  const intervalDays = Number(source.intervalDays) || 7
  const observations = (source.points || [])
    .filter(([day, value]) => Number.isFinite(time(day)) && Number.isFinite(value) && value > 0)
    .map(([day, value, covered]) => ({ date: day, value, covered, observed: source.observationRanges?.[day] }))
    .sort((a, b) => a.date.localeCompare(b.date))
  const latest = observations.at(-1)
  return {
    ...source, observations, kind, language, subtitle, basketCount, intervalDays, latest, sealed,
    displayName: game?.[1] || source.name || source.id,
    icon: game?.[2] || stackMark,
    unit: sealed ? 'products' : 'printings',
    asOf: source.latestObservedDate || latest?.date,
  }
}

export function marketIndexes() {
  const [english, ...otherGames] = raw.games || []
  const englishSingles = english && {
    ...english, name: 'Pokémon · English singles',
    scopeNote: 'Fixed sample of ungraded cards from the English Pokémon catalog. The quote archive does not independently label every printing language. No slabs or sealed products.',
    sourceNote: 'Rarebox public USD guide archive. This is not Card Ladder’s Pokémon basket or a measure of the full Pokémon market.',
  }
  const source = [englishSingles, ...(segments.games || []), ...otherGames]
  const series = [...new Map(source.filter(g => g?.id).map(g => [g.id, describe(g)])).values()]
  return { series, base: raw.base || raw.methodology?.base || 100, currency: raw.currency || 'USD', published: raw.generatedAt, methodology: raw.methodology }
}

export function rangeFor(series, period) {
  if (!series) return []
  // Archive points are labelled at the start of a bucket. Keep its actual
  // calendar placement in the chart, but consider overlapping buckets in the range.
  const end = time(series.asOf)
  if (period === 'all' || !Number.isFinite(end)) return series.observations
  const cutoff = end - Number(period) * DAY
  return series.observations.filter(row => time(row.date) + (series.intervalDays - 1) * DAY >= cutoff)
}

export function movement(rows) {
  return rows.length > 1 ? (rows.at(-1).value / rows[0].value - 1) * 100 : null
}

export function chartFor(rows, interval, { width = 640, height = 240, padX = 8, padY = 15 } = {}) {
  if (rows.length < 2) return { line: '', area: '', points: [], gaps: [], years: [], guideValues: [] }
  const from = time(rows[0].date), duration = time(rows.at(-1).date) - from || DAY
  const min = Math.min(...rows.map(x => x.value)), max = Math.max(...rows.map(x => x.value))
  const span = Math.max(max - min, max * .025)
  const hi = max + (max - min < span ? (span - (max - min)) / 2 : 0) + span * .12
  const lo = Math.max(0, min - (max - min < span ? (span - (max - min)) / 2 : 0) - span * .12)
  const y = value => height - padY - (value - lo) * (height - padY * 2) / (hi - lo)
  const x = difference => padX + difference / duration * (width - padX * 2)
  const points = rows.map((row, i) => {
    const position = time(row.date) - from
    const gapBefore = i > 0 && position - (time(rows[i-1].date) - from) > (interval === 1 ? 1 : interval + 2) * DAY
    return { ...row, x: Number(x(position).toFixed(2)), y: Number(y(row.value).toFixed(2)), gapBefore }
  })
  const gaps = points.flatMap((point, i) => point.gapBefore ? [{ x: points[i-1].x, end: point.x }] : [])
  const line = points.map((position, i) => (i ? 'L' : 'M') + position.x + ' ' + position.y).join(' ')
  const observedLine = points.map((position, i) => (!i || position.gapBefore ? 'M' : 'L') + position.x + ' ' + position.y).join(' ')
  const area = line + ' L' + points.at(-1).x + ' ' + (height - padY) + ' L' + points[0].x + ' ' + (height - padY) + ' Z'
  const years = []
  if (duration >= 365 * DAY) {
    for (let year = Number(rows[0].date.slice(0, 4)) + 1; year <= Number(rows.at(-1).date.slice(0, 4)); year++) {
      const difference = time(year + '-01-01') - from
      if (difference / duration >= .10 && difference / duration <= .90) years.push({ year, x: x(difference) / width * 100 })
    }
  }
  return { line, observedLine, area, points, gaps, years, guideValues: [hi, (hi + lo) / 2, lo], y, lo, hi }
}

export function archiveFor(series) {
  const source = series.sourceArchive
  const metadata = typeof source === 'object' && source ? source : {}
  const token = typeof source === 'string' ? source : ''
  const revision = metadata.revision || metadata.sha || series.sourceRevision
    || (series.sealed ? segments.sealedAppArchive : series.id === 'pokemon-japanese' ? segments.japaneseArchive : raw.archiveRevision)
  const href = metadata.url || (/^https:\/\//.test(token) ? token : '')
    || (series.sealed ? 'https://github.com/novaoc/rarebox/blob/' + revision + '/public/sealed-history/manifest.json'
      : 'https://github.com/novaoc/rarebox-price-history/tree/' + (revision || 'main'))
  return { revision, href }
}

export function basketFor(series) {
  const byProduct = labels?.byProduct || {}
  const members = series?.basket || series?.constituents || []
  const rows = members.map((card, i) => {
    const productId = String(card.productId ?? '')
    const metadata = byProduct[series.id + ':' + productId] || byProduct[productId] || {}
    const archivalNumber = String(card.cardKey ?? '')
    const number = String(card.number || metadata.cardNumber || metadata.number || (archivalNumber !== productId ? archivalNumber : '')).trim()
    const set = String(card.set || card.group || card.format || '')
    const rawName = String(card.setName || card.groupName || metadata.setName || metadata.set || '').trim()
    const setName = series.id === 'pokemon' && set === 'base1' && rawName === 'Base' ? 'Base Set' : rawName
    const name = String(card.name || metadata.name || '').trim()
    const finish = series.sealed ? '' : finishLabel(card.printing || card.variant)
    return { id: i, name, number, setName, set, finish, searchNumber: archivalNumber !== productId ? archivalNumber : '' }
  })
  const names = new Map()
  for (const row of rows) if (row.set && row.setName && !names.has(row.set)) names.set(row.set, row.setName)
  for (const row of rows) if (row.set && !names.has(row.set)) names.set(row.set, (series.sealed ? 'Unnamed format ' : 'Unnamed set ') + (names.size + 1))
  for (const row of rows) {
    row.setName ||= names.get(row.set) || ''
    row.search = normalize([row.name, row.number, row.number && '#' + row.number, row.searchNumber, row.searchNumber && '#' + row.searchNumber, row.setName, row.finish].join(' '))
  }
  return { rows, groups: [...names].sort((a, b) => a[1].localeCompare(b[1])), named: rows.filter(x => x.name).length }
}
