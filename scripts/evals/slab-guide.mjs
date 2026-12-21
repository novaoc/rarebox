import assert from 'node:assert/strict'
import { discoverSlabGuide, lookupSlabGuide, refreshSlabGuide } from '../../src/services/priceServer.js'
import { canFindAutomaticSlabGuide, guidePriceUpdate, manualSlabValue, matchGradedGuide, parseGradedGuideRef, verifiedSlabGuideRef } from '../../src/utils/gradedGuide.js'

import { connectAutomaticSlabGuide } from '../../src/utils/autoSlabTracking.js'

const path = '/game/pokemon-scarlet-&-violet-151/charizard-ex-199'
const url = 'https://www.pricecharting.com' + path
const id = '5809582'
const slab = { type: 'graded', gradingCompany: 'PSA', grade: '10', game: 'pokemon',
  cardData: { name: 'Charizard ex', number: '199/165', set: { id: 'sv3pt5', name: 'Scarlet & Violet—151' } } }

assert.deepEqual(parseGradedGuideRef(url + '?ref=test'), { path })
assert.deepEqual(parseGradedGuideRef(id), { id })
assert.deepEqual(parseGradedGuideRef('https://www.pricecharting.com/game/' + id), { id })
for (const source of ['https://evil.invalid' + path, 'javascript:alert(1)', 'http://www.pricecharting.com' + path,
  'https://www.pricecharting.com:8080' + path, '123456789012345678901', 'https://www.pricecharting.com/game/a/b%2f..',
  'https://www.pricecharting.com@evil.invalid' + path]) {
  assert.equal(parseGradedGuideRef(source), null, source)
}
assert.equal(matchGradedGuide(slab, url), true)
assert.equal(matchGradedGuide({ ...slab, _lang: 'ja' }, url), false, 'never substitute English for JP')
assert.equal(matchGradedGuide(slab, url.replace('-199', '-223')), false)
assert.equal(matchGradedGuide(slab, url.replace('violet-151', 'violet-base-set')), false)
assert.equal(matchGradedGuide(slab, url.replace('-199', '-reverse-holo-199')), false)
assert.equal(matchGradedGuide({ ...slab, priceVariant: 'reverseHolofoil' }, url), false)
assert.equal(matchGradedGuide({ ...slab, priceVariant: 'reverseHolofoil' }, url.replace('-199', '-reverse-holo-199')), true)
const rb = { type: 'graded', game: 'riftbound', name: 'Ahri (Signature)', setName: 'Origin', number: '299' }
assert.ok(matchGradedGuide(rb, 'https://www.pricecharting.com/game/riftbound-origins/ahri-signature-299'))
assert.equal(matchGradedGuide(rb, 'https://www.pricecharting.com/game/riftbound-origins/ahri-299'), false)
assert.equal(matchGradedGuide({ ...rb, number: '' }, 'https://www.pricecharting.com/game/riftbound-origins/ahri-signature-299'), false)

const gengarPath = '/game/pokemon-fusion-strike/gengar-vmax-271'
const gengar = { id: 'old-lot', type: 'graded', gradingCompany: 'PSA', grade: '9', game: 'pokemon',
  cardId: 'swsh8-271', cardData: { name: 'Gengar VMAX', number: '271/264', set: { id: 'swsh8', name: 'Fusion Strike' } } }
assert.deepEqual(verifiedSlabGuideRef(gengar), { id: '2771297', path: gengarPath })
assert.equal(verifiedSlabGuideRef({ ...gengar, _lang: 'ja' }), null)
assert.equal(verifiedSlabGuideRef({ ...gengar, cardData: { ...gengar.cardData, number: '157/264' } }), null)
assert.equal(canFindAutomaticSlabGuide({ ...gengar, currentValue: 0 }), false)
assert.equal(canFindAutomaticSlabGuide({ ...gengar, grade: '' }), false)
assert.equal(canFindAutomaticSlabGuide({ ...gengar, ...manualSlabValue(null) }), false)

const fetched = []
let releaseGengar
const delayedGengar = new Promise(resolve => { releaseGengar = resolve })
globalThis.fetch = async function (request) {
  fetched.push(String(request))
  if (String(request).startsWith('https://www.pricecharting.com/search-products')) {
    const term = new URL(request).searchParams.get('q')
    if (term === 'blocked') return new Response('blocked', { status: 403 })
    const good = { id, consoleName: 'Pokemon Scarlet & Violet 151', productName: 'Charizard ex #199', price2: 4000 }
    const other = { id: '5770000', consoleName: 'Pokemon Obsidian Flames', productName: 'Charizard ex #223', price2: 9000 }
    return Response.json(term === 'ambiguous' ? [good, { ...good, id: '1234' }] : [other, good])
  }
  const params = new URL(request, 'https://rarebox.io').searchParams
  if (params.get('path') === '/game/pokemon-fusion-strike/gengar-vmax-157') return new Response('', { status: 404 })
  if (params.has('path')) assert.equal(params.get('path'), path)
  if (params.get('id') === '2771297') {
    await delayedGengar
    return Response.json({ product_url: 'https://www.pricecharting.com' + gengarPath,
      prices: { ungraded: 720, grade9: 889, psa10: 2025 } })
  }
  const product_url = params.get('id') === '444' ? url.replace('-199', '-223') : url
  return Response.json({ product_url, prices: { ungraded: 287.64, psa10: 1055.70, grade9_5: 0 } })
}
await assert.rejects(() => lookupSlabGuide(slab, 'blocked'), /search_unavailable/)
await assert.rejects(() => lookupSlabGuide(slab, 'ambiguous'), /ambiguous_printing/)
await assert.rejects(() => lookupSlabGuide(slab, '444'), /wrong_printing/)
await assert.rejects(() => lookupSlabGuide({ ...slab, grade: '8' }, id), /no_graded_data/)
await assert.rejects(() => lookupSlabGuide({ ...rb, number: '' }, id), /missing_number/)
assert.equal((await lookupSlabGuide(slab, 'exact')).product_id, id)
const quote = await lookupSlabGuide(slab, url)
assert.equal(quote.price, 1055.7)
assert.equal(quote.product_path, path)
assert.equal((await lookupSlabGuide({ ...slab, grade: '9.5', gradingCompany: 'BGS' }, url)).price, 0)
const beforeRefresh = fetched.length
assert.equal(await refreshSlabGuide(slab), null)
assert.equal(fetched.length, beforeRefresh, 'unlinked never searches')
assert.equal((await refreshSlabGuide({ ...slab, ...guidePriceUpdate(quote) })).price, 1055.7)
assert.deepEqual(manualSlabValue(0), { slabPriceMode: 'manual', currentValue: 0, pcGuidePath: null, pcProductId: null, lastPriceUpdate: null })
assert.ok(!fetched.some(r => r.includes('id=5770000')))
console.log('PASS strict pinned slab guide, unavailable search, wrong printing, missing grade, $0, and manual opt-out')

const numLookups = () => fetched.filter(r => r.endsWith('id=2771297')).length
const store = {
  portfolios: [{ id: 'one', items: [{ ...gengar }, { ...gengar, id: 'new-lot' }] }],
  updateItem(shelfId, id, fields) {
    const shelf = this.portfolios.find(s => s.id === shelfId)
    shelf.items = shelf.items.map(item => item.id === id ? { ...item, ...fields } : item)
  },
}
const old = connectAutomaticSlabGuide(store, 'one', store.portfolios[0].items[0])
const added = connectAutomaticSlabGuide(store, 'one', store.portfolios[0].items[1])
assert.equal(numLookups(), 1, 'same exact item/grade dedupes requests')
store.updateItem('one', 'new-lot', manualSlabValue(0))
releaseGengar()
assert.equal(await old, true)
assert.equal(await added, false, 'a quote arriving after a manual override is ignored')
assert.equal(store.portfolios[0].items[0].currentValue, 889, 'selected grade 9, not raw or PSA 10')
assert.equal(store.portfolios[0].items[0].pcProductId, '2771297')
assert.equal(store.portfolios[0].items[1].currentValue, 0)
assert.equal(await discoverSlabGuide({ ...gengar, ...manualSlabValue(null) }), null)
assert.equal(numLookups(), 1, 'explicit manual unknown does not retry')
const beforeMiss = fetched.length
const unmapped = { ...gengar, cardId: 'swsh8-157', cardData: { ...gengar.cardData, number: '157' } }
assert.equal(await discoverSlabGuide(unmapped), null)
assert.equal(await discoverSlabGuide(unmapped), null)
assert.equal(fetched.length, beforeMiss + 2, 'one direct attempt and one search per cooldown')
console.log('PASS automatic Gengar for legacy unknown, exact verified EN identity, cooldown, dedupe and manual race protection')
