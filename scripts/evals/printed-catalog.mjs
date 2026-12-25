import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { lorcastQuote, localPrintings, riftQuote } from '../../src/services/tcg/printedCatalog.js'
import { findIndexedPrintings } from '../../src/services/nameSearch.js'
import { searchLorcanaEnchanted } from '../../src/services/searchRollout/printed.js'
const index = JSON.parse(await readFile(new URL('../../public/name-index.json', import.meta.url), 'utf8'))
const options = { sets: [], number: null, limit: 30 }
const local = (q, opts) => localPrintings(index.cards, q, { ...options, ...opts })
const hits = local('Ahri', { sets: [{ game: 'riftbound', setId: 'OGN', name: 'Origins' }], number: '303' })
assert.ok(hits.some(c => /Signature/.test(c.name)) && hits.some(c => /Overnumbered/.test(c.name)))
assert.equal(new Set(hits.map(c => c.id)).size, 2)
assert.ok(local('Elsa — Spirit of Winter', { number: '207' }).some(c => c.setId === '1' && c.game === 'lorcana'))
assert.deepEqual(local('Elsa', { providers: new Set(['riftbound']) }), [])
assert.deepEqual(lorcastQuote({ prices: { usd: '0.00', usd_foil: '90.00' } }), { price: 0, priceVariant: 'normal' })
assert.deepEqual(lorcastQuote({ prices: { usd: null, usd_foil: '90.00' } }), { price: 90, priceVariant: 'foil' })
assert.equal(riftQuote({ prices: { 123: { foil: 100 } } }, '123').price, null)
assert.equal(riftQuote({ market: { 123: { normal: 0, foil: 100 } } }, '123').price, 0)
const saved = globalThis.fetch
try {
  globalThis.fetch = async () => ({ ok: true, json: async () => index })
  const rows = await findIndexedPrintings('ahri', { ...options, sets: [{ game: 'riftbound', setId: 'OGN' }], number: '303' },
    () => ({ getSetCards: async () => [{ id: 'sig', number: '303', name: 'Ahri - Nine-Tailed Fox (Signature)', price: 123 }] }))
  assert.equal(rows.find(r => /Signature/.test(r.name)).price, 123)
  assert.equal(rows.find(r => /Overnumbered/.test(r.name)).price, null)
  const title = 'Elsa Spirit of Winter'
  const row = { name: 'Elsa', version: 'Spirit of Winter', lang: 'en', set: { code: '1' } }
  const regular = { ...row, id: 'crd_04bca46a8e2d4e9ba0fbdbfc6c99e51e',
    collector_number: '42', rarity: 'Legendary', prices: { usd: '12.30', usd_foil: '99' } }
  const enchanted = { ...row, id: 'crd_cbc18e77d7ec4d50bf19650a9a559686',
    collector_number: '207', rarity: 'Enchanted', prices: {} }
  globalThis.fetch = async url => ({ ok: true, json: async () => String(url).endsWith('/sets/1/cards') ? [
    regular, enchanted,
    { ...enchanted, id: 'crd_' + 'a'.repeat(32), version: 'Ice Artisan', prices: { usd_foil: '900' } },
    { ...enchanted, id: 'crd_' + 'b'.repeat(32), lang: 'fr', prices: { usd_foil: '750' } },
  ] : [{ ...regular, id: 'crd_096f0a6be34a4134aaa682c768cceeec', set: { code: '9' }, collector_number: '43' }] })
  const lookup = opts => searchLorcanaEnchanted(title, { sets: [], ...opts })
  assert.deepEqual((await lookup({ number: '0207' })).map(c => [c.id, c.rarity, c.price]),
    [[enchanted.id, 'Enchanted', null]])
  assert.deepEqual(await lookup({ number: '42' }), [])
  assert.deepEqual(await lookup({ sets: [{ game: 'lorcana', setId: '9' }] }), [])
  assert.deepEqual(await lookup({ lang: 'ja' }), [])
  const newTitle = 'Elsa — Test Printing'
  globalThis.fetch = async url => {
    assert.equal(new URL(url).searchParams.get('q'), newTitle + ' rarity:enchanted')
    return { ok: true, json: async () => ({ results: [
      { ...enchanted, version: 'Test Printing', prices: { usd: '25', usd_foil: '0.00' } },
      { ...regular, version: 'Test Printing' }, enchanted,
    ] }) }
  }
  const fallback = await searchLorcanaEnchanted(newTitle, { sets: [], finish: 'foil' })
  assert.deepEqual(fallback.map(c => [c.id, c.priceVariant, c.price]), [[enchanted.id, 'foil', 0]])
} finally { globalThis.fetch = saved }
console.log('PASS local catalog catches exact names independently; printing identity, finish and zero preserved')
