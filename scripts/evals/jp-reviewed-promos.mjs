import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { reviewedJpPromoAt, reviewedJpPromoById } from '../../src/services/tcg/jpReviewedPromos.js'
import { adaptPokemonCatalog, hydratePokemonSearchHit } from '../../src/services/searchRollout/pokemon.js'
import { searchJapanese } from '../../src/services/jpSearch.js'
import { getJapaneseCardDetail, getJapaneseCatalogCard, getMarketPrice, getRefreshMarketPrice, getAllVariants } from '../../src/services/pokemonApi.js'
import { fetchPriceHistory, resolveHistoryKey } from '../../src/services/priceHistory.js'

const raw = file => readFileSync(new URL('../../' + file, import.meta.url), 'utf8')
const json = file => JSON.parse(raw(file))
const manifest = json('src/data/jp-reviewed-promos.json')
const snapshot = json('public/jp-index.json')
const guides = json('public/jp-prices.json')
// Refreshed guides naturally gain/lose number-keyed prices. Seed a
// conflicting quote for every reviewed printing rather than counting how many
// happened to have one in a particular daily snapshot.
for (const [setId, number] of manifest.rows) {
  const key = (setId + '-' + Number(number)).toLowerCase()
  guides.prices[key] ??= 99.99
  guides.variants[key] = { normal: 88.88, ...guides.variants[key] }
}
const calls = []
const assets = { '/jp-index.json': raw('public/jp-index.json'), '/jp-prices.json': JSON.stringify(guides) }
globalThis.fetch = async path => {
  calls.push(String(path))
  if (!Object.hasOwn(assets, path)) throw new Error('Unexpected network request: ' + path)
  return new Response(assets[path], { headers: { 'content-type': 'application/json' } })
}
const setIds = new Set(manifest.rows.map(row => row[0]))
const rows = { byId: new Map() }
Object.assign(rows, adaptPokemonCatalog({ jpSnapshot: snapshot, jpPriceAsset: guides }))
assert.equal(setIds.size, 2)
const nameQuery = name => name.replace(/\s+-\s+\d+\/(?:M|SV)-P\s*/i, ' ').replace(/[()]/g, '').trim()
for (const [setId, number, label, pid] of manifest.rows) {
  const id = setId + '-' + number
  const sku = String(pid)
  const match = card => card.id === id && card._lang === 'ja' && card.tcgplayerId === sku
  const guideKey = (setId + '-' + Number(number)).toLowerCase()
  assert.ok(Object.hasOwn(guides.prices, guideKey) && Object.hasOwn(guides.variants, guideKey))
  assert.equal(reviewedJpPromoAt(setId, number).sku, sku)
  assert.equal(reviewedJpPromoById(id).name, label)
  const direct = await searchJapanese(nameQuery(label), { limit: 30 })
  const card = direct.find(match)
  assert(card, id + ' must be discoverable by name')
  assert.equal(card.price, null)
  assert.equal(card.priceStamp, null)
  assert.match(card.image, new RegExp('/' + sku + '_200w\\.jpg$'))
  const raw = await getJapaneseCatalogCard(id)
  assert(match(raw))
  assert.match(raw.images.small, new RegExp('/' + sku + '_200w\\.jpg$'))
  assert.equal(raw._exactJpPrices, false)
  assert.equal(getMarketPrice(raw), null)
  assert.equal(getRefreshMarketPrice(raw), null)
  assert.deepEqual(getAllVariants(raw), [])
  assert(match(await getJapaneseCardDetail(id)))
  const plan = rows.byId.get(id)
  assert.deepEqual(plan.variantKeys, [])
  const hydrated = await hydratePokemonSearchHit(plan)
  assert(match(hydrated))
  assert.equal(hydrated.price, null)
  assert.equal(hydrated.priceVariant, null)
  assert.equal(await hydratePokemonSearchHit(plan, { printing: 'normal' }), null)
  assert.equal(resolveHistoryKey({ game: 'pokemon', setId, number, lang: 'ja', tcgplayerId: sku }), null)
  const history = await fetchPriceHistory({ game: 'pokemon', setId, number, lang: 'ja', tcgplayerId: sku })
  assert(!history || !Object.keys(history).length)
}
for (const [id, pid] of [['Spritzee', '714049'], ['Basic Water Energy', '']]) {
  const matching = await searchJapanese(id, {
    ...(pid ? { setIds: ['M-P'], number: '090' } : { setIds: ['MC'], number: 'WAT' }),
  })
  assert.deepEqual(matching, [])
}
const old = await getJapaneseCatalogCard('sGG-020')
assert.equal(old.tcgplayerId, '593931')
assert.equal(getMarketPrice(old), null)
const oldPriced = await getJapaneseCatalogCard('SV8a-217')
assert.equal(oldPriced.tcgplayerId, '602681')
assert.ok(getMarketPrice(oldPriced)?.price > 0)
assert.deepEqual(resolveHistoryKey({ game: 'pokemon', setId: 'SV8a', number: '217', lang: 'ja' }),
  { game: 'pokemon-ja', setKey: 'sv8a', cardKey: '217' })
assert.ok(calls.every(path => Object.hasOwn(assets, path)), JSON.stringify(calls))
console.log('PASS exact Japanese promo identities reject number-only quote collisions; old JP coverage and negatives preserved')

const genericBrowseCard = {
  id: 'SV-P-138', localId: '138', name: 'Coordinate-only provider title',
  image: 'https://assets.tcgdex.net/ja/SV/SV-P/138',
}
const variantBrowseCard = {
  id: 'SV-P-138-variant', localId: '138', name: 'Another source printing',
  image: 'https://assets.tcgdex.net/ja/SV/SV-P/variant',
}
for (const [mode, indexed] of [['provider', true], ['dataset', true], ['lone-variant', true], ['missing-index-record', false]]) {
  const module = await import('../../src/services/pokemonApi.js?reviewedPromoBrowse=' + mode)
  const originals = mode === 'lone-variant' ? [variantBrowseCard] : [genericBrowseCard, variantBrowseCard]
  globalThis.fetch = async input => {
    const url = String(input)
    const reply = (body, status = 200) => new Response(body, { status, headers: { 'Content-Type':'application/json' } })
    if (url === '/jp-index.json') return reply(indexed ? assets[url] :
      JSON.stringify({ ...snapshot, cards: snapshot.cards.filter(row => row[4] !== 587887) }))
    if (url === '/jp-prices.json') return reply(assets[url])
    if (url === 'https://api.tcgdex.net/v2/ja/sets/SV-P') {
      return mode === 'dataset' ? reply('', 404) : reply(JSON.stringify({ name: 'Promo Cards', cards: originals }))
    }
    if (url === 'https://raw.githubusercontent.com/novaoc/rarebox-data/main/catalog/pokemon-ja/sets/SV-P.json') {
      assert.equal(mode, 'dataset', url)
      return reply(JSON.stringify(originals.map(row => ({ id: row.id, name: row.name, number: row.localId,
        set: { id: 'SV-P', name: 'Promo Cards' }, image: row.image + '/low.webp', _lang: 'ja' }))))
    }
    throw new Error('Unexpected Browse request: ' + url)
  }
  const browse = await module.getJapaneseCardsBySet('SV-P', 1, 400)
  const exact = browse.data.filter(row => row.tcgplayerId === '587887')
  assert.equal(exact.length, indexed ? 1 : 0, mode)
  if (indexed) {
    const hit = exact[0]
    assert.match(hit.name, /^Float Stone.*Extra Battle Day/)
    assert.equal(hit.id, 'SV-P-138')
    assert.equal(hit.number, '138')
    assert.equal(hit.images.small, 'https://tcgplayer-cdn.tcgplayer.com/product/587887_200w.jpg')
    assert.equal(hit._reviewedJpPromo, true)
    assert.equal(hit._lang, 'ja')
    assert.equal(module.getMarketPrice(hit), null)
  } else {
    const unsafe = browse.data.find(row => row.id === 'SV-P-138')
    assert.equal(unsafe.name, 'Coordinate-only provider title')
    assert.equal(unsafe._reviewedJpPromo, undefined)
    assert.equal(unsafe.tcgplayerId, undefined)
    assert.equal(module.getMarketPrice(unsafe), null)
    assert.equal(await module.getJapaneseCardDetail('SV-P-138'), null)
  }
  const alternate = browse.data.find(row => row.id === 'SV-P-138-variant')
  assert.equal(alternate.name, 'Another source printing')
  assert.match(alternate.images.small, /\/variant\/low\.webp$/)
  assert.equal(alternate._reviewedJpPromo, undefined)
  assert.equal(alternate.tcgplayerId, undefined)
  assert.equal(module.getMarketPrice(alternate), null)
  const unpadded = await module.getJapaneseCardDetail('M-P-1')
  assert.equal((await module.getJapaneseCardDetail('m-p-01')).id, 'M-P-001')
  assert.equal(unpadded.id, 'M-P-001')
  assert.equal(unpadded.tcgplayerId, '649575')
  assert.equal(module.getMarketPrice(unpadded), null)
}
console.log('PASS both Browse paths use canonical name/art/SKU, alternate same-number IDs stay unverified, missing source and unpadded-ID cases')
