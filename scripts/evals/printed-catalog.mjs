import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { lorcastQuote, localPrintings, riftQuote } from '../../src/services/tcg/printedCatalog.js'
import { findIndexedPrintings } from '../../src/services/nameSearch.js'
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
} finally { globalThis.fetch = saved }
console.log('PASS local catalog catches exact names independently; printing identity, finish and zero preserved')
