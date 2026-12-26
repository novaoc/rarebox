import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createSearchEngine } from '../../src/lib/search-engine/engine.mjs'
import { createPrintedAdapter } from '../../src/services/searchRollout/printed.js'

const fromJSON = async path => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'))
const snapshot = await fromJSON('../../public/riftbound-printings.json')
const stamp = '2026-12-16T20:06:00Z'
const now = () => Date.parse(stamp) + 1000
const calls = []
const noMarket = createPrintedAdapter({
  marketWaitMs: 8,
  now,
  readCached: async () => [],
  readJson: async url => {
    calls.push(url)
    if (url === '/riftbound-printings.json') return snapshot
    // Simulate the asset hanging past the lookup deadline and all upstream
    // feeds unreachable. A valid local card must still resolve precisely.
    if (url === '/riftbound-prices.json') return new Promise(() => {})
    throw new Error('external source blocked')
  },
})

assert.equal(snapshot.schemaVersion, 1)
assert.equal(snapshot.source.repository, 'novaoc/rarebox-data')
assert.match(snapshot.source.revision, /^[a-f0-9]{40}$/)
assert.match(snapshot.source.setManifestSha256, /^[a-f0-9]{64}$/)
const setIds = Object.keys(snapshot.sets)
assert.ok(setIds.length >= 8)
const complete = await Promise.all(setIds.map(id => noMarket.loadPrintedSet('riftbound', id)))
assert.ok(complete.reduce((sum, set) => sum + set.records.length, 0) >= 1000)
assert.deepEqual(calls, ['/riftbound-printings.json', '/riftbound-prices.json'])
for (const [i, result] of complete.entries()) {
  const set = snapshot.sets[setIds[i]]
  assert.match(set.sha256, /^[a-f0-9]{64}$/)
  assert.ok(set.rows.every(row => row.length === 8))
  assert.equal(result.source, 'rarebox-riftcodex-static')
  assert.equal(result.records.length, set.rows.length)
  assert.equal(result.payloads.size, result.records.length)
  assert.ok([...result.payloads.values()].every(row => row.price == null && row.priceStamp == null))
}
const origins = complete[setIds.indexOf('OGN')]
const engine = createSearchEngine(origins.records)
function exact(query, code, sku) {
  const result = engine.search(query, { game: 'riftbound', type: 'card' })
  assert.equal(result.total, 1, JSON.stringify(result.intent))
  const record = result.results[0]
  assert.equal(record.printedCode, code)
  assert.equal(record.tcgplayerId, sku)
  const native = origins.payloads.get(record.id)
  assert.ok(native.name)
  assert.equal(native.printedCode, code)
  assert.equal(native.setId, 'OGN')
  assert.match(native.image, /^https:\/\/cmsassets\.rgpub\.io\//)
  assert.equal(native.price, null)
}
exact('Teemo Origins #307*', 'ogn-307*-298', '653110')
exact('OGN-307*-298', 'ogn-307*-298', '653110')
exact('Riftbound Jinx OGN 30 showcase', 'ogn-030a-298', '652803')
exact('OGN-030a/298', 'ogn-030a-298', '652803')
exact('Jinx OGN-030a', 'ogn-030a-298', '652803')
exact('Jinx OGN-30a', 'ogn-030a-298', '652803')
exact('Jinx OGN #030a', 'ogn-030a-298', '652803')
exact('Teemo OGN-307*', 'ogn-307*-298', '653110')
assert.equal(engine.search('Jinx OGN-030zz', { game: 'riftbound', type: 'card' }).total, 0)
assert.deepEqual((await noMarket.loadRiftSku('653110')).map(row => row.printedCode), ['ogn-307*-298'])
assert.deepEqual((await noMarket.loadRiftSku('653109')).map(row => row.printedCode), ['ogn-307-298'])
assert.deepEqual(await noMarket.loadRiftSku('9999999'), [])
assert.deepEqual(engine.search('Teemo Origins #307', { game: 'riftbound', type: 'card' }).results
  .map(row => row.tcgplayerId).sort(), ['653109', '653110'])
assert.equal(engine.search('Riftbound Jinx OGN 30 showcase', { type: 'card' }).results.some(row => row.tcgplayerId === '652802'), false)

const preserved = createPrintedAdapter({
  marketWaitMs: 8,
  now,
  readJson: async url => {
    if (url === '/riftbound-printings.json') return snapshot
    throw new Error('the market and upstream service are unavailable')
  },
  readCached: async () => [{
    id: '69bc5bd8d308c64675ca8809', game: 'riftbound', setId: 'OGN', number: '307', tcgplayerId: '653110',
    price: 250, priceVariant: 'foil', priceSource: 'market', priceStamp: stamp,
  }, {
    id: '69bc5bd7d308c64675ca8808', game: 'riftbound', setId: 'OGN', number: '307', tcgplayerId: '653110',
    price: 250, priceVariant: 'foil', priceSource: 'market', priceStamp: stamp,
  }],
})
const cached = await preserved.loadPrintedSet('riftbound', 'OGN')
assert.equal(cached.payloads.get('69bc5bd8d308c64675ca8809').price, 250)
assert.equal(cached.payloads.get('69bc5bd7d308c64675ca8808').price, null)
assert.equal(cached.payloads.get('69bc5bd7d308c64675ca8808').tcgplayerId, '653109')
console.log('PASS same-origin Riftbound snapshot, exact signature/showcase under market timeout, and no borrowing a sibling printing quote')
