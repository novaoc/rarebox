import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { createPinia, setActivePinia } from 'pinia'

const mockSources = {
  'mock:deck-multi': `
    export const collectorNumberKey = value => String(value ?? '').trim().toLowerCase().replace(/^([^0-9]*)0+(?=[0-9])/, '$1')
    export const multiSearch = (...args) => globalThis.__deckMocks.multiSearch(...args)
    export const resolveCard = (...args) => globalThis.__deckMocks.resolveCard(...args)
    export const searchRiftboundBySet = (...args) => globalThis.__deckMocks.searchRiftboundBySet(...args)
    export const searchLorcanaBySet = (...args) => globalThis.__deckMocks.searchLorcanaBySet(...args)
  `,
  'mock:deck-pokemon': `export const getMarketPrice = () => null`,
  'mock:deck-portfolio': `export const usePortfolioStore = () => ({ portfolios: [] })`,
  'mock:card-cache': `export const searchCache = new Map(); export const isGameCached = () => false`,
  'mock:providers': `
    export const getProvider = () => null
    export const quoteOpMarkets = value => value
    export const opVariantSlug = () => ''
    export const quoteYgoMarkets = value => value
  `,
  'mock:printing-search': `export const magicPrinting = value => value; export const yugiohPrintings = () => []`,
  'mock:provider-pokemon': `export const getCard = async () => null; export const searchCards = async () => ({ data: [] })`,
  'mock:search-utils': `export const tokenMatch = () => true`,
  'mock:printed-catalog': `export const lorcastQuote = () => ({ price: null })`,
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    const parent = context.parentURL || ''
    if (parent.endsWith('/src/stores/decks.js')) {
      if (specifier.endsWith('services/tcg/multiSearch')) return { url: 'mock:deck-multi', shortCircuit: true }
      if (specifier.endsWith('services/pokemonApi')) return { url: 'mock:deck-pokemon', shortCircuit: true }
      if (specifier === './portfolio') return { url: 'mock:deck-portfolio', shortCircuit: true }
    }
    if (parent.endsWith('/src/services/tcg/multiSearch.js')) {
      if (specifier === './cardCache.js') return { url: 'mock:card-cache', shortCircuit: true }
      if (specifier === './providers.js') return { url: 'mock:providers', shortCircuit: true }
      if (specifier === './printingSearch.js') return { url: 'mock:printing-search', shortCircuit: true }
      if (specifier === '../pokemonApi.js') return { url: 'mock:provider-pokemon', shortCircuit: true }
      if (specifier === '../../utils/search.js') return { url: 'mock:search-utils', shortCircuit: true }
      if (specifier === './printedCatalog.js') return { url: 'mock:printed-catalog', shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
  load(url, context, nextLoad) {
    if (mockSources[url]) return { format: 'module', source: mockSources[url], shortCircuit: true }
    return nextLoad(url, context)
  },
})

const stored = new Map()
globalThis.localStorage = {
  getItem: key => stored.get(key) ?? null,
  setItem: (key, value) => stored.set(key, value),
  removeItem: key => stored.delete(key),
}
globalThis.__deckMocks = {
  multiSearch: async () => ({ cards: globalThis.__deckSearchCards || [] }),
  resolveCard: async () => null,
  searchRiftboundBySet: async () => null,
  searchLorcanaBySet: async () => null,
}

const { useDeckStore } = await import('../../src/stores/decks.js')
const { searchRiftboundBySet, searchLorcanaBySet } = await import('../../src/services/tcg/multiSearch.js')

async function importOne(card, game = 'pokemon') {
  setActivePinia(createPinia())
  const store = useDeckStore()
  const deck = await store.importMetaDeck({ name: 'Import regression', game, cards: [card] })
  assert.equal(deck.cards.length, 1)
  return deck.cards[0]
}

const exact = { id: 'sv3-125', name: 'Charizard ex', number: '125', set: { id: 'sv3', name: 'Obsidian Flames' }, price: 20, game: 'pokemon' }
const alternate = { id: 'sv3-223', name: 'Charizard ex', number: '223', set: { id: 'sv3', name: 'Obsidian Flames' }, price: 1, game: 'pokemon' }

globalThis.__deckSearchCards = [exact, alternate]
const selected = await importOne({ name: 'Charizard ex', setCode: 'sv3', number: '125', quantity: 1 })
assert.equal(selected.cardId, 'sv3-125', 'Source collector number selects the exact printing')
assert.equal(selected.price, 20, 'The exact printing keeps its own quote')
assert.equal(selected.setName, 'Obsidian Flames', 'Provider set objects become display names')

globalThis.__deckSearchCards = [{ ...exact, id: 'sv3pt5-125', set: { id: 'sv3pt5' }, price: 0.25 }]
const wrongSet = await importOne({ name: 'Charizard ex', setCode: 'sv3', number: '125', quantity: 1 })
assert.equal(wrongSet.identityStatus, 'source-only', 'A set prefix cannot identify a different expansion')

globalThis.__deckSearchCards = [alternate]
const unmatched = await importOne({ name: 'Charizard ex', setCode: 'sv3', number: '125', quantity: 1 })
assert.equal(unmatched.cardId, 'sv3-125', 'An unmatched source keeps its source identity')
assert.equal(unmatched.identityStatus, 'source-only', 'An unmatched source cannot join ownership or quotes')
assert.equal(unmatched.price, null)
assert.equal(unmatched.number, '125')

const wrongName = { ...exact, id: 'sv3-125-other', name: 'Different Charizard', price: 0.5 }
globalThis.__deckSearchCards = [wrongName]
const differentCard = await importOne({ name: 'Charizard ex', setCode: 'sv3', number: '125', quantity: 1 })
assert.equal(differentCard.identityStatus, 'source-only', 'The same number on another card is not a match')
assert.equal(differentCard.price, null)

globalThis.__deckSearchCards = [exact, alternate]
const legacy = await importOne({ name: 'Charizard ex', setCode: 'sv3', quantity: 1 })
assert.equal(legacy.cardId, 'sv3-223', 'Legacy rows without numbers keep the cheapest regular choice')

const fetchPayloads = new Map([
  ['https://api.riftcodex.com/sets', { items: [{ set_id: 'OGN', name: 'Origins' }] }],
  ['https://api.riftcodex.com/cards?set_id=OGN&limit=100&page=1', {
    total: 2,
    items: [
      { id: 'r-1', name: 'Fire Sprite', collector_number: '001', set: { label: 'Origins' } },
      { id: 'r-2', name: 'Fire Sprite', collector_number: '002', set: { label: 'Origins' } },
    ],
  }],
  ['https://api.lorcast.com/v0/sets', { results: [{ code: '1', name: 'The First Chapter' }] }],
  ['https://api.lorcast.com/v0/sets/1/cards', { results: [
    { id: 'l-42', name: 'Elsa', version: 'Snow Queen', collector_number: '42', set: { name: 'The First Chapter' } },
    { id: 'l-41', name: 'Elsa', version: 'Snow Queen', collector_number: '41', set: { name: 'The First Chapter' } },
  ] }],
])
globalThis.fetch = async url => {
  const payload = fetchPayloads.get(String(url))
  if (!payload) throw new Error(`Unexpected fetch: ${url}`)
  return { ok: true, json: async () => structuredClone(payload) }
}

assert.equal(await searchRiftboundBySet('Fire', 'OGN', '002'), null, 'A partial title cannot confirm a printing')
assert.equal(await searchLorcanaBySet('Elsa', '1', '41'), null, 'An incomplete title cannot confirm a version')
const riftbound = await searchRiftboundBySet('Fire Sprite', 'OGN', '002')
assert.equal(riftbound?.id, 'r-2', 'Riftbound set lookup honors the source number')
const lorcana = await searchLorcanaBySet('Elsa — Snow Queen', '1', '41')
assert.equal(lorcana?.id, 'l-41', 'Lorcana set lookup honors the source number')

// Exercise the live Pinia actions, including deliberately colliding provider IDs.
setActivePinia(createPinia())
const shared = useDeckStore()
const prior = stored.get('rarebox_decks')
shared.openDraft({ name: 'Shared', game: 'pokemon', cards: [] })
const draftId = shared.draft.id
const first = { ...exact, priceVariant: 'normal', _lang: 'en' }
for (const card of [first, first, { ...first, _lang: 'ja' }, { ...first, priceVariant: 'holofoil' }]) {
  shared.addCardToDeck(draftId, card)
}
shared.updateCardQuantity(draftId, shared.draft.cards[1], 3)
assert.deepEqual(shared.draft.cards.map(c => c.quantity), [2, 3, 1])
shared.removeCardFromDeck(draftId, shared.draft.cards[2])
assert.deepEqual(shared.draft.cards.map(c => c.quantity), [2, 3])
shared.updateDeck(draftId, { name: 'Renamed' })
assert.equal(stored.get('rarebox_decks'), prior)
globalThis.window = {}
stored.set('rarebox_decks', 'unreadable')
assert.equal(shared.saveDraft(), false)
assert.equal(stored.get('rarebox_decks'), 'unreadable')
stored.set('rarebox_decks', JSON.stringify([{ id: 'other-tab', cards: [] }]))
assert.equal(shared.saveDraft(), true)
assert.equal(shared.saveDraft(), false)
shared.updateCardQuantity(draftId, shared.draft.cards[0], 4)
assert.equal(shared.decks[0].id, 'other-tab')
assert.equal(shared.decks[1].cards[0].quantity, 2)
assert.equal(shared.decks[1].name, 'Renamed')
shared.closeDraft()
assert.equal(shared.draft, null)
console.log('PASS draft isolation, exact row edits, storage errors and explicit save')

console.log('PASS meta-deck imports preserve exact collector numbers, unmatched rows, and set labels')
