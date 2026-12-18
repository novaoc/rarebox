import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fetchSealedHistory, readSealedSeries, sealedHistoryRef } from '../../src/services/sealedHistory.js'

const file = key => new URL('../../public/sealed-history/' + key + '.json', import.meta.url)
const read = async key => JSON.parse(await readFile(file(key), 'utf8'))
const day = text => Date.parse(text + 'T00:00:00Z')
const now = day('2026-12-16') // freeze the historical anchor checks; current guide advances separately
const product = (sku, extra) => ({ type: 'sealed', game: 'pokemon', tcgplayerId: sku, ...extra })
const routes = await Promise.all(['pokemon', 'pokemon-jp', 'mtg', 'yugioh', 'lorcana', 'one-piece', 'one-piece-jp', 'riftbound']
  .map(async key => [key, await read(key)]))
const docs = Object.fromEntries(routes)
const manifest = await read('manifest')

const box = readSealedSeries(docs.pokemon, sealedHistoryRef(product(503313)), now)
const case_ = readSealedSeries(docs.pokemon, sealedHistoryRef(product(506640)), now)
assert.equal(box.length, 58)
assert.equal(case_.length, 58)
assert.deepEqual(box[0], { x: day('2026-06-10'), y: 604.01 })
assert.deepEqual(box.at(-1), { x: day('2026-12-16'), y: 481.08 })
assert.deepEqual(case_[0], { x: day('2026-06-10'), y: 5073.89 })
assert.deepEqual(case_.at(-1), { x: day('2026-12-16'), y: 6600 })
assert(!box.some(row => row.x === day('2026-09-01')), 'unrecorded September date must not be filled')

const jp = product(565243, { _lang: 'ja' })
const jaRef = sealedHistoryRef(jp)
assert.equal(jaRef.file, 'pokemon-jp')
assert.deepEqual(readSealedSeries(docs['pokemon-jp'], jaRef, now)[0], { x: day('2026-06-10'), y: 347.10 })
assert.deepEqual(readSealedSeries(docs.pokemon, jaRef, now), [])
assert.deepEqual(readSealedSeries(docs.pokemon, sealedHistoryRef(product(565243)), now), [])
assert.deepEqual(readSealedSeries(docs['pokemon-jp'], sealedHistoryRef(product(503313, { _lang: 'ja' })), now), [])
assert(readSealedSeries(docs['one-piece-jp'], sealedHistoryRef(product(680488, { game: 'one-piece', _lang: 'ja' })), now).length > 0)
assert.equal(sealedHistoryRef(product(565243, { _lang: 'en', cardData: { _lang: 'ja' } })), null)
assert.equal(sealedHistoryRef(product(503313, { type: 'graded' })), null)
assert.equal(sealedHistoryRef(product(503313, { game: 'toString' })), null)
assert.equal(sealedHistoryRef(product('151 Elite Trainer Box')), null)
assert.equal(sealedHistoryRef(product('../../other.json')), null)
assert.equal(sealedHistoryRef(product(503313, { game: 'mtg', _lang: 'ja' })), null)
assert.equal(sealedHistoryRef(product(1, { game: 'magic' })).file, 'mtg')
assert(readSealedSeries(docs.pokemon, sealedHistoryRef(product(503313)), day('2026-10-10')).every(v => v.x <= day('2026-10-10')))

let count = 0
for (const [key, doc] of routes) {
  assert.equal(doc.schema, 1)
  assert.equal(doc.currency, 'USD')
  const dated = doc.days.map(value => new Date(value * 86400000).toISOString().slice(0, 10))
  assert.equal(new Set(dated).size, dated.length)
  const source = key === 'one-piece-jp' ? 'one-piece' : key
  assert(dated.every(date => manifest.snapshots[source][date]?.length > 0))
  const products = Object.entries(doc.series)
  assert.equal(manifest.files[key].products, products.length)
  count += products.length
  for (const [sku, row] of products) {
    assert(/^[1-9]\d*$/.test(sku) && Array.isArray(row) && row.length > 0 && row.length % 2 === 0)
    const series = readSealedSeries(doc, { game: doc.game, lang: doc.lang, sku }, Date.now())
    assert.equal(series.length, row.filter((_, i) => i % 2 === 0 && doc.days[row[i]] * 86400000 <= Date.now()).length)
    assert(series.every(({ x, y }, i) => y > 0 && (i === 0 || x > series[i - 1].x)))
  }
}
assert(count > 7500)

const original = globalThis.fetch
const calls = []
let attempts = 0
let indexAttempts = 0
globalThis.fetch = async url => {
  calls.push(url)
  if (url === '/sealed-history-recovered/manifest.json') return new Response(null, { status: 404 })
  if (url === '/sealed-history/mtg.json' && attempts++ === 0) throw new Error('offline')
  const index = /^\/sealed-index\/([a-z-]+)\.json$/.exec(url)?.[1]
  if (index) {
    if (index === 'mtg' && indexAttempts++ === 0) throw new Error('offline')
    assert(Object.hasOwn(docs, index), 'only a known same-origin sealed catalogue can be loaded')
    return Response.json(JSON.parse(await readFile(new URL('../../public' + url, import.meta.url), 'utf8')))
  }
  const n = /^\/sealed-history\/([a-z-]+)\.json$/.exec(url)?.[1]
  assert(Object.hasOwn(docs, n), 'same-origin game file only, no SKU or personal details in requests')
  return Response.json(docs[n])
}
// Independently derive the append expectation from the exact published catalog
// row and its UTC stamp; daily asset refresh must not break an otherwise
// identical integration test or encourage changing a valid dated quote.
async function expectedWithLatest(item) {
  const ref = sealedHistoryRef(item)
  const archived = readSealedSeries(docs[ref.file], ref)
  const index = JSON.parse(await readFile(new URL(`../../public/sealed-index/${ref.file}.json`, import.meta.url), 'utf8'))
  const quote = index.rows.find(row => String(row[0]) === ref.sku)?.[4]
  const stamp = Date.parse(index.stamp), x = Math.floor(stamp / 86400000) * 86400000
  return Number.isFinite(quote) && quote > 0 && stamp <= Date.now() && x > (archived.at(-1)?.x ?? -Infinity)
    ? [...archived, { x, y: quote }] : archived
}
try {
  const [a, b] = await Promise.all([fetchSealedHistory(product(503313)), fetchSealedHistory(product(506640))])
  assert.deepEqual(a, await expectedWithLatest(product(503313)))
  assert.deepEqual(b, await expectedWithLatest(product(506640)))
  assert.deepEqual([...calls].sort(), ['/sealed-history-recovered/manifest.json', '/sealed-history/pokemon.json', '/sealed-index/pokemon.json'].sort(),
    'without a recovered release, lots share one older-file request and the latest catalogue')
  assert.deepEqual(await fetchSealedHistory(jp), await expectedWithLatest(jp))
  assert.equal((await fetchSealedHistory(product('unknown product'))).length, 0)
  assert.deepEqual([...calls].sort(), ['/sealed-history-recovered/manifest.json', '/sealed-history/pokemon.json',
    '/sealed-index/pokemon.json', '/sealed-history/pokemon-jp.json', '/sealed-index/pokemon-jp.json'].sort())
  const mtg = product(Object.keys(docs.mtg.series)[0], { game: 'mtg' })
  assert.deepEqual(await fetchSealedHistory(mtg), [])
  assert((await fetchSealedHistory(mtg)).length > 0, 'retry after missing cached file')
} finally {
  globalThis.fetch = original
}
console.log('Sealed history: exact box/case and EN/JP separation, sparse UTC dates, positive prices only, same-origin cache and retry.')
