import assert from 'node:assert/strict'
const sid = 'me2'
const stamp = '2026-12-15T20:10:36+0000'
const asset = { schema: 2, stamp, prices: { 'me2-125': 536.48, 'me2-126': 3 },
  variants: { 'me2-125': { holofoil: {market:536.48}, reverseHolofoil: {market:0}, normal:{mid:20} }, 'me2-126': { normal: {market:3} } } }
const rows = [
  { id: 'me2-125', name: 'Mega Charizard X ex', number: '125', set: { id: sid, name: 'Phantasmal Flames' } },
  { id: 'me2-126', name: 'Other Card', number: '126', set: { id: sid, name: 'Phantasmal Flames' } },
]
const index = { cards: [...rows.map(c => ['pokemon', sid, c.number, c.name, c.id]),
  ['pokemon', 'other', '125', 'Mega Charizard X ex', 'other-125']] }
let setLoads=0
let assetLoads=0
globalThis.fetch = async input => {
  const url=String(input)
  assert.ok(!url.includes('api.pokemontcg.io'), 'primary paths must not call the retired API')
  if (url === '/name-index.json') return { ok:true, json:async()=>index }
  if (url === '/en-prices.json') {
    assetLoads++
    return { ok:true, json:async()=>asset }
  }
  if (url.endsWith('/catalog/pokemon/sets.json')) return { ok:true, json:async()=>[
    { id:sid, name:'Phantasmal Flames', total:2 }, { id:'other', name:'Reprint', total:1 },
  ] }
  if (url.endsWith('/catalog/pokemon/sets/me2.json')) {
    setLoads++
    return { ok:true, json:async()=>rows }
  }
  throw new Error(url)
}

const { searchCards, getCardsBySet, getCard, getRefreshMarketPrice, getAllVariants } =
  await import('../../src/services/pokemonApi.js')
const [found, browse, existing] = await Promise.all([
  searchCards('mega charizard'), getCardsBySet('me2', 1, 1), getCard('me2-125')
])
assert.equal(found.totalCount, 2)
assert.equal(found.data[0].id, 'me2-125')
assert.equal(browse.totalCount, 2)
assert.equal(browse.data[0].id, 'me2-125')
assert.equal(existing.id, 'me2-125')
assert.equal(setLoads, 1, 'reuse one set request')
assert.equal(assetLoads, 1, 'reuse one spot asset request')
assert.deepEqual(getAllVariants(existing).map(x => [x.key,x.market]),
  [['normal',null],['holofoil',536.48],['reverseHolofoil',0]])
assert.equal(getRefreshMarketPrice(existing,'reverseHolofoil', Date.parse('2026-12-16T19:00:00Z')), 0)
assert.equal(getRefreshMarketPrice(existing,'normal', Date.parse('2026-12-16T19:00:00Z')), null)
assert.equal(getRefreshMarketPrice(existing,'holofoil', Date.parse('2026-12-18T19:00:00Z')), null)
console.log('PASS Pokémon search, browse, and printing-specific price refresh with the old API blocked')
const { matchImportedEnglishCard } = await import('../../src/services/englishPokemonCatalog.js')
assert.equal((await matchImportedEnglishCard('Mega Charizard X ex', '0125/094', { name: 'Phantasmal Flames' })).id, 'me2-125')
assert.equal(await matchImportedEnglishCard('Mega Charizard X ex', '125', {}), null, 'ambiguous imports remain untouched')
assert.equal(await matchImportedEnglishCard('Mega Charizard X ex', '125', { name: 'Wrong set' }), null)
assert.equal(await matchImportedEnglishCard('Mega Charizard X ex', 'TG125', { id: 'me2' }), null, 'keep collector number prefixes')
console.log('PASS exact imported identity without guessing a printing or set')

// Reload the service with an empty memory cache and an offline network.
// This catches a missing schema discriminator in the persisted v2 asset.
const { default: db } = await import('../../src/db.js')
let saved
db.state.put = async row => { saved = structuredClone(row) }
db.state.get = async key => saved?.key === key ? saved : undefined
const online = await import('../../src/services/tcg/enPrices.js?online')
await online.getEnPriceAsset()
globalThis.fetch = async () => { throw new Error('offline') }
const offline = await import('../../src/services/tcg/enPrices.js?offline')
const restored = await offline.getEnPriceAsset()
assert.equal(restored.schema, 2)
assert.deepEqual(restored.variants, asset.variants)
const cachedCard = offline.attachExactEnPrices(rows[0], restored)
assert.equal(getRefreshMarketPrice(cachedCard, 'reverseHolofoil', Date.parse('2026-12-16T19:00:00Z')), 0)
assert.equal(getRefreshMarketPrice(cachedCard, 'normal', Date.parse('2026-12-16T19:00:00Z')), null)
assert.equal(getRefreshMarketPrice(cachedCard, 'holofoil', Date.parse('2026-12-18T19:00:00Z')), null)
console.log('PASS offline price cache keeps exact printings and still rejects stale and asking-only quotes')
