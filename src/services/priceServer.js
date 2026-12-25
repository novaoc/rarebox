// Rarebox Price Service — PriceCharting search runs directly in the browser;
// complete graded guides use a read-only same-origin endpoint. No API key.
//
// The CORS-open search JSON exposes only loose, PSA 10, and Grade 9. For a
// graded request we resolve the exact product first, then call Rarebox's
// same-origin /api/pricecharting_grades endpoint for PriceCharting's complete
// public grade guide (1-9.5 plus company-specific 10 tiers).

import {
  extractCollectorNumber,
  pickRiftboundPcCandidate,
} from '../utils/riftboundVariant.js'

import { canFindAutomaticSlabGuide, matchGradedGuide, parseGradedGuideRef, trackedSlabRef,
  slabIdentityKey, directSlabGuideRef, verifiedSlabGuideRef, findSlabGuideQuery } from '../utils/gradedGuide.js'
import { catalogSlab, parseSlabSearchQuery, pokemonSlabEdition, searchSlabCatalog } from '../utils/slabSearch.js'
import { swshPromoNumber } from './tcg/printingSearch.js'
import { matchSealedPriceCharting } from '../utils/sealedValuation.js'
import { pcGradeForItem, riftboundGradedFetchGuard } from '../utils/gradedPriceQuery.js'

const PC_BASE = 'https://www.pricecharting.com'

// In-memory cache — 1 hour TTL, max 200 entries
const _cache = new Map()
const CACHE_TTL = 60 * 60 * 1000
const FULL_GRADE_TIMEOUT = 15000
const _gradeCache = new Map()

function cacheGet(key) {
  const entry = _cache.get(key)
  if (entry && Date.now() < entry.expires) return entry.data
  _cache.delete(key)
  return null
}

function cacheSet(key, data) {
  _cache.set(key, { data, expires: Date.now() + CACHE_TTL })
  if (_cache.size > 200) {
    const oldest = _cache.keys().next().value
    _cache.delete(oldest)
  }
}

/**
 * Always online — no server to check.
 */
export async function checkServerHealth() {
  return true
}

/**
 * Search PriceCharting JSON API.
 * Returns array of { productName, consoleName, price1, price2, price3, id, imageUri }
 */
async function searchPC(query, { automatic = false } = {}) {
  const key = `search:${query.toLowerCase()}`
  const cached = cacheGet(key)
  if (cached) return cached

  const url = `${PC_BASE}/search-products?type=prices&q=${encodeURIComponent(query)}`
  const MAX_RETRIES = automatic ? 0 : 2
  let lastError

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(automatic ? 7000 : 15000),
      })
      if (res.status === 429 || res.status >= 500) {
        if (attempt < MAX_RETRIES) {
          await new Promise(r => setTimeout(r, 1000 * (attempt + 1)))
          continue
        }
      }
      if (!res.ok) throw new Error(`pc_error_${res.status}`)

      const data = await res.json()
      const products = Array.isArray(data) ? data : (data.products || [])
      cacheSet(key, products)
      return products
    } catch (e) {
      lastError = e
      if (e.name === 'TimeoutError' || e.name === 'AbortError') {
        if (attempt < MAX_RETRIES) {
          await new Promise(r => setTimeout(r, 1000 * (attempt + 1)))
          continue
        }
        throw new Error('timeout')
      }
      // Definitive client errors (404 etc.) won't change on retry
      if (/^pc_error_4/.test(e.message || '')) throw e
      if (attempt < MAX_RETRIES) {
        await new Promise(r => setTimeout(r, 1000 * (attempt + 1)))
        continue
      }
    }
  }
  throw lastError || new Error('server_down')
}

/**
 * Parse "$1,234.56" or number → float, or null if missing/invalid.
 */
function parsePrice(val) {
  if (typeof val === 'number') return Number.isFinite(val) && val >= 0 ? val : null
  if (!val) return null
  const num = parseFloat(String(val).replace(/[$,]/g, '').trim())
  return Number.isFinite(num) && num >= 0 ? num : null
}

/**
 * Select one exact normalized full-guide tier. Missing data returns null;
 * never substitute PSA 10, Grade 9, raw market, or another company.
 */
export function priceForGrade(product, grade, fullPrices = null) {
  const key = String(grade || 'ungraded').toLowerCase()
  if (key === 'ungraded') return parsePrice(product?.price1)
  if (!fullPrices || key === 'unsupported10') return null
  return parsePrice(fullPrices[key])
}

function gradeLabel(key) {
  const labels = {
    psa10: 'PSA 10', bgs10: 'BGS 10', bgs10_black: 'BGS 10 Black',
    cgc10: 'CGC 10', cgc10_pristine: 'CGC 10 Pristine', sgc10: 'SGC 10',
    ace10: 'ACE 10', tag10: 'TAG 10', unsupported10: 'Unsupported 10',
  }
  if (labels[key]) return labels[key]
  const m = String(key).match(/^grade(\d+)(?:_(\d+))?$/)
  return m ? `Grade ${m[1]}${m[2] ? `.${m[2]}` : ''}` : String(key)
}

// Multiple grades of the same printing share one full-guide request.
const pendingGrades = new Map()
function fetchFullGradePrices(guide) {
  const key = guide?.id || guide?.path
  if (!pendingGrades.has(key)) {
    pendingGrades.set(key, loadFullGradePrices(guide).finally(() => pendingGrades.delete(key)))
  }
  return pendingGrades.get(key)
}

async function loadFullGradePrices(guide) {
  const id = String(guide?.id || '')
  const path = guide?.path || ''
  if (!/^\d{1,20}$/.test(id) && !path) throw new Error('no_graded_data')
  const query = new URLSearchParams(id ? { id } : { path })
  const key = String(query)
  const hit = _gradeCache.get(key)
  if (hit && Date.now() < hit.expires) return hit.data
  let res
  try {
    res = await fetch(`/api/pricecharting_grades?${query}`, {
      signal: AbortSignal.timeout(FULL_GRADE_TIMEOUT),
    })
  } catch (e) {
    if (e?.name === 'TimeoutError' || e?.name === 'AbortError') throw new Error('timeout')
    throw new Error('server_down')
  }
  if (!res.ok) throw new Error(res.status === 404 ? 'no_graded_data' : 'server_down')
  const data = await res.json()
  const prices = data?.prices && typeof data.prices === 'object' ? data.prices : null
  if (!prices) throw new Error('no_graded_data')
  const responseDate = Date.parse(res.headers.get('date') || '')
  const observedAt = new Date(Number.isFinite(responseDate) ? Math.min(responseDate, Date.now()) : Date.now()).toISOString()
  const value = { prices, product_url: data.product_url || '', observedAt }
  if (_gradeCache.size >= 200) _gradeCache.delete(_gradeCache.keys().next().value)
  _gradeCache.set(key, { data: value, expires: Date.now() + CACHE_TTL })
  return value
}

// Booths use the same catalog printings as shelf search. Resolve the
// selected grade on demand, never fan out guide requests over a result list.
export async function searchGradedProducts(query, { limit = 12 } = {}) {
  const { query: term, selectedGrade, error } = parseSlabSearchQuery(query)
  if (error || !term) return []
  try {
    const [{ smartSearch }, { searchHistoryRef }] = await Promise.all([
      import('../utils/searchIntel.js'), import('../utils/searchHistory.js'),
    ])
    const options = { pageSize: limit, sealedOnly: false }
    const { cards } = await searchSlabCatalog(term, smartSearch, options)
    const results = cards.filter(card => !card.sealed).map(card => {
      const slab = catalogSlab(card, searchHistoryRef(card))
      return { ...slab, id: card.id, set: slab.setName, image: card.image, graded: true,
        catalogSlab: true, selectedGrade }
    }).filter(c => c.name && c.number && c.set)
    if (results.length) return results.slice(0, limit)
  } catch { /* The direct provider may still have this printing. */ }
  if (pokemonSlabEdition(term) || swshPromoNumber(term)) return []
  const products = await searchPC(term)
  return products
    .map(p => ({
      id: String(p.id ?? p.productName ?? ''),
      name: p.productName || '',
      set: p.consoleName || '',
      image: p.imageUri || '',
      psa9: parsePrice(p.price3),
      psa10: parsePrice(p.price2),
      graded: true, selectedGrade,
    }))
    .filter(p => p.name && (p.psa9 != null || p.psa10 != null)) // $0 grades are real prices
    .slice(0, limit)
}

// A previously selected product must not drift to a more popular printing.
export async function gradedQuote(productId, grade) {
  if (!grade || grade === 'ungraded') return null
  const data = await fetchFullGradePrices({ id: productId })
  const price = priceForGrade(null, grade, data.prices)
  return price == null ? null : { price, grade, grade_label: gradeLabel(grade), product_id: String(productId) }
}

function verifiedSlabQuote(slab, ref, data) {
  const canonical = parseGradedGuideRef(data.product_url)
  if (!canonical?.path || (ref.path && ref.path !== canonical.path)
    || !matchGradedGuide(slab, data.product_url, { confirmedProduct: Boolean(slab.pcProductId) })) {
    throw new Error('wrong_printing')
  }
  const grade = pcGradeForItem(slab)
  const price = priceForGrade(null, grade, data.prices)
  if (price == null) throw new Error('no_graded_data')
  return { price, grade, grade_label: gradeLabel(grade), product_id: ref.id || '',
    product_path: canonical.path, product_url: data.product_url, product_name: slab.name || slab.cardData?.name,
    observedAt: data.observedAt }
}

export async function lookupSlabGuide(slab, input, { automatic = false } = {}) {
  const source = String(input || '').trim()
  if (!source) throw new Error('empty_query')
  if (!riftboundGradedFetchGuard(slab, '').ok) throw new Error('missing_number')
  const ref = parseGradedGuideRef(source)
  if (ref) return verifiedSlabQuote(slab, ref, await fetchFullGradePrices(ref))
  if (source.includes('://') || /^[\d]+$/.test(source)) throw new Error('invalid_product')
  if (source === findSlabGuideQuery(slab)) {
    const direct = verifiedSlabGuideRef(slab) || directSlabGuideRef(slab)
    if (direct) {
      // A failed path may have a nonstandard spelling. Only fall back to
      // search for lookup failures, never after seeing a missing grade.
      let data
      try { data = await fetchFullGradePrices(direct) } catch (error) {
        if (direct.id || error.message === 'timeout') throw error
      }
      if (data) return verifiedSlabQuote(slab, direct, data)
    }
  }
  if (automatic && autoSearchBlockedUntil > Date.now()) throw new Error('search_unavailable_cooldown')
  // From the search results, validate candidate names and sets before making
  // any quote request. CHALLENGE/OFFLINE means no suggestion, never a proxy.
  let products
  try { products = await searchPC(source, { automatic }) } catch { throw new Error('search_unavailable') }
  const matches = new Map()
  for (const product of products) {
    const id = String(product.id || '')
    if (!/^\d{1,20}$/.test(id)) continue
    const slug = value => String(value || '').toLowerCase().normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9.&!'+()-]+/g, '-').replace(/^-+|-+$/g, '')
    const candidate = `${PC_BASE}/game/${slug(product.consoleName)}/${slug(product.productName)}`
    if (matchGradedGuide(slab, candidate)) matches.set(id, product)
  }
  if (!matches.size) throw new Error('no_results')
  if (matches.size !== 1) throw new Error('ambiguous_printing')
  const exact = { id: matches.keys().next().value }
  return verifiedSlabQuote(slab, exact, await fetchFullGradePrices(exact))
}

// In-flight dedupe and bounded failure cooldown only. Nothing about these
// network attempts is saved in a collection or sent in analytics.
const automaticSlabRequests = new Map()
const automaticSlabMisses = new Map()
const AUTO_SLAB_RETRY = 5 * 60 * 1000
const AUTO_SLAB_REQUEST_LIMIT = 4
let autoSearchBlockedUntil = 0

export function discoverSlabGuide(slab) {
  if (!canFindAutomaticSlabGuide(slab)) return Promise.resolve(null)
  const key = slabIdentityKey(slab)
  if (automaticSlabRequests.has(key)) return automaticSlabRequests.get(key)
  const now = Date.now()
  if ((automaticSlabMisses.get(key) || 0) > now
    || automaticSlabRequests.size >= AUTO_SLAB_REQUEST_LIMIT) return Promise.resolve(null)
  const request = (async () => {
    try {
      return await lookupSlabGuide(slab, findSlabGuideQuery(slab), { automatic: true })
    } catch (error) {
      if (error.message === 'search_unavailable') autoSearchBlockedUntil = Date.now() + AUTO_SLAB_RETRY
      if (automaticSlabMisses.size >= 200) automaticSlabMisses.delete(automaticSlabMisses.keys().next().value)
      automaticSlabMisses.set(key, Date.now() + AUTO_SLAB_RETRY)
      // Unavailable, wrong printing, or no quote: never change the holding.
      return null
    } finally {
      automaticSlabRequests.delete(key)
    }
  })()
  automaticSlabRequests.set(key, request)
  return request
}

export async function refreshSlabGuide(slab) {
  const ref = trackedSlabRef(slab)
  if (!ref) return null
  return verifiedSlabQuote(slab, ref, await fetchFullGradePrices(ref))
}

// Sealed inventory never uses fetchPrice's fuzzy token-ranked winner.
export async function exactSealedPriceCharting(item, { discover = false } = {}) {
  const q = [item.name, item.setName].filter(Boolean).join(' ')
  if (!q || !item.name || !item.setName || (!item.pcUrl && !discover)) return null
  return matchSealedPriceCharting(item, await searchPC(q, { automatic: !discover }), { discover })
}

export async function fetchPrice(query, grade = 'ungraded') {
  const q = query.trim()
  if (!q) throw new Error('empty_query')

  const cacheKey = `price:${q.toLowerCase()}:${grade}`
  const cached = cacheGet(cacheKey)
  if (cached) return { ...cached, cached: true }

  let products
  try {
    products = await searchPC(q)
  } catch (e) {
    if (e.name === 'TimeoutError') throw new Error('timeout')
    throw new Error('server_down')
  }

  const lq = q.toLowerCase()
  const isMtg = lq.includes('magic') || lq.includes('mtg')
  const isOnePiece = lq.includes('one piece') || lq.includes('op0')
  const isRiftbound = lq.includes('riftbound')
  const isYugioh = lq.includes('yugioh') || lq.includes('yu-gi-oh')
  const isLorcana = lq.includes('lorcana')

  // Prefer relevant products; fall back to all results
  let filtered = products.filter(p => {
    const consoleName = (p.consoleName || '').toLowerCase()
    if (isMtg) return consoleName.includes('magic')
    if (isOnePiece) return consoleName.includes('one piece')
    if (isRiftbound) return consoleName.includes('riftbound')
    if (isYugioh) return consoleName.includes('yugioh')
    if (isLorcana) return consoleName.includes('lorcana')
    return consoleName.includes('pokemon')
  })

  if (!filtered.length) filtered = products
  if (!filtered.length) throw new Error('no_results')

  const isGraded = grade !== 'ungraded'
  let product

  // Riftbound graded: strict number + variant match (Signature/alt-art/plain).
  // Never fall back to unfiltered token-score winner — wrong printing risk.
  if (isRiftbound && isGraded) {
    if (!extractCollectorNumber(q)) throw new Error('no_results')
    const pick = pickRiftboundPcCandidate(q, filtered)
    if (!pick.ok) throw new Error('no_results')
    product = pick.product
  } else {
    // Pick best match by name overlap instead of blindly taking [0].
    // This prevents wrong SKU (e.g. case vs box, wrong variant) for ambiguous names
    // like "Spider-Man Collector Booster Box".
    const queryTokens = lq.split(/\s+/).filter(t => t.length > 2)
    const scored = filtered.map(p => {
      const name = (p.productName || '').toLowerCase()
      const score = queryTokens.reduce((s, tok) => s + (name.includes(tok) ? 1 : 0), 0)
      return { p, score }
    }).sort((a, b) => b.score - a.score)

    product = (scored[0]?.score > 0 ? scored[0].p : filtered[0])
  }

  let fullGradeData = null
  if (isGraded) fullGradeData = await fetchFullGradePrices({ id: product.id })
  const price = priceForGrade(product, grade, fullGradeData?.prices)
  // $0 is a valid market price — only null means missing graded/raw data.
  // Graded requests must never fall through to raw price1 (priceForGrade
  // already returns null when graded fields are absent).
  if (price == null) throw new Error(isGraded ? 'no_graded_data' : 'no_results')

  const result = {
    query: q,
    grade,
    grade_label: gradeLabel(grade),
    price,
    product_id: String(product.id ?? ''),
    product_name: product.productName || '',
    product_set: product.consoleName || '',
    product_url: fullGradeData?.product_url || (product.id ? `${PC_BASE}/game/${product.id}` : ''),
    image: product.imageUri || '',
    all_grades: { ungraded: parsePrice(product.price1), ...(fullGradeData?.prices || {}) },
    cached: false,
  }

  cacheSet(cacheKey, result)
  return result
}

// Backwards-compat alias
export const fetchEbayPrice = fetchPrice

/**
 * Search for sealed products.
 * @param {string} query - e.g. "Fusion Strike booster box"
 * @param {string} game - "pokemon", "magic", "one-piece", or "riftbound"
 */
export async function searchSealed(query, game = 'pokemon') {
  const q = query.trim()
  if (!q) throw new Error('empty_query')

  const cacheKey = `sealed:${game}:${q.toLowerCase()}`
  const cached = cacheGet(cacheKey)
  if (cached) return { results: cached, cached: true }

  let products = []
  let suffix = 'sealed pokemon'
  if (game === 'magic') suffix = 'magic'
  else if (game === 'one-piece') suffix = 'one piece'
  else if (game === 'riftbound') suffix = 'riftbound'

  const searchQuery = `${q} ${suffix}`
  
  try {
    products = await searchPC(searchQuery)
    
    // If query mentions "case", also search without "sealed" to find case listings
    if (q.toLowerCase().includes('case')) {
      try {
        const caseProducts = await searchPC(`${q} ${game.replace('-', ' ')}`)
        // Merge, dedup by slug
        const seen = new Set(products.map(p => p.id))
        for (const p of caseProducts) {
          if (p.id && !seen.has(p.id)) products.push(p)
        }
      } catch { /* best effort */ }
    }
  } catch (e) {
    if (e.name === 'TimeoutError') throw new Error('timeout')
    throw new Error('server_down')
  }

  const skip = ['sleeve', 'portfolio', 'binder', 'dice', 'coin']
  const notSkipped = (p) => !skip.some(s => (p.productName || '').toLowerCase().includes(s))
  const matchesGame = (p) => {
    const consoleName = (p.consoleName || '').toLowerCase()
    if (game === 'magic') return consoleName.includes('magic')
    if (game === 'one-piece') return consoleName.includes('one piece')
    if (game === 'riftbound') return consoleName.includes('riftbound')
    return consoleName.includes('pokemon')
  }

  // Prefer game-matched results; fall back to skip-only filtering if the
  // consoleName game filter drops everything (PriceCharting doesn't always
  // put the game name in consoleName for sealed products).
  let filtered = products.filter(p => matchesGame(p) && notSkipped(p))
  if (filtered.length === 0) filtered = products.filter(notSkipped)

  const results = filtered.map(p => ({
    name: p.productName || '',
    set: p.consoleName || '',
    url: p.id ? `${PC_BASE}/game/${p.id}` : '',
    slug: p.id || '',
    price: parsePrice(p.price1),
    image: p.imageUri || '',
  }))

  cacheSet(cacheKey, results)
  return { results, cached: false }
}
