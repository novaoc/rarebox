// Typo rescue — names-only fuzzy lookup over every game.
//
// Live card APIs have no fuzzy matching (pokemontcg.io rejects Lucene's ~
// operator), so a typo'd query returns nothing unless the offline card DB
// is downloaded. public/name-index.json (daily CI, names + identity only)
// lets the app's own matcher rescue those queries; MTG is rescued live via
// Scryfall's named?fuzzy= endpoint, which is excellent.
//
// This is a LAST-RESORT lane: smartSearch only calls it when everything
// else returned zero cards.

import { magicPrinting } from './tcg/printingSearch.js'
import { tokenMatch } from '../utils/search.js'
import { getMarketPrice } from './pokemonApi.js'
import { localPrintings, printedKey } from './tcg/printedCatalog.js'
import { englishCardById } from './englishPokemonCatalog.js'

let _index = null
let _loading = null

export async function loadIndex() {
  if (_index) return _index
  if (_loading) return _loading
  _loading = (async () => {
    try {
      const res = await fetch('/name-index.json', { signal: AbortSignal.timeout(10000) })
      if (!res.ok) throw new Error(`http_${res.status}`)
      _index = (await res.json()).cards || []
    } catch {
      _index = null
      _loading = null // retry on next call
    }
    return _index || []
  })()
  return _loading
}

// Run independently of search results in other games. For example, the
// Pokémon typo match “Elesa” must never suppress Lorcana's exact “Elsa”.
// A fallback name knows only its set and printing, not its market quote.
export async function findIndexedPrintings(text, opts, getProvider) {
  const index = await loadIndex()
  opts.signal?.throwIfAborted()
  const candidates = localPrintings(index, text, opts)
  if (!candidates.length) return []
  const targets = new Map()
  for (const row of candidates) {
    if (row.game !== 'riftbound' || targets.size >= 3) continue
    targets.set(row.setId, row.game)
  }
  // Derive prices only from actual RiftCodex rows with exact product ids.
  // A slow/offline source leaves the shipped names available immediately.
  const matches = new Map()
  await Promise.race([
    Promise.allSettled([...targets].map(async ([setId, game]) => {
      const rows = await getProvider(game).getSetCards(setId)
      for (const row of rows) {
        const item = { ...row, game, setId }
        const key = printedKey(item)
        if (!matches.has(key)) matches.set(key, [])
        matches.get(key).push(item)
      }
    })),
    new Promise(resolve => setTimeout(resolve, 1700)),
  ])
  return candidates.flatMap(c => matches.get(printedKey(c)) || [c])
}

/** Fuzzy name rescue across the index. Results carry identity but no
 *  price/image — callers may hydrate (Pokémon) or display as-is. */
export async function rescueByName(query, { limit = 12 } = {}) {
  const q = (query || '').trim()
  if (q.length < 3) return []
  const idx = await loadIndex()
  const out = []
  for (const [game, setId, number, name, id] of idx) {
    if (game === 'riftbound' || game === 'lorcana') continue // independent, printing-aware lane above
    if (!tokenMatch(q, name)) continue
    out.push({
      id: game === 'pokemon' ? id || `${setId}-${number}` : `${game}:${setId}:${number}`,
      name,
      number,
      set: setId,
      image: '',
      price: null,
      rarity: '',
      game,
      rescued: true,
    })
    if (out.length >= limit * 4) break
  }
  const ql = q.toLowerCase()
  out.sort((a, b) => {
    const ax = a.name.toLowerCase().startsWith(ql) ? 0 : 1
    const bx = b.name.toLowerCase().startsWith(ql) ? 0 : 1
    return ax - bx
  })
  return out.slice(0, limit)
}

/** Pokémon rescues can be hydrated to full cards (image + price) with one
 *  targeted API call; other games keep identity-only rows. */
export async function hydratePokemonRescues(rescues, signal) {
  const ids = rescues.filter(r => r.game === 'pokemon').map(r => r.id).slice(0, 10)
  if (!ids.length) return rescues
  const byId = new Map()
  for (let i = 0; i < ids.length; i += 4) {
    signal?.throwIfAborted()
    await Promise.all(ids.slice(i, i + 4).map(async id => {
      const card = await englishCardById(id).catch(() => null)
      if (card) byId.set(id, card)
    }))
  }
  return rescues.map(r => {
    const c = byId.get(r.id)
    if (!c) return r
    const price = getMarketPrice(c)?.price ?? null
    return { ...r, name: c.name, number: c.number || r.number, set: c.set?.name || r.set,
      image: c.images?.small || '', price, rarity: c.rarity || '' }
  })
}

/** MTG typo rescue via Scryfall (server-side fuzzy, very good). */
export async function rescueMtg(query, signal) {
  const q = (query || '').trim()
  if (q.length < 3) return []
  try {
    const res = await fetch(`https://api.scryfall.com/cards/named?fuzzy=${encodeURIComponent(q)}`,
      { headers: { Accept: 'application/json' }, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(5000)]) : AbortSignal.timeout(5000) })
    if (!res.ok) return []
    const c = await res.json()
    if (!c?.name) return []
    return [{ ...magicPrinting(c), rescued: true }]
  } catch { return [] }
}
