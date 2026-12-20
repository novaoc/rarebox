import { loadState, loadTradeState, saveBackupState } from '../db.js'

const STORAGE_KEYS = {
  portfolios: 'rarebox_portfolios',
  settings: 'rarebox_settings',
  snapshots: 'rarebox_snapshots',
}
const DECKS_KEY = 'rarebox_decks'
const BOOTHS_KEY = 'rarebox_booths'
const SAVED_SHOPS_KEY = 'rarebox_saved_shops'
const WANTLIST_KEY = 'rarebox_wantlist'
const JOURNAL_KEY = 'rarebox_booth_journal'

export const RESTORE_STORAGE_ERROR = 'Storage error: the restore stopped before completion. Your existing data was preserved. Free up space, then try again.'

const SKIPPED_SECTION_LABELS = {
  booths: 'booths',
  savedShops: 'saved shops',
  wantlist: 'wishlist',
  journal: 'journal',
}

/** Read a restore notice from the URL without trusting arbitrary section names. */
export function restoreSkippedWarning(search) {
  const fields = new URLSearchParams(search).get('restoreSkipped')?.split(',') || []
  const labels = [...new Set(fields.map(field => SKIPPED_SECTION_LABELS[field]).filter(Boolean))]
  if (!labels.length) return ''
  const sections = labels.length > 1
    ? labels.slice(0, -1).join(', ') + ', and ' + labels.at(-1)
    : labels[0]
  return 'Restore finished with warnings. Storage could not save these sections: ' + sections + '. Their previous data is unchanged. Free up space, then restore the backup again to retry.'
}

function reloadAfterRestore(result) {
  const destination = new URL(window.location.href)
  destination.pathname = '/settings'
  destination.search = ''
  if (result.skipped.length) destination.searchParams.set('restoreSkipped', result.skipped.join(','))
  destination.hash = 'backup'
  window.location.replace(destination.pathname + destination.search + destination.hash)
}

/**
 * Build the full backup payload from the REAL stores (IndexedDB for
 * shelves + trade, localStorage for decks). Shared by file export and
 * device-to-device sync — anything reading legacy localStorage keys
 * directly gets stale/empty data, since the store migration deletes them.
 */
export async function buildBackupPayload({ includePriceCache = true } = {}) {
  const state = await loadState()

  const backup = {
    version: 2,
    exportedAt: new Date().toISOString(),
    app: 'rarebox',
    data: {
      portfolios: state || { portfolios: [], activePortfolioId: null, settings: { currency: 'USD' } },
    },
  }

  if (state?.snapshots) {
    backup.data.snapshots = state.snapshots
  }

  try {
    const rawDecks = localStorage.getItem(DECKS_KEY)
    if (rawDecks) backup.data.decks = JSON.parse(rawDecks)
  } catch { /* unreadable decks — skip */ }

  for (const [field, key] of [['booths', BOOTHS_KEY], ['savedShops', SAVED_SHOPS_KEY], ['wantlist', WANTLIST_KEY], ['journal', JOURNAL_KEY]]) {
    try {
      const raw = localStorage.getItem(key)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (Array.isArray(parsed) && parsed.length) backup.data[field] = parsed
      }
    } catch { /* skip */ }
  }

  try {
    const trade = await loadTradeState()
    // Trade sides are { items: [], totalValue: 0 }, not arrays
    if (trade && (trade.sideA?.items?.length || trade.sideB?.items?.length)) backup.data.trade = trade
  } catch { /* no trade state */ }

  if (includePriceCache) {
    const cacheKeys = Object.keys(localStorage).filter(k => k.startsWith('ph_cache_'))
    if (cacheKeys.length > 0) {
      backup.data.priceCache = {}
      for (const k of cacheKeys) {
        const raw = localStorage.getItem(k)
        if (raw) {
          try { backup.data.priceCache[k] = JSON.parse(raw) }
          catch { backup.data.priceCache[k] = raw }
        }
      }
    }
  }

  return backup
}

export async function exportBackup() {
  const backup = await buildBackupPayload()

  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  const date = new Date().toISOString().split('T')[0]
  a.href = url
  a.download = `rarebox-backup-${date}.json`
  document.body.appendChild(a)
  try { a.click() } finally {
    a.remove()
    // Safari may start saving the file after the click handler returns.
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}

function isRecord(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value)
}

function validateSnapshots(snapshots) {
  if (snapshots == null) return null
  if (!isRecord(snapshots)) return 'Snapshot data is corrupted'
  for (const list of Object.values(snapshots)) {
    if (!Array.isArray(list)) return 'Snapshot data is corrupted'
    for (const snap of list) {
      if (!isRecord(snap) || !isRecord(snap.values)) return 'Snapshot data is corrupted'
      if (snap.marketQuotes != null && !isRecord(snap.marketQuotes)) return 'Snapshot data is corrupted'
    }
  }
  return null
}

function backupValidationError(data) {
  if (!data || typeof data !== 'object') return 'Invalid backup file'
  if (data.app !== 'rarebox') return 'Not a Rarebox backup file'
  if (!data.data || typeof data.data !== 'object') return 'Backup has no data'

  const hasPortfolios = data.data.portfolios
  if (!hasPortfolios) return 'Backup missing shelf data'

  if (!Array.isArray(hasPortfolios) && !Array.isArray(hasPortfolios.portfolios)) {
    return 'Shelf data is corrupted'
  }
  const portfolios = Array.isArray(hasPortfolios) ? hasPortfolios : hasPortfolios.portfolios
  for (const portfolio of portfolios) {
    if (!isRecord(portfolio) || !Array.isArray(portfolio.items)) return 'Shelf data is corrupted'
  }
  return validateSnapshots(hasPortfolios.snapshots) || validateSnapshots(data.data.snapshots)
}

export function validateBackup(rawData) {
  return backupValidationError(sanitizeBackupData(rawData))
}

export function sanitizeBackupData(data) {
  return JSON.parse(JSON.stringify(data), (key, value) =>
    key === '__proto__' || key === 'constructor' || key === 'prototype' ? undefined : value
  )
}

function localStorageKeys(storage) {
  if (typeof storage.length === 'number' && typeof storage.key === 'function') {
    return Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter(Boolean)
  }
  return Object.keys(storage)
}

export async function restoreBackupData(data, {
  storage = localStorage,
  saveImportedBackupState = saveBackupState,
  reload = reloadAfterRestore,
} = {}) {
  data = sanitizeBackupData(data)
  const validationError = backupValidationError(data)
  if (validationError) throw new Error(validationError)

  const result = { portfolios: 0, snapshots: 0, caches: 0, decks: 0, skipped: [] }
  const raw = data.data.portfolios
  const state = Array.isArray(raw)
    ? { portfolios: raw, activePortfolioId: raw[0]?.id || null, settings: { currency: 'USD' } }
    : (raw || { portfolios: [], activePortfolioId: null, settings: { currency: 'USD' } })
  if (data.data.settings) state.settings = { ...(state.settings || {}), ...data.data.settings }
  if (data.data.snapshots) {
    state.snapshots = data.data.snapshots
    result.snapshots = Object.values(data.data.snapshots).reduce((sum, list) => sum + list.length, 0)
  } else if (state.snapshots) {
    result.snapshots = Object.values(state.snapshots).reduce((sum, list) => sum + list.length, 0)
  }
  result.portfolios = state.portfolios.length

  const affectedKeys = new Set(Object.values(STORAGE_KEYS))
  for (const key of localStorageKeys(storage)) {
    if (key.startsWith('ph_cache_')) affectedKeys.add(key)
  }
  for (const key of [DECKS_KEY, BOOTHS_KEY, SAVED_SHOPS_KEY, WANTLIST_KEY, JOURNAL_KEY]) {
    affectedKeys.add(key)
  }
  for (const key of Object.keys(data.data.priceCache || {})) {
    if (key.startsWith('ph_cache_')) affectedKeys.add(key)
  }
  const previous = new Map()
  for (const key of affectedKeys) previous.set(key, storage.getItem(key))
  const changedKeys = new Set()

  function rollbackStorage() {
    // A failed write leaves its old value untouched. Clear only successful
    // mutations, then restore old values after new cache entries release quota.
    for (const key of changedKeys) {
      try { storage.removeItem(key) } catch { /* preserve the original restore error */ }
    }
    for (const key of changedKeys) {
      const value = previous.get(key)
      if (value == null) continue
      try { storage.setItem(key, value) } catch { /* preserve the original restore error */ }
    }
  }

  function removeStored(key) {
    storage.removeItem(key)
    changedKeys.add(key)
  }

  function writeStored(key, value) {
    storage.setItem(key, value)
    changedKeys.add(key)
  }

  function writeOptional(field, key, value) {
    try { writeStored(key, JSON.stringify(value)) } catch { result.skipped.push(field) }
  }

  try {
    for (const key of Object.values(STORAGE_KEYS)) removeStored(key)
    for (const key of localStorageKeys(storage)) {
      if (key.startsWith('ph_cache_')) removeStored(key)
    }

    if (data.data.decks) {
      writeStored(DECKS_KEY, JSON.stringify(data.data.decks))
      result.decks = Array.isArray(data.data.decks) ? data.data.decks.length : 0
    }
    for (const [key, value] of Object.entries(data.data.priceCache || {})) {
      if (!key.startsWith('ph_cache_')) continue
      writeStored(key, typeof value === 'string' ? value : JSON.stringify(value))
      result.caches++
    }

    if (data.data.booths) writeOptional('booths', BOOTHS_KEY, data.data.booths)
    if (data.data.savedShops) writeOptional('savedShops', SAVED_SHOPS_KEY, data.data.savedShops)
    if (data.data.wantlist) writeOptional('wantlist', WANTLIST_KEY, data.data.wantlist)
    if (data.data.journal) writeOptional('journal', JOURNAL_KEY, data.data.journal)

    // Commit the collection last. A side-data quota error must not replace the
    // only durable copy of the old collection before the caller can retry.
    const trade = data.data.trade || { sideA: { items: [], totalValue: 0 }, sideB: { items: [], totalValue: 0 } }
    if (!await saveImportedBackupState(state, trade)) throw new Error('Could not save the imported collection')
  } catch (error) {
    rollbackStorage()
    throw error
  }

  reload(result)
  return result
}

/**
 * Restore a backup and reload the page.
 *
 * Rarebox now stores shelf state in IndexedDB (Dexie). This function writes
 * imported shelf/trade state directly to IndexedDB, restores compatible
 * localStorage-only side data (decks, booths, namespaced price cache), then
 * reloads so stores re-init from the imported state.
 */
export async function importBackup(data) {
  // Freeze store persistence for the rest of this page's life. Without
  // this, the stores' beforeunload flush fires during the reload below
  // and re-persists the OLD in-memory state over the imported one —
  // silently discarding every import.
  window.__rareboxImporting = true

  try {
    return await importBackupInner(data)
  } catch (e) {
    // Import failed before the reload — unfreeze persistence, or every
    // edit for the rest of the session silently never saves.
    window.__rareboxImporting = false
    throw e
  }
}

async function importBackupInner(data) {
  return restoreBackupData(data)
}
