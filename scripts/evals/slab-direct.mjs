import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { discoverSlabGuide, refreshSlabGuide, lookupSlabGuide } from '../../src/services/priceServer.js'
import { directSlabGuideRef, guidePriceUpdate, findSlabGuideQuery, matchGradedGuide } from '../../src/utils/gradedGuide.js'
import { catalogListing, listingToShelfItem, boothSearchRowKey } from '../../src/utils/boothInventory.js'
import { catalogSlab, searchSlabCatalog } from '../../src/utils/slabSearch.js'
import { gradesByCompany } from '../../src/utils/slabGrades.js'

const samples = [
  ['pokemon', 'Charizard ex', 'Obsidian Flames', '223', 'pokemon-obsidian-flames/charizard-ex-223'],
  ['pokemon', 'Umbreon ex', 'Terastal Festival ex', '217', 'pokemon-japanese-terastal-festival/umbreon-ex-217', 'normal', 'ja'],
  ['pokemon', 'Pikachu', 'Pokémon Card 151', '025', 'pokemon-japanese-scarlet-&-violet-151/pikachu-master-ball-25', 'masterball', 'ja'],
  ['one-piece', 'Roronoa Zoro (001) (Parallel)', 'Romance Dawn', 'OP01-001', 'one-piece-romance-dawn/roronoa-zoro-alternate-art-op01-001'],
  ['one-piece', 'Shanks (Parallel) (Manga) (Alternate Art)', 'Romance Dawn', 'OP01-120', 'one-piece-romance-dawn/shanks-manga-alternate-art-op01-120'],
  ['riftbound', 'Ahri - Nine-Tailed Fox (Signature)', 'Origins', '303', 'riftbound-origins/ahri-nine-tailed-fox-signature-303', 'foil'],
  ['mtg', 'Orcish Bowmasters', 'The Lord of the Rings: Tales of Middle-earth', '103', 'magic-lord-of-the-rings/orcish-bowmasters-103', 'normal'],
  ['yugioh', 'Blue-Eyes White Dragon', '2016 Mega-Tins', 'CT13-EN008', 'yugioh-2016-mega-tins/blue-eyes-white-dragon-ct13-en008'],
  ['yugioh', 'Dark Magician', '2016 Mega-Tins', 'CT13-EN003', 'yugioh-2016-mega-tins/dark-magician-ct13-en003'],
  ...[139, 140, 141, 142].map(n =>
    ['pokemon', 'Pikachu V-UNION', 'SWSH Black Star Promos', 'SWSH' + n,
      'pokemon-celebrations/pikachu-v-union-swsh' + n, 'holofoil']),
  ['pokemon', 'Mew ex', 'Paldean Fates', '232/091', 'pokemon-paldean-fates/mew-ex-232', 'holofoil'],
  ['pokemon', 'Gengar VMAX (JP)', 'Gengar VMAX High-Class Deck', '020', 'pokemon-japanese-gengar-vmax-high-class/gengar-vmax-20', 'normal', 'ja'],
  ['one-piece', 'Shanks', 'Romance Dawn', 'OP01-120', 'one-piece-romance-dawn/shanks-op01-120'],
  ['one-piece', 'Shanks', 'Romance Dawn', 'OP01-120', 'one-piece-japanese-romance-dawn/shanks-op01-120', 'normal', 'ja'],
  ['one-piece', 'Roronoa Zoro (001)', 'OP-01', 'OP01-001', 'one-piece-romance-dawn/roronoa-zoro-op01-001'],
  ['yugioh', 'Blue-Eyes White Dragon', 'Legend of Blue Eyes White Dragon', 'LOB-001', 'yugioh-legend-of-blue-eyes-white-dragon/blue-eyes-white-dragon-1st-edition-lob-001', '1stEditionHolofoil'],
  ['yugioh', 'Dark Magician', 'Legend of Blue Eyes White Dragon', 'LOB-005', 'yugioh-legend-of-blue-eyes-white-dragon/dark-magician-lob-005'],
  ['mtg', 'The One Ring', 'The Lord of the Rings: Tales of Middle-earth', '246', 'magic-lord-of-the-rings/the-one-ring-foil-246', 'foil'],
  ['mtg', 'The One Ring', 'The Lord of the Rings: Tales of Middle-earth', '246', 'magic-lord-of-the-rings/the-one-ring-246', 'normal'],
  ['lorcana', 'Elsa — Spirit of Winter', 'The First Chapter', '207', 'lorcana-first-chapter/elsa-spirit-of-winter-207', 'foil'],
  ['lorcana', 'Mickey Mouse — Wayward Sorcerer', 'The First Chapter', '208', 'lorcana-first-chapter/mickey-mouse-wayward-sorcerer-208', 'foil'],
  ['riftbound', 'Ahri - Nine-Tailed Fox (Overnumbered)', 'Origins', '303', 'riftbound-origins/ahri-nine-tailed-fox-303', 'foil'],
  ['riftbound', 'Jinx - Loose Cannon (Overnumbered)', 'Origins', '301', 'riftbound-origins/jinx-loose-cannon-301', 'foil'],
]
const tens = { PSA: 'psa10', CGC: 'cgc10', 'CGC Pristine': 'cgc10_pristine', BGS: 'bgs10',
  'BGS Black': 'bgs10_black', ACE: 'ace10', SGC: 'sgc10', TAG: 'tag10' }
const keys = [...Object.values(tens), ...Array.from({ length: 9 }, (_, i) => 'grade' + (i + 1)), 'grade9_5']
const prices = Object.fromEntries(keys.map((key, i) => [key, i + 1]))
let searches = 0, requests = 0, hits = 0, missing = 0
const guides = new Map()
globalThis.fetch = async url => {
  if (url.startsWith('https://www.pricecharting.com/search-products')) {
    searches++
    return new Response('', { status: 403 })
  }
  requests++
  const path = new URL(url, 'https://rarebox.io').searchParams.get('path')
  const id = new URL(url, 'https://rarebox.io').searchParams.get('id')
  return guides.has(id || path) ? Response.json(guides.get(id || path)) : new Response('', { status: 404 })
}
// Simulate a provider challenge first. Its cooldown must never block direct lookup.
const defaults = { type: 'graded', grade: '10', gradingCompany: 'PSA' }
const base = { ...defaults, game: 'pokemon', name: 'Missing', setName: 'Test', number: '1' }
assert.equal(await discoverSlabGuide(base), null)
assert.equal(searches, 1)
for (const [game, name, setName, number, slug, priceVariant, _lang] of samples) {
  const slab = { ...defaults, game, cardData: { name, set: { name: setName }, number }, priceVariant, _lang }
  const path = '/game/' + slug
  assert.deepEqual(directSlabGuideRef(slab), { path }, name)
  // Optionally replay saved production JSON without a network dependency in CI.
  const data = process.env.SLAB_RESPONSES
    ? JSON.parse(readFileSync(process.env.SLAB_RESPONSES + '/' + slug.replace('/', '_'), 'utf8'))
    : { product_url: 'https://www.pricecharting.com' + path, prices: { ungraded: 999, ...prices } }
  guides.set(path, data)
  const before = requests
  await Promise.all(['PSA', 'CGC'].map(gradingCompany => discoverSlabGuide({ ...slab, gradingCompany })))
  assert.equal(requests, before + 1, 'concurrent graders share a guide')
  for (const [gradingCompany, grades] of Object.entries(gradesByCompany)) {
    for (const grade of grades) {
      const item = { ...slab, gradingCompany, grade }
      const key = grade === '10' ? tens[gradingCompany] : 'grade' + grade.replace('.', '_')
      const quote = await discoverSlabGuide(item)
      if (data.prices[key] == null) {
        assert.equal(quote, null)
        missing++
        continue
      }
      assert.equal(quote?.price, data.prices[key], name + ' ' + key)
      assert.equal(quote.grade, key)
      const pinned = { ...item, ...guidePriceUpdate(quote) }
      assert.equal(pinned.pcGuidePath, path)
      assert.equal((await refreshSlabGuide(pinned)).price, data.prices[key])
      hits++
    }
  }
  assert.equal((await lookupSlabGuide(slab, findSlabGuideQuery(slab))).price, data.prices.psa10)
  assert.equal(requests, before + 1)
}
assert.equal(searches, 1)
assert.equal(directSlabGuideRef({ ...base, _lang: 'fr' }), null)
assert.equal(directSlabGuideRef({ ...base, setName: 'Japanese Test' }), null)
assert.equal(directSlabGuideRef({ ...base, _lang: 'en', cardData: { _lang: 'ja' } }), null)
assert.equal(directSlabGuideRef({ ...base, priceVariant: 'unknown' }), null)
for (const number of [139, 140, 141, 142]) {
  const printing = { ...defaults, game: 'pokemon', _lang: 'en', name: 'Pikachu V-UNION',
    setName: 'SWSH Black Star Promos', number: 'SWSH' + number, priceVariant: 'holofoil' }
  const url = 'https://www.pricecharting.com/game/pokemon-celebrations/pikachu-v-union-swsh'
  assert.equal(matchGradedGuide(printing, url + number), true)
  assert.equal(matchGradedGuide(printing, url + (number === 142 ? 139 : number + 1)), false)
  assert.equal(matchGradedGuide(printing, 'https://www.pricecharting.com/game/pokemon-promo/pikachu-v-union-set'), false)
  assert.equal(matchGradedGuide({ ...printing, _lang: 'ja' }, url + number), false)
  assert.equal(matchGradedGuide({ ...printing, priceVariant: 'reverseHolofoil' }, url + number), false)
}
// The catalog can return its default finish for either wording. The
// requested English edition must be selected before consulting a guide.
const first = '1stEditionHolofoil', unlimited = 'unlimitedHolofoil'
const lugia = { id: 'neo1-9', game: 'pokemon', set: 'Neo Genesis', number: '9', name: 'Lugia', _lang: 'en',
  priceVariant: first, price: 95, priceStamp: 'yesterday',
  _raw: { id: 'neo1-9', _exactEnPrices: true, tcgplayer: { prices: { [first]: {}, [unlimited]: {} } } } }
const baseTerm = 'Lugia Neo Genesis #9'
const result = cards => ({ cards, sealed: [], understood: [], total: cards.length })
const neighbor = { ...lugia, id: 'neo1-10', number: '10', _raw: { ...lugia._raw, id: 'neo1-10' } }
const japanese = { ...lugia, _lang: 'ja' }
const catalog = async (query, options) => {
  if (options.providers?.includes('pokemon')) assert.equal(query, baseTerm)
  return result([neighbor, japanese, lugia])
}
for (const [qualifier, variant] of [['1st Edition', first], ['first-edition', first], ['unlimited', unlimited],
  ['unlimited edition holofoil', unlimited]]) {
  const found = await searchSlabCatalog(baseTerm + ' ' + qualifier, catalog)
  assert.deepEqual(found.cards.map(c => [c.id, c.priceVariant, c.price, c.priceStamp]), [['neo1-9', variant, null, null]])
}
const unqualified = await searchSlabCatalog(baseTerm, async () => result([lugia]))
assert.deepEqual(unqualified.cards.map(c => c.priceVariant).sort(), [first, unlimited].sort())
for (const qualifier of ['unlimited non-holo', 'unlimited reverse holo', 'unlimited master ball', 'unlimited 1st Edition', 'JP unlimited']) {
  assert.deepEqual((await searchSlabCatalog(baseTerm + ' ' + qualifier, catalog)).cards, [])
}
for (const only of ['initial', 'base']) {
  const found = await searchSlabCatalog(baseTerm + ' unlimited', async q =>
    result((q === baseTerm) === (only === 'base') ? [lugia] : []))
  assert.deepEqual(found.cards.map(c => c.priceVariant), [unlimited])
}
for (const badTerm of [baseTerm, baseTerm + ' unlimited']) {
  const found = await searchSlabCatalog(baseTerm + ' unlimited', async q => {
    if (q === badTerm) throw new Error('provider offline')
    return result([lugia])
  })
  assert.deepEqual(found.cards.map(c => c.priceVariant), [unlimited])
}
const firstOnly = { ...lugia, _raw: { ...lugia._raw, tcgplayer: { prices: { [first]: {} } } } }
assert.deepEqual((await searchSlabCatalog(baseTerm + ' unlimited', async () => result([firstOnly]))).cards, [])
const magic = { id: '2ed-233', game: 'mtg', set: 'Unlimited Edition', name: 'Black Lotus' }
assert.deepEqual((await searchSlabCatalog('Black Lotus Unlimited', async (q, opts) =>
  result(opts.providers ? [] : [magic]))).cards, [magic])
const ygo = { id: 'lob-001', game: 'yugioh', priceVariant: first }
assert.deepEqual((await searchSlabCatalog('Blue Eyes 1st edition', async q => {
  assert.equal(q, 'Blue Eyes 1st edition')
  return result([ygo])
}, { providers: ['yugioh'] })).cards, [ygo])

const stored = []
for (const [variant, productId, slug, psa10] of [
  [first, '2324884', 'lugia-1st-edition-9', 378200],
  [unlimited, '762330', 'lugia-9', 32100],
]) {
  const path = '/game/pokemon-neo-genesis/' + slug
  const url = 'https://www.pricecharting.com' + path
  const slab = { ...catalogSlab({ ...lugia, priceVariant: variant },
    { game: 'pokemon', setId: 'neo1', setName: 'Neo Genesis', number: '9', lang: 'en' }), ...defaults }
  const data = { product_url: url, prices: { psa10, grade9: 123 } }
  guides.set(productId, data)
  assert.deepEqual(directSlabGuideRef(slab), { path })
  const quote = await discoverSlabGuide(slab)
  assert.deepEqual([quote.price, quote.grade, quote.product_id, quote.product_path], [psa10, 'psa10', productId, path])
  assert.equal(await discoverSlabGuide({ ...slab, gradingCompany: 'TAG' }), null)
  assert.equal(matchGradedGuide({ ...slab, priceVariant: variant === first ? unlimited : first }, url), false)
  assert.equal(matchGradedGuide({ ...slab, priceVariant: variant.replace('Holofoil', 'Normal') }, url), false)
  const product = { ...slab, id: lugia.id, set: slab.setName, catalogSlab: true, graded: true,
    selectedGrade: { gradingCompany: 'PSA', grade: '10' } }
  const listing = catalogListing({ ...product, price: quote.price, pcProductId: quote.product_id,
    pcGuidePath: quote.product_path, slabPriceMode: 'guide' })
  const saved = listingToShelfItem(listing)
  assert.deepEqual([saved.cardId, saved.priceVariant, saved.pcProductId, saved.pcGuidePath, saved.currentValue],
    [lugia.id, variant, productId, path, psa10])
  assert.equal((await refreshSlabGuide(saved)).price, psa10)
  await assert.rejects(refreshSlabGuide({ ...saved, priceVariant: variant === first ? unlimited : first }), /wrong_printing/)
  stored.push(boothSearchRowKey(product))
}
assert.equal(new Set(stored).size, 2)
console.log('PASS both Lugia editions, catalog retries, grade identity, Booth save and pinned refresh')
console.log('PASS', samples.length, 'printings,', hits, 'graded quotes + refreshes,', missing, 'unavailable kept empty')
