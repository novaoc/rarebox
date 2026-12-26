// Multi-TCG browse providers.
//
// Each provider normalizes a game's API into a uniform shape so one generic
// browse UI (sets grid → cards grid with prices) works for every TCG.
//
//   Set:  { id, name, code, releaseDate, total, logo }
//   Card: { id, name, number, image, price, rarity }
//
// Data sources (English, free):
//   • MTG       — Scryfall   (api.scryfall.com)    CORS *  — browser-direct
//   • Lorcana   — Lorcast    (api.lorcast.com)     CORS *  — browser-direct
//   • One Piece — optcgapi   (optcgapi.com)        CORS *  — browser-direct
//   • Riftbound — riftcodex  (api.riftcodex.com)   CORS *  — browser-direct
//   • Yu-Gi-Oh! — YGOPRODeck (db.ygoprodeck.com)   CORS *  — browser-direct
//   • Pokémon keeps its richer dedicated flow (SetsView) — not handled here.

async function getJson(url, { signal } = {}) {
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000),
  })
  if (!res.ok) throw new Error(`http_${res.status}`)
  return res.json()
}

import db from '../../db.js'
import { magicPrinting, magicQuote, yugiohPrintings, isMagicCollectorNumber } from './printingSearch.js'
import { lorcastQuote, riftQuote } from './printedCatalog.js'
import {
  detectRiftboundVariant,
  normalizeCollectorNumber,
  riftVariantFromName,
} from '../../utils/riftboundVariant.js'

// Two-layer cache: memory (TTL-fresh) + IndexedDB (durable, no TTL).
// The durable layer is what makes Browse work offline — the card database
// lives on-device, so "can't reach the database" made no sense. Fresh data
// still wins whenever the network is there; the durable copy is served when
// the device is offline or the API is down (stale beats blank).
const _cache = new Map()

async function fromDurable(key) {
  try { return (await db.state.get('browse:' + key))?.value ?? null } catch { return null }
}
function toDurable(key, val) {
  db.state.put({ key: 'browse:' + key, value: JSON.parse(JSON.stringify(val)), ts: Date.now() }).catch(() => {})
}

/** Cap the durable browse cache. Rows carry `ts` since 2026-06-11; older
 *  rows (no ts) are evicted first. Called from App startup, post-idle. */
export async function sweepBrowseCache(max = 400) {
  try {
    const rows = await db.state.where('key').startsWith('browse:').toArray()
    if (rows.length <= max) return
    rows.sort((a, b) => (a.ts || 0) - (b.ts || 0))
    // Never evict the durable EN price asset — it's what keeps offline
    // pricing alive, and (being rarely rewritten) it sorts as "oldest".
    const evict = rows.slice(0, rows.length - max).map(r => r.key).filter(k => k !== 'browse:en:tcgp-prices')
    await db.state.bulkDelete(evict)
  } catch { /* sweep is best-effort */ }
}

const _inflight = new Map()

function cached(key, ttlMs, fn, { signal } = {}) {
  const hit = _cache.get(key)
  if (hit && Date.now() - hit.ts < ttlMs) return Promise.resolve(hit.val)
  // In-flight dedup: concurrent callers for the same key share one fetch
  // (MTG's getSets is up to 12 paginated requests — doubling it hurts).
  const pending = _inflight.get(key)
  if (pending) return pending
  // fn receives an AbortSignal so it can cancel in-flight fetches —
  // ac.signal is always armed so p.abort() actually works. Caller
  // signals are deliberately NOT merged: the run is shared (dedup), and
  // one navigating view must not cancel the fetch everyone else awaits —
  // a completed fetch fills the cache either way. Views drop stale
  // responses themselves (see TcgSetsView loadSetCards).
  const ac = new AbortController()
  const merged = AbortSignal.any([ac.signal, AbortSignal.timeout(30000)])
  const p = (async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const stale = hit?.val ?? await fromDurable(key)
      if (stale) return stale
    }
    try {
      const val = await fn(merged)
      _cache.set(key, { val, ts: Date.now() })
      toDurable(key, val)
      return val
    } catch (e) {
      const stale = hit?.val ?? await fromDurable(key)
      if (stale) return stale
      throw e
    } finally {
      _inflight.delete(key)
    }
  })()
  p.abort = () => ac.abort()
  _inflight.set(key, p)
  return p
}

function num(v) {
  if (v == null) return null
  const n = parseFloat(String(v).replace(/[$,]/g, ''))
  return Number.isFinite(n) && n >= 0 ? n : null
}

// ── MTG: Scryfall ───────────────────────────────────────────────────────────
const SCRY = 'https://api.scryfall.com'
const MTG_SET_TYPES = new Set([
  'core', 'expansion', 'masters', 'draft_innovation', 'commander',
  'masterpiece', 'funny', 'starter', 'box', 'duel_deck',
])

// Do not pull every page of a large set just to find one printed number.
export async function findMagicPrinting(setId, number, finish) {
  if (!/^[a-z0-9]{2,8}$/i.test(setId) || !isMagicCollectorNumber(number)) return []
  const set = setId.toLowerCase()
  const collector = String(number).toLowerCase()
  const c = await cached('mtg:printing:' + set + ':' + collector, 600_000,
    signal => getJson(SCRY + '/cards/' + set + '/' + encodeURIComponent(collector), { signal }))
  if (!c?.id || c.set !== set || c.lang !== 'en' || String(c.collector_number).toLowerCase() !== collector) return []
  if (finish && c.finishes && !c.finishes.includes(finish === 'normal' ? 'nonfoil' : finish)) return []
  return [magicPrinting(c, finish)]
}

const mtg = {
  id: 'mtg',
  async getSets(opts) {
    return cached('mtg:sets', 3600_000, async (signal) => {
      const d = await getJson(`${SCRY}/sets`, { signal })
      return (d.data || [])
        .filter(s => MTG_SET_TYPES.has(s.set_type) && !s.digital && (s.card_count || 0) > 0)
        .map(s => ({
          id: s.code,
          name: s.name,
          code: (s.code || '').toUpperCase(),
          releaseDate: s.released_at || null,
          total: s.card_count || null,
          logo: s.icon_svg_uri || '',
        }))
    })
  },
  async getSetCards(setId, opts) {
    return cached(`mtg:cards:${setId}`, 600_000, async (signal) => {
      let url = `${SCRY}/cards/search?q=${encodeURIComponent(`set:${setId} game:paper`)}&unique=prints&order=set`
      const cards = []
      let guard = 0
      // 40 × 175/page = 7000 — "The List" alone is 5120 cards; the old
      // 12-page guard silently truncated it at 2100
      while (url && guard < 40) {
        guard++
        const d = await getJson(url, { signal })
        for (const c of (d.data || [])) {
          const imgs = c.image_uris || c.card_faces?.[0]?.image_uris || {}
          const quote = magicQuote(c)
          cards.push({
            id: c.id,
            name: c.name,
            number: c.collector_number || '',
            image: imgs.small || imgs.normal || '',
            price: quote.price, priceVariant: quote.priceVariant, _lang: c.lang,
            rarity: c.rarity || '',
          })
        }
        url = d.has_more ? d.next_page : null
      }
      return cards
    })
  },
}

// ── Lorcana: Lorcast ─────────────────────────────────────────────────────────
const LOR = 'https://api.lorcast.com/v0'
const DATASET = 'https://raw.githubusercontent.com/novaoc/rarebox-data/main'

async function archivedSets(game, signal) {
  const rows = await getJson(`${DATASET}/catalog/${game}/sets.json`, { signal })
  return rows.filter(s => /^[a-z0-9_-]{1,24}$/i.test(s.id)).map(s => ({ ...s, code: s.id }))
}

const lorcana = {
  id: 'lorcana',
  async getSets(opts) {
    return cached('lorcana:sets', 3600_000, async (signal) => {
      let d
      try { d = await getJson(`${LOR}/sets`, { signal }) }
      catch { return archivedSets('lorcana', signal) }
      const arr = d.results || d || []
      return arr.map(s => ({
        id: s.code,
        name: s.name,
        code: s.code,
        releaseDate: s.released_at || null,
        total: s.card_count || null,
        logo: '',
      }))
    })
  },
  async getSetCards(setId, opts) {
    return cached(`lorcana:cards:${setId}`, 600_000, async (signal) => {
      let d
      try { d = await getJson(`${LOR}/sets/${encodeURIComponent(setId)}/cards`, { signal }) }
      catch {
        if (!/^[a-z0-9_-]{1,24}$/i.test(setId)) throw new Error('invalid_lorcana_set')
        const rows = await getJson(`${DATASET}/catalog/lorcana/sets/${setId}.json`, { signal })
        return rows.filter(c => c.game === 'lorcana' && c.set?.id === setId)
          .map(c => ({ ...c, set: c.set?.name, setId, price: null }))
      }
      const arr = Array.isArray(d) ? d : (d.results || [])
      return arr.map(c => {
        const quote = lorcastQuote(c)
        const img = c.image_uris?.digital || {}
        return {
          id: c.id,
          name: c.version ? `${c.name} — ${c.version}` : c.name,
          number: c.collector_number || '',
          image: img.small || img.normal || '',
          price: quote.price,
          priceVariant: quote.priceVariant,
          setId: c.set?.code,
          _lang: c.lang,
          rarity: c.rarity || '',
        }
      })
    })
  },
}

// ── One Piece: OPTCG API + TCGplayer prices (static asset) ─────────────────
// optcgapi's own market prices lag badly on fast movers (Luffy SP EB-02:
// $232 there vs $2,386 on TCGplayer). public/op-prices.json is built daily
// in CI from tcgcsv's TCGplayer dump (+ a PriceCharting gap-fill) keyed by
// `{card_set_id}|{variant}` — exact per-printing prices incl. SP/Manga.

const OP_VARIANT_ALIASES = { spr: 'sp' }

/** 'Monkey.D.Luffy (SPR)' → 'sp'; '(061)' → '' (collector number). */
export function opVariantSlug(name) {
  const m = String(name || '').match(/\(((?!.*\/)[^)]+)\)\s*$/)
  if (!m || !/[a-zA-Z]/.test(m[1])) return ''
  const slug = m[1].trim().toLowerCase().replace(/\s+/g, '-')
  return OP_VARIANT_ALIASES[slug] || slug
}

// Cache the original asset, not just the scalar map: browse must check
// the observation date and distinguish verified markets from legacy guides.
async function getOpPriceAsset(signal, lang = 'en') {
  const jp = lang === 'ja'
  try {
    return await cached(jp ? 'opt-jp:tcgp-asset' : 'opt:tcgp-asset', 3600_000, async (sig) => {
      const asset = await getJson(jp ? '/op-jp-prices.json' : '/op-prices.json', { signal: sig })
      if (!asset?.prices || !Object.keys(asset.prices).length) throw new Error('op_prices_empty')
      return asset
    }, { signal })
  } catch { return null }
}

export async function getOpPriceMap(signal) {
  // Pre-upgrade devices may still have only a scalar map available offline.
  const asset = await getOpPriceAsset(signal)
  return asset?.prices ?? await fromDurable('opt:tcgp-prices') ?? {}
}

function freshOpStamp(stamp) {
  const age = Date.now() - Date.parse(stamp)
  return Number.isFinite(age) && age >= 0 && age <= 36 * 60 * 60 * 1000
}

// Recheck freshness when a set has been left open before adding a card.
// Guides are for browsing only, not market observations.
export function browseMarketPrice(card) {
  if (card.priceSource === 'guide') return null
  if (card.priceSource === 'market' && !freshOpStamp(card.priceStamp)) return null
  return card.price ?? null
}

function opBrowseQuote(card, asset) {
  // A missing exact key must never fall through to another printing or
  // to optcgapi inventory. Older assets can only supply a labeled guide.
  const quotes = asset?.market ?? asset?.prices
  const value = freshOpStamp(asset?.stamp) && quotes ? opPriceFor(quotes, card.number, card.name, null) : null
  const price = Number.isFinite(value) && value >= 0 ? value : null
  return {
    ...card, price,
    priceSource: price == null ? null : asset.market ? 'market' : 'guide',
    priceStamp: price == null ? null : asset.stamp,
  }
}

// Search and scans also see old cached catalog rows. Ignore their embedded
// price, which can be an undated inventory fallback or a different printing.
export async function quoteOpMarkets(cards) {
  const asset = await getOpPriceAsset()
  return cards.map(card => {
    const [id, suffix = ''] = String(card.id || '').split('#')
    const variant = opVariantSlug(card.name)
    const matches = card._lang !== 'ja' && id === card.number &&
      (suffix ? opVariantSlug('(' + suffix + ')') === variant : !variant)
    return opBrowseQuote(card, matches && asset?.market ? asset : null)
  })
}

export async function getOpJpPriceMap(signal) {
  const asset = await getOpPriceAsset(signal, 'ja')
  // The builder refreshes only one shard per run. A new file stamp does
  // not mean every card was checked; 'parallel' also pools unrelated art.
  return Object.fromEntries(Object.entries(asset?.prices || {}).filter(([key]) =>
    key.endsWith('|') && freshOpStamp(asset.updated?.[key])))
}

/** TCGplayer-first price for an optcgapi card row. */
export function opPriceFor(priceMap, cardSetId, cardName, fallback) {
  const key = `${String(cardSetId || '').toUpperCase()}|${opVariantSlug(cardName)}`
  return priceMap[key] ?? fallback ?? null
}

const OPT = 'https://optcgapi.com/api'
// The /allSetCards/ endpoint returns ALL cards in one call (~3300 cards).
// We cache aggressively because the data changes infrequently.
let _allCards = null
let _opJpIndex = null
let _pendingOptCards = null
export async function fetchAllOptCards(signal) {
  if (_allCards) return _allCards
  // signal comes from cached()'s merged controller — the ~3,300-card
  // download now respects the 30s timeout instead of running unbounded
  if (!_pendingOptCards) {
    _pendingOptCards = getJson(`${OPT}/allSetCards/`, { signal }).then(d => {
      const cards = Array.isArray(d) ? d : d?.data || d?.cards
      if (!Array.isArray(cards) || !cards.length) throw new Error('op_cards_unavailable')
      _allCards = cards
      return cards
    }).finally(() => { _pendingOptCards = null })
  }
  return _pendingOptCards
}

export async function fetchOpJpIndex(signal) {
  if (_opJpIndex) return _opJpIndex
  const d = await getJson('/op-jp-index.json', { signal })
  _opJpIndex = d || { sets: [], cards: {} }
  return _opJpIndex
}

function opCleanString(v, max = 160) {
  return String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max)
}

export function opNormalizeJapaneseSet(s) {
  const id = opCleanString(s?.id || s?.code, 32)
  return {
    id,
    name: opCleanString(s?.name || id, 120),
    code: opCleanString(s?.code || id, 32),
    releaseDate: s?.releaseDate || null,
    total: Number.isFinite(Number(s?.total)) ? Number(s.total) : null,
    logo: opCleanString(s?.logo, 400),
    _lang: 'ja',
  }
}

export function opNormalizeJapaneseCard(c, set, priceMap = {}) {
  const number = opCleanString(c?.number || c?.id, 40)
  const id = opCleanString(c?.id || `jp:${set?.id || 'op'}:${number}`, 80)
  // Price keys are "<CARD-NUMBER>|<variant>" (e.g. "OP01-001|parallel") —
  // the variant rides the JP id suffix (_pN = parallel), never the name.
  // Passing the set id here could never match a card-level key.
  const variant = /_p\d+/.test(String(c?.id || '')) ? 'parallel' : ''
  const price = priceMap[`${number.toUpperCase()}|${variant}`] ?? null
  return {
    id,
    name: opCleanString(c?.name || number, 160),
    number,
    image: opCleanString(c?.image, 400),
    price: price ?? (c?.price == null ? null : num(c.price)),
    rarity: opCleanString(c?.rarity, 40),
    type: opCleanString(c?.type, 40),
    _lang: 'ja',
  }
}

const OPT_SET_ORDER = [
  'OP-01','OP-02','OP-03','OP-04','OP-05','OP-06','OP-07','OP-08','OP-09','OP-10',
  'OP-11','OP-12','OP-13','OP14-EB04','OP15-EB04','EB-01','EB-02','EB-03','PRB-01','PRB-02',
]

const onePiece = {
  id: 'one-piece',
  languages: [
    { id: 'en', label: 'English' },
    { id: 'ja', label: 'Japanese' },
  ],
  async getSets({ lang = 'en' } = {}) {
    if (lang === 'ja') {
      return cached('opt-ja:sets', 3600_000, async (signal) => {
        const idx = await fetchOpJpIndex(signal)
        return (idx.sets || []).map(opNormalizeJapaneseSet).filter(s => s.id)
      })
    }
    return cached('opt:sets', 3600_000, async (signal) => {
      const d = await getJson(`${OPT}/allSets/`, { signal })
      const sets = Array.isArray(d) ? d : []
      // Counts are optional: keep verified set labels available when the card feed fails.
      const allCards = await fetchAllOptCards(signal).catch(() => [])
      const counts = {}
      for (const c of allCards) {
        const sid = c.set_id
        counts[sid] = (counts[sid] || 0) + 1
      }
      return sets.map((s, i) => ({
        id: s.set_id,
        name: s.set_name,
        code: s.set_id,
        releaseDate: null, // API doesn't provide dates
        total: counts[s.set_id] || null,
        logo: '',
        _lang: 'en',
        _order: OPT_SET_ORDER.indexOf(s.set_id),
      })).sort((a, b) => (a._order === -1 ? 99 : a._order) - (b._order === -1 ? 99 : b._order))
    })
  },
  async getSetCards(setId, { lang = 'en' } = {}) {
    if (lang === 'ja') {
      const catalog = cached(`opt-ja:cards:${setId}`, 600_000, async (signal) => {
        const idx = await fetchOpJpIndex(signal)
        const set = (idx.sets || []).find(s => s.id === setId || s.code === setId) || { id: setId }
        return (idx.cards?.[setId] || []).map(c => opNormalizeJapaneseCard(c, set))
      })
      // Japanese PriceCharting data is a guide, never an English market.
      // Rejoin after reading cached cards to discard old embedded prices.
      const [cards, prices] = await Promise.all([catalog, getOpJpPriceMap()])
      return cards.map(card => {
        const value = opNormalizeJapaneseCard({ ...card, price: null }, { id: setId }, prices).price
        const price = Number.isFinite(value) && value >= 0 ? value : null
        return { ...card, price, priceSource: price == null ? null : 'guide' }
      })
    }
    const catalog = cached(`opt:cards:${setId}`, 600_000, async (signal) => {
      const allCards = await fetchAllOptCards(signal)
      return allCards
        .filter(c => c.set_id === setId)
        .map(c => {
          // Alt arts / box toppers share the base card's card_set_id —
          // suffix the variant so ids stay unique (Vue keys, owned-matching)
          const rawVariant = (String(c.card_name || '').match(/\(([^)]+)\)\s*$/) || [])[1] || ''
          // Keep legacy number-only IDs for owned rows, but share aliases with search.
          const variant = opVariantSlug(c.card_name) || (/^\d+$/.test(rawVariant) ? rawVariant : '')
          return {
            id: variant ? `${c.card_set_id}#${variant}` : c.card_set_id,
            name: c.card_name,
            number: c.card_set_id,
            image: c.card_image || '',
            price: null, // reprice offline and newly fetched cards the same way
            rarity: c.rarity || '',
          }
        })
    })
    const [cards, asset] = await Promise.all([catalog, getOpPriceAsset()])
    return cards.map(card => opBrowseQuote(card, asset))
  },
}

// ── Riftbound: riftcodex.com + TCGplayer prices (static asset) ──────────────
// Card data + images from riftcodex (CORS *). Prices come from TCGplayer's
// daily dump, pre-built into /riftbound-prices.json by a daily GitHub Action
// (scripts/build_riftbound_prices.py — tcgcsv.com is backend-only, no CORS)
// and shipped as a static asset like the scan indexes. Joined on each card's
// tcgplayer_id — exact per-printing matches, including promo sets (PR/OPP/JDG)
// and the tail of 280-350 card sets that PriceCharting's 100-result search
// cap drops. PriceCharting search remains as a fallback.
const RIFTCODEX = 'https://api.riftcodex.com'
const PC_SEARCH = 'https://www.pricecharting.com/search-products'

// TCGplayer market prices for ALL Riftbound cards, keyed by product id.
// One same-origin request covers every set.
async function fetchRiftboundTcgplayerPrices(signal) {
  return getJson('/riftbound-prices.json', { signal })
}

// riftcodex promo sets all live under one PriceCharting console. Search
// queries with the full riftcodex label ("riftbound Riftbound Promotional
// Cards") return nothing, and `riftbound ${setName}` never equals
// "riftbound promo" — so promos priced $0 until this mapping.
const RIFT_PC_PROMO_SETS = new Set([
  'riftbound promotional cards',
  'riftbound organized play promotional cards',
  'riftbound judge promotional cards',
])
function riftPcConsole(setName) {
  return RIFT_PC_PROMO_SETS.has(setName.toLowerCase()) ? 'Riftbound Promo' : `Riftbound ${setName}`
}

// Fetch PriceCharting prices for a Riftbound set.
// PC caps each search at 100 products, and one bulk query drops the less
// popular variant listings — so query base + signature + alternate art and
// merge. Products from other sets (PC search is fuzzy) are filtered out by
// console name.
// Returns { normal: {num→price}, variants: {num→{variant→price}} }
async function fetchRiftboundPrices(setName, signal) {
  const pcConsole = riftPcConsole(setName)
  const queries = [
    pcConsole,
    `${pcConsole} signature`,
    `${pcConsole} alternate art`,
  ]
  const results = await Promise.allSettled(queries.map(q =>
    getJson(`${PC_SEARCH}?type=prices&q=${encodeURIComponent(q)}`, { signal })
  ))
  const seen = new Set()
  const products = []
  for (const r of results) {
    if (r.status !== 'fulfilled') continue
    for (const p of (r.value.products || [])) {
      const key = p.id || p.productName
      if (key == null || seen.has(key)) continue
      seen.add(key)
      products.push(p)
    }
  }

  const expectedConsole = pcConsole.toLowerCase()
  const normal = {}   // "299" → price (plain cards)
  const variants = {} // "299" → {"signature": price, "alternate art": price}
  for (const p of products) {
    const consoleName = (p.consoleName || '').toLowerCase()
    if (consoleName && consoleName !== expectedConsole) continue
    const name = p.productName || ''
    const numMatch = name.match(/#\s*(\d+)/)
    if (!numMatch) continue
    // Shared collector-number + variant semantics (slash form, aliases, $0).
    const n = normalizeCollectorNumber(numMatch[1])
    if (!n) continue
    const price = num(p.price1)
    // $0 is a valid market price — only null/invalid is a miss.
    if (price == null) continue
    const variant = detectRiftboundVariant(name)
    if (variant) {
      if (!variants[n]) variants[n] = {}
      variants[n][variant] = price
    } else {
      normal[n] = price
    }
  }
  return { normal, variants }
}

// riftVariantFromName: shared util (Signature / alt-art / overnumbered→plain).

const riftbound = {
  id: 'riftbound',
  async getSets() {
    return cached('riftbound:sets', 3600_000, async (signal) => {
      let d
      try { d = await getJson(`${RIFTCODEX}/sets`, { signal }) }
      catch { return archivedSets('riftbound', signal) }
      const sets = d.items || []
      return sets.map(s => ({
        id: s.set_id,
        name: s.name,
        code: s.set_id,
        releaseDate: s.published_on || null,
        total: s.card_count || 0,
        logo: '',
      }))
    })
  },
  async getSetCards(setId, opts) {
    return cached(`riftbound:cards:${setId}`, 600_000, async (signal) => {
      // 1. Fetch all cards from riftcodex (paginated)
      const cards = []
      let page = 1
      let total = Infinity
      while (cards.length < total && page <= 10) {
        let d
        try {
          d = await getJson(`${RIFTCODEX}/cards?set_id=${encodeURIComponent(setId)}&limit=100&page=${page}`, { signal })
          if (!d.items?.length) throw new Error('empty_riftbound_page')
        } catch {
          if (!/^[a-z0-9_-]{1,24}$/i.test(setId)) throw new Error('invalid_riftbound_set')
          const rows = await getJson(`${DATASET}/raw/riftcodex/cards-${setId}.json`, { signal })
          if (!rows.length || rows.some(c => c.set?.set_id !== setId || !c.id)) throw new Error('invalid_riftbound_cards')
          cards.length = 0 // never splice two different snapshots together
          d = { items: rows, total: rows.length }
        }
        const items = d.items
        total = d.total || 0
        for (const c of items) {
          cards.push({
            id: c.id,
            name: c.name,
            number: String(c.collector_number ?? ''),
            set: c.set?.label || setId,
            image: c.media?.image_url || '',
            price: null,
            rarity: c.classification?.rarity || '',
            tcgplayerId: c.tcgplayer_id ? String(c.tcgplayer_id) : '',
          })
        }
        page++
      }

      // 2. Join TCGplayer market prices on product id — exact per printing,
      // so a Signature/promo can never inherit its plain card's price.
      let priced = 0
      try {
        const asset = await cached('riftbound:tcgp-asset', 3600_000, fetchRiftboundTcgplayerPrices)
        for (const card of cards) {
          const quote = riftQuote(asset, card.tcgplayerId)
          if (quote.price != null) { Object.assign(card, quote); priced++ }
        }
      } catch { /* proxy unreachable — fall back to PriceCharting below */ }

      // 3. Fallback: PriceCharting fuzzy search (pre-TCGplayer pipeline).
      // Plain cards get the plain price, variants their variant price — a
      // variant must NEVER inherit the plain price ($600 Signature at $50
      // is worse than no price at all).
      if (priced === 0) {
        const setName = cards[0]?.set || setId
        const priceMap = await cached(`riftbound:prices:${setId}`, 600_000, async (sig) => {
          return fetchRiftboundPrices(setName, sig)
        })
        for (const card of cards) {
          card.priceSource = 'guide'
          const n = normalizeCollectorNumber(card.number)
          if (!n) continue
          const variant = detectRiftboundVariant(card.name) || riftVariantFromName(card.name)
          if (variant) {
            const vp = priceMap.variants[n]?.[variant]
            // Preserve valid $0; only leave null when missing.
            if (vp != null) card.price = vp
          } else if (priceMap.normal[n] != null) {
            card.price = priceMap.normal[n]
          }
        }
      }

      return cards
    })
  },
}

// ── Yu-Gi-Oh!: YGOPRODeck + TCGplayer prices (static asset) ─────────────────
// Card data + images from YGOPRODeck (CORS *). PRICES from public/
// ygo-prices.json (daily CI, tcgcsv's TCGplayer dump): the 2026-06-12 audit
// measured YGOPRODeck's own fields at median 68.8% drift vs TCGplayer —
// set_price is a stale low-listing snapshot, tcgplayer_price is the card's
// cheapest printing. Keys: `{setSlug}|{SET_CODE}|{raritySlug}` with a
// code-level key when the code has a single rarity in that set.
const YGO_API = 'https://db.ygoprodeck.com/api/v7'

export function ygoSlug(s) {
  return String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'unknown'
}

export async function getYgoPriceMap(signal) {
  try {
    return await cached('ygo:tcgp-prices', 3600_000, async (sig) => {
      const d = await getJson('/ygo-prices.json', { signal: sig })
      return d.prices || {}
    }, { signal })
  } catch { return {} }
}

/** TCGplayer-first price for one YGO printing. */
export function ygoPriceFor(priceMap, setName, setCode, rarity, fallback) {
  const sl = ygoSlug(setName)
  const code = String(setCode || '').toUpperCase()
  return priceMap[`${sl}|${code}|${ygoSlug(rarity)}`]
    ?? priceMap[`${sl}|${code}`]
    ?? fallback
    ?? null
}

export async function quoteYgoMarkets(rows) {
  const asset = await cached('ygo:exact-market', 3600_000, signal =>
    getJson('/ygo-prices.json', { signal }).then(d => {
      if (!d.market || !Number.isFinite(Date.parse(d.stamp))) throw new Error('missing_ygo_market')
      return { market: d.market, stamp: d.stamp }
    })).catch(() => null)
  const printingKey = row => [ygoSlug(row.set), String(row.number || '').toUpperCase(), ygoSlug(row.rarity)].join('|')
  const owners = new Map()
  const collisions = new Set()
  for (const row of rows) {
    const key = printingKey(row)
    if (owners.has(key) && owners.get(key) !== row.id) collisions.add(key)
    else owners.set(key, row.id)
  }
  return rows.map(row => {
    const key = printingKey(row)
    const price = asset?.market?.[key]
    const valid = !collisions.has(key) && row.set && row.number && row.rarity && Number.isFinite(price) && price >= 0
    return { ...row, price: valid ? price : null, priceStamp: valid ? asset.stamp : null, priceSource: valid ? 'market' : null }
  })
}

// A Yu-Gi-Oh passcode is not a TCGplayer SKU or a collector number.
// Only use this explicit game lane, and verify the returned card ID before
// producing the separate set/rarity rows and their own exact quotes.
export async function findYgoPasscode(input, { signal } = {}) {
  if (!/^\d{5,8}$/.test(String(input)) || Number(input) === 0) return []
  const id = String(Number(input))
  const data = await cached('yugioh:passcode:' + id, 600_000, requestSignal =>
    getJson(YGO_API + '/cardinfo.php?id=' + id, { signal: requestSignal }), { signal }).catch(() => null)
  signal?.throwIfAborted()
  const rows = yugiohPrintings((data?.data || []).filter(card => String(card.id) === id))
  return quoteYgoMarkets(rows)
}

export async function findYgoSetPrintings(setName) {
  const rows = await cached('yugioh:printings:' + setName, 600_000, async signal => {
    const data = await getJson(YGO_API + '/cardinfo.php?cardset=' + encodeURIComponent(setName), { signal })
    return yugiohPrintings(data.data || [], setName)
  })
  return quoteYgoMarkets(rows)
}

const yugioh = {
  id: 'yugioh',
  async getSets() {
    return cached('yugioh:sets', 3600_000, async (signal) => {
      const sets = await getJson(`${YGO_API}/cardsets.php`, { signal })
      return sets
        .filter(s => s.num_of_cards > 0 && s.tcg_date)
        .sort((a, b) => (b.tcg_date || '').localeCompare(a.tcg_date || ''))
        .map(s => ({
          id: s.set_name,
          name: s.set_name,
          code: s.set_code || '',
          releaseDate: s.tcg_date || null,
          total: s.num_of_cards || null,
          logo: s.set_image || '',
        }))
    })
  },
  async getSetCards(setName) {
    return cached(`yugioh:cards:${setName}`, 600_000, async (signal) => {
      const d = await getJson(`${YGO_API}/cardinfo.php?cardset=${encodeURIComponent(setName)}`, { signal })
      const cards = d.data || []
      const priceMap = await getYgoPriceMap()
      return cards.map(c => {
        const setInfo = (c.card_sets || []).find(s => s.set_name === setName) || {}
        const prices = c.card_prices?.[0] || {}
        const imgs = c.card_images || []
        return {
          id: String(c.id),
          name: c.name,
          number: setInfo.set_code || '',
          image: imgs[0]?.image_url_small || imgs[0]?.image_url || '',
          // TCGplayer market first; YGOPRODeck's own fields only as a last
          // resort (audit: median 68.8% drift — see header note)
          price: ygoPriceFor(priceMap, setName, setInfo.set_code, setInfo.set_rarity,
            num(setInfo.set_price) || num(prices.tcgplayer_price)),
          rarity: setInfo.set_rarity || '',
        }
      })
    })
  },
}

const PROVIDERS = { mtg, lorcana, 'one-piece': onePiece, riftbound, yugioh }

export function getProvider(id) {
  return PROVIDERS[id] || null
}

// Registry powering the browse landing page. `available:false` = no open data
// source yet (shown as "coming soon"). Brand colors drive the logo tiles.
// Logos are inline SVGs so they never break from external URL issues.
export const TCGS = [
  { id: 'pokemon',   name: 'Pokémon',             tagline: 'Cards, sets & live prices', c1: '#ffcb05', c2: '#2a75bb', route: '/sets/pokemon', available: true,
    logoSvg: `<svg viewBox="0 0 200 80" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg"><text x="100" y="36" text-anchor="middle" fill="#ffcb05" font-family="Arial Black,sans-serif" font-size="22" font-weight="900" stroke="#1a1a2e" stroke-width="0.5">POKÉMON</text><text x="100" y="56" text-anchor="middle" fill="#888" font-family="Arial,sans-serif" font-size="10" font-weight="700" letter-spacing="3">TRADING CARD GAME</text></svg>` },
  { id: 'mtg',       name: 'Magic: The Gathering', tagline: 'Every English set · USD prices', c1: '#f8991c', c2: '#c0202a', route: '/sets/mtg', available: true,
    logoSvg: `<svg viewBox="0 0 200 80" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg"><text x="100" y="34" text-anchor="middle" fill="#f8991c" font-family="Georgia,serif" font-size="24" font-weight="700" font-style="italic">Magic</text><text x="100" y="54" text-anchor="middle" fill="#888" font-family="Georgia,serif" font-size="11" letter-spacing="1">THE GATHERING</text></svg>` },
  { id: 'lorcana',   name: 'Disney Lorcana',       tagline: 'Sets & USD prices', c1: '#7b2c9e', c2: '#0f9b8e', route: '/sets/lorcana', available: true,
    logoSvg: `<svg viewBox="0 0 200 80" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg"><text x="100" y="36" text-anchor="middle" fill="#c9a0dc" font-family="Georgia,serif" font-size="24" font-weight="700" font-style="italic">Lorcana</text><text x="100" y="54" text-anchor="middle" fill="#0f9b8e" font-family="Arial,sans-serif" font-size="10" letter-spacing="3">DISNEY</text></svg>` },
  { id: 'one-piece', name: 'One Piece Card Game',  tagline: 'English + Japanese sets · USD prices', c1: '#d7263d', c2: '#1b1b3a', route: '/sets/one-piece', available: true,
    logoSvg: `<svg viewBox="0 0 200 80" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg"><text x="100" y="34" text-anchor="middle" fill="#d7263d" font-family="Arial Black,sans-serif" font-size="20" font-weight="900">ONE PIECE</text><text x="100" y="54" text-anchor="middle" fill="#888" font-family="Arial,sans-serif" font-size="10" letter-spacing="2">CARD GAME</text></svg>` },
  { id: 'riftbound', name: 'Riftbound (LoL TCG)',  tagline: '7 sets · 1000+ cards · images from Riot', c1: '#0bc6e3', c2: '#0a2540', route: '/sets/riftbound', available: true,
    logoSvg: `<svg viewBox="0 0 200 80" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg"><text x="100" y="34" text-anchor="middle" fill="#0bc6e3" font-family="Arial Black,sans-serif" font-size="18" font-weight="900">RIFTBOUND</text><text x="100" y="54" text-anchor="middle" fill="#667" font-family="Arial,sans-serif" font-size="9" letter-spacing="1">LEAGUE OF LEGENDS</text></svg>` },
  { id: 'yugioh',    name: 'Yu-Gi-Oh!',             tagline: '130+ sets · 12000+ cards · USD prices', c1: '#000', c2: '#c0202a', route: '/sets/yugioh', available: true,
    logoSvg: `<svg viewBox="0 0 200 80" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg"><text x="100" y="36" text-anchor="middle" fill="#c0202a" font-family="Arial Black,sans-serif" font-size="22" font-weight="900">YU-GI-OH!</text><text x="100" y="56" text-anchor="middle" fill="#888" font-family="Arial,sans-serif" font-size="10" font-weight="700" letter-spacing="3">TRADING CARD GAME</text></svg>` },
]
