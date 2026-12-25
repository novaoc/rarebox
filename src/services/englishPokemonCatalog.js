// Stable Rarebox IDs, with one bounded catalog load per set and a shared
// compact search index. No queries to the retiring Pokémon TCG API here.
import db from '../db.js'
import { buildEnglishDirectory, fold } from './englishDirectory.js'
import { dsPokemonSets, dsPokemonSetCards } from './datasetFallback.js'
import { attachExactEnPrices, enrichPokemonCard, getEnPriceAsset, normEnNumber } from './tcg/enPrices.js'

const TTL = 30 * 60 * 1000
const SET_LIMIT = 64
const sets = new Map()
let indexPromise = null
let indexExpires = 0
let byNumber = new Map()

// A complete local name + collector number needs no extra wait for
// unrelated set-list retries. This is a readiness hint only. Normal
// parsing, filtering and exact quote checks still run for every game.
export function hasIndexedEnglishPrinting(query) {
  if (Date.now() >= indexExpires) return false
  const hit = /^([^#0-9]+?)\s+(?:#(\d+)|(\d+)\/\d+)$/u.exec(query.trim())
  if (!hit) return false
  const name = fold(hit[1])
  return byNumber.get(normEnNumber(hit[2] || hit[3]))?.some(row => row.key === name) || false
}

// Search set labels are presentation only; all price and history joins use
// the exact id in the published name index, never a guessed set name.
const setLabels = new Map([['swsh7', 'Evolving Skies'], ['swshp', 'SWSH Black Star Promos'], ['me1', 'Mega Evolution']])

export async function indexedEnglishSets() {
  const counts = new Map()
  for (const { sid } of await englishIndex()) counts.set(sid, (counts.get(sid) || 0) + 1)
  return [...counts].map(([id, total]) => ({ id, name: setLabels.get(id) || id, total }))
}

// Parsing and normalization of the full public name file happen once
// per snapshot. Keep the compact directory local for synchronous warm
// lookups, and release the one-shot worker after delivery.
async function loadDirectory() {
  if (typeof window === 'undefined' || !window.Worker) return buildEnglishDirectory()
  let worker, timer
  try {
    return await new Promise((resolve, reject) => {
      worker = new Worker(new URL('./englishDirectory.worker.js', import.meta.url), { type: 'module' })
      worker.onmessage = event => resolve(event.data)
      worker.onerror = worker.onmessageerror = reject
      timer = setTimeout(reject, 9500)
    })
  } catch {
    return buildEnglishDirectory()
  } finally {
    clearTimeout(timer)
    worker?.terminate()
  }
}

function englishIndex() {
  if (indexPromise && indexExpires > Date.now()) return indexPromise
  indexExpires = Date.now() + TTL
  byNumber = new Map()
  indexPromise = (async () => {
    const directory = await loadDirectory()
    if (!directory) throw new Error('pokemon_index_unavailable')
    const { rows, buckets } = directory
    byNumber = buckets
    return rows
  })()
  indexPromise.catch(() => { indexExpires = 0 })
  return indexPromise
}

export function englishSetCards(setId) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9-]{0,39}$/.test(setId)) return Promise.reject(new Error('pokemon_bad_set'))
  const hit = sets.get(setId)
  if (hit && hit.expires > Date.now()) return hit.promise
  if (sets.size >= SET_LIMIT && !sets.has(setId)) sets.delete(sets.keys().next().value)
  // Persist only the price-free Rarebox catalog rows, never an old API
  // response. A warmed browser can Browse and open exact printings offline;
  // prices are attached from the separately dated asset at read time.
  const key = 'browse:en:catalog-set:' + setId
  const cachedRows = async () => {
    try {
      const rows = (await db.state.get(key))?.value
      return Array.isArray(rows) && rows.length ? rows : null
    } catch { return null }
  }
  const promise = (async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const rows = await cachedRows()
      if (rows) return rows
    }
    try {
      const rows = await dsPokemonSetCards(setId)
      if (!rows.length) throw new Error('pokemon_catalog_empty')
      db.state.put({ key, value: rows, ts: Date.now() }).catch(() => {})
      return rows
    } catch (e) {
      const rows = await cachedRows()
      if (rows) return rows
      throw e
    }
  })()
  sets.set(setId, { promise, expires: Date.now() + TTL })
  promise.catch(() => { if (sets.get(setId)?.promise === promise) sets.delete(setId) })
  return promise
}

function withPrices(card, asset) {
  return asset.variants
    ? attachExactEnPrices(card, asset)
    : enrichPokemonCard({ ...card }, asset.prices)
}

export async function englishCardsWithPrices(cards) {
  const asset = await getEnPriceAsset()
  return cards.map(card => withPrices(card, asset))
}

export async function englishCardById(id) {
  const split = String(id).lastIndexOf('-')
  if (split <= 0) throw new Error('pokemon_bad_id')
  const [rows, asset] = await Promise.all([englishSetCards(id.slice(0, split)).catch(() => null), getEnPriceAsset()])
  // An unavailable set snapshot is different from an available set which
  // doesn't contain the id. Only use the exact compact-index identity in
  // the former case; never substitute a related printing.
  const row = rows ? null : (await englishIndex()).find(c => c.id === id)
  const card = rows ? rows.find(c => c.id === id) : row && indexedCard(row)
  if (!card) throw new Error('pokemon_card_missing')
  return withPrices(card, asset)
}

// A missing set download must not discard a printing the shipped index
// identifies exactly. The set id, full collector number and card id must
// agree. No inferred image, rarity, finish, or real-time price.
function indexedCard(row) {
  if (!row.sid || !row.number || !row.name || row.id !== row.sid + '-' + row.number) return null
  return { id: row.id, number: row.number, name: row.name,
    set: { id: row.sid, name: setLabels.get(row.sid) || row.sid },
    images: {}, _dataset: true }
}

export async function searchEnglishCatalog(query, { page = 1, pageSize = 20,
  setIds = null, number = null, exactName = false, signal } = {}) {
  const normalized = fold(query)
  if (!normalized && !setIds?.length && !number) return { data: [], totalCount: 0 }
  const words = normalized.split(' ').filter(Boolean)
  const allowed = setIds?.length ? new Set(setIds) : null
  const wanted = number ? normEnNumber(number) : null
  const index = await englishIndex()
  signal?.throwIfAborted()
  const candidates = wanted ? byNumber.get(wanted) || [] : index
  const matches = candidates.filter(c => (!allowed || allowed.has(c.sid))
    && (exactName ? c.key === normalized : words.every(w => c.key.includes(w))))
  // Keep catalog release order within equally relevant hits.
  if (normalized && !exactName) matches.sort((a, b) =>
    Number(b.key.startsWith(normalized)) - Number(a.key.startsWith(normalized)))
  const size = Math.max(1, Math.min(50, pageSize))
  const start = Math.max(0, page - 1) * size
  const found = matches.slice(start, start + size)
  if (!found.length) return { data: [], totalCount: matches.length }
  const [asset, bySet] = await Promise.all([getEnPriceAsset(), (async () => {
    const rows = new Map()
    const ids = [...new Set(found.map(c => c.sid))]
    // Search has a 4 s response budget. Keep in-flight requests cached but
    // stop asking for more metadata when a provider is stalled.
    const deadline = Date.now() + 2000
    for (let i = 0; i < ids.length && Date.now() < deadline; i += 4) {
      signal?.throwIfAborted()
      let timer
      const complete = await Promise.race([
        Promise.all(ids.slice(i, i + 4).map(async sid => {
          rows.set(sid, await englishSetCards(sid).catch(() => null))
        })).then(() => true),
        new Promise(resolve => { timer = setTimeout(() => resolve(false), deadline - Date.now()) }),
      ])
      clearTimeout(timer)
      if (!complete) break
    }
    return rows
  })()])
  signal?.throwIfAborted()
  const data = found.map(row => {
    const set = bySet.get(row.sid)
    const card = !set ? indexedCard(row)
      : row.id ? set.find(c => c.id === row.id && c.set?.id === row.sid && String(c.number) === String(row.number))
        : set.find(c => c.number === row.number && c.name === row.name)
    return card && withPrices(card, asset)
  }).filter(Boolean)
  if (!data.length) throw new Error('pokemon_catalog_unavailable')
  return { data, totalCount: matches.length }
}

export async function englishCatalogSetList(setsFromRarebox) {
  // Keep exact existing set-code aliases (for typed searches/imports) and set
  // symbols. The static compatibility file is not the retiring JSON API.
  const [rows, compatibility] = await Promise.all([setsFromRarebox(), (async () => {
    try {
      const res = await fetch('https://raw.githubusercontent.com/PokemonTCG/pokemon-tcg-data/master/sets/en.json',
        { signal: AbortSignal.timeout(4500) })
      return res.ok ? await res.json() : []
    } catch { return [] }
  })()])
  for (const row of rows) if (row.id && row.name) setLabels.set(row.id, row.name)
  const extras = new Map((Array.isArray(compatibility) ? compatibility : []).map(s => [s.id, s]))
  return rows.filter(s => !s.id.startsWith('x-')).map(s => ({
    ...s,
    ptcgoCode: extras.get(s.id)?.ptcgoCode,
    images: { logo: s.images.logo || extras.get(s.id)?.images?.logo || null,
      symbol: extras.get(s.id)?.images?.symbol || null },
  }))
}


// Imported printings are resolved only when the exact name and collector
// number identify one catalog row in the declared set (if present).
export async function matchImportedEnglishCard(name, number, set) {
  const [wantedName, wantedNumber] = [fold(name), normEnNumber(number)]
  if (!wantedName || !wantedNumber) return null
  let setIds = null
  if (set?.id || set?.name) {
    const sets = (await dsPokemonSets()).filter(s => !s.id.startsWith('x-'))
    const id = String(set.id || '').trim().toLowerCase()
    const label = fold(set.name)
    const match = sets.find(s => s.id.toLowerCase() === id)
    setIds = match ? [match.id] : sets.filter(s =>
      (label && (fold(s.name) === label || fold(s.id) === label))).map(s => s.id)
    if (!setIds.length) return null
  }
  const normalized = (await englishIndex()).filter(row => row.key === wantedName
    && normEnNumber(row.number) === wantedNumber && (!setIds || setIds.includes(row.sid)))
  const unique = new Map(normalized.filter(row => row.id && !row.sid.startsWith('x-'))
    .map(row => [row.id, row]))
  if (unique.size !== 1) return null
  return englishCardById(unique.keys().next().value)
}
