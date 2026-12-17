// Production objects, identities and quotes stay on the app side. This layer
// only asks the new engine to rank the provider's already-valid printings.
import { createCatalogSearchClient } from '../../lib/search-engine/client.js'

export const unifiedSearchEnabled = import.meta.env?.VITE_RAREBOX_SEARCH_ENGINE !== 'legacy'
const supportedGames = new Set(['pokemon', 'mtg', 'yugioh', 'lorcana', 'one-piece', 'riftbound'])
let client
let generation = 0

export function normalizedCardCandidate(card, id) {
  if (!card?.id || !card.name || !supportedGames.has(card.game) || card.sealed) return null
  const raw = card._raw || {}
  const setId = card.setId || raw.set?.set_id || raw.set?.code || raw.set?.id || ''
  const lang = card._lang || raw._lang || raw.lang || (card.jp ? 'ja' : 'en')
  const printedCode = raw.riftbound_id || card.printedCode
  const numbered = /-(\d+[a-z]*\*?)-\d+$/i.exec(printedCode || '')
  return {
    id,
    type: 'card',
    game: card.game,
    name: card.name,
    set: card.set || raw.set?.name || raw.set?.label || '',
    setId,
    setCodes: card.game === 'pokemon' && setId === 'sv3pt5' ? ['SV3.5'] : undefined,
    number: card.number || raw.collector_number || '',
    printedNumber: numbered?.[1],
    printedCode,
    aliases: [card.id, ...(card.game === 'pokemon' && card.id === 'swsh7-215' && lang === 'en' ? ['Moonbreon', 'Moon Breon'] : [])],
    lang,
    rarity: card.rarity || raw.classification?.rarity,
    finish: card.priceVariant || card.printingLabel || card.rarity,
    printedTotal: raw.set?.printedTotal || card.printedTotal,
    tcgplayerId: card.tcgplayerId || raw.tcgplayer_id,
  }
}

/**
 * Rerank hydrated provider candidates while preserving coverage and pagination.
 * Identity-only sources used by the main search run separately; a truncated
 * provider page does not certify that an identity doesn't exist.
 */
export async function rankProviderCards(query, cards, { providers, signal, searchClient } = {}) {
  if (!unifiedSearchEnabled || cards.length < 2 || (!searchClient && typeof Worker !== 'function')) return cards
  const key = 'provider-candidates'
  const revision = ++generation
  const byId = new Map()
  const records = cards.flatMap((card, i) => {
    const id = String(i)
    const record = normalizedCardCandidate(card, id)
    if (!record) return []
    byId.set(id, card)
    return [record]
  })
  if (records.length < 2) return cards
  try {
    const api = searchClient ?? (client ||= createCatalogSearchClient({maxCatalogs: 1, initTimeoutMs: 1800, searchTimeoutMs: 900}))
    await api.initialize(records, {key, revision})
    if (signal?.aborted || revision !== generation) return cards
    const found = await api.search(query, {type: 'card', game: providers?.length === 1 ? providers[0] : undefined, limit: records.length}, {key, signal})
    if (revision !== generation || !found.results?.length) return cards
    const exact = found.results.map(record => byId.get(record.id)).filter(Boolean)
    const matched = new Set(exact)
    return [...exact, ...cards.filter(card => !matched.has(card))]
  } catch {
    return cards
  }
}
