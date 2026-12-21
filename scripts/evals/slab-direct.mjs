import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { discoverSlabGuide, refreshSlabGuide, lookupSlabGuide } from '../../src/services/priceServer.js'
import { directSlabGuideRef, guidePriceUpdate, findSlabGuideQuery, matchGradedGuide } from '../../src/utils/gradedGuide.js'
import { retryFirstEditionPokemonSlab } from '../../src/utils/slabSearch.js'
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
  return guides.has(path) ? Response.json(guides.get(path)) : new Response('', { status: 404 })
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
const first = { game: 'pokemon', _lang: 'en', id: 'x-lugia-demo', number: '9', name: 'Lugia',
  price: 25, priceVariant: 'unlimitedHolofoil', _raw: { tcgplayer: { prices: { '1stEditionHolofoil': {} } } } }
const unlimited = { ...first, id: 'x-unlimited-demo', _raw: null }
const japanese = { ...first, id: 'x-japanese-demo', _lang: 'ja' }
let calls = 0
const catalog = async (term, options) => {
  calls++
  assert.equal(term, 'Lugia Neo Genesis')
  assert.deepEqual(options.providers, ['pokemon'])
  return { cards: [first, unlimited, japanese], sealed: [], understood: [] }
}
for (const spelling of ['1st Edition', 'first-edition']) {
  const result = await retryFirstEditionPokemonSlab('Lugia Neo Genesis ' + spelling, catalog)
  assert.equal(result.cards.length, 1)
  assert.equal(result.cards[0].id, first.id)
  assert.equal(result.cards[0].priceVariant, '1stEditionHolofoil')
  assert.equal(result.cards[0].price, null)
}
assert.equal(await retryFirstEditionPokemonSlab('Lugia Neo Genesis', catalog), null)
assert.equal(await retryFirstEditionPokemonSlab('Lugia Neo Genesis 1st Edition', catalog, { providers: ['yugioh'] }), null)
assert.equal(calls, 2)
console.log('PASS', samples.length, 'printings,', hits, 'graded quotes + refreshes,', missing, 'unavailable kept empty')
