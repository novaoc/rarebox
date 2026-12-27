import { lorcastQuote } from './printedCatalog.js'
/**
 * Card Preloader — Fetches TCG card data and stores in IndexedDB.
 *
 * Two-phase approach:
 * Phase 1 (fast): Fetch set lists for all TCGs — ~6 API calls, ~2 seconds
 * Phase 2 (background): Progressively preload full card data per TCG
 *
 * Retry logic: Each failed TCG gets 2 retries with exponential backoff.
 */

import { saveGameCards, isCacheFresh, getGameCards } from './cardCache.js'
import { getOpPriceMap, opPriceFor, opVariantSlug, getYgoPriceMap, ygoPriceFor } from './providers.js'
import { getEnPriceAsset, getEnPriceMap, enPriceForCardId } from './enPrices.js'
import { magicQuote } from './printingSearch.js'
import { getProvider } from './providers.js'
import { dsPokemonSets } from '../datasetFallback.js'
import { englishSetCards } from '../englishPokemonCatalog.js'

const BULK_TIMEOUT = 300_000   // 5 min for large downloads
const API_TIMEOUT = 30_000     // 30s for normal API calls
const RETRY_DELAY = [2000, 5000] // backoff: 2s, 5s

async function fetchJson(url, timeout = API_TIMEOUT) {
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(timeout),
  })
  if (!res.ok) throw new Error(`http_${res.status}`)
  return res.json()
}

function num(v) {
  if (v == null) return null
  const n = parseFloat(String(v).replace(/[$,]/g, ''))
  return Number.isFinite(n) ? (n >= 0 ? n : null) : null
}

async function sleep(ms) {
  return new Promise(r => setTimeout(r, ms))
}

/** Fetch with retry. Tries up to `retries` times with exponential backoff. */
async function fetchWithRetry(fn, retries = 2, onProgress = () => {}) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn(onProgress)
    } catch (err) {
      if (attempt < retries) {
        const delay = RETRY_DELAY[attempt] || 5000
        onProgress({ game: '', phase: `Retrying in ${delay / 1000}s…` })
        await sleep(delay)
      } else {
        throw err
      }
    }
  }
}

// ── Pokemon ─────────────────────────────────────────────────────────────────
// Current cards and prices come from Rarebox’s static catalog and price asset.

// Mirrors getMarketPrice priority/fallback: market ?? mid per variant so
// mid-only live data (accepted by hasLivePrices) resolves; $0 survives via
// num()+??. Includes 1stEditionNormal and first finite odd-key fallback.
// Exported for the harness evals.
export function pickPokemonPrice(tcgplayer) {
  const prices = tcgplayer?.prices || {}
  const variants = ['holofoil', '1stEditionHolofoil', 'unlimitedHolofoil', 'reverseHolofoil', 'normal', '1stEditionNormal']
  for (const v of variants) {
    const p = num(prices[v]?.market) ?? num(prices[v]?.mid)
    if (p != null) return p
  }
  // fallback: first available finite market/mid on any odd key
  for (const key of Object.keys(prices)) {
    const p = num(prices[key]?.market) ?? num(prices[key]?.mid)
    if (p != null) return p
  }
  return null
}

// Fill unpriced browse rows without inventing a market quote.
// Exported for the harness evals.
export async function applyEnFallbackPrices(allCards, priceMap = null) {
  if (priceMap == null) {
    try { priceMap = await getEnPriceMap() } catch { return 0 }
  }
  let filled = 0
  for (const card of allCards) {
    if (card.price != null) continue // live-priced already — never overwrite
    const p = enPriceForCardId(priceMap, card.id)
    if (p != null) { card.price = p; filled++ }
  }
  return filled
}

// Refresh cached display prices only from a complete versioned asset. Keep
// offline rows intact if the bundle is missing, unversioned or older.
const EN_FILL_KEY = 'rarebox_en_catalog_price_stamp'
let _enFillPromise = null
async function getCurrentEnAsset() {
  const asset = await getEnPriceAsset()
  const date = Date.parse(asset?.stamp)
  if (!asset?.variants || !Number.isFinite(date) || date > Date.now()
    || Date.now() - date > 36 * 60 * 60 * 1000 || !Object.keys(asset.prices).length) return null
  return asset
}

function fillPokemonEnFallbackPrices() {
  if (_enFillPromise) return _enFillPromise
  _enFillPromise = (async () => {
    try {
      const asset = await getCurrentEnAsset()
      if (!asset) return 0
      const revision = `${asset.stamp}:${asset.variantRevision ?? 1}`
      if (localStorage.getItem(EN_FILL_KEY) === revision) return 0
      const rows = await getGameCards('pokemon')
      if (!rows.length) return 0
      let changed = 0
      for (const r of rows) {
        const next = enPriceForCardId(asset.prices, r.id)
        if (next != null && next !== r.price) { r.price = next; changed++ }
      }
      if (changed) await saveGameCards('pokemon', rows)
      localStorage.setItem(EN_FILL_KEY, revision)
      return changed
    } finally {
      _enFillPromise = null
    }
  })()
  return _enFillPromise
}

async function fetchPokemon(onProgress) {
  const sets = (await dsPokemonSets()).filter(s => !s.id.startsWith('x-') && s.total !== 0)
  if (!sets.length) throw new Error('pokemon_catalog_empty')
  const allCards = []
  const asset = await getCurrentEnAsset()
  let done = 0
  // Bound traffic and save only a complete catalog. Keep a prior offline cache
  // if even one set failed instead of replacing it with an incomplete set list.
  for (let i = 0; i < sets.length; i += 6) {
    await Promise.all(sets.slice(i, i + 6).map(async s => {
      const cards = await englishSetCards(s.id)
      if (!cards.length) throw new Error('pokemon_set_empty')
      for (const c of cards) allCards.push({
        id: c.id, name: c.name, set: s.name || '', number: c.number || '',
        image: c.images?.small || '', rarity: c.rarity || '',
        price: enPriceForCardId(asset?.prices, c.id),
      })
      onProgress({ game: 'pokemon', phase: 'Downloading sets…', loaded: ++done, total: sets.length })
    }))
  }
  await saveGameCards('pokemon', allCards)
  return allCards.length
}

// ── MTG: Scryfall bulk data ────────────────────────────────────────────────
// Uses oracle_cards (~40 MB single JSON file, ~24k unique cards) instead of
// paginated search API (~95k prints across 545 pages at 5s each).
// Prices included in bulk data. Saves ~45 min of sequential fetches.

async function fetchMtg(onProgress) {
  onProgress({ game: 'mtg', phase: 'Fetching bulk data index…', loaded: 0, total: 0 })

  // Get bulk data catalog to find the oracle_cards download URL
  const catalog = await fetchJson('https://api.scryfall.com/bulk-data', BULK_TIMEOUT)
  const entry = (catalog.data || []).find(e => e.type === 'oracle_cards')
  if (!entry?.download_uri) throw new Error('oracle_cards bulk data not found')

  onProgress({ game: 'mtg', phase: 'Downloading card database (~40 MB)…', loaded: 0, total: 0 })

  const d = await fetchJson(entry.download_uri, BULK_TIMEOUT)
  const cards = Array.isArray(d) ? d : []

  onProgress({ game: 'mtg', phase: `Processing ${cards.length.toLocaleString()} cards…`, loaded: 0, total: cards.length })

  const allCards = []
  for (const c of cards) {
    const img = c.image_uris || c.card_faces?.[0]?.image_uris
    allCards.push({
      id: c.id,
      name: c.name,
      set: c.set_name || '',
      setId: c.set,
      _lang: c.lang,
      number: c.collector_number || '',
      image: img?.small || '',
      ...magicQuote(c),
      rarity: c.rarity || '',
    })
  }

  await saveGameCards('mtg', allCards)
  return allCards.length
}

// ── Lorcana ─────────────────────────────────────────────────────────────────
// Fetch sets, then cards per set. ~19 requests total.

async function fetchLorcana(onProgress) {
  onProgress({ game: 'lorcana', phase: 'Fetching sets…', loaded: 0, total: 0 })

  const setsData = await fetchJson('https://api.lorcast.com/v0/sets')
  const sets = setsData.results || setsData || []
  if (!Array.isArray(sets) || !sets.length) throw new Error('lorcana_catalog_empty')

  onProgress({ game: 'lorcana', phase: `${sets.length} sets found…`, loaded: 0, total: sets.length })

  const allCards = []
  for (let i = 0; i < sets.length; i++) {
    const s = sets[i]
    const d = await fetchJson(`https://api.lorcast.com/v0/sets/${s.code || s.id}/cards`)
    const cards = d.results || d || []
    // saveGameCards replaces the whole cached game; an incomplete refresh
    // must leave the previous offline catalog intact.
    if (!Array.isArray(cards) || !cards.length) throw new Error('lorcana_set_empty')
    for (const c of cards) {
      const set_name = c.set_name || s.name || ''
      const name = c.version ? `${c.name} — ${c.version}` : c.name
      allCards.push({
        id: c.id || `${set_name}-${c.number}`,
        name,
        set: set_name,
        setId: s.code,
        _lang: c.lang,
        number: c.collector_number || c.number || '',
        image: c.image_uris?.digital?.small || c.image_uris?.small || c.image || '',
        ...lorcastQuote(c),
        rarity: c.rarity || '',
      })
    }

    onProgress({
      game: 'lorcana',
      phase: `Sets ${i + 1}/${sets.length}`,
      loaded: i + 1,
      total: sets.length,
    })

    await sleep(20)
  }

  await saveGameCards('lorcana', allCards)
  return allCards.length
}

// ── One Piece ───────────────────────────────────────────────────────────────
// Single API call gets all ~3,300 cards.

async function fetchOnePiece(onProgress) {
  onProgress({ game: 'one-piece', phase: 'Fetching all cards…', loaded: 0, total: 0 })

  const [d, priceMap] = await Promise.all([
    fetchJson('https://optcgapi.com/api/allSetCards/'),
    getOpPriceMap().catch(() => ({})),
  ])
  const cards = Array.isArray(d) ? d : d?.data || []

  onProgress({ game: 'one-piece', phase: 'Processing…', loaded: cards.length, total: cards.length })

  const normalized = cards.map(c => {
    // variant-suffixed ids keep SP/Manga/Alt-Art distinct in the search
    // cache (they share card_set_id), matching the browse provider's ids
    const variant = opVariantSlug(c.card_name)
    return {
      id: (c.card_set_id ? (variant ? `${c.card_set_id}#${variant}` : c.card_set_id) : c.card_name),
      name: c.card_name || '',
      set: c.set_name || '',
      setId: c.set_id,
      number: c.card_set_id || '',
      image: c.card_image || '',
      // TCGplayer-first: optcgapi's own prices lag badly on fast movers
      price: num(opPriceFor(priceMap, c.card_set_id, c.card_name, c.market_price || c.inventory_price)),
      rarity: c.rarity || '',
    }
  })

  await saveGameCards('one-piece', normalized)
  return normalized.length
}

/** Daily price refresh for ALREADY-downloaded card caches — the cards don't
 *  change, the market does. TCGplayer-asset games only; stamp-gated.
 *  Also refreshes Yu-Gi-Oh! and Pokémon cache rows. */
export async function refreshOnePiecePrices() {
  try { await fillPokemonEnFallbackPrices() } catch { /* best effort */ }
  try {
    const today = new Date().toISOString().slice(0, 10)
    if (localStorage.getItem('rarebox_tcgp_price_merge') === today) return

    const opRows = await getGameCards('one-piece')
    if (opRows.length) {
      const priceMap = await getOpPriceMap()
      let changed = 0
      for (const r of opRows) {
        const next = num(opPriceFor(priceMap, r.number, r.name, null))
        if (next != null && next !== r.price) { r.price = next; changed++ }
      }
      if (changed) await saveGameCards('one-piece', opRows)
    }

    const ygoRows = await getGameCards('yugioh')
    if (ygoRows.length) {
      const priceMap = await getYgoPriceMap()
      let changed = 0
      for (const r of ygoRows) {
        const next = num(ygoPriceFor(priceMap, r.set, r.number, r.rarity, null))
        if (next != null && next !== r.price) { r.price = next; changed++ }
      }
      if (changed) await saveGameCards('yugioh', ygoRows)
    }

    // Stamp a COMPLETED merge pass (changed or not) so it runs once a day;
    // an exception above skips the stamp and the next launch retries.
    localStorage.setItem('rarebox_tcgp_price_merge', today)
  } catch { /* best effort — browse/search overrides still apply */ }
}

// ── Yu-Gi-Oh ────────────────────────────────────────────────────────────────
// Batch fetching: 5000 cards per request. ~38k cards = ~8 requests.

async function fetchYugioh(onProgress) {
  const YGO_API = 'https://db.ygoprodeck.com/api/v7'
  const BATCH = 5000
  const allCards = []
  const seen = new Set()
  let offset = 0
  let batchNum = 0

  onProgress({ game: 'yugioh', phase: 'Fetching cards…', loaded: 0, total: 0 })
  const ygoPrices = await getYgoPriceMap().catch(() => ({}))

  while (offset < 100_000) {
    const d = await fetchJson(`${YGO_API}/cardinfo.php?num=${BATCH}&offset=${offset}`)
    const cards = d.data || []
    if (cards.length === 0) break

    for (const c of cards) {
      if (seen.has(c.id)) continue
      seen.add(c.id)

      const prices = c.card_prices?.[0] || {}
      const imgs = c.card_images || []
      const setInfo = c.card_sets?.[0] || {}

      allCards.push({
        id: String(c.id),
        name: c.name,
        set: setInfo.set_name || '',
        number: setInfo.set_code || '',
        image: imgs[0]?.image_url_small || imgs[0]?.image_url || '',
        price: num(ygoPriceFor(ygoPrices, setInfo.set_name, setInfo.set_code, setInfo.set_rarity, num(prices.tcgplayer_price))),
        rarity: setInfo.set_rarity || '',
      })
    }

    offset += BATCH
    batchNum++
    if (cards.length < BATCH) break

    onProgress({
      game: 'yugioh',
      phase: `Batch ${batchNum} (${allCards.length.toLocaleString()} cards)`,
      loaded: allCards.length,
      total: 0,
    })

    await sleep(100)
  }

  await saveGameCards('yugioh', allCards)
  return allCards.length
}

// ── Riftbound ───────────────────────────────────────────────────────────────
// Small dataset: ~1,064 cards across 7 sets. Delegates to the browse provider
// so the cache gets the same variant-aware prices (a number-only price map
// here used to give Signature cards the plain printing's price).

async function fetchRiftbound(onProgress) {
  onProgress({ game: 'riftbound', phase: 'Fetching sets…', loaded: 0, total: 0 })

  const provider = getProvider('riftbound')
  const sets = await provider.getSets()

  onProgress({ game: 'riftbound', phase: `${sets.length} sets…`, loaded: 0, total: sets.length })

  const allCards = []
  for (let i = 0; i < sets.length; i++) {
    const s = sets[i]
    try {
      const cards = await provider.getSetCards(s.id)
      for (const c of cards) {
        allCards.push({
          id: c.id,
          name: c.name,
          set: c.set || s.name,
          setId: s.id,
          tcgplayerId: c.tcgplayerId,
          priceVariant: c.priceVariant,
          priceSource: c.priceSource,
          priceStamp: c.priceStamp,
          number: c.number,
          image: c.image,
          price: c.price ?? null,
          rarity: c.rarity || '',
        })
      }
    } catch { /* skip failed sets */ }

    onProgress({
      game: 'riftbound',
      phase: `Sets ${i + 1}/${sets.length}`,
      loaded: i + 1,
      total: sets.length,
    })
  }

  await saveGameCards('riftbound', allCards)
  return allCards.length
}

// ── Main Preloader ──────────────────────────────────────────────────────────

const FETCHERS = {
  pokemon: fetchPokemon,
  mtg: fetchMtg,
  lorcana: fetchLorcana,
  'one-piece': fetchOnePiece,
  yugioh: fetchYugioh,
  riftbound: fetchRiftbound,
}

// All available games
const ALL_GAMES = ['pokemon', 'mtg', 'lorcana', 'one-piece', 'yugioh', 'riftbound']

/**
 * Preload selected TCGs in PARALLEL.
 * All APIs are independent — no rate limit conflicts between different TCGs.
 * @param {string[]} games - Which TCGs to preload
 */
export async function preloadGames(games, onProgress = () => {}, { force = false, retries = 2 } = {}) {
  const counts = {}

  const tasks = games.map(async (game) => {
    const fetcher = FETCHERS[game]
    if (!fetcher) return

    // Skip if already cached and fresh (< 24h old) — unless forced
    if (!force && await isCacheFresh(game)) {
      onProgress({ game, phase: 'Already cached', loaded: 0, total: 0 })
      if (game === 'pokemon') fillPokemonEnFallbackPrices().catch(() => {})
      return
    }

    try {
      onProgress({ game, phase: 'Starting…', loaded: 0, total: 0 })
      counts[game] = await fetchWithRetry((p) => fetcher(p), retries, (prog) => {
        onProgress({ game, ...prog })
      })
      onProgress({ game, phase: 'Done', loaded: counts[game], total: counts[game] })
    } catch (err) {
      console.error(`Failed to preload ${game}:`, err)
      counts[game] = 0
      onProgress({ game, phase: `Failed: ${err.message}`, loaded: 0, total: 0 })
    }
  })

  await Promise.allSettled(tasks)
  counts.total = Object.values(counts).reduce((a, b) => (typeof b === 'number' ? a + b : a), 0)
  return counts
}

/**
 * Refresh all TCG data (for manual refresh in Settings).
 * Forces a re-download — without force, preloadGames skips every game whose
 * cache is <24h old, which made the Settings refresh button a silent no-op.
 */
export async function refreshAll(onProgress = () => {}) {
  return preloadGames(ALL_GAMES, onProgress, { force: true })
}
