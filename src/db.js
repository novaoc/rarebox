/**
 * Rarebox — Pokémon TCG Portfolio Tracker
 * Built by Nova — GitHub: @novaoc
 * https://rarebox.io
 */
import Dexie from 'dexie'

const db = new Dexie('Rarebox')
db.version(1).stores({
  state: 'key'
})

db.version(2).stores({
  prices_cache: 'key, game, timestamp'
})

export default db

// ── Persistence layer ──────────────────────────────────────────────────
// Each checklist has a small overlay in the existing state table. A full
// snapshot includes its marks, so retire overlays in the same transaction.
// No schema upgrade or rewrite of historical collections is required.
const huntRows = () => db.state.where('key').startsWith('hunt:')

export async function saveHuntMarks(shelfId, setKey, marks) {
  const key = 'hunt:' + JSON.stringify([shelfId, setKey])
  await db.state.put({ key, shelfId, setKey, marks: { ...marks } })
}

export async function loadState() {
  return db.transaction('r', db.state, async () => {
    const row = await db.state.get('app_state')
    if (row === undefined || row.value === null) return null
    if (!Array.isArray(row.value?.portfolios)) throw new Error('Invalid stored collection')
    const shelves = new Map(row.value.portfolios.map(p => [p.id, p]))
    for (const { shelfId, setKey, marks } of await huntRows().toArray()) {
      const sets = shelves.get(shelfId)?.masterSets
      if (sets && Object.hasOwn(sets, setKey) && sets[setKey]) sets[setKey].hunt = marks
    }
    return row.value
  })
}

// Always replace the snapshot and its checklist overlays together.
// Both callers run this inside the enclosing state transaction.
async function replaceCollection(state) {
  await db.state.put({ key: 'app_state', value: state })
  await huntRows().delete()
}

export async function saveState(state) {
  try {
    await db.transaction('rw', db.state, async () => {
      await replaceCollection(state)
    })
    return true
  } catch (e) {
    console.error('IDB save failed:', e)
    return false
  }
}

// ── Trade state (separate key to avoid conflicts with portfolio) ────────

export async function loadTradeState() {
  try {
    const row = await db.state.get('trade_state')
    return row?.value || null
  } catch (e) {
    console.error('IDB trade load failed:', e)
    return null
  }
}

export async function saveTradeState(state) {
  try {
    await db.state.put({ key: 'trade_state', value: state })
    return true
  } catch (e) {
    console.error('IDB trade save failed:', e)
    return false
  }
}

export async function saveBackupState(collection, trade) {
  try {
    await db.transaction('rw', db.state, async () => {
      await replaceCollection(collection)
      await db.state.put({ key: 'trade_state', value: trade })
    })
    return true
  } catch (e) {
    console.error('IDB backup save failed:', e)
    return false
  }
}

// ── Staleness helpers ──────────────────────────────────────────────────

const STALE_THRESHOLDS = {
  card: 24 * 60 * 60 * 1000,    // 24h — cards move slowly
  sealed: 12 * 60 * 60 * 1000,   // 12h — hype cycles on new releases
  graded: 12 * 60 * 60 * 1000,   // 12h — same as sealed
}

export function isStale(item) {
  if (!item.lastPriceUpdate) return true
  const age = Date.now() - new Date(item.lastPriceUpdate).getTime()
  const threshold = STALE_THRESHOLDS[item.type] || STALE_THRESHOLDS.card
  return age > threshold
}

export function hasNeverPriced(item) {
  return !item.lastPriceUpdate && !(item.currentMarketPrice || item.currentValue)
}
