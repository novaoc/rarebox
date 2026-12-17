// Riftbound and Lorcana adapters for the production search index. The
// index gets compact identity records, and the UI keeps each original
// provider printing for native add, chart and artwork handling.
import { printedSets } from '../tcg/printedCatalog.js'

const DATASET = 'https://raw.githubusercontent.com/novaoc/rarebox-data/main'
const MARKET_URL = '/riftbound-prices.json'
const MAX_MARKET_AGE = 36 * 60 * 60 * 1000
const MAX_SET_CACHE = 32
const MAX_SET_ROWS = 4000
const MARKET_TTL = 3600_000
const SET_TTL = 600_000
const SUPPORTS = new Set(['riftbound', 'lorcana'])
const SET_CODE = /^[a-z0-9_-]{1,24}$/i
const PRODUCT_ID = /^[1-9]\d{0,9}$/
const RIFT_ID = /^[a-f0-9]{24}$/i
const LORCANA_ID = /^crd_[a-f0-9]{32}$/i
const text = v => (typeof v === 'string' || typeof v === 'number') ? String(v).trim() : ''
const key = v => text(v).normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '')
const safe = (v, max) => text(v).slice(0, max)
const empty = () => ({ records: [], payloads: new Map(), source: null })
const token = value => text(value).toLowerCase().replace(/[★⋆]/g, '*')

export function printedSetCode(game, input) {
  if (!SUPPORTS.has(game)) return null
  const label = text(input)
  if (!label || label.length > 120 || /[/\\?#\u0000-\u001f]/.test(label) || label.includes('..')) return null
  const normalized = key(label)
  const entry = Object.entries(printedSets[game]).find(([id, name]) =>
    [id, name, ...setAliases(game, id)].some(alias => key(alias) === normalized))
  // Future set codes are still accepted when a caller has a verified
  // set hint. Never incorporate query text into a path.
  if (entry) return entry[0]
  return SET_CODE.test(label) ? (game === 'riftbound' ? label.toUpperCase() : label) : null
}

const lorAlt = Object.freeze({
  '1': ['First Chapter', 'TFC'],
  '2': ['Rise of the Floodborn', 'Floodborn'],
})
function setAliases(game, setId) {
  if (game === 'riftbound' && setId === 'SFD') return ['Spirit Forged']
  return game === 'lorcana' ? (lorAlt[setId] || []) : []
}

function httpsArt(value) {
  if (typeof value !== 'string' || value.length > 1024) return ''
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return ''
    if ([
      'cmsassets.rgpub.io', 'cdn.rgpub.io', 'cards.lorcast.io',
    ].includes(url.hostname)) return url.href
  } catch { /* an invalid or unknown source is not a printing image */ }
  return ''
}

function printCodeFor(raw, setId, number) {
  const canonical = token(raw.riftbound_id)
  const parts = /^([a-z0-9]+)-(\d+[a-z]*\*?)-(\d+)$/.exec(canonical)
  if (parts) return parts[1] === setId.toLowerCase() &&
    Number(/^\d+/.exec(parts[2])?.[0]) === Number(number) ? canonical : ''
  // Preserve exact provider codes for tokens/promos too, without deriving
  // a collector number or treating punctuation on its own as a variant.
  if (new RegExp('^' + setId.toLowerCase() + '-[a-z0-9*]+(?:-[a-z0-9*]+){0,3}$').test(canonical)) return canonical
  return ''
}

function riftFinish(raw, native) {
  if (raw?.metadata?.signature === true || /\(signature\)/i.test(native.name)) return 'signature'
  if (raw?.metadata?.overnumbered === true || /\(overnumbered\)/i.test(native.name)) return 'overnumbered'
  if (raw?.metadata?.alternate_art === true || /\(alternate art\)/i.test(native.name)) return 'alternate-art'
  return ''
}
function market(asset, id, now) {
  const stamp = Date.parse(text(asset?.stamp).replace(/([+-]\d{2})(\d{2})$/, '$1:$2'))
  const age = now - stamp
  if (!PRODUCT_ID.test(id) || !Number.isFinite(age) || age < 0 || age > MAX_MARKET_AGE) return {}
  const quotes = asset?.market?.[id]
  const exact = ['normal', 'foil'].filter(finish => Number.isFinite(quotes?.[finish]) && quotes[finish] >= 0)
  // Two finish prices are not one market value. If a caller wants an
  // explicit foil selection, the existing PR94 provider is the fallback.
  if (exact.length !== 1) return {}
  const priceVariant = exact[0]
  return { price: quotes[priceVariant], priceVariant, priceStamp: new Date(stamp).toISOString(), priceSource: 'market' }
}
function checkedCacheMarket(row, now) {
  const tcgplayerId = text(row.tcgplayerId)
  if (row.priceSource !== 'market' || !PRODUCT_ID.test(tcgplayerId) ||
      !['normal', 'foil'].includes(row.priceVariant)) return {}
  // Preserve a stamped, exact provider quote in offline mode. Older
  // guide-only cache records or untyped scalar values are not evidence.
  const quote = market({ stamp: row.priceStamp, market: { [tcgplayerId]: { [row.priceVariant]: row.price } } }, tcgplayerId, now)
  return quote.price != null ? { ...quote, tcgplayerId } : {}
}
function riftNative(raw, setId, asset, now) {
  if (raw?.set?.set_id !== setId || !RIFT_ID.test(raw?.id)) return null
  const name = safe(raw.name, 200)
  const number = safe(raw.collector_number, 30)
  const tcgplayerId = PRODUCT_ID.test(text(raw.tcgplayer_id)) ? text(raw.tcgplayer_id) : ''
  const set = safe(raw.set.label, 120) || printedSets.riftbound[setId] || setId
  if (!name || !number) return null
  const native = {
    id: raw.id, game: 'riftbound', name, number, set, setId, _lang: 'en',
    rarity: safe(raw.classification?.rarity, 60), image: httpsArt(raw.media?.image_url),
    printedCode: printCodeFor(raw, setId, number), tcgplayerId,
    price: null, priceVariant: null, ...market(asset, tcgplayerId, now), _raw: raw,
  }
  native.finish = riftFinish(raw, native)
  return native
}
function cachedRift(row, setId, asset, now) {
  if (!RIFT_ID.test(row?.id) || !text(row.name) || !text(row.number) ||
      row?.game !== 'riftbound' || row?.setId !== setId || !row?.set) return null
  const native = {
    id: row.id, game: 'riftbound', name: safe(row.name, 200), number: safe(row.number, 30),
    set: safe(row.set, 120), setId, _lang: 'en', rarity: safe(row.rarity, 60), image: httpsArt(row.image),
    price: null, priceVariant: null, ...checkedCacheMarket(row, now),
  }
  // Old cache rows have artwork anchored to their opaque native ID, but
  // no canonical printed code that could prove a starred/lettered number.
  // Never promote an unverified old join. Exact-target requests re-read
  // the raw set and can then use prices from the current asset by PID.
  if (row._raw?.id === row.id) {
    const rich = riftNative(row._raw, setId, asset, now)
    if (rich && rich.tcgplayerId === native.tcgplayerId && rich.price == null) Object.assign(rich, checkedCacheMarket(row, now))
    return rich
  }
  native.finish = riftFinish(null, native)
  return native
}
function lorcanaNative(row, setId, cachedNow = null) {
  // Live Lorcast returns crd_* IDs. Built-in fallback IDs/name-based IDs
  // are intentionally not accepted as native printing identity.
  if (!LORCANA_ID.test(row?.id) || !text(row.name) || !text(row.number)) return null
  const structuredSet = text(row.set?.code || row.set?.id)
  if (row.game && row.game !== 'lorcana' ||
      row.setId != null && text(row.setId) !== setId ||
      SET_CODE.test(structuredSet) && structuredSet !== setId ||
      row._raw?.set?.code != null && text(row._raw.set.code) !== setId ||
      row._raw?.id != null && row._raw.id !== row.id) return null
  // getProvider() returns the exact same shape used by native Browse.
  // A local offline cache may have aged or lost finish metadata.
  const priceVariant = ['normal', 'foil'].includes(row.priceVariant) ? row.priceVariant : null
  const cacheAge = cachedNow == null ? 0 : cachedNow - (row.cachedAt ?? NaN)
  const price = cacheAge >= 0 && cacheAge <= MAX_MARKET_AGE && priceVariant &&
    Number.isFinite(row.price) && row.price >= 0 ? row.price : null
  return {
    id: row.id, game: 'lorcana', name: safe(row.name, 200), number: safe(row.number, 30),
    set: safe(row.set?.name || row.set, 120) || printedSets.lorcana[setId] || setId,
    setId, _lang: 'en', rarity: safe(row.rarity, 60), image: httpsArt(row.image),
    price, priceVariant,
    ...(row._raw ? { _raw: row._raw } : {}),
  }
}
function printingRecord(native) {
  const record = {
    id: native.id, name: native.name, number: native.number, game: native.game, type: 'card',
    set: native.set, setId: native.setId, lang: native._lang, rarity: native.rarity,
    setAliases: setAliases(native.game, native.setId),
  }
  if (native.priceVariant) record.priceVariant = native.priceVariant
  if (native.finish) record.finish = native.finish
  if (native.printedCode) {
    record.printedCode = native.printedCode
    const printed = /-(\d+[a-z]*\*?)-\d+$/i.exec(native.printedCode)?.[1]
    if (printed) record.printedNumber = printed
  }
  if (native.tcgplayerId) record.tcgplayerId = native.tcgplayerId
  return record
}
function bundle(nativeRows, source) {
  const payloads = new Map()
  const duplicate = new Set()
  for (const row of nativeRows) {
    if (!row || duplicate.has(row.id)) continue
    const previous = payloads.get(row.id)
    if (!previous) {
      payloads.set(row.id, row)
      continue
    }
    // Outdated/colliding upstream identity isn't verified. A case-only
    // identity mismatch, e.g. a second printing with the same ID, is not
    // silently merged with a different price or image.
    if (['name', 'number', 'setId', 'printedCode', 'tcgplayerId', 'finish', 'image', 'rarity', 'price', 'priceVariant']
      .some(field => previous[field] !== row[field])) {
      payloads.delete(row.id)
      duplicate.add(row.id)
    }
  }
  return { records: [...payloads.values()].map(printingRecord), payloads, source }
}

function blockConflictingProducts(rows) {
  const byProduct = new Map()
  for (const row of rows) {
    if (!row?.tcgplayerId) continue
    const items = byProduct.get(row.tcgplayerId) || []
    items.push(row)
    byProduct.set(row.tcgplayerId, items)
  }
  for (const items of byProduct.values()) {
    if (new Set(items.map(row => row.id)).size < 2) continue
    // A contradictory join must not give either printing the other's
    // shelf identity or quote. Their provider identities still stand.
    for (const item of items) Object.assign(item, {
      tcgplayerId: '', price: null, priceVariant: null, priceStamp: null, priceSource: null,
      // Don't leak the ambiguous upstream PID through searchHistoryRef.
      ...(item._raw ? { _raw: { ...item._raw, tcgplayer_id: null } } : {}),
    })
  }
  return rows
}

const loadCached = async game => (await import('../tcg/cardCache.js')).getGameCards(game)
const loadLorSet = async setId => (await import('../tcg/providers.js')).getProvider('lorcana').getSetCards(setId)
const getJson = async url => {
  const response = await fetch(url, {
    credentials: 'omit', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(4500),
  })
  if (!response.ok) throw new Error('printing_feed_unavailable')
  return response.json()
}

export function createPrintedAdapter({
  readCached = loadCached, readLorcanaSet = loadLorSet, readJson = getJson, now = Date.now,
} = {}) {
  const setMemo = new Map()
  let marketPromise = null
  let marketExpiry = 0
  const readMarket = () => {
    if (!marketPromise || marketExpiry <= now()) {
      marketExpiry = now() + MARKET_TTL
      marketPromise = Promise.resolve().then(() => readJson(MARKET_URL)).catch(() => {
        marketExpiry = 0
        return null
      })
    }
    return marketPromise
  }

  async function loadPrintedIdentities(game, { setIds } = {}) {
    if (!SUPPORTS.has(game)) return empty()
    const targets = Array.isArray(setIds) && setIds.length
      ? new Set(setIds.map(id => printedSetCode(game, id)).filter(Boolean)) : null
    const rows = await Promise.resolve().then(() => readCached(game)).catch(() => [])
    if (!Array.isArray(rows)) return empty()
    // No network in the broad path, including no market feed. Keep all
    // rich local native identities unpriced if provider proof is absent.
    const nativeRows = rows.map(row => {
      const setId = text(row?.setId)
      if (row?.game !== game || !SET_CODE.test(setId) || targets && !targets.has(setId)) return null
      return game === 'riftbound' ? cachedRift(row, setId, null, now()) : lorcanaNative(row, setId, now())
    })
    return bundle(game === 'riftbound' ? blockConflictingProducts(nativeRows) : nativeRows, 'local')
  }

  async function loadPrintedSet(game, input) {
    const setId = printedSetCode(game, input)
    if (!setId) return empty()
    const cacheKey = game + ':' + setId
    const hit = setMemo.get(cacheKey)
    if (hit && hit.expires > now()) return hit.promise
    // Only the explicitly requested set is loaded. Do not merge aliases
    // against guessed names/numbers or use PriceCharting's fuzzy feed.
    const pending = (async () => {
      let rows
      if (game === 'riftbound') {
        const [raw, asset] = await Promise.all([
          readJson(`${DATASET}/raw/riftcodex/cards-${encodeURIComponent(setId)}.json`), readMarket(),
        ])
        rows = raw
        if (!Array.isArray(rows) || !rows.length || rows.length > MAX_SET_ROWS) throw new Error('printing_set_unavailable')
        rows = blockConflictingProducts(rows.map(row => riftNative(row, setId, asset, now())))
      } else {
        rows = await readLorcanaSet(setId)
        if (!Array.isArray(rows) || !rows.length || rows.length > MAX_SET_ROWS) throw new Error('printing_set_unavailable')
        rows = rows.map(row => lorcanaNative(row, setId))
      }
      const result = bundle(rows, game === 'riftbound' ? 'rarebox-riftcodex' : 'lorcast-browse')
      if (!result.records.length) throw new Error('printing_set_unavailable')
      return result
    })().catch(() => {
      setMemo.delete(cacheKey)
      return loadPrintedIdentities(game, { setIds: [setId] })
    })
    setMemo.set(cacheKey, { expires: now() + SET_TTL, promise: pending })
    if (setMemo.size > MAX_SET_CACHE) setMemo.delete(setMemo.keys().next().value)
    return pending
  }

  return { loadPrintedIdentities, loadPrintedSet }
}

export const { loadPrintedIdentities, loadPrintedSet } = createPrintedAdapter()
