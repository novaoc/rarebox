import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolveHistoryKey } from '../../src/services/priceHistory.js'
import { searchHistoryRef } from '../../src/utils/searchHistory.js'
import { parseDeckList, deckEntryKey, lookupCard, importQuote } from '../../src/utils/bulkDeck.js'

const pairs = [
  [{ game: 'pokemon', id: 'swsh7-51', number: '51' }, 'pokemon', 'swsh7', '51'],
  [{ game: 'pokemon', id: 'SV8a-001', _lang: 'ja' }, 'pokemon-ja', 'sv8a', '1'],
  [{ game: 'mtg', _raw: { set: 'ltr' }, number: '451' }, 'mtg', 'ltr', '451'],
  [{ game: 'one-piece', _raw: { set_id: 'OP-13' }, number: 'OP13-118' }, 'one-piece', 'OP-13', 'OP13-118'],
  [{ game: 'lorcana', _raw: { set: { code: '1' } }, number: '001' }, 'lorcana', '1', '1'],
  [{ game: 'riftbound', _raw: { set: { set_id: 'OGN' }, tcgplayer_id: 123 } }, 'riftbound', 'OGN', '123'],
  [{ game: 'yugioh', set: 'Test Set', number: 'TST-EN011' }, 'yugioh', 'test-set', 'TST-EN011'],
]
for (const [card, game, setKey, cardKey] of pairs) {
  assert.deepEqual(resolveHistoryKey(searchHistoryRef(card)), { game, setKey, cardKey })
}
assert.equal(searchHistoryRef({ game: 'mtg', set: 'A label' }).setId, null)
const manga = searchHistoryRef({ game: 'one-piece', id: 'OP13-118#super-alternate-art', setId: 'OP-13' })
assert.equal(manga.cardId, 'OP13-118#super-alternate-art')
assert.equal(manga.setId, 'OP-13')
const source = path => readFileSync(new URL('../../src/' + path, import.meta.url), 'utf8')
assert.match(source('views/SearchView.vue'), /:cardRef="selectedHistoryRef"/)
assert.match(source('views/PortfolioView.vue'), /:priceVariant="selectedItem.priceVariant/)
const chart = source('components/PriceChart.vue')
assert.match(chart, /selectedVariant\.value = props\.priceVariant/)
assert.match(chart, /!availableVariants\.value\.includes\(selectedVariant\.value\)/)
console.log('PASS game-specific history routing and saved finish guards')

// Two sets share a code + number. One card also has a different reprint.
const sets = [{ id: 'a', ptcgoCode: '30C' }, { id: 'b', ptcgoCode: '30C' }, { id: 'sv3', ptcgoCode: 'OBF' }]
const cards = [
  { id: 'a-1', set: sets[0], number: '1', name: 'Anniversary A' },
  { id: 'b-1', set: sets[1], number: '1', name: 'Anniversary B' },
  { id: 'sv3-125', set: sets[2], number: '125', name: 'Anniversary A' },
]
globalThis.localStorage = { getItem: key => key === 'rarebox_en_sets' ? JSON.stringify(sets) : String(Date.now()) }
globalThis.fetch = async input => {
  const url = String(input)
  const ok = data => ({ ok: true, json: async () => data })
  if (url === '/name-index.json') return ok({ cards: cards.map(c => ['pokemon', c.set.id, c.number, c.name, c.id]) })
  if (url === '/en-prices.json') return ok({ schema: 2, stamp: new Date().toISOString(), prices: { 'a-1': 0 },
    variants: { 'a-1': { normal: { market: 0 } }, 'b-1': { normal: { mid: 300 } } } })
  if (url.includes('/catalog/pokemon/sets/')) return ok(cards.filter(c => url.endsWith('/' + c.set.id + '.json')))
  throw new Error('Unexpected request: ' + url)
}
const [a, b, repeat, wrong, ambiguous] = parseDeckList(
  '1 Anniversary A 30C 1\n1 Anniversary B 30C 1\n3 Anniversary A 30C 1\n1 Charizard ex OBF 125\n1 Anniversary A')
assert.equal(a.setCode, '30C')
assert.notEqual(deckEntryKey(a), deckEntryKey(b))
assert.equal(deckEntryKey(a), deckEntryKey(repeat))
const first = await lookupCard(a)
const second = await lookupCard(b)
assert.equal(first.id, 'a-1')
assert.equal(second.id, 'b-1')
assert.equal(await lookupCard(wrong), null, 'never ignore a conflicting printed name')
assert.equal(await lookupCard(ambiguous), null, 'never guess a reprint')
assert.equal(importQuote(first).price, 0)
assert.equal(importQuote(second).price, null, 'a listing median is not the market')
assert.equal(importQuote({ ...first, _priceStamp: '2000-01-01' }).price, null)
console.log('PASS exact deck identities, shared 30C codes, market zero and stale/midpoint exclusion')
