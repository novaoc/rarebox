// Card price history — all games.
//
// Primary source: the rarebox-price-history repo (per-set JSON built daily in
// CI from tcgcsv's TCGplayer archives, data since 2024-02-08), fetched per set
// over raw.githubusercontent (CORS *) and cached in IndexedDB so a set you've
// charted once works offline. EN Pokémon also has the separately selectable,
// condition-specific TCGdex archive (Nov 2022 → Sep 2024, now frozen).
//
// fetchPriceHistory() accepts either a Pokémon card id string ("sv8-1",
// legacy callers) or a ref object:
//   { game, setId, setName, number, cardId, lang, tcgplayerId }

import db from '../db.js'
import { reviewedJpPromoAt } from './tcg/jpReviewedPromos.js'

const HIST_BASE = 'https://raw.githubusercontent.com/novaoc/rarebox-price-history/main/data'
const LEGACY_BASE = 'https://raw.githubusercontent.com/tcgdex/price-history/master/en'
const SET_TTL = 1000 * 60 * 60 * 12 // 12h — data updates once a day
const FETCH_TIMEOUT = 6000

// ── Key normalization (must mirror scripts in rarebox-price-history) ───────

function normNumber(num) {
  let n = String(num || '').split('/')[0].trim().toLowerCase()
  n = n.replace(/^0+(?=[a-z0-9])/, '')
  const m = n.match(/^([a-z]+)0*(\d.*)$/)
  if (m) n = m[1] + m[2]
  return n
}

function slugify(s) {
  return String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'unknown'
}

// "reverse holofoil" → "reverseHolofoil" (legacy tcgdex/app variant keys)
function camelKey(sub, game) {
  const normalized = String(sub || 'normal').trim().toLowerCase()
  // Match the EN spot feed's exact names for vintage non-holo printings.
  if (game === 'pokemon') {
    if (normalized === '1st edition') return '1stEditionNormal'
    if (normalized === 'unlimited') return 'unlimitedNormal'
  }
  const parts = (normalized || 'normal').split(/\s+/)
  return parts[0] + parts.slice(1).map(w => w[0].toUpperCase() + w.slice(1)).join('')
}

/** Resolve a card reference to { game, setKey, cardKey } in the history repo. */
export function resolveHistoryKey(ref) {
  if (typeof ref === 'string') {
    // bare Pokémon card id "sv8-1" / tcgdex "SV8a-001"
    const i = ref.lastIndexOf('-')
    if (i === -1) return null
    ref = { game: 'pokemon', setId: ref.slice(0, i), number: ref.slice(i + 1) }
  }
  // Collectr imports tag MTG items 'magic'; the history repo keys on 'mtg'.
  const game = ref.game === 'magic' ? 'mtg' : (ref.game || 'pokemon')
  if (game === 'pokemon') {
    let setId = ref.setId
    let number = ref.number
    if ((!setId || !number) && ref.cardId) {
      const i = ref.cardId.lastIndexOf('-')
      if (i > 0) { setId = setId || ref.cardId.slice(0, i); number = number || ref.cardId.slice(i + 1) }
    }
    if (!setId || !number) return null
    const ja = ref.lang === 'ja' || ref._lang === 'ja'
    // The JP archive is keyed by collector coordinate, not marketplace SKU.
    if (ja && reviewedJpPromoAt(setId, number)) return null
    return { game: ja ? 'pokemon-ja' : 'pokemon', setKey: String(setId).toLowerCase(), cardKey: normNumber(number) }
  }
  if (game === 'mtg') {
    if (!ref.setId || !ref.number) return null
    return { game, setKey: String(ref.setId).toLowerCase(), cardKey: String(ref.number).toLowerCase() }
  }
  if (game === 'yugioh') {
    const setName = ref.setName || ref.setId
    if (!setName || !ref.number) return null
    return { game, setKey: slugify(setName), cardKey: String(ref.number).split('/')[0].trim().toUpperCase() }
  }
  if (game === 'lorcana') {
    if (!ref.setId || !ref.number) return null
    return { game, setKey: String(ref.setId), cardKey: normNumber(ref.number) }
  }
  if (game === 'one-piece') {
    // Printed numbers are shared by ordinary, manga, parallel and other
    // printings. Preserve the exact suffix carried by browse and shelf IDs.
    // The archive currently covers English One Piece only.
    if (!ref.setId || ref.lang === 'ja' || ref._lang === 'ja') return null
    const [num, numberVariant] = String(ref.number || ref.cardId || '').split('#')
    const [id, idVariant] = String(ref.cardId || '').split('#')
    const base = num.split('/')[0].trim().toUpperCase()
    if (!base || (idVariant && id.trim().toUpperCase() !== base)) return null
    const slug = value => {
      const key = String(value || '').trim().toLowerCase().replace(/\s+/g, '-')
      // OPTCG browse historically included collector-number suffixes
      // (e.g. OP13-118#118); these are not separate printings.
      if (/^\d+$/.test(key)) return ''
      return key === 'spr' ? 'sp' : key
    }
    if (numberVariant && idVariant && slug(numberVariant) !== slug(idVariant)) return null
    const variant = slug(idVariant || numberVariant)
    const cardKey = variant ? `${base}#${variant}` : base
    return { game, setKey: String(ref.setId).toUpperCase(), cardKey }
  }
  if (game === 'riftbound') {
    if (!ref.setId || !ref.tcgplayerId) return null
    return { game, setKey: String(ref.setId).toUpperCase(), cardKey: String(ref.tcgplayerId) }
  }
  return null
}

// ── Set-file fetch with two-layer cache (memory + IndexedDB) ────────────────

const _mem = new Map()
const _pending = new Map()

async function fromIdb(key) {
  try { return (await db.state.get('hist:' + key))?.value ?? null } catch { return null }
}
function toIdb(key, val) {
  db.state.put({ key: 'hist:' + key, value: val, ts: Date.now() }).catch(() => {})
}

async function fetchJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT) })
  if (res.status === 404) return { __miss: true }
  if (!res.ok) throw new Error(`http_${res.status}`)
  return res.json()
}

async function fetchSetFile(base, key, path) {
  const hit = _mem.get(key)
  if (hit && Date.now() - hit.ts < SET_TTL) return hit.val
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return hit?.val ?? await fromIdb(key)
  }
  const inFlight = _pending.get(key)
  if (inFlight) return inFlight
  const request = (async () => {
    try {
      const val = await fetchJson(`${base}/${path}`)
      _mem.set(key, { val, ts: Date.now() })
      toIdb(key, val)
      return val
    } catch {
      return hit?.val ?? await fromIdb(key)
    }
  })().finally(() => _pending.delete(key))
  _pending.set(key, request)
  return request
}

export async function fetchSetHistory(game, setKey) {
  return fetchSetFile(HIST_BASE, `${game}/${setKey}`, `${game}/${encodeURIComponent(setKey)}.json`)
}

async function fetchLegacyPokemon(setId, number) {
  // tcgdex repo uses zero-padded sv ids (sv01, sv03.5)
  const LEGACY_SET_MAP = {
    sv1: 'sv01', sv2: 'sv02', sv3: 'sv03', 'sv3pt5': 'sv03.5', sv4: 'sv04',
    'sv4pt5': 'sv04.5', sv5: 'sv05', sv6: 'sv06', 'sv6pt5': 'sv06.5',
    sv7: 'sv07', sv8: 'sv08', 'sv8pt5': 'sv08.5', sv9: 'sv09',
  }
  const mapped = LEGACY_SET_MAP[setId] || setId
  const file = await fetchSetFile(LEGACY_BASE, `legacy/${mapped}/${number}`, `${mapped}/${number}.tcgplayer.json`)
  if (!file || file.__miss || !file.data) return null
  const variants = {}
  for (const [vk, vd] of Object.entries(file.data)) {
    if (!vd?.history) continue
    const pts = Object.entries(vd.history)
      .filter(([, vals]) => Number.isSafeInteger(vals?.avg) && vals.avg > 0)
      .map(([date, vals]) => ({ date, price: vals.avg / 100 }))
      .sort((a, b) => a.date.localeCompare(b.date))
    if (pts.length) variants[vk] = pts
  }
  return Object.keys(variants).length ? variants : null
}

function dayToDate(epochDay) {
  return new Date(epochDay * 86400000).toISOString().slice(0, 10)
}

/**
 * Fetch a card's price history → { variants: { key: [{date, price}] } }.
 * Accepts a Pokémon card-id string or a ref object (see header).
 */
export async function fetchPriceHistory(ref) {
  // Riftbound history is keyed by tcgplayer product id; shelf items only
  // store the riftcodex card id — resolve via the (cached) provider set list
  if (typeof ref === 'object' && ref?.game === 'riftbound' && !ref.tcgplayerId && ref.setId && ref.cardId) {
    try {
      const { getProvider } = await import('./tcg/providers')
      const cards = await getProvider('riftbound')?.getSetCards(ref.setId) || []
      const hit = cards.find(c => c.id === ref.cardId)
      if (hit?.tcgplayerId) ref = { ...ref, tcgplayerId: hit.tcgplayerId }
    } catch { /* no resolution → no history, callers fall back */ }
  }
  const k = resolveHistoryKey(ref)
  if (!k) return null

  const variants = {}
  const sources = {}
  const [setFile, legacy] = await Promise.all([
    fetchSetHistory(k.game, k.setKey),
    k.game === 'pokemon' ? fetchLegacyPokemon(k.setKey, k.cardKey) : null,
  ])
  const card = setFile && !setFile.__miss ? setFile.cards?.[k.cardKey] : null
  if (card) {
    for (const [sub, pts] of Object.entries(card)) {
      const key = camelKey(sub, k.game)
      // A source may use either an old or explicit label on different dates.
      // Retain both histories when they normalize to the same printing.
      const points = pts.map(([d, p]) => ({ date: dayToDate(d), price: p }))
      variants[key] = (variants[key] || []).concat(points).sort((a, b) => a.date.localeCompare(b.date))
      if (pts.length) sources[key] = 'rarebox'
    }
  }

  // Do not combine the legacy condition averages with conditionless
  // market guides. Even an identically spelled key is a separate source.
  if (legacy) {
    for (const [vk, pts] of Object.entries(legacy)) {
      if (!pts.length) continue
      const key = 'tcgdex:' + vk
      variants[key] = pts
      sources[key] = 'tcgdex'
    }
  }

  return Object.keys(variants).length ? { variants, sources } : null
}

// ── Chart helpers (API unchanged for existing callers) ─────────────────────

/** The public history chart uses recorded points only, without shelf values. */
export function buildRecordedChartSeries(historyData, variantKey = null) {
  const availableVariants = Object.keys(historyData?.variants || {})
  if (variantKey && !availableVariants.includes(variantKey)) {
    return { series: [], key: variantKey, availableVariants, conflictDays: 0 }
  }
  const key = chooseChartVariant(availableVariants, variantKey)
  const observations = new Map()
  const ambiguous = new Set()
  const rawPoints = historyData?.variants?.[key]
  for (const point of Array.isArray(rawPoints) ? rawPoints : []) {
    // Validate the raw observation before arithmetic: null and '' would
    // otherwise become 0, which is a legitimate recorded price.
    if (typeof point?.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(point.date) ||
        !Number.isFinite(point.price) || point.price < 0) continue
    const day = Date.parse(point.date + 'T00:00:00Z')
    if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== point.date) continue
    const cents = Math.round(point.price * 100)
    if (!Number.isSafeInteger(cents)) continue
    const price = cents / 100
    if (observations.has(day) && observations.get(day) !== price) ambiguous.add(day)
    observations.set(day, price)
  }
  const safe = [...observations].filter(([day]) => !ambiguous.has(day))
    .map(([x, y]) => ({ x, y })).sort((a, b) => a.x - b.x)
  return { series: safe, key, availableVariants, conflictDays: ambiguous.size }
}

function chooseChartVariant(available, requested) {
  return requested && available.includes(requested)
    ? requested
    : available.includes('normal') ? 'normal'
      : available.includes('holofoil') ? 'holofoil'
        : available[0] || null
}

export function buildChartSeries(historyData, currentPrice, variantKey = null) {
  const available = historyData?.variants ? Object.keys(historyData.variants) : []
  const key = chooseChartVariant(available, variantKey)

  let series = []
  if (key && historyData.variants[key]) {
    series = historyData.variants[key].map(p => ({
      x: new Date(p.date).getTime(),
      y: Math.round(p.price * 100) / 100,
    }))
  }

  if (currentPrice) {
    const now = Date.now()
    if (series.length > 0) {
      const lastDate = series[series.length - 1].x
      if (now > lastDate + 1000 * 60 * 60 * 24) {
        series.push({ x: now, y: Math.round(currentPrice * 100) / 100 })
      }
    } else {
      series.push({ x: now, y: Math.round(currentPrice * 100) / 100 })
    }
  }

  return { series, key, availableVariants: available }
}

export function filterByYears(series, years = 3) {
  const cutoff = Date.now() - years * 365.25 * 24 * 60 * 60 * 1000
  return series.filter(p => p.x >= cutoff)
}

const VARIANT_LABELS = {
  normal: 'Normal',
  holofoil: 'Holofoil',
  reverseHolofoil: 'Reverse Holo',
  foil: 'Foil',
  '1stEdition': '1st Edition',
  '1stEditionNormal': '1st Edition (non-holo)',
  '1stEditionHolofoil': '1st Ed Holo',
  unlimited: 'Unlimited',
  unlimitedNormal: 'Unlimited (non-holo)',
  unlimitedHolofoil: 'Unlimited Holo',
  sealedGuide: 'Sealed market guide',
}

export const isLegacyHistorySeries = key => typeof key === 'string' && key.startsWith('tcgdex:')

// An explicitly saved finish always stays selected, even when it has no
// records. When browsing without a finish, only a unique market series (or
// a sole available historical series) is unambiguous enough to preselect.
export function defaultHistorySeries(history, requested = null) {
  if (requested) return requested
  const options = Object.keys(history?.variants || {})
  if (options.length === 1) return options[0]
  const market = options.filter(key => !isLegacyHistorySeries(key))
  return market.length === 1 ? market[0] : null
}

const LEGACY_CONDITIONS = {
  nearmint: 'Near Mint', good: 'Good', excellent: 'Excellent',
  lightplayed: 'Lightly Played', lightlyplayed: 'Lightly Played',
  moderateplayed: 'Moderately Played', moderatelyplayed: 'Moderately Played',
  heavyplayed: 'Heavily Played', heavilyplayed: 'Heavily Played',
  played: 'Played', poor: 'Poor', damaged: 'Damaged',
}
const historyLabel = key => VARIANT_LABELS[key]
  || key.replace(/([A-Z])/g, ' $1').replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase()).trim()

export function getVariantLabel(key) {
  if (!key) return 'Market'
  if (!isLegacyHistorySeries(key)) return historyLabel(key)
  const parts = key.slice('tcgdex:'.length).split('-')
  const condition = LEGACY_CONDITIONS[parts.at(-1)]
  if (condition) parts.pop()
  const finish = parts.join('-') === 'holo' ? 'Holofoil' : historyLabel(parts.join('-'))
  return [finish, condition].filter(Boolean).join(' · ') + ' (TCGdex archive)'
}

/** Build a history ref from a shelf item (PortfolioChart, item detail). */
export function itemHistoryRef(item) {
  return {
    game: item.game || 'pokemon',
    lang: item._lang || item.cardData?._lang || null,
    setId: item.cardData?.set?.id || null,
    setName: item.cardData?.set?.name || item.setName || null,
    number: item.cardData?.number || null,
    cardId: item.cardId || null,
    tcgplayerId: item.tcgplayerId || null,
  }
}
