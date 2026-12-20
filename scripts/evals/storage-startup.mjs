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
    getItem: key => entries.get(key) ?? null,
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
  await assert.rejects(restoreBackupData({ data: { portfolios: collection } }, {
    storage: localStorage,
    saveAppState: async () => false,
    saveImportedTradeState: () => assert.fail('no secondary writes after storage failure'),
    reload: () => assert.fail('no reload after storage failure'),
  }), /Could not save/)
  assert.deepEqual(Object.fromEntries(entries), seed)
}
console.log('PASS collection startup and restore: failed reads and writes preserve recovery data')
