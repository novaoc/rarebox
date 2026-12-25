import { attachExactEnPrices, getEnPriceAsset, normEnNumber } from '../services/tcg/enPrices.js'
import { splitPokemonFinishQuery } from '../services/searchRollout/pokemon.js'
import { scopeCardQuery } from '../services/tcg/printingSearch.js'
import { gradesByCompany } from './slabGrades.js'

// Only the Slabs search mode calls this. Keep a card nickname or registry
// code intact so the shared catalog parser still verifies the printing.
const companyNames = new Map([
  ['psa','PSA'], ['bgs','BGS'], ['bgs black','BGS Black'], ['bgs black label','BGS Black'],
  ['cgc','CGC'], ['cgc pristine','CGC Pristine'], ['sgc','SGC'], ['ace','ACE'], ['tag','TAG'],
])
const grader = /(^|[\s(])(BGS\s+Black(?:\s+Label)?|CGC\s+Pristine|PSA|BGS|CGC|SGC|ACE|TAG)\s*(\d{1,2}(?:\.\d+)?)(?=$|[\s)])/gi

export function validateSlabGrade(value) {
  const gradingCompany = companyNames.get(String(value?.gradingCompany || '').trim().toLowerCase().replace(/\s+/g, ' '))
  const grade = String(value?.grade ?? '')
  return gradingCompany && gradesByCompany[gradingCompany]?.includes(grade) ? { gradingCompany, grade } : null
}

export function parseSlabSearchQuery(value) {
  const query = String(value || '').trim()
  const hits = [...query.matchAll(grader)]
  if (!hits.length) return { query, selectedGrade: null, error: '' }
  if (hits.length > 1) return { query: '', selectedGrade: null, error: 'Search for one grader and grade at a time.' }
  const match = hits[0]
  const selectedGrade = validateSlabGrade({ gradingCompany: match[2], grade: Number(match[3]) })
  if (!selectedGrade) return { query: '', selectedGrade: null, error: 'That grader and grade combination is not supported.' }
  const start = match.index + (match[1] === '(' ? 0 : match[1].length)
  const end = match.index + match[0].length
  const stripClose = match[1] === '(' && query[end] === ')'
  const catalogQuery = (query.slice(0, start) + ' ' + query.slice(end + (stripClose ? 1 : 0))).replace(/\s+/g, ' ').trim()
  return { query: catalogQuery, selectedGrade,
    error: catalogQuery ? '' : 'Add a card name, nickname, or set to search for this grade.' }
}

const editionToken = /(?<![\p{L}\p{N}])(?:(?:1st|first)[ -]+edition|(?:unlimited|shadowless)(?:[ -]+edition)?)(?![\p{L}\p{N}])/giu
const finishToken = /(?<![\p{L}\p{N}])(?:reverse[ -]+holo(?:foil)?|non[ -]*holo(?:foil)?|non[ -]*foil|normal|holo(?:foil)?|foil)(?![\p{L}\p{N}])/giu
const editionKey = /^(?:1stEdition|unlimited|shadowless)(?:Holofoil|Normal)$/

export function isPokemonEditionVariant(variant) {
  return editionKey.test(variant)
}

export function pokemonSlabEdition(query, providers) {
  if (providers?.length && !providers.includes('pokemon')) return null
  const scope = scopeCardQuery(query)
  if (scope.game && scope.game !== 'pokemon') return null
  const editions = [...query.matchAll(editionToken)]
  if (!editions.length) return null
  const finishes = [...query.matchAll(finishToken)]
  const label = editions[0][0].toLowerCase()
  const prefix = /^(?:1st|first)/.test(label) ? '1stEdition' : label.startsWith('unlimited') ? 'unlimited' : 'shadowless'
  const term = query.replace(editionToken, ' ').replace(finishToken, ' ').replace(/\s+/g, ' ').trim()
  const printing = splitPokemonFinishQuery(query.replace(editionToken, ' '))?.printing
  const finish = finishes[0]?.[0].toLowerCase()
  const suffix = finish && (/^(?:non|normal)/.test(finish) ? 'Normal' : 'Holofoil')
  // Edition keys belong to the English catalog. Conflicting qualifiers
  // must not be broadened into the default English finish during rescue.
  const invalid = editions.length !== 1 || finishes.length > 1 || finish?.startsWith('reverse') || !term
    || (printing && !['normal', 'holo'].includes(printing))
    || /\b(?:ja|jp|jpn|jap|japanese|fr|french|de|german|it|italian|es|spanish|ko|kr|korean|zh|chinese)\b/i.test(term)
  const numbers = [...term.matchAll(/(?:^|\s)#([a-z0-9_-]+)(?=\/|\s|$)/gi)].map(hit => normEnNumber(hit[1]))
  return { term, prefix, suffix, number: numbers[0], invalid: invalid || numbers.length > 1 }
}

// A flat catalog row may have only a default price. On the Slabs tab,
// make each certified edition selectable even when it has no graded quote.
async function pokemonSlabEditionRows(candidates, edition, signal) {
  let asset
  const cards = []
  for (const card of candidates) {
    signal?.throwIfAborted()
    const raw = card._raw
    const languages = [card._lang, raw?._lang, raw?.lang].filter(Boolean)
    if (card.game !== 'pokemon' || card.sealed || card.jp || languages.some(lang => !/^(?:en|eng|english)$/i.test(lang))
      || (raw?.id && raw.id !== card.id)) {
      if (!edition) cards.push(card)
      continue
    }
    if (edition?.number && normEnNumber(card.number ?? raw?.number) !== edition.number) continue
    const keys = new Set(Object.keys(raw?.tcgplayer?.prices || {}))
    if (card.priceVariant) keys.add(card.priceVariant)
    let enriched = raw
    if ((edition || !keys.size || [...keys].some(isPokemonEditionVariant))
      && !raw?._exactEnPrices && card.id && !card.id.startsWith('x-')) {
      asset ||= await getEnPriceAsset()
      signal?.throwIfAborted()
      if (asset.variants) {
        enriched = attachExactEnPrices({ ...(raw || card), _dataset: true }, asset)
        for (const key of Object.keys(enriched.tcgplayer.prices)) keys.add(key)
        // Keep proven but currently unpriced variants from the provider.
        enriched.tcgplayer.prices = { ...raw?.tcgplayer?.prices, ...enriched.tcgplayer.prices }
      }
    }
    if (!edition && ![...keys].some(isPokemonEditionVariant)) {
      cards.push(card)
      continue
    }
    for (const priceVariant of keys) {
      if (edition && (!editionKey.test(priceVariant) || !priceVariant.startsWith(edition.prefix)
        || (edition.suffix && !priceVariant.endsWith(edition.suffix)))) continue
      cards.push({ ...card, _raw: enriched, priceVariant, price: null, priceStamp: null })
    }
  }
  return cards
}

export async function searchSlabCatalog(query, search, options = {}) {
  const edition = pokemonSlabEdition(query, options.providers)
  if (!edition) {
    const result = await search(query, options)
    // A finish explicitly selected by the shared catalog must stay selected.
    if ([...query.matchAll(finishToken)].length || splitPokemonFinishQuery(query)) return result
    const cards = await pokemonSlabEditionRows(result.cards, null, options.signal)
    return { ...result, cards, total: Math.max(result.total || 0, cards.length) }
  }
  // Other games keep their original query (e.g. Black Lotus Unlimited).
  // Only the Pokémon search drops the edition and then certifies its keys.
  const [original, base] = await Promise.allSettled([
    search(query, options),
    edition.invalid ? null : search(edition.term, { ...options, providers: ['pokemon'], sealedOnly: false }),
  ])
  options.signal?.throwIfAborted()
  if (original.status === 'rejected' && !base.value) throw original.reason
  const result = original.value || { cards: [], sealed: [], understood: [] }
  const other = result.cards.filter(card => card.game !== 'pokemon')
  const candidates = edition.invalid ? [] : [...(base.value?.cards || []), ...result.cards]
  const rows = await pokemonSlabEditionRows(candidates, edition, options.signal)
  const seen = new Set()
  const pokemon = rows.filter(card => {
    const key = JSON.stringify([card.id, card.priceVariant])
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  const cards = [...pokemon, ...other]
  return { ...result, cards, sealed: [], total: cards.length, unified: true, suggestion: null }
}

// Do not drop a flat catalog row's exact printing data when richer details
// are loaded later. The supplied raw Pokémon row must be the same printing.
export function pokemonSearchSelection(card, identity) {
  if (!card || !identity) return null
  const raw = card._raw && (!card._raw.id || card._raw.id === card.id) ? card._raw : {}
  const id = identity.setId
  const display = identity.setName || ''
  const suffix = id ? ' (' + id.toLowerCase() + ')' : ''
  const name = suffix && display.toLowerCase().endsWith(suffix) ? display.slice(0, -suffix.length) : display
  const images = raw.images || card.images || (card.image ? { small: card.image, large: card.image } : undefined)
  return { ...card, ...raw, id: card.id, name: raw.name || card.name, number: identity.number || card.number,
    set: { ...(typeof raw.set === 'object' ? raw.set : {}), id: id || raw.set?.id, name: raw.set?.name || name },
    images, _lang: identity.lang, tcgplayerId: identity.tcgplayerId,
    price: card.price, priceVariant: card.priceVariant || raw.priceVariant || null,
    priceStamp: card.priceStamp || raw.priceStamp || null,
  }
}

// Build a slab identity from catalog fields only. Never carry a raw market
// price or timestamp into a graded result.
export function catalogSlab(card, identity) {
  const printing = identity.game === 'pokemon' ? pokemonSearchSelection(card, identity) : card
  return {
    type: 'graded', game: identity.game, cardId: card.id, _lang: identity.lang,
    name: printing.name, setName: printing.set?.name || identity.setName,
    number: printing.number ?? identity.number, priceVariant: printing.priceVariant || card._raw?.priceVariant,
  }
}
