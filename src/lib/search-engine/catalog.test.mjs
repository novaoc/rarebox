import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Worker as Thread } from 'node:worker_threads'
import { createCatalogSearchClient, SearchWorkerUnavailable } from './client.js'
import { createSearchEngine } from './engine.mjs'
import { createCatalogWorkerHandler } from './protocol.js'

const records = [
  { id: 'og-box', game: 'riftbound', type: 'sealed', name: 'Origins Booster Display', set: 'Origins', setId: 'OGN', lang: 'en', upc: '0196214124813' },
  { id: 'og-case', game: 'riftbound', type: 'sealed', name: 'Origins Booster Display Case', set: 'Origins', setId: 'OGN', lang: 'en' },
  { id: 'jinx-base', game: 'riftbound', type: 'card', name: 'Jinx - Demolitionist', set: 'Origins', setId: 'OGN', number: '30', lang: 'en' },
  { id: 'jinx-showcase', game: 'riftbound', type: 'card', name: 'Jinx - Demolitionist (Showcase)', set: 'Origins', setId: 'OGN', number: '30', printedCode: 'OGN-030a-298', lang: 'en', finish: 'Showcase' },
  { id: 'teemo-signature', game: 'riftbound', type: 'card', name: 'Teemo - Swift Scout (Signature)', set: 'Origins', setId: 'OGN', number: '307', printedNumber: '307*', printedCode: 'OGN-307*-298', lang: 'en' },
  { id: 'sv3pt5-199', game: 'pokemon', type: 'card', name: 'Charizard ex', set: 'Scarlet & Violet–151', setId: 'sv3pt5', setCodes: ['SV3.5'], number: '199', lang: 'en' },
  { id: 'swsh7-215', game: 'pokemon', type: 'card', name: 'Umbreon VMAX', set: 'Evolving Skies', setId: 'SWSH7', number: '215', lang: 'en', aliases: ['Moonbreon'] },
  { id: 'sv8a-217', game: 'pokemon', type: 'card', name: 'Umbreon ex', set: 'Terastal Festival', setId: 'SV8a', number: '217', lang: 'ja' },
]

class ControlledWorker extends EventTarget {
  inbox = []
  terminated = false

  constructor() {
    super()
    this.handle = createCatalogWorkerHandler(data => this.dispatchEvent(new MessageEvent('message', { data: structuredClone(data) })))
  }

  postMessage(data) { this.inbox.push(structuredClone(data)) }
  step() { this.handle(this.inbox.shift()) }
  terminate() { this.terminated = true }
  fail() { this.dispatchEvent(new Event('error', { cancelable: true })) }
}

function realWorker() {
  const bridge = new EventTarget()
  const handler = new URL('./protocol.js', import.meta.url).href
  const source = `
    import { parentPort } from 'node:worker_threads'
    import { createCatalogWorkerHandler } from ${JSON.stringify(handler)}
    const handle = createCatalogWorkerHandler(reply => parentPort.postMessage(reply))
    parentPort.on('message', handle)
  `
  const thread = new Thread(new URL('data:text/javascript,' + encodeURIComponent(source)))
  thread.on('message', data => bridge.dispatchEvent(new MessageEvent('message', { data })))
  thread.on('error', error => {
    const event = new Event('error', { cancelable: true })
    event.error = error
    bridge.dispatchEvent(event)
  })
  bridge.postMessage = data => thread.postMessage(data)
  bridge.terminate = () => thread.terminate()
  return bridge
}

const tick = () => new Promise(resolve => setImmediate(resolve))
const abort = { name: 'AbortError' }

test('real worker thread agrees with the approved index on exact and flexible retrieval', async t => {
  let spawns = 0
  const client = createCatalogSearchClient({ workerFactory: () => { spawns++; return realWorker() } })
  t.after(() => client.dispose())
  assert.equal(spawns, 0, 'import/factory is lazy')
  await assert.rejects(client.search('Origins'), SearchWorkerUnavailable)
  assert.equal(spawns, 0)
  const local = createSearchEngine(records)
  const init = client.initialize(records, { key: 'unified', revision: 'snapshot-a' })
  const lookup = client.search('Charizard ex SV3pt5 199 BGS 9.5', {}, { key: 'unified' })
  assert.deepEqual(await init, { size: records.length })
  assert.deepEqual(await lookup, local.search('Charizard ex SV3pt5 199 BGS 9.5'))
  for (const [q, options] of [
    ['Rift Bound OGN booster box case', { type: 'sealed' }],
    ['0196 2141 2481 3', { type: 'sealed' }],
    ['Jinx OGN #30 Showcase', { type: 'card' }],
    ['Teemo OGN #307*', { type: 'card' }],
    ['OGN‑307*/298', {}],
    ['Charizard ex SV3.5 #199', { type: 'card' }],
    ['Moonbreon', { type: 'card' }],
    ['Moonbreon JP', { type: 'card' }],
    ['Moonbreon PSA 11', {}],
    ['Terastal #217 JP', { type: 'card' }],
    ['Jinx OGN #77 Showcase', { type: 'card' }],
  ]) {
    const found = await client.search(q, options, { key: 'unified' })
    assert.deepEqual(found, local.search(q, options), q)
    assert.ok(found.results.every(row => !Object.hasOwn(row, 'price')), q)
  }
  assert.equal(spawns, 1)
})

test('cache revisions, isolate keys, and treat eviction as fallback, not no matches', async t => {
  const worker = new ControlledWorker()
  const client = createCatalogSearchClient({ workerFactory: () => worker, maxCatalogs: 2 })
  t.after(() => client.dispose())
  const initialize = (key, revision, rows) => client.initialize(rows, { key, revision })
  const initA = initialize('cards', 'a1', records.filter(row => row.type === 'card'))
  const sameA = initialize('cards', 'a1', [])
  assert.equal(worker.inbox.length, 1, 'same revision does not spin up or rebuild the index')
  worker.step()
  assert.deepEqual(await initA, await sameA)
  const initB = initialize('sealed', 'b1', records.filter(row => row.type === 'sealed'))
  worker.step(); await initB

  const pendingCards = client.search('Moonbreon', { type: 'card' }, { key: 'cards' })
  await tick()
  const replaceSealed = initialize('sealed', 'b2', records.filter(row => row.id === 'og-case'))
  worker.step(); worker.step()
  assert.equal((await pendingCards).results[0].id, 'swsh7-215')
  assert.deepEqual(await replaceSealed, { size: 1 })

  const initC = initialize('different', 'c1', [records.at(-1)])
  worker.step(); await initC
  await assert.rejects(client.search('Moonbreon', {}, { key: 'cards' }), SearchWorkerUnavailable)
  assert.equal(worker.terminated, false, 'eviction leaves the worker and other keys running')
})

test('abort before readiness and after send ignores late messages; key replacement rejects stale output', async t => {
  const worker = new ControlledWorker()
  const client = createCatalogSearchClient({ workerFactory: () => worker })
  t.after(() => client.dispose())
  const init = client.initialize(records)
  const early = new AbortController()
  const expectingEarlyAbort = assert.rejects(client.search('Jinx', {}, { signal: early.signal }), abort)
  early.abort()
  await expectingEarlyAbort
  assert.equal(worker.inbox.length, 1, 'an aborted waiter never posts a search')
  worker.step(); await init

  const controller = new AbortController()
  const expectingAbort = assert.rejects(client.search('Jinx', {}, { signal: controller.signal }), abort)
  await tick()
  controller.abort()
  await expectingAbort
  const next = client.search('Moonbreon')
  await tick()
  worker.step(); worker.step()
  assert.equal((await next).results[0].id, 'swsh7-215', 'late result cannot satisfy the next request')

  const stale = assert.rejects(client.search('Jinx'), SearchWorkerUnavailable)
  await tick()
  const fresh = client.initialize(records.filter(row => row.id === 'sv3pt5-199'))
  worker.step(); worker.step()
  await assert.doesNotReject(async () => { await stale; await fresh })
  const query = client.search('Charizard ex SV3pt5 199 BGS 9.5')
  await tick(); worker.step()
  const found = await query
  assert.deepEqual(found.results, [])
  assert.deepEqual(found.destinations.map(row => [row.cardId, row.grader, row.grade]), [['sv3pt5-199', 'BGS', 9.5]])
})

test('unsupported, interrupted, uncloneable, and timed-out workers expose typed fallback', async t => {
  const unsupported = createCatalogSearchClient({ workerFactory() { throw new Error('not permitted') } })
  t.after(() => unsupported.dispose())
  await assert.rejects(unsupported.initialize(records), {
    name: 'SearchWorkerUnavailable', code: 'SEARCH_WORKER_UNAVAILABLE',
  })

  let worker
  const client = createCatalogSearchClient({ workerFactory() { return (worker = new ControlledWorker()) } })
  t.after(() => client.dispose())
  await assert.rejects(client.initialize([{ ...records[0], bad() {} }]), SearchWorkerUnavailable)
  const init = client.initialize(records)
  worker.step(); await init
  const interrupted = assert.rejects(client.search('Teemo'), SearchWorkerUnavailable)
  await tick()
  worker.fail()
  await interrupted
  assert.equal(worker.terminated, true)
  const recovered = client.initialize(records)
  worker.step()
  assert.equal((await recovered).size, records.length)

  const blocked = new ControlledWorker()
  const timedOut = createCatalogSearchClient({ workerFactory: () => blocked, initTimeoutMs: 10 })
  t.after(() => timedOut.dispose())
  await assert.rejects(timedOut.initialize(records), SearchWorkerUnavailable)
  assert.equal(blocked.terminated, true)

  const stalledSearchWorker = new ControlledWorker()
  const stalledSearch = createCatalogSearchClient({ workerFactory: () => stalledSearchWorker, searchTimeoutMs: 10 })
  t.after(() => stalledSearch.dispose())
  const stalledInit = stalledSearch.initialize(records)
  stalledSearchWorker.step(); await stalledInit
  await assert.rejects(stalledSearch.search('Moonbreon'), SearchWorkerUnavailable)
  assert.equal(stalledSearchWorker.terminated, true)

  const disposed = assert.rejects(client.search('Moonbreon'), abort)
  await tick()
  client.dispose()
  await disposed
  await assert.rejects(client.initialize(records), abort)
})
