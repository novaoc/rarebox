import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import db from '../../src/db.js'

// Hard fence: the retired host must not appear in runtime URLs, including
// error paths, and must not be contacted by live smoke checks.
const walk = dir => readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory()
  ? walk(`${dir}/${e.name}`) : /\.(?:js|ts|vue|html|py|mjs)$/.test(e.name) ? [`${dir}/${e.name}`] : [])
for (const path of [...walk('src'), 'index.html', 'scripts/test_master_sets.mjs']) {
  const code = readFileSync(path, 'utf8').replace(/^\s*\/\/.*$/gm, '')
  assert.doesNotMatch(code, /(?:https?:)?\/\/api\.pokemontcg\.io/i, path)
}
const memory = new Map(), storage = new Map()
db.state.put = async row => { memory.set(row.key, structuredClone(row)) }
db.state.get = async key => memory.get(key)
globalThis.localStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) }
let phase = 'offline', legacyCalls = 0
const set = { id: 'swsh7', name: 'Evolving Skies', total: 2, ptcgoCode: 'EVS' }
const rows = [ { id: 'swsh7-215', name: 'Umbreon VMAX', number: '215', set }, { id: 'swsh7-214', name: 'Other Card', number: '214', set } ]
const price = { schema: 2, stamp: new Date().toISOString(), prices: { 'swsh7-215': 100 }, variants: { 'swsh7-215': { holofoil: {market:100} } } }
const ok = data => ({ ok: true, json: async () => data })
globalThis.fetch = async input => {
  const url = String(input)
  if (url.includes('api.pokemontcg.io')) { legacyCalls++; throw new Error('retired endpoint is blocked') }
  if (phase === 'offline') throw new Error('offline')
  if (url === '/name-index.json') return ok({cards: rows.map(c => ['pokemon',set.id,c.number,c.name,c.id])})
  if (url === '/en-prices.json') return ok(price)
  if (url.endsWith('/catalog/pokemon/sets.json')) return ok([set])
  if (url.includes('pokemon-tcg-data/master/sets/en.json')) return ok([set])
  if (url.endsWith('/catalog/pokemon/sets/swsh7.json')) return ok(rows)
  throw new Error('unavailable: ' + url)
}
const { getCard, getSets, getCardsBySet, searchCards, getRefreshMarketPrice } = await import('../../src/services/pokemonApi.js')
const { lookupCard } = await import('../../src/utils/bulkDeck.js')
await assert.rejects(() => searchCards('Umbreon'))
await assert.rejects(() => getSets())
await assert.rejects(() => getCardsBySet('swsh7'))
await assert.rejects(() => getCard('swsh7-215'))
assert.equal(await lookupCard({name:'Umbreon VMAX',setCode:'EVS',number:'215'}), null)
assert.equal(legacyCalls, 0, 'no legacy request on cold catalog failure')
phase = 'online'
assert.equal((await getSets())[0].ptcgoCode, 'EVS')
assert.equal((await searchCards('Umbreon')).data[0].id,'swsh7-215')
assert.equal((await getCardsBySet('swsh7')).totalCount,2)
const card = await getCard('swsh7-215')
assert.equal(card.id,'swsh7-215')
assert.equal(getRefreshMarketPrice(card,'holofoil'),100)
assert.equal(getRefreshMarketPrice(card,'normal'),null)
assert.equal((await lookupCard({name:'Umbreon VMAX',setCode:'EVS',number:'215'})).id,'swsh7-215')
assert.equal(await lookupCard({name:'Umbreon VMAX',setCode:'EVS',number:'214'}),null)
await assert.rejects(() => getCard('swsh7-999'))
// Fresh module instance, no external network, no reliance on memory cache.
phase = 'offline'
const { englishSetCards } = await import('../../src/services/englishPokemonCatalog.js?retired-offline')
assert.deepEqual((await englishSetCards('swsh7')).map(c => c.id),rows.map(c => c.id))
assert.equal(legacyCalls,0)
console.log('PASS retired API fence, failure recovery, exact search/browse/deck/price, warmed offline set')
