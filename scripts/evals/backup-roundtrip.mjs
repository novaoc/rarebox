import strictAssert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { assert, ok, root, runEval } from './lib.mjs'
import { restoreBackupData, restoreSkippedWarning, sanitizeBackupData, validateBackup } from '../../src/utils/backup.js'

const fixturePath = path.join(root, 'scripts/evals/fixtures/backup-roundtrip.json')

function createFakeStorage(seed = {}) {
  const store = new Map(Object.entries(seed).map(([k, v]) => [k, String(v)]))
  return {
    get length() { return store.size },
    key(i) { return [...store.keys()][i] || null },
    getItem(k) { return store.has(k) ? store.get(k) : null },
    setItem(k, v) { store.set(k, String(v)) },
    removeItem(k) { store.delete(k) },
    clear() { store.clear() },
    dump() { return Object.fromEntries(store.entries()) },
  }
}

function readFixtureWithPollution() {
  const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'))
  fixture.data.portfolios.portfolios[0].items[0].__proto__ = { polluted: true }
  fixture.data.portfolios.portfolios[0].items[0].constructor = { polluted: true }
  fixture.data.priceCache.evil_key_should_not_import = 'blocked'
  return fixture
}

await runEval('backup fixture round-trip invariants', () => {
  const plain = sanitizeBackupData(readFixtureWithPollution())
  const error = validateBackup(plain)
  assert(error === null, 'Fixture backup should validate', error || '')

  const shelves = plain.data.portfolios.portfolios
  const items = shelves.flatMap(p => p.items || [])
  const snapshots = plain.data.portfolios.snapshots || {}
  const snapshotValues = Object.values(snapshots).flatMap(arr => arr || []).flatMap(s => Object.keys(s.values || {}))

  assert(shelves.length === 1, 'Fixture should preserve shelf count')
  assert(items.length === 3, 'Fixture should preserve item count')
  assert(items.some(i => i.currentMarketPrice === 0), 'Fixture should preserve zero currentMarketPrice')
  const riftGraded = items.find(i => i.id === 'item-riftbound-graded')
  assert(riftGraded?.type === 'graded' && riftGraded?.game === 'riftbound',
    'Fixture should preserve Riftbound graded item')
  assert(riftGraded?.gradingCompany === 'PSA' && riftGraded?.grade === '10',
    'Fixture should preserve grade fields')
  assert(riftGraded?.currentValue === 85.5,
    'Fixture should preserve graded currentValue (not raw overwrite)')
  assert(riftGraded?.cardData?.name?.includes('Signature'),
    'Fixture should preserve Riftbound variant identity in cardData.name')
  assert(snapshotValues.includes('item-card-zero'), 'Fixture should preserve snapshot item IDs')
  assert(snapshotValues.includes('item-riftbound-graded'), 'Fixture should snapshot graded Riftbound value')
  assert(!Object.prototype.hasOwnProperty.call(items[0], '__proto__'), 'Prototype pollution key should be stripped')
  assert(!Object.prototype.hasOwnProperty.call(items[0], 'constructor'), 'Constructor pollution key should be stripped')

  const restoredPriceCacheKeys = Object.keys(plain.data.priceCache || {}).filter(k => k.startsWith('ph_cache_'))
  assert(restoredPriceCacheKeys.length === 1 && restoredPriceCacheKeys[0] === 'ph_cache_sample', 'Only ph_cache_* keys should be restorable')

  ok('fixture preserves shelves/items/snapshots and strips pollution keys')
})

await runEval('backup restore behavior', async () => {
  const plain = sanitizeBackupData(readFixtureWithPollution())
  const storage = createFakeStorage({
    rarebox_portfolios: 'stale-portfolios',
    rarebox_settings: 'stale-settings',
    rarebox_snapshots: 'stale-snapshots',
    ph_cache_old: JSON.stringify({ price: 999 }),
    unrelated_user_key: 'keep-me',
  })
  let savedState = null
  let savedTrade = null
  let reloads = 0

  const result = await restoreBackupData(plain, {
    storage,
    saveImportedBackupState: async (state, trade) => { savedState = structuredClone(state); savedTrade = structuredClone(trade); return true },
    reload: () => { reloads++ },
  })

  const stored = storage.dump()
  assert(result.portfolios === 1, 'Restore should report restored shelf count', JSON.stringify(result))
  assert(result.snapshots === 1, 'Restore should count restored snapshots', JSON.stringify(result))
  assert(result.decks === 1, 'Restore should report restored deck count', JSON.stringify(result))
  strictAssert.deepEqual(result.skipped, [], 'A complete restore should not report skipped fields')
  assert(result.caches === 1, 'Restore should restore only namespaced price-cache entries', JSON.stringify(result))

  assert(savedState?.portfolios?.[0]?.id === 'shelf-main', 'Restore should persist imported app state')
  assert(savedState.portfolios[0].items.some(i => i.currentMarketPrice === 0), 'Restore should preserve zero prices in saved state')
  assert(savedState.snapshots?.['shelf-main']?.[0]?.values?.['item-card-zero'] === 0, 'Restore should preserve snapshot zero values')
  assert(savedTrade?.sideA?.items?.length === 0 && savedTrade?.sideB?.items?.length === 0, 'Restore should persist trade state')

  assert(!('rarebox_portfolios' in stored), 'Restore should clear legacy localStorage portfolio mirror')
  assert(!('rarebox_settings' in stored), 'Restore should clear legacy localStorage settings mirror')
  assert(!('rarebox_snapshots' in stored), 'Restore should clear legacy localStorage snapshots mirror')
  assert(!('ph_cache_old' in stored), 'Restore should clear stale existing price-cache entries')
  assert('ph_cache_sample' in stored, 'Restore should write imported price-cache entries')
  assert(!('evil_key_should_not_import' in stored), 'Restore should not import arbitrary localStorage keys from priceCache')
  assert(stored.unrelated_user_key === 'keep-me', 'Restore should leave unrelated localStorage keys alone')
  assert(JSON.parse(stored.rarebox_decks)[0].id === 'deck-main', 'Restore should write imported decks')
  assert(reloads === 1, 'Restore should trigger exactly one reload hook')

  ok('restore helper writes state/decks/cache safely and reloads once')
})

await runEval('backup source keeps import safety guards', () => {
  const backup = fs.readFileSync(path.join(root, 'src/utils/backup.js'), 'utf8')
  assert(backup.includes('window.__rareboxImporting = true'), 'importBackup should freeze persistence during restore')
  assert(backup.includes("key === '__proto__'") && backup.includes("key === 'constructor'") && backup.includes("key === 'prototype'"), 'importBackup should strip prototype-pollution keys')
  assert(backup.includes("key.startsWith('ph_cache_')"), 'importBackup should restore only price-cache localStorage keys')
  assert(backup.includes('await saveImportedBackupState(state, trade)'), 'restoreBackupData should commit imported state to IndexedDB')
  const database = fs.readFileSync(path.join(root, 'src/db.js'), 'utf8')
  assert(database.includes("db.transaction('rw', db.state") && database.includes("key: 'app_state'") && database.includes("key: 'trade_state'"), 'collection and trade commits must share one transaction')
  ok('backup.js contains restore safety guards')
})


await runEval('backup restore quota failure preserves old collection and side data', async () => {
  const payload = readFixtureWithPollution()
  payload.data.priceCache = { ph_cache_first: 'new-cache', ...payload.data.priceCache }
  const seed = {
    rarebox_portfolios: 'old-recovery-copy',
    ph_cache_old: 'old-cache',
    unrelated_user_key: 'keep-me',
  }
  const storage = createFakeStorage(seed)
  const setItem = storage.setItem
  storage.setItem = (key, value) => {
    if (key === 'ph_cache_sample') throw new Error('quota exceeded')
    if (key.startsWith('rarebox_') && storage.getItem('ph_cache_first')) throw new Error('old data restored before new cache cleanup')
    setItem(key, value)
  }
  let collectionWrites = 0
  let reloads = 0
  await strictAssert.rejects(restoreBackupData(payload, {
    storage,
    saveImportedBackupState: async () => { collectionWrites++; return true },
    reload: () => { reloads++ },
  }), /quota exceeded/)
  strictAssert.equal(collectionWrites, 0, 'side-data failure must not commit the imported collection')
  strictAssert.equal(reloads, 0)
  strictAssert.deepEqual(storage.dump(), seed, 'restore side data before a retry')
  ok('restore quota failure rolls back side data and skips collection commit')
})

await runEval('malformed backup data requires decode or explicit repair', () => {
  const cases = [
    [data => { data.data.portfolios = { portfolios: {} } }, /Shelf data is corrupted/],
    [data => { data.data.portfolios = { portfolios: [{ id: 's', items: null }] } }, /Shelf data is corrupted/],
    [data => { data.data.portfolios = [null] }, /Shelf data is corrupted/],
    [data => { data.data.snapshots = [] }, /Snapshot data is corrupted/],
    [data => { data.data.portfolios = { portfolios: [] }; data.data.snapshots = { 'shelf-main': {} } }, /Snapshot data is corrupted/],
    [data => { data.data.portfolios = { portfolios: [] }; data.data.snapshots = { 'shelf-main': [null] } }, /Snapshot data is corrupted/],
    [data => { data.data.portfolios = { portfolios: [], snapshots: { 'shelf-main': [{ values: null }] } } }, /Snapshot data is corrupted/],
  ]
  for (const [corrupt, expected] of cases) {
    const data = readFixtureWithPollution()
    corrupt(data)
    strictAssert.match(validateBackup(data) || validateBackup(JSON.parse(JSON.stringify(data))), expected)
  }
  ok('malformed nested shelves and snapshots are rejected before restore')
})

await runEval('backup restore deck-write failure aborts before commit or reload', async () => {
  const payload = readFixtureWithPollution()
  payload.data.priceCache = {}
  const seed = {
    rarebox_portfolios: 'old-recovery-copy',
    rarebox_settings: 'old-settings',
    rarebox_snapshots: 'old-snapshots',
    rarebox_decks: JSON.stringify([{ id: 'old-deck', name: 'Old deck' }]),
    ph_cache_old: 'old-cache',
    unrelated_user_key: 'keep-me',
  }
  const storage = createFakeStorage(seed)
  const setItem = storage.setItem
  storage.setItem = (key, value) => {
    if (key === 'rarebox_decks') throw new Error('quota exceeded: rarebox_decks')
    setItem(key, value)
  }
  let collectionWrites = 0
  let reloads = 0
  await strictAssert.rejects(restoreBackupData(payload, {
    storage,
    saveImportedBackupState: async () => { collectionWrites++; return true },
    reload: () => { reloads++ },
  }), /quota exceeded: rarebox_decks/)
  strictAssert.equal(collectionWrites, 0, 'deck-write failure must abort before collection commit')
  strictAssert.equal(reloads, 0, 'deck-write failure must not reload')
  strictAssert.deepEqual(storage.dump(), seed, 'deck-write failure must preserve every old storage value')
  ok('deck-write failure rolls back storage and skips collection commit and reload')
})

await runEval('backup restore reports best-effort fields that could not be written', async () => {
  const payload = readFixtureWithPollution()
  payload.data.priceCache = {}
  payload.data.booths = [{ id: 'booth-new' }]
  payload.data.savedShops = [{ id: 'shop-new' }]
  payload.data.wantlist = [{ id: 'want-new' }]
  payload.data.journal = [{ id: 'journal-new' }]
  const optionalKeys = ['rarebox_booths', 'rarebox_saved_shops', 'rarebox_wantlist', 'rarebox_booth_journal']
  const storage = createFakeStorage()
  const setItem = storage.setItem
  storage.setItem = (key, value) => {
    if (optionalKeys.includes(key)) throw new Error(`quota exceeded: ${key}`)
    setItem(key, value)
  }
  let collectionWrites = 0
  let reloads = 0
  let reloadResult = null
  const result = await restoreBackupData(payload, {
    storage,
    saveImportedBackupState: async () => { collectionWrites++; return true },
    reload: value => { reloads++; reloadResult = value },
  })
  strictAssert.deepEqual(result.skipped, ['booths', 'savedShops', 'wantlist', 'journal'])
  strictAssert.equal(reloadResult, result, 'the reload hook needs skip details for its durable notice')
  strictAssert.equal(collectionWrites, 1, 'best-effort fields must not block collection restore')
  strictAssert.equal(reloads, 1, 'a restore with reported skips still reloads')
  strictAssert.equal(JSON.parse(storage.getItem('rarebox_decks'))[0].id, 'deck-main')
  for (const key of optionalKeys) strictAssert.equal(storage.getItem(key), null)
  ok('restore result names each skipped best-effort field')
})

await runEval('restore warnings name only known skipped sections', () => {
  const warning = restoreSkippedWarning('?restoreSkipped=booths%2CsavedShops%2Cwantlist%2Cjournal%2Cunknown%2Cbooths')
  for (const section of ['booths', 'saved shops', 'wishlist', 'journal']) {
    assert(warning.includes(section), 'warning must name ' + section, warning)
  }
  assert(!warning.includes('unknown'), 'warning must not reflect unknown URL values')
  strictAssert.equal(restoreSkippedWarning('?restoreSkipped=unknown'), '')
  strictAssert.equal(restoreSkippedWarning(''), '')
  ok('restore warning preserves skip details without arbitrary URL text')
})
