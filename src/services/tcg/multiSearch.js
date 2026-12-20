// Multi-TCG search — fans out to Pokémon (Rarebox Data), MTG (Scryfall),
// Lorcana (Lorcast), One Piece (optcgapi), Riftbound (riftcodex), and
// Yu-Gi-Oh! (YGOPRODeck) in parallel.
// Results are normalised to a common shape so the search UI works for all.
//
// When the in-memory search index is ready, searches are instant (no network).
// Falls back to live APIs otherwise.

import { searchCache, isGameCached } from './cardCache.js'
import { getProvider, quoteOpMarkets, opVariantSlug, quoteYgoMarkets } from './providers.js'
import { magicPrinting, yugiohPrintings } from './printingSearch.js'
import { getCard, searchCards } from '../pokemonApi.js'
import { tokenMatch } from '../../utils/search.js'
import { lorcastQuote } from './printedCatalog.js'

const TIMEOUT = 8000

export const collectorNumberKey = value => String(value ?? '').trim().toLowerCase()
  .replace(/^([^0-9]*)0+(?=[0-9])/, '$1')

function printingSet(sets, field, setCode, number) {
  const code = String(setCode ?? '').trim().toLowerCase()
  if (!code) return null
  const exact = sets.find(set => String(set[field]).toLowerCase() === code)
    || sets.find(set => set.name?.toLowerCase() === code)
  if (exact || collectorNumberKey(number)) return exact
  return sets.find(set => set.name?.toLowerCase().startsWith(code))
    || sets.find(set => set.name?.toLowerCase().includes(code))
}

function findNamedPrinting(cards, name, number, getName = card => card.name, getNumber = card => card.number) {
  const query = String(name || '').toLowerCase()
  const exact = cards.filter(card => String(getName(card) || '').toLowerCase() === query)
  if (collectorNumberKey(number)) {
    const matches = exact.filter(card => collectorNumberKey(getNumber(card)) === collectorNumberKey(number))
    return query && matches.length === 1 ? matches[0] : null
  }
  const candidates = exact.length
    ? exact
    : cards.filter(card => String(getName(card) || '').toLowerCase().includes(query))
  return candidates[0]
    || cards.find(card => String(getNumber(card) || '').toLowerCase() === query)
    || null
}

async function fetchJson(url, signal) {
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT)]) : AbortSignal.timeout(TIMEOUT),
  })
  if (!res.ok) throw new Error(`http_${res.status}`)
  return res.json()
}

function num(v) {
  if (v == null) return null
  const n = parseFloat(String(v).replace(/[$,]/g, ''))
  return Number.isFinite(n) && n >= 0 ? n : null
}

// ── Pokémon ─────────────────────────────────────────────────────────────────
async function searchPokemon(query, page, pageSize, signal) {
  const d = await searchCards(query, page, pageSize, signal)
  const raw = d.data || []
  return {
    cards: raw.map(c => ({
      id: c.id,
      name: c.name,
      number: c.number || '',
      set: c.set?.name || '',
      image: c.images?.small || '',
      price: extractPokemonPrice(c),
      rarity: c.rarity || '',
      game: 'pokemon',
      _raw: c,
    })),
    total: d.totalCount || 0,
  }
}

// Canonical priority extraction for the normalized row's `price` — mirrors
// getMarketPrice's variant order (incl. 1stEditionNormal), market ?? mid per
// variant so mid-only live data resolves, then first finite odd-key fallback.
// num() keeps $0 (a real price); unknown stays null. Exported for harness evals.
export function extractPokemonPrice(card) {
  const prices = card?.tcgplayer?.prices
  if (!prices) return null
  const variants = ['holofoil', '1stEditionHolofoil', 'unlimitedHolofoil', 'reverseHolofoil', 'normal', '1stEditionNormal']
  for (const v of variants) {
    const p = num(prices[v]?.market) ?? num(prices[v]?.mid)
    if (p != null) return p
  }
  for (const key of Object.keys(prices)) {
    const p = num(prices[key]?.market) ?? num(prices[key]?.mid)
    if (p != null) return p
  }
  return null
}

// ── MTG: Scryfall ───────────────────────────────────────────────────────────
async function searchMtg(query, page, pageSize, signal) {
  // Scryfall uses 1-indexed pages
  const url = `https://api.scryfall.com/cards/search?q=${encodeURIComponent(query)}&page=${page}&pageSize=${pageSize}&unique=prints&order=released`
  const d = await fetchJson(url, signal)
  return {
    cards: (d.data || []).map(c => magicPrinting(c)),
    total: d.total_cards || 0,
  }
}

// ── Lorcana: Lorcast ────────────────────────────────────────────────────────
async function searchLorcana(query, page, pageSize, signal) {
  const url = `https://api.lorcast.com/v0/cards/search?q=${encodeURIComponent(query)}`
  const d = await fetchJson(url, signal)
  const arr = d.results || []
  return {
    cards: arr.map(c => {
      const img = c.image_uris?.digital || {}
      return {
        id: c.id,
        name: c.version ? `${c.name} — ${c.version}` : c.name,
        number: c.collector_number || '',
        set: c.set?.name || c.set?.code || '',
        image: img.small || '',
        ...lorcastQuote(c),
        rarity: c.rarity || '',
        game: 'lorcana',
        _raw: c,
      }
    }),
    total: arr.length, // Lorcast doesn't return total
  }
}

// ── One Piece: optcgapi ─────────────────────────────────────────────────────
// The API returns all ~3300 cards at once; we search client-side.
let _optCards = null
async function getOptCards(signal) {
  if (_optCards) return _optCards
  const d = await fetchJson('https://optcgapi.com/api/allSetCards/', signal)
  _optCards = Array.isArray(d) ? d : (d?.data || d?.cards || [])
  return _optCards
}

async function searchOnePiece(query, page, pageSize, signal) {
  const cards = await getOptCards(signal)
  // Cap to avoid huge payloads — but generously: popular names ("Monkey.D.Luffy")
  // span 50+ printings, and smartSearch may post-filter to one set, so a tight
  // cap can drop the exact card the user asked for.
  const matches = cards.filter(c => tokenMatch(query, c.card_name, c.card_set_id)).slice(0, 150)
  return {
    cards: matches.map(c => {
      const variant = opVariantSlug(c.card_name)
      return {
        id: variant ? `${c.card_set_id}#${variant}` : c.card_set_id,
        name: c.card_name,
        number: c.card_set_id,
        set: c.set_name || '',
        image: c.card_image || '',
        price: null, // joined after paging, identically for cached and live hits
        setId: c.set_id,
        rarity: c.rarity || '',
        game: 'one-piece',
        _raw: c,
      }
    }),
    total: matches.length,
  }
}

// ── Riftbound: client-side search from riftcodex.com ─────────────────────────
// Optimized: parallel set fetches, no PriceCharting on bulk load (prices fetched
// lazily via resolveRiftboundCard). Returns quickly so meta deck import doesn't time out.
let _riftCards = null
let _riftCardsPromise = null

async function getRiftboundCards() {
  if (_riftCards) return _riftCards
  if (_riftCardsPromise) return _riftCardsPromise

  _riftCardsPromise = (async () => {
    try {
      const setsRes = await fetchJson('https://api.riftcodex.com/sets')
      const sets = setsRes.items || []
      if (!sets.length) return []

      // Fetch all sets' cards in parallel
      const results = await Promise.allSettled(sets.map(async (s) => {
        const setCards = []
        let page = 1
        let total = Infinity
        while (setCards.length < total && page <= 5) {
          const d = await fetchJson(
            `https://api.riftcodex.com/cards?set_id=${encodeURIComponent(s.set_id)}&limit=100&page=${page}`
          )
          const items = d.items || []
          total = d.total || 0
          for (const c of items) {
            setCards.push({
              id: c.id,
              name: c.name,
              number: String(c.collector_number || ''),
              set: c.set?.label || s.name,
              image: c.media?.image_url || '',
              price: null,
              rarity: c.classification?.rarity || '',
              game: 'riftbound',
              _raw: c,
            })
          }
          page++
        }
        return setCards
      }))

      _riftCards = results.flatMap(r => r.status === 'fulfilled' ? r.value : [])
      return _riftCards
    } catch {
      _riftCards = []
      return []
    }
  })()

  return _riftCardsPromise
}

async function searchRiftbound(query, page, pageSize, signal) {
  const cards = await getRiftboundCards()
  signal?.throwIfAborted()
  const matches = cards.filter(c => tokenMatch(query, c.name, c.number, c.set)).slice(0, 50)
  await hydrateRiftboundPrices(matches, signal)
  return { cards: matches, total: matches.length }
}

// The raw riftcodex feed has no prices. The riftbound browse provider merges
// variant-aware PriceCharting prices per set (cached) — reuse it so search,
// trade analyzer and portfolio refresh show the same variant-correct prices.
async function hydrateRiftboundPrices(matches, signal) {
  const setIds = [...new Set(
    matches.filter(m => m.price == null).map(m => m._raw?.set?.set_id).filter(Boolean)
  )]
  if (setIds.length === 0) return
  const provider = getProvider('riftbound')
  await Promise.allSettled(setIds.map(async setId => {
    const priced = await provider.getSetCards(setId)
    signal?.throwIfAborted()
    const byId = new Map(priced.map(c => [c.id, c]))
    for (const m of matches) {
      const hit = byId.get(m.id)
      if (m._raw?.set?.set_id !== setId || hit?.price == null) continue
      if (m._raw.tcgplayer_id && String(m._raw.tcgplayer_id) !== hit.tcgplayerId) continue
      Object.assign(m, { price: hit.price, priceVariant: hit.priceVariant,
        priceStamp: hit.priceStamp, priceSource: hit.priceSource, tcgplayerId: hit.tcgplayerId })
    }
  }))
}

// Fast path for Riftbound: only fetch cards for a specific set by set_id or name.
// Avoids loading all sets' cards (~10+ HTTP requests). Used by findRegularCard.
export async function searchRiftboundBySet(name, setCode, number) {
  try {
    const setsRes = await fetchJson('https://api.riftcodex.com/sets')
    const sets = setsRes.items || []

    // Match by set_id first, then by set name prefix (handles
    // fallback data using "core" / "spiritforged" labels).
    // Guard against empty setCode — startsWith('') matches ALL sets,
    // which causes the wrong set to win and cards not to be found.
    const matchSet = printingSet(sets, 'set_id', setCode, number)

    if (matchSet) {
      const cards = []
      let page = 1
      let total = Infinity
      while (cards.length < total && page <= 5) {
        const d = await fetchJson(
          `https://api.riftcodex.com/cards?set_id=${encodeURIComponent(matchSet.set_id)}&limit=100&page=${page}`
        )
        const items = d.items || []
        total = d.total || 0
        for (const c of items) {
          cards.push({
            id: c.id,
            name: c.name,
            number: String(c.collector_number || ''),
            set: c.set?.label || matchSet.name,
            image: c.media?.image_url || '',
            price: null,
            rarity: c.classification?.rarity || '',
            game: 'riftbound',
            _raw: c,
          })
        }
        page++
      }

      return findNamedPrinting(cards, name, number)
    }

    // Do not replace a numbered source with the same number in a different set.
    if (collectorNumberKey(number)) return null
    // No matching set found — fall back to full card load
    const allCards = await getRiftboundCards()
    return findNamedPrinting(allCards, name, number)
  } catch {
    return null
  }
}

export async function searchLorcanaBySet(name, setCode, number) {
  try {
    const setsRes = await fetchJson('https://api.lorcast.com/v0/sets')
    const sets = setsRes.results || setsRes || []

    const matchSet = printingSet(sets, 'code', setCode, number)

    if (matchSet) {
      const d = await fetchJson(`https://api.lorcast.com/v0/sets/${matchSet.code}/cards`)
      const cards = d.results || d || []
      const fullName = (c) => c.version ? `${c.name} — ${c.version}` : c.name
      const match = findNamedPrinting(cards, name, number, fullName, card => card.collector_number)

      if (match) {
        const img = match.image_uris?.digital || {}
        return {
          id: match.id,
          name: match.version ? `${match.name} — ${match.version}` : match.name,
          number: match.collector_number || '',
          set: match.set?.name || matchSet.name,
          image: img.small || '',
          ...lorcastQuote(match),
          rarity: match.rarity || '',
          game: 'lorcana',
          setId: matchSet.code,
        }
      }
    }

    return null
  } catch {
    return null
  }
}

// ── Sealed products: PriceCharting ──────────────────────────────────────────

const PC_BASE = 'https://www.pricecharting.com/search-products'

// Keywords that indicate a product is sealed (not a single card)
const SEALED_HINTS = [
  'booster box', 'booster bundle', 'elite trainer', 'booster pack', 'box set',
  ' box', 'case', ' pack', ' tin', 'collection', 'bundle', 'display', 'blister',
  'starter deck', 'theme deck', 'gift set', 'premium', 'deck', 'trove',
  'build & battle', 'battle deck', 'fat pack', 'booster',
]
export function isSealedProductName(name) {
  const n = (name || '').toLowerCase()
  return SEALED_HINTS.some(h => n.includes(h))
}

// Accessories to skip in sealed search results
const SKIP_ACCESSORIES = ['sleeve', 'portfolio', 'binder', 'dice', 'coin', 'playmat']

export function normalizeSealedProducts(products) {
  return (products || []).filter(p => {
    const name = `${p.productName || ''} ${p.consoleName || ''}`
    const pn = p.productName || ''
    if (/#\d/.test(pn)) return false
    if (/\d+\/\d+/.test(pn)) return false
    if (/-\w{3,6}-\d{3,4}/i.test(pn)) return false
    if (SKIP_ACCESSORIES.some(s => name.toLowerCase().includes(s))) return false
    return isSealedProductName(name)
  }).map(p => ({
    id: p.id || '',
    name: `${p.productName || ''} — ${p.consoleName || ''}`,
    number: '',
    set: p.consoleName || '',
    image: p.imageUri || '',
    price: num(p.price1),
    rarity: '',
    game: 'sealed',
  }))
}

async function searchSealed(query) {
  const url = `${PC_BASE}?type=prices&q=${encodeURIComponent(query)}`
  const d = await fetchJson(url)
  const cards = normalizeSealedProducts(d.products || [])
  return {
    cards,
    total: cards.length,
  }
}

// ── Yu-Gi-Oh: YGOPRODeck ────────────────────────────────────────────────────
async function searchYugioh(query, page, pageSize, signal) {
  const term = query.trim().replace(/\b(blue|red)\s+eyes\b/gi, '$1-eyes')
  const lookup = q => fetchJson('https://db.ygoprodeck.com/api/v7/cardinfo.php?fname=' + encodeURIComponent(q), signal)
  const d = await lookup(term).catch(error => {
    const alt = term === query.trim() ? term.replace(/\s+/g, '-') : query.trim()
    if (alt === term || error.message !== 'http_400') throw error
    return lookup(alt)
  })
  const cards = yugiohPrintings(d.data || [])
  return { cards, total: cards.length }
}

// ── Card resolve (for deck price refresh) ─────────────────────────────────────

async function resolvePokemonCard(cardId) {
  const c = await getCard(cardId)
  if (!c) return null
  return {
    id: c.id, name: c.name, number: c.number || '', set: c.set?.name || '',
    image: c.images?.small || '', price: extractPokemonPrice(c), rarity: c.rarity || '',
    game: 'pokemon', _raw: c,
  }
}

async function resolveMtgCard(cardId) {
  const url = `https://api.scryfall.com/cards/${encodeURIComponent(cardId)}`
  const d = await fetchJson(url)
  return magicPrinting(d)
}

async function resolveYugiohCard(cardId) {
  const id = cardId.replace('ygo-', '')
  const url = `https://db.ygoprodeck.com/api/v7/cardinfo.php?id=${id}`
  const d = await fetchJson(url)
  const c = d.data?.[0]
  if (!c) return null
  const setInfo = c.card_sets?.[0] || {}
  return {
    id: cardId,
    name: c.name,
    number: setInfo.set_code || `${c.id}`,
    set: setInfo.set_name || c.archetype || '',
    image: c.card_images?.[0]?.image_url_small || '',
    price: num(c.card_prices?.[0]?.tcgplayer_price) ?? num(c.card_prices?.[0]?.cardmarket_price),
    rarity: setInfo.set_rarity || '',
    game: 'yugioh',
    _raw: c,
  }
}

async function resolveLorcanaCard(cardId) {
  const url = `https://api.lorcast.com/v0/cards/${encodeURIComponent(cardId)}`
  const d = await fetchJson(url)
  if (!d) return null
  const img = d.image_uris?.digital || {}
  return {
    id: d.id,
    name: d.version ? `${d.name} — ${d.version}` : d.name,
    number: d.collector_number || '',
    set: d.set?.name || d.set?.code || '',
    image: img.small || '',
    ...lorcastQuote(d),
    rarity: d.rarity || '',
    game: 'lorcana',
    _raw: d,
  }
}

async function resolveOnePieceCard(cardId) {
  // Search mints variant ids like "OP01-001#sp" — split off the variant so
  // alt-art/manga cards resolve instead of permanently nulling on refresh.
  const [baseId, variant = ''] = String(cardId).split('#')
  const cards = await getOptCards()
  const slug = variant ? opVariantSlug('(' + variant + ')') : ''
  if (variant && !slug && variant !== baseId.split('-').at(-1)) return null
  const matches = cards.filter(x => x.card_set_id === baseId && opVariantSlug(x.card_name) === slug)
  // Never substitute the first row: duplicates and absent printings cannot
  // identify an exact card, even if a base printing has a valid price.
  if (matches.length !== 1) return null
  const [c] = matches
  const [result] = await quoteOpMarkets([{
    id: cardId,
    name: c.card_name,
    number: c.card_set_id,
    set: c.set_name || '',
    setId: c.set_id,
    image: c.card_image || '',
    rarity: c.rarity || '',
    game: 'one-piece',
    _raw: c,
  }])
  return result
}

async function resolveRiftboundCard(cardId) {
  const url = `https://api.riftcodex.com/cards/${encodeURIComponent(cardId)}`
  try {
    const d = await fetchJson(url)
    if (!d) return null
    const card = {
      id: d.id,
      name: d.name,
      number: String(d.collector_number || ''),
      set: d.set?.label || '',
      image: d.media?.image_url || '',
      price: null,
      rarity: d.classification?.rarity || '',
      game: 'riftbound',
      _raw: d,
    }
    await hydrateRiftboundPrices([card])
    return card
  } catch {
    // Fallback: search by name via getRiftboundCards cache
    const cards = await getRiftboundCards()
    const match = cards.find(c => c.id === cardId || c.name.toLowerCase() === cardId.toLowerCase())
    if (match) await hydrateRiftboundPrices([match])
    return match || null
  }
}

// Resolve a card by ID for deck price refresh — routes to the correct API
export async function resolveCard(cardId, game) {
  try {
    if (game === 'pokemon') return await resolvePokemonCard(cardId)
    if (game === 'mtg' || game === 'magic') return await resolveMtgCard(cardId)
    if (game === 'yugioh') return await resolveYugiohCard(cardId)
    if (game === 'lorcana') return await resolveLorcanaCard(cardId)
    if (game === 'one-piece') return await resolveOnePieceCard(cardId)
    if (game === 'riftbound') return await resolveRiftboundCard(cardId)
    return null
  } catch { return null }
}

// ── Main search ─────────────────────────────────────────────────────────────
// Searches all TCGs in parallel, merges + sorts by relevance (name match first).

// serverPaged: the API itself returns page N — those results must NOT be
// sliced again locally. Full-list providers (and cache hits) return every
// match, so the local page slice is correct for them.
const ALL_PROVIDERS = {
  pokemon: (q, p, ps, signal) => searchPokemon(q, p, ps, signal).then(r => ({ ...r, serverPaged: true })),
  mtg: (q, p, ps, signal) => searchMtg(q, p, ps, signal).then(r => ({ ...r, serverPaged: true })),
  lorcana: searchLorcana,
  'one-piece': searchOnePiece,
  riftbound: searchRiftbound,
  yugioh: searchYugioh,
}

export function createMultiSearch({
  providerFns = ALL_PROVIDERS,
  isGameCachedFn = isGameCached,
  searchCacheFn = searchCache,
  getOnline = () => (typeof navigator === 'undefined' ? true : navigator.onLine),
} = {}) {
  return async function runMultiSearch(query, { page = 1, pageSize = 20, category = 'cards', providers, signal } = {}) {
  signal?.throwIfAborted()
  if (category === 'sealed') {
    const result = await searchSealed(query).catch(() => ({ cards: [], total: 0 }))
    return result
  }

  const active = providers || Object.keys(providerFns)

  // Per-game: try the local cache first, but fall through to the live API
  // when the cache has no hits — the cached snapshot can lag behind new sets
  // (and a cache-only miss used to make those cards unfindable entirely).
  const searches = active.map(async k => {
    let localHit = null
    if (isGameCachedFn(k)) {
      try {
        const cached = searchCacheFn(query, { page: 1, pageSize: 500, providers: [k] })
        localHit = cached
        // A hit set where NO card has a price means the cache predates the
        // price pass (Pokemon bulk data lands before prices) - the live API
        // returns results WITH prices, so prefer it in that window.
        const priced = cached.cards.filter(c => c.price != null).length
        // MTG's oracle preload and older YGO caches store just one printing
        // per name. A cache hit cannot prove every reprint has been found.
        if (k !== 'mtg' && k !== 'yugioh' && cached.cards.length > 0 && priced >= cached.cards.length * 0.3) return cached
      } catch { /* fall through to live */ }
    }
    // Offline (or live API down): unpriced local hits beat an empty page —
    // without this, on-device search returns "No cards found" whenever the
    // price pass hasn't finished before the connection dropped.
    if (!getOnline() && localHit?.cards.length) return localHit
    return providerFns[k](query, page, pageSize, signal).then(result => page === 1 && !result.cards?.length && localHit?.cards.length ? localHit : result).catch(() => (localHit?.cards.length ? localHit : { cards: [], total: 0 }))
  })

  const results = await Promise.all(searches)
  signal?.throwIfAborted()
  const totalCount = results.reduce((sum, r) => sum + (r.totalCount || r.total || 0), 0)

  const q = query.toLowerCase()
  const rank = (a, b) => {
    const aExact = a.name.toLowerCase() === q ? 0 : 1
    const bExact = b.name.toLowerCase() === q ? 0 : 1
    if (aExact !== bExact) return aExact - bExact
    const aStarts = a.name.toLowerCase().startsWith(q) ? 0 : 1
    const bStarts = b.name.toLowerCase().startsWith(q) ? 0 : 1
    if (aStarts !== bStarts) return aStarts - bStarts
    return a.name.localeCompare(b.name)
  }

  // Server-paged results are already page N — slicing them again would
  // drop their head and repeat items across pages. Only full result sets
  // get the local page slice; the two groups then merge for display.
  const serverPagedCards = results.filter(r => r.serverPaged).flatMap(r => r.cards || [])
  const fullCards = results.filter(r => !r.serverPaged).flatMap(r => r.cards || []).sort(rank)
  const start = (page - 1) * pageSize
  let paged = [...fullCards.slice(start, start + pageSize), ...serverPagedCards].sort(rank)

  const ygo = paged.filter(c => c.game === 'yugioh')
  if (ygo.length) {
    const quotes = await quoteYgoMarkets(ygo)
    signal?.throwIfAborted()
    const priced = new Map(ygo.map((card, i) => [card, quotes[i]]))
    paged = paged.map(c => priced.get(c) || c)
  }
  const op = paged.filter(c => c.game === 'one-piece')
  if (op.length) {
    const quotes = await quoteOpMarkets(op)
    signal?.throwIfAborted()
    const priced = new Map(op.map((card, i) => [card, quotes[i]]))
    return { cards: paged.map(c => priced.get(c) || c), totalCount }
  }
  return { cards: paged, totalCount }
  }
}

export const multiSearch = createMultiSearch()
