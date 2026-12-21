import { attachExactEnPrices, getEnPriceAsset } from '../services/tcg/enPrices.js'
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

// An edition qualifier cannot be left in the Pokémon card title, but
// removing it must never turn into a quote for the regular printing.
export async function retryFirstEditionPokemonSlab(query, search, options = {}) {
  const { providers, signal } = options
  if (providers?.length && !providers.includes('pokemon')) return null
  const hits = [...String(query).matchAll(/(?<![\p{L}\p{N}])(?:1st|first)[ -]+edition(?![\p{L}\p{N}])/giu)]
  if (hits.length !== 1 || signal?.aborted) return null
  const [hit] = hits
  const term = (query.slice(0, hit.index) + ' ' + query.slice(hit.index + hit[0].length)).trim().replace(/\s+/g, ' ')
  if (!term) return null
  const result = await search(term, { ...options, providers: ['pokemon'], sealedOnly: false })
  if (signal?.aborted || !result.cards?.length) return null
  let asset
  const cards = []
  for (const card of result.cards) {
    if (signal?.aborted) return null
    if (card.game !== 'pokemon' || card.jp || card._lang === 'ja' || card.sealed) continue
    let raw = card._raw
    const variants = ['1stEditionHolofoil', '1stEditionNormal']
    if (!variants.some(v => Object.hasOwn(raw?.tcgplayer?.prices || {}, v))
      && !String(card.id || '').startsWith('x-')) {
      asset ||= await getEnPriceAsset()
      if (asset.variants) raw = attachExactEnPrices({ ...(raw || card), _dataset: true }, asset)
    }
    // An existing match explicitly carrying this exact key also proves it.
    for (const priceVariant of variants) {
      if (priceVariant !== card.priceVariant && !Object.hasOwn(raw?.tcgplayer?.prices || {}, priceVariant)) continue
      cards.push({ ...card, _raw: raw, priceVariant, price: null, priceStamp: null })
    }
  }
  if (!cards.length) return null
  return { ...result, cards, sealed: [], understood: [...(result.understood || []), '1st Edition'],
    suggestion: null, total: cards.length, unified: true }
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
