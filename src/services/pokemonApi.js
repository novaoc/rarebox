import db from '../db.js'
import { reviewedJpPromoAt, reviewedJpPromoById, reviewedJpPromosInSet } from './tcg/jpReviewedPromos.js'
import { getEnPriceMap, enrichPokemonCard, hasLivePrices } from './tcg/enPrices.js'
import { dsPokemonSets, dsPokemonSetCards, dsJapaneseSetCards, dsCardById } from './datasetFallback.js'
import { englishCardById, englishCardsWithPrices, englishCatalogSetList, englishSetCards, searchEnglishCatalog } from './englishPokemonCatalog.js'
const BASE_URL = 'https://api.pokemontcg.io/v2'

const cache = new Map()
const CACHE_TTL = 1000 * 60 * 60 // 1 hour in memory
const FETCH_TIMEOUT = 15000 // 15s timeout
const MAX_RETRIES = 2

async function fetchWithRetry(url, retries = MAX_RETRIES) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(FETCH_TIMEOUT),
      })
      if (res.status === 429 || res.status >= 500) {
        // Rate limited or server error — retry with backoff
        if (attempt < retries) {
          await new Promise(r => setTimeout(r, 1000 * (attempt + 1)))
          continue
        }
      }
      if (!res.ok) {
        const err = new Error(`API error ${res.status}`)
        err.status = res.status
        throw err
      }
      return await res.json()
    } catch (e) {
      // Client errors (404 etc.) are definitive — retrying won't help
      if (e.status && e.status < 500) throw e
      if (e.name === 'TimeoutError' || e.name === 'AbortError') {
        if (attempt < retries) {
          await new Promise(r => setTimeout(r, 1000 * (attempt + 1)))
          continue
        }
        throw new Error('timeout')
      }
      // Network error — retry
      if (attempt < retries) {
        await new Promise(r => setTimeout(r, 1000 * (attempt + 1)))
        continue
      }
      throw e
    }
  }
}

async function fetchWithCache(url, { durable = true } = {}) {
  const cached = cache.get(url)
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return cached.data
  }
  // Durable second layer (IndexedDB): serves Browse offline and rides out
  // API outages — set lists and card pages persist across sessions.
  // Per-query search URLs opt out (durable: false): every distinct query
  // would otherwise pile up a row in IndexedDB forever.
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const stale = cached?.data ?? (durable ? await fromDurableUrl(url) : null)
    if (stale) return stale
  }
  try {
    const data = await fetchWithRetry(url)
    cache.set(url, { data, timestamp: Date.now() })
    if (durable) toDurableUrl(url, data)
    return data
  } catch (e) {
    const stale = cached?.data ?? (durable ? await fromDurableUrl(url) : null)
    if (stale) return stale
    throw e
  }
}

async function fromDurableUrl(url) {
  try { return (await db.state.get('browse:url:' + url))?.value ?? null } catch { return null }
}
function toDurableUrl(url, data) {
  db.state.put({ key: 'browse:url:' + url, value: JSON.parse(JSON.stringify(data)), ts: Date.now() }).catch(() => {})
}

export async function searchCards(query, page = 1, pageSize = 20) {
  try {
    return await searchEnglishCatalog(query, { page, pageSize })
  } catch {
    const term = query.replace(/\s+/g, '*')
    const url = `${BASE_URL}/cards?q=name:${encodeURIComponent(term)}*&page=${page}&pageSize=${pageSize}&orderBy=-set.releaseDate&select=id,name,number,set,supertype,rarity,tcgplayer,images`
    const data = await fetchWithCache(url, { durable: false })
    await enrichEnCards(data?.data)
    return data
  }
}

export async function getCard(id, lang = null) {
  // If explicitly marked as Japanese, use tcgdex
  if (lang === 'ja') {
    return getJapaneseCardDetail(id)
  }
  // x- ids live only in the EN extras supplement (TCGplayer-only cards
  // like the ME promos) — pokemontcg.io would just 404 on them
  if (/^x-/.test(String(id))) {
    const { extraCardById } = await import('./enExtras.js')
    const card = await extraCardById(id)
    if (card) return card
    throw new Error('extra card not in supplement')
  }
  try { return await englishCardById(id) } catch { /* last-resort legacy cache/API */ }
  const url = `${BASE_URL}/cards/${id}`
  let data
  try {
    data = await fetchWithCache(url)
  } catch (e) {
    // pokemontcg.io down (500s for hours are routine) — the public dataset
    // snapshot has the same card, at most a day behind
    const card = await dsCardById(id).catch(() => null)
    if (!card) throw e
    await enrichEnCards([card])
    return card
  }
  await enrichEnCards([data.data])
  return data.data
}

export async function getSets() {
  // Persist sets to localStorage — they rarely change
  const LS_KEY = 'rarebox_en_sets'
  const LS_TS = 'rarebox_en_sets_ts'
  const cached = localStorage.getItem(LS_KEY)
  const ts = localStorage.getItem(LS_TS)
  // One corrupt localStorage write must not brick the sets list forever —
  // parse failures fall through to the network
  try {
    if (cached && ts && Date.now() - Number(ts) < 24 * 60 * 60 * 1000) {
      return JSON.parse(cached)
    }
    if (cached && typeof navigator !== 'undefined' && !navigator.onLine) {
      return JSON.parse(cached) // stale sets beat an offline error
    }
  } catch { /* corrupt cache — refetch */ }
  const url = `${BASE_URL}/sets?orderBy=-releaseDate&select=id,name,series,ptcgoCode,total,printedTotal,releaseDate,images`
  let sets
  try {
    sets = await englishCatalogSetList(dsPokemonSets)
  } catch (e) {
    // stale localStorage beats an error; the dataset snapshot beats both
    try {
      if (cached) return JSON.parse(cached)
    } catch { /* corrupt — try the dataset */ }
    sets = (await fetchWithCache(url)).data
    if (!sets) throw e
  }
  localStorage.setItem(LS_KEY, JSON.stringify(sets))
  localStorage.setItem(LS_TS, String(Date.now()))
  return sets
}

export async function getCardsBySet(setId, page = 1, pageSize = 36) {
  try {
    const all = await englishSetCards(setId)
    const start = (page - 1) * pageSize
    return { data: await englishCardsWithPrices(all.slice(start, start + pageSize)), totalCount: all.length }
  } catch { /* try the legacy source or a cached result */ }
  // orderBy=id, NOT number: the API's number sort is unstable across pages —
  // page 2 of a >250-card set overlaps page 1 and silently drops the tail
  // (verified on me2pt5: number→250 unique of 295, id→295). Ids embed the
  // collector number, so display order is unchanged.
  const url = `${BASE_URL}/cards?q=set.id:${setId}&page=${page}&pageSize=${pageSize}&orderBy=id&select=id,name,number,set,supertype,rarity,tcgplayer,images`
  let data
  try {
    data = await fetchWithCache(url)
  } catch (e) {
    // API down — serve the dataset snapshot, paged the same way
    const all = await dsPokemonSetCards(setId).catch(() => null)
    if (!all) throw e
    const start = (page - 1) * pageSize
    data = { data: all.slice(start, start + pageSize), totalCount: all.length }
  }
  await enrichEnCards(data?.data)
  return data
}

// Fill missing live prices from the CI-built static TCGplayer fallback
// (/en-prices.json — scripts/build_en_prices.py). Since Ascended Heroes
// (me2pt5) pokemontcg.io returns the tcgplayer URL only for new sets; older
// sets still carry live prices, which always win — enrichment is a strict
// no-op when tcgplayer.prices has usable data (see services/tcg/enPrices.js).
async function enrichEnCards(cards) {
  if (!Array.isArray(cards) || cards.length === 0) return
  if (cards.every(c => hasLivePrices(c?.tcgplayer))) return
  const priceMap = await getEnPriceMap()
  for (const c of cards) enrichPokemonCard(c, priceMap)
}

// Extract the best available market price from a card's TCGPlayer data.
// $0 is a real price and survives; only null/undefined/non-finite is unknown.
export function getMarketPrice(card, variantKey = null) {
  const prices = card?.tcgplayer?.prices
  if (!prices) return null
  const num = v => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)
  if (card?._lang === 'ja') {
    // Japanese finish keys refer to separate products. A missing Master
    // Ball is not a quote for the normal copy, and vice versa.
    const key = variantKey || 'normal'
    const quote = num(prices[key]?.market) ?? num(prices[key]?.mid)
    return variantKey || quote == null ? quote : { price: quote, variant: key }
  }

  if (variantKey && card._exactEnPrices && !prices[variantKey]) return null
  if (variantKey && prices[variantKey]) {
    return num(prices[variantKey].market) ?? num(prices[variantKey].mid)
  }

  // Priority order. market ?? mid per variant so mid-only live data (which
  // hasLivePrices accepts) still resolves — matches the variantKey branch.
  const priority = ['holofoil', '1stEditionHolofoil', 'unlimitedHolofoil', 'reverseHolofoil', 'normal', '1stEditionNormal']
  for (const key of priority) {
    const p = num(prices[key]?.market) ?? num(prices[key]?.mid)
    if (p != null) return { price: p, variant: key }
  }

  // fallback: first available
  for (const key of Object.keys(prices)) {
    const p = num(prices[key]?.market) ?? num(prices[key]?.mid)
    if (p != null) return { price: p, variant: key }
  }
  return null
}

// Never give a stale bundled observation a new shelf-refresh timestamp.
export function getRefreshMarketPrice(card, variantKey = null, now = Date.now()) {
  if (card?._lang === 'ja') {
    const observed = Date.parse(card._priceStamp)
    if (!card._exactJpPrices || !Number.isFinite(observed) || observed > now || now - observed > 36 * 60 * 60 * 1000) return null
    return getMarketPrice(card, variantKey || 'normal')
  }
  if (card?._exactEnPrices) {
    const observed = Date.parse(card._priceStamp)
    if (!Number.isFinite(observed) || observed > now || now - observed > 36 * 60 * 60 * 1000) return null
    const prices = card.tcgplayer?.prices || {}
    // A median asking price is useful for display, but must not replace
    // an existing market quote as if it came from completed sales.
    if (variantKey) return prices[variantKey]?.market ?? null
    const marketOnly = Object.fromEntries(Object.entries(prices)
      .filter(([, v]) => v.market != null)
      .map(([key, v]) => [key, { market: v.market }]))
    return getMarketPrice({ tcgplayer: { prices: marketOnly } })?.price ?? null
  } else if (card?._dataset && !card._lang) {
    // A v1 scalar fallback has no known printing or observation on the card.
    return null
  }
  const r = getMarketPrice(card, variantKey)
  return typeof r === 'number' ? r : r?.price ?? null
}

export function getAllVariants(card) {
  const prices = card?.tcgplayer?.prices
  if (!prices) return []
  return Object.entries(prices).map(([key, val]) => ({
    key,
    label: formatVariantLabel(key),
    market: val.market,
    mid: val.mid,
    low: val.low,
    high: val.high
  }))
}

// Japanese sets via tcgdex
// Japanese set ID → English (community) name. Verified against the tcgdex
// /v2/ja/sets data (Japanese names + official card counts) — these are the
// names Collectr and most EN-speaking collectors use for JP sets.
export const JP_EN_NAMES = {
  sGG: 'Gengar VMAX High-Class Deck',
  PMCG1: 'Base Set', PMCG2: 'Jungle', PMCG3: 'Fossil',
  neo1: 'Neo Genesis', neo2: 'Neo Discovery', neo3: 'Neo Revelation', neo4: 'Neo Destiny',
  S1W: 'Sword', S1H: 'Shield', S1a: 'VMAX Rising',
  S2: 'Rebellion Crash', S2a: 'Explosive Walker',
  S3: 'Infinity Zone', S3a: 'Legendary Heartbeat',
  S4: 'Amazing Volt Tackle', S4a: 'Shiny Star V',
  S5I: 'Single Strike Master', S5R: 'Rapid Strike Master', S5a: 'Matchless Fighters',
  S6H: 'Silver Lance', S6K: 'Jet-Black Spirit', S6a: 'Eevee Heroes',
  S7D: 'Skyscraping Perfection', S7R: 'Blue Sky Stream',
  S8: 'Fusion Arts', S8a: '25th Anniversary Collection', S8b: 'VMAX Climax',
  S9: 'Star Birth', S9a: 'Battle Region',
  S10D: 'Time Gazer', S10P: 'Space Juggler', S10a: 'Dark Phantasma', S10b: 'Pokémon GO',
  S11: 'Lost Abyss', S11a: 'Incandescent Arcana',
  S12: 'Paradigm Trigger', S12a: 'VSTAR Universe',
  SV1S: 'Scarlet ex', SV1V: 'Violet ex', SV1a: 'Triplet Beat',
  SV2D: 'Clay Burst', SV2P: 'Snow Hazard', SV2a: 'Pokémon Card 151',
  SV3: 'Ruler of the Black Flame', SV3a: 'Raging Surf',
  SV4K: 'Ancient Roar', SV4M: 'Future Flash', SV4a: 'Shiny Treasure ex',
  SV5K: 'Wild Force', SV5M: 'Cyber Judge', SV5a: 'Crimson Haze',
  SV6: 'Mask of Change', SV6a: 'Night Wanderer',
  SV7: 'Stellar Miracle', SV7a: 'Paradise Dragona',
  SV8: 'Super Electric Breaker', SV8a: 'Terastal Festival ex',
  SV9: 'Battle Partners', SV9a: 'Heat Wave Arena',
  SV10: 'Glory of Team Rocket',
  SV11B: 'Black Bolt', SV11W: 'White Flare',
  SVK: 'Deck Build Box Stellar Miracle',
  SVLN: 'Starter Set Terastal Sylveon ex', SVLS: 'Starter Set Terastal Ceruledge ex',
  M1L: 'Mega Brave', M1S: 'Mega Symphonia', M2: 'Inferno X', M3: 'Munikis Zero'
}

// Pokellector CDN logo URLs for Japanese sets (tcgdex has no set logos)
// Source: https://jp.pokellector.com/sets
const JP_SET_LOGOS = {
  // Scarlet & Violet era
  SV1S: 'https://den-media.pokellector.com/logos/Scarlet-ex.logo.361.png',
  SV1V: 'https://den-media.pokellector.com/logos/Violet-ex.logo.362.png',
  SV2D: 'https://den-media.pokellector.com/logos/Snow-Hazard.logo.369.png',
  SV2P: 'https://den-media.pokellector.com/logos/Clay-Burst.logo.370.png',
  SV3: 'https://den-media.pokellector.com/logos/Ruler-of-the-Black-Flame.logo.368.png',
  SV3a: 'https://den-media.pokellector.com/logos/Raging-Surf.logo.376.png',
  SV4K: 'https://den-media.pokellector.com/logos/Ancient-Roar.logo.381.png',
  SV4M: 'https://den-media.pokellector.com/logos/Future-Flash.logo.382.png',
  SV5K: 'https://den-media.pokellector.com/logos/Wild-Force.logo.386.png',
  SV5a: 'https://den-media.pokellector.com/logos/Cyber-Judge.logo.387.png',
  SV6: 'https://den-media.pokellector.com/logos/Stella-Miracle.logo.401.png',
  SV7: 'https://den-media.pokellector.com/logos/Super-Electric-Breaker.logo.405.png',
  SV7a: 'https://den-media.pokellector.com/logos/Paradise-Dragona.logo.403.png',
  SV8: 'https://den-media.pokellector.com/logos/Terastal-Festival-ex.logo.406.png',
  SV8a: 'https://den-media.pokellector.com/logos/Terastal-Festival-ex.logo.406.png',
  SV9: 'https://den-media.pokellector.com/logos/Battle-Partners.logo.408.png',
  SV9a: 'https://den-media.pokellector.com/logos/Glory-of-Team-Rocket.logo.413.png',
  SV10: 'https://den-media.pokellector.com/logos/Hot-Air-Arena.logo.411.png',
  SV10a: 'https://den-media.pokellector.com/logos/Glory-of-Team-Rocket.logo.413.png',
  SVK: 'https://den-media.pokellector.com/logos/Shiny-Treasure-ex.logo.375.png',
  SV11B: 'https://den-media.pokellector.com/logos/Black-Bolt.logo.414.png',
  SV11W: 'https://den-media.pokellector.com/logos/White-Flare.logo.415.png',
  // Sword & Shield era
  S1: 'https://den-media.pokellector.com/logos/Sword-Shield.logo.282.png',
  S4a: 'https://den-media.pokellector.com/logos/Shiny-Star-V.logo.301.png',
  S8b: 'https://den-media.pokellector.com/logos/VMAX-Climax.logo.338.png',
  S9: 'https://den-media.pokellector.com/logos/Star-Birth.logo.336.png',
  S9a: 'https://den-media.pokellector.com/logos/Battle-Region.logo.339.png',
  S10: 'https://den-media.pokellector.com/logos/Space-Juggler.logo.342.png',
  S10D: 'https://den-media.pokellector.com/logos/Time-Gazer.logo.341.png',
  S10b: 'https://den-media.pokellector.com/logos/Pokmon-GO.logo.347.png',
  S11: 'https://den-media.pokellector.com/logos/Triple-Beat.logo.366.png',
  S12: 'https://den-media.pokellector.com/logos/Paradigm-Trigger.logo.351.png',
  S12a: 'https://den-media.pokellector.com/logos/VSTAR-Universe.logo.357.png',
  // Mega era
  M1S: 'https://den-media.pokellector.com/logos/Mega-Symphonia.logo.417.png',
}

// Determine tcgdex CDN series prefix from set ID
export function jpSetToSeries(setId) {
  if (!setId) return null
  const id = setId.startsWith('neo') ? setId : setId.toUpperCase()
  if (id.startsWith('SV')) return 'SV'
  if (id.startsWith('SM')) return 'SM'
  if (id.startsWith('ST')) return null
  if (id.startsWith('S')) return 'S'
  if (id.startsWith('M')) return 'M'
  if (id.startsWith('XY')) return 'XY'
  if (id.startsWith('BW') || id.startsWith('B')) return 'BW'
  if (id.startsWith('DP')) return 'DP'
  if (id.startsWith('EX') || id.startsWith('E')) return 'EX'
  if (id.startsWith('neo')) return 'NEO'
  return null
}

// Sort Japanese sets by era (newest first) using ID patterns
function sortJapaneseSets(sets) {
  const eraOrder = { SV: 0, S: 1, M: 2, PCG: 3, PMCG: 4, neo: 5, E: 6 }
  function getSortKey(id) {
    const upper = id.toUpperCase()
    // SV series: SV9 > SV8 > SV4a > SV1a
    if (upper.startsWith('SV')) {
      const rest = upper.slice(2)
      const num = parseInt(rest) || 0
      const suffix = rest.replace(String(num), '')
      return [0, -num, suffix] // newer SV numbers first
    }
    // S series: S12 > S9 > S4a
    if (upper.startsWith('S') && !upper.startsWith('SV') && !upper.startsWith('ST')) {
      const rest = upper.slice(1)
      const num = parseInt(rest) || 0
      const suffix = rest.replace(String(num), '')
      return [1, -num, suffix]
    }
    // M series
    if (upper.startsWith('M')) {
      const num = parseInt(upper.slice(1)) || 0
      return [2, -num, '']
    }
    // Older series: push to end
    const era = eraOrder[upper.replace(/\d.*$/, '').replace(/[a-z].*$/, '')] || 9
    return [era, 0, '']
  }
  sets.sort((a, b) => {
    const ka = getSortKey(a.id)
    const kb = getSortKey(b.id)
    for (let i = 0; i < 3; i++) {
      if (ka[i] !== kb[i]) return ka[i] - kb[i]
    }
    return 0
  })
  return sets
}

export async function getJapaneseSets() {
  // Persist to localStorage — JP sets rarely change
  // v2: logos + EN names from jp-index — old cached lists lack them
  const LS_KEY = 'rarebox_ja_sets_v2'
  const LS_TS = 'rarebox_ja_sets_v2_ts'
  const cached = localStorage.getItem(LS_KEY)
  const ts = localStorage.getItem(LS_TS)
  try {
    if (cached && ts && Date.now() - Number(ts) < 24 * 60 * 60 * 1000) {
      return JSON.parse(cached)
    }
  } catch { /* corrupt cache — refetch */ }
  const url = 'https://api.tcgdex.net/v2/ja/sets'
  const [data, jpIdx] = await Promise.all([fetchWithCache(url), getJpIndex()])
  sortJapaneseSets(data)
  const sets = data.map(s => ({
    id: s.id,
    name: JP_EN_NAMES[s.id] || jpIdx.sets[s.id.toLowerCase()]?.en || s.name,
    nameJp: s.name,
    series: '',
    total: s.cardCount?.total || 0,
    printedTotal: s.cardCount?.official || 0,
    releaseDate: s.releaseDate || null,
    images: { logo: JP_SET_LOGOS[s.id] || jpIdx.sets[s.id.toLowerCase()]?.logo || null, symbol: null },
    _lang: 'ja',
    _series: jpSetToSeries(s.id),
    _hasImages: !!jpSetToSeries(s.id)
  }))
  localStorage.setItem(LS_KEY, JSON.stringify(sets))
  localStorage.setItem(LS_TS, String(Date.now()))
  return sets
}

// TCGplayer market prices for JP cards — static asset built daily in CI
// (scripts/build_jp_prices.py). tcgdex only carries Cardmarket pricing for
// the newest Mega-era sets; every SV-era and older JP set comes back
// priceless without this. Keyed `${set id}-${number}`: lowercase, no
// leading zeros.
let _jpPrices = null
let _jpVariants = null
let _jpPriceStamp = null
let _jpPriceExpires = 0
let _jpPriceLoading = null
async function loadJpPriceAsset() {
  if (_jpPrices && Date.now() < _jpPriceExpires) return
  if (!_jpPriceLoading) _jpPriceLoading = (async () => {
    try {
      const res = await fetch('/jp-prices.json', { signal: AbortSignal.timeout(10000) })
      if (res.ok) {
        const d = await res.json()
        if (d.prices && typeof d.prices === 'object') {
          _jpPrices = d.prices
          _jpVariants = d.variants || {}
          _jpPriceStamp = typeof d.stamp === 'string' ? d.stamp : null
          _jpPriceExpires = Date.now() + 15 * 60 * 1000
        }
      }
    } catch { /* leave null — retry next call (first attempt may be offline) */ }
  })().finally(() => { _jpPriceLoading = null })
  return _jpPriceLoading
}
async function getJpPriceMap() {
  await loadJpPriceAsset()
  return _jpPrices || {}
}
// key → { masterball: 45.6, pokeball: 12.3, mirror: … } — the ball-pattern
// and mirror printings that share the base card's collector number
async function getJpVariantMap() {
  await loadJpPriceAsset()
  return _jpVariants || {}
}

/** tcgplayer.prices for a JP card: base under `normal`, ball patterns and
 *  mirrors as their own variant keys so the add flow's variant picker
 *  offers "Master Ball — $45.60" alongside Normal. */
function jpTcgPrices(price, variantPrices) {
  const out = {}
  if (Number.isFinite(price) && price >= 0) out.normal = { market: price, low: null, mid: null }
  for (const [slug, v] of Object.entries(variantPrices || {})) {
    if (slug !== 'normal' && Number.isFinite(v) && v >= 0) out[slug] = { market: v, low: null, mid: null }
  }
  return Object.keys(out).length ? out : null
}

function jpPriceFields(key, jpPrices, jpVariants, jpIdx) {
  if (jpIdx.ambiguous?.has(key)) {
    // Distinct marketplace products can share one printed coordinate.
    // A set/number-only quote cannot identify which was selected.
    return { _lang: 'ja', _exactJpPrices: false }
  }
  // Reviewed promotional printings have an exact catalog SKU, but this old
  // guide is indexed by set/collector number, not independently by that SKU.
  const dash = key.lastIndexOf('-')
  const promo = reviewedJpPromoAt(key.slice(0, dash), key.slice(dash + 1))
  if (promo) return {
    _lang: 'ja',
    _exactJpPrices: false,
    _reviewedJpPromo: true,
    tcgplayerId: String(jpIdx.pids[key] || '') === promo.sku ? promo.sku : undefined,
  }
  const variants = jpVariants[key] || {}
  // The legacy price asset could promote its cheapest separately listed
  // finish into the base slot. The JP name index records the base product
  // independently, so only trust that slot when the base is corroborated.
  const legacy = jpPrices[key]
  const base = !_jpPrices ? jpIdx.baseQuotes[key]
    : legacy === 0 || !Object.keys(variants).length ? legacy
      : Date.parse(jpIdx.stamp) === Date.parse(_jpPriceStamp) ? jpIdx.baseQuotes[key] : null
  const prices = jpTcgPrices(base, variants)
  return {
    tcgplayer: prices ? { prices } : undefined,
    _lang: 'ja',
    _exactJpPrices: true,
    _priceStamp: _jpPrices ? _jpPriceStamp : jpIdx.stamp,
    tcgplayerId: jpIdx.pids[key] ? String(jpIdx.pids[key]) : undefined,
  }
}

// English names + tcgplayer product ids + set meta (logos, scan flags)
// from /jp-index.json — the same asset that powers JP search-by-EN-name.
let _jpIndex = null
let _jpIndexExpires = 0
async function getJpIndex() {
  if (_jpIndex && Date.now() < _jpIndexExpires) return _jpIndex
  try {
    const res = await fetch('/jp-index.json', { signal: AbortSignal.timeout(10000) })
    if (res.ok) {
      const d = await res.json()
      const names = {}
      const pids = {}
      const baseQuotes = {}
      const native = new Map()
      const ambiguous = new Set()
      for (const [sid, lid, name, guide, pid] of d.cards || []) {
        const k = jpPriceKey(sid, lid)
        const promo = reviewedJpPromoAt(sid, lid)
        if (promo && (String(pid) !== promo.sku || name !== promo.name)) continue
        if ((names[k] && names[k] !== name) || (pids[k] && pid && String(pids[k]) !== String(pid))) ambiguous.add(k)
        names[k] = name
        if (pid) pids[k] = pid
        if (!promo && Number.isFinite(guide) && guide > 0) baseQuotes[k] = guide
        native.set((sid + '-' + lid).toLowerCase(), { setId: sid, localId: lid })
      }
      for (const key of ambiguous) {
        delete names[key]
        delete pids[key]
        delete baseQuotes[key]
      }
      _jpIndex = { names, pids, baseQuotes, native, ambiguous, stamp: d.stamp, sets: d.sets || {} }
      _jpIndexExpires = Date.now() + 15 * 60 * 1000
    }
  } catch { /* retry next call */ }
  return _jpIndex || { names: {}, pids: {}, baseQuotes: {}, sets: {} }
}

export function jpProductImage(pid, large = false) {
  return pid ? `https://tcgplayer-cdn.tcgplayer.com/product/${pid}_${large ? '400w' : '200w'}.jpg` : null
}

function jpPriceKey(setId, localId) {
  const num = String(localId ?? '').split('/')[0].replace(/^0+/, '') || '0'
  return `${String(setId || '').toLowerCase()}-${num.toLowerCase()}`
}

// tcgdex CDN scan URL — the CDN requires 3-digit zero-padded numbers
// (/SV8/006 works, /SV8/6 is a 404), unlike the API's localId.
export function jpScanUrl(setId, localId, size = 'low') {
  const series = jpSetToSeries(setId)
  if (!series) return null
  return `https://assets.tcgdex.net/ja/${series}/${setId}/${String(localId).padStart(3, '0')}/${size}.webp`
}

// Images for a JP card the tcgdex API may not know: scan URL when the set
// has scans (the CDN carries secret-rare scans the API omits), TCGplayer
// product photo otherwise (the Mega era has no scans at all).
function jpIndexImages(jpIdx, setId, localId, key) {
  const meta = jpIdx.sets[String(setId).toLowerCase()]
  const pid = jpIdx.pids[key]
  const promo = reviewedJpPromoAt(setId, localId)
  if (promo) {
    const verified = String(pid || '') === promo.sku ? promo.sku : null
    return { small: jpProductImage(verified), large: jpProductImage(verified, true) }
  }
  if (meta && meta.scans === false) {
    return { small: jpProductImage(pid), large: jpProductImage(pid, true) }
  }
  const small = jpScanUrl(setId, localId, 'low')
  return small
    ? { small, large: jpScanUrl(setId, localId, 'high') }
    : { small: jpProductImage(pid), large: jpProductImage(pid, true) }
}

// A reviewed printing's identity, name and photo always move together.
// Never wrap a same-number provider card brief in an exact seller SKU.
function indexedReviewedJpPromo(promo, jpIdx) {
  const { setId, number, sku, name } = promo
  const key = jpPriceKey(setId, number)
  if (jpIdx.ambiguous?.has(key) || jpIdx.names[key] !== name || String(jpIdx.pids[key] || '') !== sku) return null
  return {
    id: setId + '-' + number,
    name: name + ' (JP)',
    number,
    set: { id: setId, name: JP_EN_NAMES[setId] || jpIdx.sets[setId.toLowerCase()]?.en || setId },
    images: { small: jpProductImage(sku), large: jpProductImage(sku, true) },
    supertype: 'Pokémon',
    _lang: 'ja',
    _exactJpPrices: false,
    _reviewedJpPromo: true,
    _hasImage: true,
    tcgplayerId: sku,
  }
}

function withReviewedJpBrowseCards(rows, setId, jpIdx) {
  const reviewed = reviewedJpPromosInSet(setId)
  if (!reviewed.length) return rows
  const seen = new Set()
  const out = []
  for (const row of rows) {
    const coordinate = reviewedJpPromoAt(setId, row.number)
    if (!coordinate) { out.push(row); continue }
    const exact = reviewedJpPromoById(row.id) === coordinate ? indexedReviewedJpPromo(coordinate, jpIdx) : null
    if (exact) {
      if (!seen.has(exact.id)) out.push(exact)
      seen.add(exact.id)
    } else {
      // A different native ID may share the collector number. Keep its
      // provider name/image, without attaching reviewed flags or any quote.
      const { tcgplayerId, tcgplayer, _priceStamp, _reviewedJpPromo, ...unverified } = row
      out.push({ ...unverified, _lang: 'ja', _exactJpPrices: false })
    }
  }
  // The listing can omit the exact native ID (or list just another
  // printing). Independently verified catalog results are still discoverable.
  for (const promo of reviewed) {
    const exact = indexedReviewedJpPromo(promo, jpIdx)
    if (exact && !seen.has(exact.id)) out.push(exact)
  }
  return out
}

export async function getJapaneseCardsBySet(setId, page = 1, pageSize = 36) {
  // Fetch the set to get card list (names, numbers)
  const url = `https://api.tcgdex.net/v2/ja/sets/${setId}`
  let setData
  try {
    setData = await fetchWithCache(url)
  } catch (e) {
    // tcgdex down — the dataset snapshot already carries the merged list
    // (including the secret rares tcgdex omits); attach prices the same way
    const rows = await dsJapaneseSetCards(setId).catch(() => null)
    if (!rows) throw e
    const [jpPrices, jpVariants, jpIdx] = await Promise.all([getJpPriceMap(), getJpVariantMap(), getJpIndex()])
    const all = withReviewedJpBrowseCards(rows.map(c => reviewedJpPromoAt(setId, c.number) ? c
      : ({ ...c, ...jpPriceFields(jpPriceKey(setId, c.number), jpPrices, jpVariants, jpIdx) })), setId, jpIdx)
    const start = (page - 1) * pageSize
    return { data: all.slice(start, start + pageSize), totalCount: all.length }
  }
  const series = jpSetToSeries(setId)
  const enName = JP_EN_NAMES[setId] || setData.name
  
  let rawCards = setData.cards || []
  
  // Some sets (e.g. SV1a) return empty cards array in set listing
  // Fall back to fetching individual card details by ID pattern
  if (rawCards.length === 0 && setData.cardCount?.total > 0) {
    const total = setData.cardCount.total
    // Generate card IDs and fetch only needed pages
    rawCards = []
    for (let i = 1; i <= total; i++) {
      const localId = String(i).padStart(3, '0')
      const image = series ? `https://assets.tcgdex.net/ja/${series}/${setId}/${localId}` : null
      rawCards.push({ id: `${setId}-${localId}`, localId, name: `Card ${localId}`, image })
    }
  }

  const [jpPrices, jpVariants, jpIdx] = await Promise.all([getJpPriceMap(), getJpVariantMap(), getJpIndex()])
  const allCards = rawCards.map(c => {
    const localId = c.localId || c.id?.split('-').pop() || ''
    const key = jpPriceKey(setId, localId)
    // tcgdex card briefs carry the canonical image base URL; absence means
    // the CDN has no scan (the whole Mega era!) — fall back to the
    // TCGplayer product photo so JP cards are never faceless
    const reviewed = reviewedJpPromoAt(setId, localId)
    const imageBase = c.image || null
    const pid = reviewed ? null : jpIdx.pids[key]
    const images = imageBase
      ? { small: imageBase + '/low.webp', large: imageBase + '/high.webp' }
      : { small: jpProductImage(pid), large: jpProductImage(pid, true) }
    // English names (from TCGplayer's catalog) with the JP marker the
    // sealed index already uses — searchable + identifiable at a glance
    const en = reviewed ? null : jpIdx.names[key]
    return {
      id: c.id,
      name: en ? `${en} (JP)` : c.name,
      nameJp: c.name,
      number: localId,
      set: { id: setId, name: enName },
      images,
      supertype: 'Pokémon',
      ...(reviewed ? { _lang: 'ja', _exactJpPrices: false } : jpPriceFields(key, jpPrices, jpVariants, jpIdx)),
      _hasImage: !!(imageBase || pid)
    }
  })

  // Secret rares: the tcgdex API stops at each set's official count (SV8
  // lists 106 cards while Pikachu ex is 136/106), but the TCGplayer-built
  // jp-index knows the full print run — and the tcgdex CDN carries the
  // secret scans the API omits. Append every index card the API left out.
  const have = new Set(allCards.map(c => jpPriceKey(setId, c.number)))
  const prefix = `${String(setId).toLowerCase()}-`
  const extras = []
  for (const key of Object.keys(jpIdx.names)) {
    if (!key.startsWith(prefix) || have.has(key)) continue
    const num = key.slice(prefix.length)
    if (reviewedJpPromoAt(setId, num)) continue // handled by the exact-SKU overlay
    const en = jpIdx.names[key]
    extras.push({
      id: `${setId}-${num}`,
      name: en ? `${en} (JP)` : `Card ${num}`,
      nameJp: '',
      number: num,
      set: { id: setId, name: enName },
      images: jpIndexImages(jpIdx, setId, num, key),
      supertype: 'Pokémon',
      ...jpPriceFields(key, jpPrices, jpVariants, jpIdx),
      _hasImage: true
    })
  }
  extras.sort((a, b) => (parseInt(a.number, 10) || 0) - (parseInt(b.number, 10) || 0))
  allCards.push(...extras)

  const start = (page - 1) * pageSize
  const result = withReviewedJpBrowseCards(allCards, setId, jpIdx)
  const paged = result.slice(start, start + pageSize)
  return { data: paged, totalCount: result.length }
}

// A tcgdex-shaped detail for cards only the jp-index knows (secret rares:
// the API 404s past a set's official count). Price from jp-prices, image
// from the CDN scan / TCGplayer product photo.
export { jpDetailFromIndex as getJapaneseCatalogCard }
async function jpDetailFromIndex(cardId) {
  const at = String(cardId).lastIndexOf('-')
  if (at <= 0) return null
  const [jpIdx, jpPrices, jpVariants] = await Promise.all([getJpIndex(), getJpPriceMap(), getJpVariantMap()])
  const reviewed = reviewedJpPromoById(cardId)
  if (reviewed) return indexedReviewedJpPromo(reviewed, jpIdx)
  // Some verified native IDs contain a dash inside the printed collector
  // identifier itself, such as card SV-P within set SV-P.
  const coordinate = jpIdx.native?.get(String(cardId).toLowerCase())
  const setId = coordinate?.setId ?? cardId.slice(0, at)
  const localId = coordinate?.localId ?? cardId.slice(at + 1)
  const key = jpPriceKey(setId, localId)
  if (jpIdx.ambiguous?.has(key)) return null
  const en = jpIdx.names[key]
  if (!en) return null
  return {
    id: cardId,
    name: `${en} (JP)`,
    number: localId,
    set: { id: setId, name: JP_EN_NAMES[setId] || jpIdx.sets[String(setId).toLowerCase()]?.en || setId },
    images: jpIndexImages(jpIdx, setId, localId, key),
    supertype: 'Pokémon',
    subtypes: [],
    types: [],
    hp: null,
    rarity: null,
    attacks: [],
    weaknesses: [],
    retreatCost: [],
    ...jpPriceFields(key, jpPrices, jpVariants, jpIdx)
  }
}

export async function getJapaneseCardDetail(cardId) {
  // The exact reviewed marketplace printing owns this identity, not the
  // potentially merged card art/quote from a collector-only TCGdex record.
  if (reviewedJpPromoById(cardId)) return jpDetailFromIndex(cardId)
  const url = `https://api.tcgdex.net/v2/ja/cards/${cardId}`
  let data
  try {
    data = await fetchWithCache(url)
  } catch (e) {
    // Secret rares 404 on the tcgdex API even though the CDN has their
    // scans and the jp-index their names/prices — synthesize instead of
    // failing, so these cards refresh and render like any other.
    const synth = await jpDetailFromIndex(cardId)
    if (synth) return synth
    throw e
  }
  
  const at = String(cardId).lastIndexOf('-')
  const detailKey = jpPriceKey(data.set?.id, data.localId)
  if (at <= 0 || detailKey !== jpPriceKey(cardId.slice(0, at), cardId.slice(at + 1))) {
    return jpDetailFromIndex(cardId)
  }
  const [jpPrices, jpVariants, jpIdx] = await Promise.all([getJpPriceMap(), getJpVariantMap(), getJpIndex()])
  // The dated USD guide is distinct from foreign marketplace prices and
  // from the archive. Don't silently replace an absent current quote.
  return {
    id: data.id,
    name: data.name,
    number: data.localId,
    set: { id: data.set?.id, name: data.set?.name },
    images: (() => {
      const imgBase = data.image || (() => {
        const setId = data.set?.id
        const localId = data.localId
        const series = setId ? jpSetToSeries(setId) : null
        return series ? `https://assets.tcgdex.net/ja/${series}/${setId}/${String(localId).padStart(3, '0')}` : null
      })()
      return imgBase ? { small: imgBase + '/low.webp', large: imgBase + '/high.webp' } : { small: null, large: null }
    })(),
    supertype: data.category || 'Pokémon',
    subtypes: data.stage ? [data.stage] : [],
    types: data.types || [],
    hp: data.hp ? String(data.hp) : null,
    rarity: data.rarity || null,
    attacks: (data.attacks || []).map(a => ({
      name: a.name,
      cost: a.cost || [],
      damage: a.damage ? String(a.damage) : '',
      text: a.effect || ''
    })),
    weaknesses: data.weaknesses || [],
    retreatCost: data.retreat != null ? Array(data.retreat).fill(undefined).map((_, i) => i) : [],
    ...jpPriceFields(detailKey, jpPrices, jpVariants, jpIdx)
  }
}

export function formatVariantLabel(key) {
  const labels = {
    holofoil: 'Holofoil',
    reverseHolofoil: 'Reverse Holofoil',
    normal: 'Normal',
    '1stEditionHolofoil': '1st Edition Holofoil',
    '1stEditionNormal': '1st Edition Normal',
    unlimitedHolofoil: 'Unlimited Holofoil',
    unlimitedNormal: 'Unlimited Normal',
    shadowlessHolofoil: 'Shadowless Holofoil',
    shadowlessNormal: 'Shadowless Normal',
    // JP variant slugs (see variant_slug in scripts/build_jp_prices.py)
    masterball: 'Master Ball',
    pokeball: 'Poké Ball',
    quickball: 'Quick Ball',
    loveball: 'Love Ball',
    friendball: 'Friend Ball',
    duskball: 'Dusk Ball',
    mirror: 'Mirror Holo',
    energysymbol: 'Energy Symbol',
  }
  return labels[key] || key.replace(/([A-Z])/g, ' $1').trim()
}
