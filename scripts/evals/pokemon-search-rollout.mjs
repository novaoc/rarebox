import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createSearchEngine } from '../../src/lib/search-engine/engine.mjs'
import { adaptPokemonCatalog, findSwshPromo, hydratePokemonSearchHit, loadPokemonSearchCatalog, splitPokemonFinishQuery } from '../../src/services/searchRollout/pokemon.js'
import { swshPromoNumber } from '../../src/services/tcg/printingSearch.js'
const json = f => JSON.parse(readFileSync(new URL('../../public/' + f, import.meta.url), 'utf8'))
const local = {
  namesSnapshot: json('name-index.json'), extrasSnapshot: json('en-extras.json'), jpSnapshot: json('jp-index.json'),
  enPriceAsset: json('en-prices.json'), jpPriceAsset: json('jp-prices.json'),
}
// Run exact promo searches against shipped name rows, including an unpriced hit.
const promos = new Map(local.namesSnapshot.cards.filter(row => row[0] === 'pokemon' && row[1] === 'swshp')
  .map(([, setId, number, name, id]) => [id, { id, name, number, set: { id: setId, name: 'SWSH Black Star Promos' },
    tcgplayer: { prices: number === 'SWSH142' ? {} : { holofoil: { market: 3 } } } }]))
const promoReaders = {
  en: async id => promos.get(id),
  getMarketPrice: (card, variant) => variant ? card.tcgplayer.prices[variant]?.market
    : card.tcgplayer.prices.holofoil ? { price: 3, variant: 'holofoil' } : null,
}
const promoSearch = (q, readers = promoReaders) => findSwshPromo(q, swshPromoNumber(q), { readers })
for (const n of [139, 140, 141, 142]) {
  const query = 'Pikachu V-UNION #swsh' + n + ' English'
  const hit = await promoSearch(query)
  assert.equal(hit?.id, 'swshp-SWSH' + n)
  assert.equal(hit.price, n === 142 ? null : 3)
}
assert.equal((await promoSearch('SWSH Black Star Promos SWSH139 holo')).priceVariant, 'holofoil')
for (const query of ['Pikachu V-UNION SWSH999', 'Pikachu V-UNION SWSH139a', 'Pikachu V-UNION SWSH138', 'Pikachu SWSH139 SWSH140',
  'Pikachu V-UNION SWSH139 JP', 'Pikachu V-UNION SWSH139 reverse holo', 'Jumbo Pikachu V-UNION SWSH139']) {
  assert.equal(await promoSearch(query), null, query)
}
assert.equal(await promoSearch('Pikachu SWSH139', { ...promoReaders, en: async () => promos.get('swshp-SWSH140') }), null)
assert.equal(swshPromoNumber('Pikachu V-UNION'), null)
assert.equal(swshPromoNumber('Pikachu SWSH7 #58'), null)
assert.equal(swshPromoNumber('swshp-SWSH139'), null)

const data = adaptPokemonCatalog({
  ...local,
  enSets: [{ id: 'sv3pt5', name: '151', printedTotal: 165 }, { id: 'sv3', name: 'Obsidian Flames', printedTotal: 197 }],
  jpSets: [{ id: 'SV8a', name: 'Terastal Festival ex', nameJa: 'テラスタルフェスex', printedTotal: 187 }],
})
assert.equal(data.coverage.en, local.namesSnapshot.cards.filter(row => row[0] === 'pokemon').length)
assert.equal(data.coverage.ja, local.jpSnapshot.cards.length)
assert.equal(data.coverage.extras, local.extrasSnapshot.cards.length)
assert.ok(data.coverage.blocked > 500)
assert.equal(data.byId.size, data.records.length)
assert.ok(data.records.every(row => row.game === 'pokemon' && row.type === 'card' && !('price' in row)))
const row = id => data.records.find(r => r.id === id)
assert.equal(row('sv3pt5-199').printedTotal, 165)
assert.ok(row('sv3pt5-199').setCodes.includes('SV3.5'))
assert.equal(row('sv3-199').printedTotal, 197)
assert.ok(!row('sv3-199').setCodes?.includes('SV3.5'))
assert.ok(data.byId.has('cel25c-4_A'), 'do not rederive a native ID from printed number')
assert.ok(row('SV8a-217').setAliases.includes('Terastal Fest ex'))
assert.ok(row('SV8a-217').setAliases.includes('テラスタルフェスex'))
assert.ok(row('SV8a-092').printingAliases.includes('Master Ball'))
assert.ok(row('sv3pt5-133').printingAliases.includes('Reverse Holofoil'))
for (const [a, b, names, legacyId] of [
  ['pkm:en:sku:283785', 'pkm:en:sku:283812', ['Mewtwo', 'Haunter'], 'x-ttbb-56'],
  ['pkm:ja:sku:709224', 'pkm:ja:sku:709329', ['Legendary Marine Trench', 'Legendary Marine Trench [Set of 2]'], 'M6-071'],
]) {
  assert.deepEqual([row(a).name, row(b).name], names)
  for (const id of [a, b]) {
    assert.equal(data.byId.get(id).appId, legacyId)
    assert.equal(row(id).identityBlocked, true)
    let tried = false
    const read = () => { tried = true }
    assert.equal(await hydratePokemonSearchHit(data.byId.get(id), { readers: { extra: read, jp: read } }), null)
    assert.equal(tried, false, 'legacy reader cannot resolve two SKUs by the same set+number')
  }
}
const eevee = data.byId.get('sv3pt5-133')
const stubEn = async id => ({
  id, name: 'Eevee', number: '133', set: { id: 'sv3pt5', name: '151' },
  tcgplayer: { prices: { normal: { market: .21 }, reverseHolofoil: { market: .46 } } },
  _priceStamp: local.enPriceAsset.stamp,
})
const quote = (card, which) => card.tcgplayer.prices[which].market
const reverse = await hydratePokemonSearchHit(eevee, { printing: 'reverse-holo', readers: { en: stubEn, getMarketPrice: quote } })
assert.equal(reverse.price, .46)
assert.equal(reverse.priceVariant, 'reverseHolofoil')
assert.equal(reverse.id, 'sv3pt5-133')
assert.equal(await hydratePokemonSearchHit(eevee, { printing: 'holo', readers: { en: stubEn, getMarketPrice: quote } }), null)
const japanese = data.byId.get('SV8a-217')
const stubJp = async id => ({
  id, name: 'Umbreon ex (JP)', number: '217', set: { id: 'SV8a', name: 'Terastal Festival ex' },
  tcgplayer: { prices: { normal: { market: 0 } } }, tcgplayerId: '602681', _lang: 'ja',
})
const zero = await hydratePokemonSearchHit(japanese, { printing: 'normal', readers: { jp: stubJp, getMarketPrice: quote } })
assert.equal(zero.price, 0)
assert.equal(zero._lang, 'ja')
assert.equal(await hydratePokemonSearchHit(japanese, { printing: 'normal', readers: {
  jp: async id => ({ ...await stubJp(id), tcgplayerId: '602480' }), getMarketPrice: quote,
} }), null, 'wrong JP SKU is not hydrated by name or number')
const e = createSearchEngine(data.records)
const ids = q => e.search(q, { type: 'card', limit: 10 }).results.map(hit => hit.id)
assert.deepEqual(ids('SV3.5 English Charizard ex 199/165'), ['sv3pt5-199'])
assert.deepEqual(ids('Eevee 151 133 reverse holofoil'), ['sv3pt5-133'])
assert.deepEqual(ids('Terastal Fest ex Umbreon 092 master ball'), ['SV8a-092'])
assert.equal(e.search('SB01', { type: 'card' }).intent.suggestion, 'SV01')

const withoutGuide = adaptPokemonCatalog({ ...local, enPriceAsset: null, jpPriceAsset: null,
  enSets: [{ id: 'sv3pt5', name: '151', printedTotal: 165 }],
  jpSets: [{ id: 'SV8a', name: 'Terastal Festival ex', printedTotal: 187 }],
})
assert.equal(withoutGuide.records.some(hit => hit.printingAliases?.length), false)
const lightEngine = createSearchEngine(withoutGuide.records)
const reversePlan = splitPokemonFinishQuery('Eevee 151 133 reverse holofoil')
assert.deepEqual(reversePlan, { query: 'Eevee 151 133', printing: 'reverse-holo', lang: 'en' })
assert.deepEqual(lightEngine.search(reversePlan.query, { type: 'card', lang: reversePlan.lang }).results.map(hit => hit.id), ['sv3pt5-133'])
assert.equal(splitPokemonFinishQuery('1st edition Charizard #4 holo'), null)
assert.equal(splitPokemonFinishQuery('Eevee 151 #133 holofoil reverse holofoil'), null)
const jpPlan = splitPokemonFinishQuery('Terastal Fest ex Umbreon 092 master ball')
assert.deepEqual(jpPlan, { query: 'Terastal Fest ex Umbreon 092', printing: 'master-ball', lang: 'ja' })
assert.deepEqual(lightEngine.search(jpPlan.query, { type: 'card', lang: jpPlan.lang }).results.map(hit => hit.id), ['SV8a-092'])

const realFetch = globalThis.fetch
try {
  globalThis.fetch = async path => {
    assert.ok(path === '/jp-index.json' || path === '/jp-prices.json', path)
    return new Response(JSON.stringify(json(path.slice(1))))
  }
  const masterBall = await hydratePokemonSearchHit(data.byId.get('SV8a-092'), { printing: 'master-ball' })
  assert.equal(masterBall.id, 'SV8a-092')
  assert.equal(masterBall.priceVariant, 'masterball')
  assert.equal(masterBall.price, local.jpPriceAsset.variants['sv8a-92'].masterball)
  assert.equal(masterBall.priceStamp, local.jpPriceAsset.stamp)
} finally {
  globalThis.fetch = realFetch
}
const partial = await loadPokemonSearchCatalog({
  namesSnapshot: local.namesSnapshot, extrasSnapshot: null, enSets: null, jpSets: null,
  fetchJson: async path => { assert.equal(path, '/jp-index.json'); throw new Error('offline') },
})
assert.equal(partial.coverage.ja, 0)
assert.equal(partial.coverage.en, data.coverage.en)
const waitStart = Date.now()
const withSlowMetadata = await loadPokemonSearchCatalog({
  namesSnapshot: local.namesSnapshot, extrasSnapshot: local.extrasSnapshot, jpSnapshot: local.jpSnapshot,
  fetchJson: async path => {
    assert.match(path, /\/catalog\/pokemon(?:-ja)?\/sets\.json$/)
    return new Promise(() => {})
  },
})
assert.ok(Date.now() - waitStart < 2000, 'slow optional metadata must not stall the search index')
assert.ok(withSlowMetadata.coverage.en > 10000 && withSlowMetadata.coverage.ja > 10000)
assert.equal(withSlowMetadata.coverage.enMetadata, 0)
assert.equal(withSlowMetadata.coverage.jpMetadata, 0)
console.log('PASS production asset adapter, exact EN and JP meta, duplicate SKU fences, finish quote and missing partition')
