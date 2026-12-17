import assert from 'node:assert/strict'
import { lookupSlabGuide, refreshSlabGuide } from '../../src/services/priceServer.js'
import { guidePriceUpdate, manualSlabValue, matchGradedGuide, parseGradedGuideRef } from '../../src/utils/gradedGuide.js'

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

const fetched = []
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
  if (params.has('path')) assert.equal(params.get('path'), path)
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
assert.deepEqual(manualSlabValue(0), { currentValue: 0, pcGuidePath: null, pcProductId: null, lastPriceUpdate: null })
assert.ok(!fetched.some(r => r.includes('id=5770000')))
console.log('PASS strict pinned slab guide, unavailable search, wrong printing, missing grade, $0, and manual opt-out')
