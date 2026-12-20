import assert from 'node:assert/strict'
import { createPinia, setActivePinia } from 'pinia'
import db from '../../src/db.js'
import { usePortfolioStore } from '../../src/stores/portfolio.js'
import { buildBackupPayload, restoreBackupData } from '../../src/utils/backup.js'

const portfolio = { id: 'my-shelf', items: [{ id: 'card', currentMarketPrice: 0 }] }
const collection = { portfolios: [portfolio], activePortfolioId: portfolio.id }
const legacy = {
  rarebox_portfolios: JSON.stringify(collection),
  rarebox_settings: JSON.stringify({ currency: 'MXN' }),
  rarebox_snapshots: JSON.stringify({ 'my-shelf': [{ values: { card: 0 } }] }),
}

function fixture(seed = {}) {
  setActivePinia(createPinia())
  const entries = new Map(Object.entries(seed))
  const writes = []
  globalThis.localStorage = {
    get length() { return entries.size },
    key: index => [...entries.keys()][index] ?? null,
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, String(value)),
    removeItem: key => entries.delete(key),
  }
  db.transaction = async (mode, table, run) => run()
  db.state.where = () => ({ startsWith: () => ({ toArray: async () => [], delete: async () => {} }) })
  db.state.get = async () => undefined
  db.state.put = async row => { writes.push(structuredClone(row)) }
  return { store: usePortfolioStore(), entries, writes }
}

// A read failure must not cause a fresh start, backup with empty shelves,
// or later write from a delayed or pagehide flush.
for (const seed of [{}, legacy]) {
  const { store, entries, writes } = fixture(seed)
  db.state.get = async () => { throw new Error('Read unavailable') }
  await assert.rejects(store.init(), /Read unavailable/)
  await assert.rejects(buildBackupPayload(), /Read unavailable/)
  await store.persistNow()
  assert.equal(store.initialized, false)
  assert.deepEqual(writes, [])
  assert.deepEqual(Object.fromEntries(entries), seed)
}

{
  const { store, entries } = fixture(legacy)
  const error = new Error('Simulated quota failure')
  db.state.put = async () => { throw error }
  const log = console.error
  try {
    console.error = (...args) => { if (!args.includes(error)) log(...args) }
    await assert.rejects(store.init(), /Could not save/)
  } finally { console.error = log }
  assert.equal(store.initialized, false)
  assert.deepEqual(Object.fromEntries(entries), legacy)
  const writes = []
  db.state.put = async row => {
    assert.deepEqual(Object.fromEntries(entries), legacy, 'must commit before cleanup')
    writes.push(row)
  }
  await store.init()
  assert.equal(store.initialized, true)
  assert.equal(entries.size, 0)
  assert.equal(writes.length, 1)
  assert.equal(writes[0].key, 'app_state')
  assert.deepEqual(writes[0].value.portfolios, collection.portfolios)
  assert.equal(writes[0].value.settings.currency, 'MXN')
  assert.equal(writes[0].value.snapshots['my-shelf'][0].values.card, 0)
}

{
  const { store, entries, writes } = fixture(legacy)
  db.state.get = async () => ({ value: { portfolios: [] } })
  await store.init()
  assert.equal(store.initialized, true)
  assert.deepEqual(store.portfolios, [])
  assert.deepEqual(writes, [])
  assert.deepEqual(Object.fromEntries(entries), legacy, 'existing state is not proof of migration')
}

for (const key of Object.keys(legacy)) {
  const seed = { ...legacy, [key]: '{invalid' }
  const { store, entries, writes } = fixture(seed)
  await assert.rejects(store.init(), SyntaxError)
  assert.equal(store.initialized, false)
  assert.deepEqual(writes, [])
  assert.deepEqual(Object.fromEntries(entries), seed)
}

{
  const { store, writes } = fixture()
  db.state.get = async () => ({ value: { portfolios: 'invalid' } })
  await assert.rejects(store.init(), /Invalid stored collection/)
  assert.equal(writes.length, 0)
}

for (const record of [undefined, { value: null }]) {
  const { store, writes } = fixture()
  db.state.get = async () => record
  await store.init()
  assert.equal(store.initialized, true)
  assert.equal(writes.length, 1)
  assert.equal(writes[0].value.portfolios[0].name, 'My Collection')
}

{
  const seed = { ...legacy, ph_cache_card: 'keep' }
  const { entries } = fixture(seed)
  await assert.rejects(restoreBackupData({ app: 'rarebox', data: { portfolios: collection } }, {
    storage: localStorage,
    saveImportedBackupState: async () => false,
    reload: () => assert.fail('no reload after storage failure'),
  }), /Could not save/)
  assert.deepEqual(Object.fromEntries(entries), seed)
}

{
  const { store } = fixture()
  const item = { id: 'moved-card', type: 'card', game: 'pokemon', _lang: 'en', cardId: 'test-1', cardData: { number: '1' }, currentMarketPrice: null, quantity: 1 }
  const other = { id: 'other-card', type: 'card', game: 'pokemon', cardId: 'test-2', currentMarketPrice: 5, quantity: 1 }
  const quote = { key: JSON.stringify(['card', 'pokemon', 'en', 'test-1', null, '1']), x: Date.parse('2026-12-10T00:00:00Z'), y: 12 }
  db.state.get = async () => ({ value: {
    portfolios: [{ id: 'source', items: [item] }, { id: 'destination', items: [other] }],
    activePortfolioId: 'source',
    settings: { currency: 'USD' },
    snapshots: {
      source: [{ date: '2026-12-10', ts: 1, values: { 'moved-card': 12 }, marketQuotes: { 'moved-card': quote } }],
      destination: [{ date: '2026-12-10', ts: 1, values: { 'other-card': 5 } }],
    },
  } })
  await store.init()
  assert.equal(store.moveItem('source', 'moved-card', 'destination'), true)
  assert.deepEqual(store.snapshots.destination[0].values, { 'other-card': 5 }, 'destination history stays at the true past value: 5')
  assert.deepEqual(store.snapshots.source[0].values, { 'moved-card': 12 }, 'old shelf totals keep their historical holdings')
  assert.deepEqual(store.getItemHistory('destination', 'moved-card').map(point => point.y), [12], 'the item history follows the moved lot')
  await store.persistNow()
}

{
  const { store } = fixture()
  db.state.get = async () => ({ value: {
    portfolios: [portfolio],
    activePortfolioId: portfolio.id,
    settings: { currency: 'USD' },
    snapshots: { 'my-shelf': [null, { values: null }, { values: [] }, { values: { card: 0 } }] },
  } })
  await store.init()
  assert.deepEqual(store.snapshots['my-shelf'], [{ values: { card: 0 } }], 'legacy malformed rows cannot crash startup or remove valid history')
  await store.persistNow()
}

console.log('PASS collection startup and restore: failed reads and writes preserve recovery data')
