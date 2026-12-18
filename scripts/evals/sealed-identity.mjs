import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { matchLegacySealedIdentity, resolveLegacySealedIdentity } from '../../src/services/sealedIdentity.js'
import { fetchSealedHistory } from '../../src/services/sealedHistory.js'

const fixture = async resource => JSON.parse(await readFile(new URL('../../public' + resource, import.meta.url), 'utf8'))
const card = (name = 'Surging Sparks Booster Box', setName = 'Surging Sparks', extra = {}) =>
  ({ type: 'sealed', game: 'pokemon', name, setName, sealedType: 'booster_box', ...extra })
const files = { pokemon: 'en', 'pokemon-jp': 'ja' }
const catalog = (await Promise.all(Object.entries(files).map(async ([file, lang]) => {
  const doc = await fixture('/sealed-index/' + file + '.json')
  return doc.rows.map(([id, name, set, upc]) => ({ id: String(id), game: 'pokemon', lang, name, set, upc }))
}))).flat()
const pick = item => matchLegacySealedIdentity(item, catalog)

const box = pick(card())
const case_ = pick(card('Surging Sparks Booster Box Case'))
assert.deepEqual(box, { sku: '565606', game: 'pokemon', lang: 'en', method: 'exact-name-and-set' })
assert.deepEqual(case_, { sku: '580708', game: 'pokemon', lang: 'en', method: 'exact-name-and-set' })
assert.equal(pick(card('Surging Sparks Booster Pack', 'Evolving Skies')), null)
assert.equal(pick(card('Surging Sparks Booster Box Case (6 Boxes)')), null)
assert.equal(pick(card('Surging Sparks Booster Box', '')), null)
assert.equal(pick(card('Booster Box')), null)
assert.equal(pick(card(undefined, 'SWSH07: Surging Sparks')), null)
assert.equal(pick(card(undefined, 'SV09: Surging Sparks')), null)
assert.equal(pick(card('', '', { pcUrl: 'https://www.pricecharting.com/game/565606' })), null)
assert.equal(pick(card('', '', { cardId: '565606', currentValue: 305, purchasePrice: 234 })), null)
assert.equal(pick(card(undefined, undefined, { tcgplayerId: '580708' })), null, 'never replace pinned identity')
assert.equal(pick(card(undefined, undefined, { type: 'graded' })), null)

const upc = pick(card(undefined, undefined, { _lang: 'en', upc: '0820650423123' }))
assert.equal(upc?.sku, '565606')
assert.equal(upc?.method, 'upc')
assert.equal(pick(card('Surging Sparks Booster Box Case', undefined, { _lang: 'en', upc: '0820650423123' })), null)
assert.equal(pick(card('Vivid Voltage Premium Checklane Blister [Luxray Line]', 'Vivid Voltage',
  { _lang: 'en', upc: '0820650808036' })), null, 'that UPC is shared with another SKU')

assert.equal(pick(card(undefined, undefined, { tcgplayerUrl: 'https://www.tcgplayer.com/product/565606/pokemon-surging-sparks' }))?.sku, '565606')
assert.equal(pick(card(undefined, undefined, { tcgplayerUrl: 'https://www.tcgplayer.com/product/580708' })), null)
assert.equal(pick(card('', '', { tcgplayerUrl: 'https://example.net/product/565606' })), null)
assert.equal(pick(card('', '', { imageUrl: 'https://tcgplayer-cdn.tcgplayer.com/product/565606_200w.jpg' })), null)
assert.equal(pick(card(undefined, undefined, { imageUrl: 'https://tcgplayer-cdn.tcgplayer.com/product/565606_200w.jpg' }))?.sku, '565606')
assert.equal(pick(card(undefined, undefined, {
  productUrl: 'https://www.tcgplayer.com/product/565606',
  imageUrl: 'https://tcgplayer-cdn.tcgplayer.com/product/580708_200w.jpg',
})), null)

const japanese = card('Pokemon Card 151 Booster Box (JP)', 'Pokemon Card 151')
assert.deepEqual(pick(japanese), { sku: '565243', game: 'pokemon', lang: 'ja', method: 'exact-name-and-set' })
assert.equal(pick({ ...japanese, _lang: 'en' }), null)
assert.equal(pick(card(undefined, undefined, { _lang: 'ja' })), null)
assert.equal(matchLegacySealedIdentity(card(), [...catalog, { ...catalog.find(x => x.id === '565606'), id: '11111111', lang: 'ja' }]), null)

const originalFetch = globalThis.fetch
const calls = []
let interrupted = true
globalThis.fetch = async resource => {
  calls.push(resource)
  if (resource === '/sealed-history-recovered/manifest.json') return new Response(null, { status: 404 })
  assert(/^\/sealed-(?:index|history)\/(?:pokemon|pokemon-jp)\.json$/.test(resource),
    'only known public same-origin game URLs, no item names or IDs')
  if (resource === '/sealed-index/pokemon-jp.json' && interrupted) throw new Error('offline')
  return Response.json(await fixture(resource))
}
try {
  assert.equal(await resolveLegacySealedIdentity(card()), null, 'failed JP counterpart cannot prove unique')
  interrupted = false
  assert.equal((await resolveLegacySealedIdentity(card()))?.sku, box.sku)
  assert.equal((await resolveLegacySealedIdentity(japanese))?.sku, '565243')
  assert.equal(calls.filter(x => x === '/sealed-index/pokemon.json').length, 1)
  assert.equal(calls.filter(x => x === '/sealed-index/pokemon-jp.json').length, 2)

  const legacy = Object.freeze(card())
  const result = await fetchSealedHistory(legacy)
  const casePoints = await fetchSealedHistory(card('Surging Sparks Booster Box Case'))
  const jpPoints = await fetchSealedHistory(Object.freeze(japanese))
  assert(result.length > 1 && casePoints.length > 1 && jpPoints.length > 1)
  const frozen = Date.parse('2026-12-16T00:00:00Z')
  for (const [points, market, sku, oldQuote] of [
    [result, 'pokemon', '565606', 305], [casePoints, 'pokemon', '580708', 1845.52],
    [jpPoints, 'pokemon-jp', '565243', 226.98],
  ]) {
    assert.equal(points.find(p => p.x === frozen)?.y, oldQuote, 'published historical quote remains unchanged')
    const current = await fixture(`/sealed-index/${market}.json`)
    const archived = await fixture(`/sealed-history/${market}.json`)
    const row = archived.series[sku]
    const at = Date.parse(current.stamp)
    const latestDate = Math.floor(at / 86400000) * 86400000
    const finalArchiveDate = archived.days[row.at(-2)] * 86400000
    const currentQuote = current.rows.find(r => String(r[0]) === sku)?.[4]
    if (at <= Date.now() && latestDate > finalArchiveDate && Number.isFinite(currentQuote) && currentQuote > 0) {
      assert.deepEqual(points.at(-1), { x: latestDate, y: currentQuote })
    }
  }
  assert.equal(legacy.tcgplayerId, undefined, 'recovered identity is ephemeral')
  for (const resource of ['/sealed-history/pokemon.json', '/sealed-history/pokemon-jp.json']) {
    assert.equal(calls.filter(x => x === resource).length, 1)
  }
  assert.deepEqual(await fetchSealedHistory(card('One Piece Japanese Version 3rd Anniversary Set', 'One Piece Collection Sets',
    { game: 'one-piece', _lang: 'ja' })), [])
  assert.equal(calls.filter(x => x.includes('one-piece')).length, 0)
} finally {
  globalThis.fetch = originalFetch
}

console.log('Legacy sealed identity: exact public box/case and EN/JP rows, verified local links, unambiguous UPC, conflict rejection, cache retry, no persisted identity.')
