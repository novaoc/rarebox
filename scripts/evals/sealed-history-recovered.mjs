import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import { fetchSealedHistory, sealedHistoryRef } from '../../src/services/sealedHistory.js'
import { readSealedHistoryShard, sealedSkuBucket } from '../../src/services/sealedHistoryShards.js'
import { shelfWindow } from '../../src/utils/portfolioHistory.js'

const base = '/sealed-history-recovered'
const path = route => new URL('../../public' + route, import.meta.url)
const read = async route => JSON.parse(await readFile(path(route), 'utf8'))
const manifestUrl = base + '/manifest.json'
const manifest = await read(manifestUrl)
const day = ymd => Date.parse(ymd + 'T00:00:00Z')
const indexDay = ymd => day(ymd) / 86400000
const product = (sku, game = 'pokemon', _lang = 'en') =>
  Object.freeze({ type: 'sealed', game, _lang, tcgplayerId: String(sku), purchasePrice: 1999999 })
const source = manifest.source
assert.equal(source.recoveredRequestedDateCount, 1043)
assert.equal(source.recoveredVerifiedDates.length, 126)
assert.equal(source.recoveredVerifiedDates[0], '2024-02-08')
const recentDates = source.recoveredVerifiedDates.slice(-35)
assert.deepEqual(recentDates.map(indexDay), Array.from({ length: 35 }, (_, i) => indexDay('2026-11-12') + i))

const shardUrl = (ns, bucket) => `${base}/${manifest.revision}/${ns}/${bucket}.json`
const bucketFor = (ns, sku) => sealedSkuBucket(String(sku), manifest.namespaces[ns].shards.length)
let fileCount = 1, recoveredCount = 0, medianCount = 0, olderCount = 0
for (const [ns, { game, lang, shards, stats }] of Object.entries(manifest.namespaces)) {
  let rc = 0, mc = 0, oc = 0
  for (let i = 0; i < shards.length; i++) {
    const bytes = await readFile(path(shardUrl(ns, i)))
    assert(bytes.length < 100_000)
    assert.equal(createHash('sha256').update(bytes).digest('hex'), shards[i])
    const pack = JSON.parse(bytes)
    assert.equal(pack.encoding, 'gzip+base64')
    const compressed = Buffer.from(pack.payload, 'base64')
    assert.equal(compressed.readUInt32LE(4), 0, 'deterministic gzip time')
    const plain = gunzipSync(compressed, { maxOutputLength: 800000 })
    assert.equal(plain.length, pack.bytes)
    const doc = JSON.parse(plain)
    assert.equal(doc.namespace, ns)
    assert.equal(doc.revision, manifest.revision)
    assert.equal(doc.bucket, i)
    for (const [sku, [older, recovered, median = []]] of Object.entries(doc.series)) {
      assert.equal(bucketFor(ns, sku), i)
      assert.notEqual(readSealedHistoryShard(doc, { file: ns, game, lang, sku }, manifest.revision, i), null)
      rc += recovered.length / 2
      oc += older.length / 2
      mc += median.length
    }
    fileCount++
  }
  assert.deepEqual([oc, rc, mc], [stats.olderQuotes, stats.recoveredQuotes, stats.listedMedianQuotes])
  olderCount += oc
  recoveredCount += rc
  medianCount += mc
}
assert.deepEqual([fileCount, olderCount, recoveredCount, medianCount], [82, 406904, 761705, 133654])
assert.equal(sealedSkuBucket('9999999999999999', 128), Number(9999999999999999n % 128n))
assert.equal(sealedSkuBucket('001', 4), null)
assert.equal(sealedSkuBucket('12', 3), null)

const ref = sealedHistoryRef(product(565630))
const ns = ref.file
const idx = bucketFor(ns, ref.sku)
const synthetic = {
  schema: 1, revision: manifest.revision, namespace: ns, game: ref.game, lang: ref.lang, currency: 'USD', bucket: idx,
  olderDays: [indexDay('2024-08-11'), indexDay('2026-12-16')],
  recoveredDays: [indexDay('2026-12-15'), indexDay('2026-12-16'), indexDay('2026-12-17')],
  series: { [ref.sku]: [[0, 4045, 1, 12927], [0, 12000, 1, 99900, 2, 15000], [0]] },
}
const date = day('2026-12-16') + 86399999
assert.deepEqual(readSealedHistoryShard(synthetic, ref, manifest.revision, idx, date), [
  { x: day('2024-08-11'), y: 40.45 }, { x: day('2026-12-15'), y: 120 }, { x: day('2026-12-16'), y: 129.27 },
])
assert.equal(readSealedHistoryShard({ ...synthetic, lang: 'ja' }, ref, manifest.revision, idx, date), null)
assert.equal(readSealedHistoryShard({ ...synthetic, namespace: 'mtg' }, ref, manifest.revision, idx, date), null)
assert.equal(readSealedHistoryShard({ ...synthetic, bucket: idx + 1 }, ref, manifest.revision, idx, date), null)
assert.equal(readSealedHistoryShard(synthetic, ref, '1234567890abcdef1234', idx, date), null)
assert.deepEqual(readSealedHistoryShard(synthetic, { ...ref, sku: '42' }, manifest.revision, idx, date), [])
assert.equal(readSealedHistoryShard({ ...synthetic, series: { [ref.sku]: [[0, 100], [0, null]] } }, ref, manifest.revision, idx, date), null)
assert.equal(readSealedHistoryShard({ ...synthetic, series: { [ref.sku]: [[0, 100], [0, 20], [1]] } }, ref, manifest.revision, idx, date), null)

let now = date
const nativeClock = Date.now
const nativeFetch = globalThis.fetch
const nativeGzip = globalThis.DecompressionStream
const calls = []
let corrupt
let advanceSpot = false
const live = await read('/sealed-index/pokemon.json')
globalThis.fetch = async url => {
  calls.push(url)
  assert.match(url, /^\/sealed-(?:history-recovered\/(?:manifest|[a-f0-9]{20}\/[a-z-]+\/\d+)|history\/[a-z-]+|index\/[a-z-]+)\.json$/,
    'only shared same-origin assets, never a provider, SKU, or query')
  if (url === corrupt) return new Response('not the verified body')
  if (advanceSpot && url === '/sealed-index/pokemon.json') return Response.json({
    ...live, stamp: '2026-12-18T21:00:00Z',
    rows: live.rows.map(row => String(row[0]) === ref.sku ? [...row.slice(0, 4), 155.23] : row),
  })
  return new Response(await readFile(path(url)), { headers: { 'content-type': 'application/json' } })
}
Date.now = () => now
try {
  const selected = product(565630)
  const [box, again] = await Promise.all([fetchSealedHistory(selected), fetchSealedHistory(selected)])
  assert.deepEqual(box, again)
  assert.deepEqual(box[0], { x: day('2024-09-02'), y: 48.13 })
  assert.deepEqual(box.at(-1), { x: day('2026-12-16'), y: 129.27 })
  const month = shelfWindow(box, '1m', now)
  assert.equal(month.length, 30)
  assert.deepEqual(month.map(p => p.x), Array.from({ length: 30 }, (_, j) => day('2026-11-17') + j * 86400000))
  assert.deepEqual([...calls].sort(), [manifestUrl, shardUrl(ns, idx), '/sealed-index/pokemon.json'].sort(),
    'steady detail makes one shared bucket request; no unnecessary whole archive')
  assert.equal(selected.purchasePrice, 1999999)
  const pack = await fetchSealedHistory(product(91595))
  assert.deepEqual(pack[0], { x: day('2024-02-08'), y: 62.68 })
  assert.deepEqual(pack.at(-1), { x: day('2026-12-16'), y: 170.07 })
  const case_ = await fetchSealedHistory(product(580708))
  assert.equal(case_.at(-1).y, 1845.52)
  assert.deepEqual(await fetchSealedHistory(product(565243)), [])

  corrupt = shardUrl('pokemon-jp', bucketFor('pokemon-jp', '565243'))
  const olderOnly = await fetchSealedHistory(product(565243, 'pokemon', 'ja'))
  assert.equal(olderOnly.length, 58)
  assert(calls.includes('/sealed-history/pokemon-jp.json'), 'failed integrity falls back atomically to older published archive')
  assert.equal(olderOnly.at(-1).y, 226.98)
  corrupt = null
  now += 16000
  const jp = await fetchSealedHistory(product(565243, 'pokemon', 'ja'))
  assert.deepEqual(jp[0], { x: day('2024-12-16'), y: 114.78 })
  assert.deepEqual(jp.at(-1), { x: day('2026-12-16'), y: 226.98 })

  globalThis.DecompressionStream = undefined
  const unavailable = await fetchSealedHistory(product(680488, 'one-piece', 'ja'))
  assert(calls.includes('/sealed-history/one-piece-jp.json'))
  assert(unavailable.length > 0, 'environments without decompression retain valid older history')
  globalThis.DecompressionStream = nativeGzip

  now = day('2026-12-19')
  advanceSpot = true
  const refreshed = await fetchSealedHistory(selected)
  assert.deepEqual(refreshed.at(-2), box.at(-1))
  assert.deepEqual(refreshed.at(-1), { x: day('2026-12-18'), y: 155.23 })
  assert(!refreshed.some(row => row.x === day('2026-12-17')), 'no invented date between archive and latest')
} finally {
  Date.now = nativeClock
  globalThis.fetch = nativeFetch
  globalThis.DecompressionStream = nativeGzip
}
// A fresh document can reuse only public, digest-verified files downloaded
// by an earlier view. No dependence on the JS module's in-memory cache.
const nativeCaches = globalThis.caches
const responses = new Map()
const storage = {
  match: async url => responses.get(url)?.clone(),
  put: async (url, response) => { responses.set(url, response.clone()) },
  delete: async url => responses.delete(url),
  keys: async () => [...responses.keys()].map(url => ({ url: 'https://rarebox.test' + url })),
}
const targetUrl = shardUrl(ns, idx)
globalThis.caches = { open: async name => {
  assert.equal(name, 'rarebox-runtime-v1')
  return storage
} }
Date.now = () => day('2026-12-17')
try {
  let network = []
  globalThis.fetch = async url => {
    network.push(url)
    return new Response(await readFile(path(url)))
  }
  const fresh = await import('../../src/services/sealedHistoryShards.js?cache-warm')
  const expected = await fresh.fetchShardedSealedHistory(ref)
  assert.deepEqual(network, [manifestUrl, targetUrl])
  assert.equal(expected.at(-1).y, 129.27)
  assert.deepEqual([...responses.keys()], [manifestUrl, targetUrl])
  network = []
  globalThis.fetch = async url => {
    network.push(url)
    throw new Error('No connection to public archive')
  }
  const reloaded = await import('../../src/services/sealedHistoryShards.js?cache-reload')
  assert.deepEqual(await reloaded.fetchShardedSealedHistory(ref), expected)
  assert.deepEqual(network, [manifestUrl], 'versioned shard comes from remembered public asset')
  responses.set(targetUrl, new Response('Invalid remembered response'))
  const invalid = await import('../../src/services/sealedHistoryShards.js?cache-validation')
  assert.equal(await invalid.fetchShardedSealedHistory(ref), null)
  assert.equal(responses.has(targetUrl), false, 'invalid remembered bytes are removed')
} finally {
  globalThis.caches = nativeCaches
  globalThis.fetch = nativeFetch
  Date.now = nativeClock
}
console.log('Recovered sealed history: verified compressed slices, 126 dated inputs, exact identity, continuous real 30D, whole-file fallback, and dated latest.')
