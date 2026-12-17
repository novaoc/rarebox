// Same-origin release. A chart reads one shared SKU bucket, never the whole
// game archive on the normal path. It sends no SKU, shelf, names, or prices.
const BASE = '/sealed-history-recovered'
const DAY = 86400000
const TTL = 5 * 60 * 1000
const RETRY = 15 * 1000
const MAX_BYTES = 99999
const MAX_DECODED = 800000
const MAX_CACHED_SHARDS = 64
// The service worker preserves this runtime cache across app updates.
// It stores only public shared guide files by their versioned path, never
// individual SKU IDs, collection contents, or local snapshots.
const RUNTIME_CACHE = 'rarebox-runtime-v1'
const MAX_PERSISTED_SHARDS = 96
const releaseCache = new Map()
const shardCache = new Map()
const releaseId = /^[0-9a-f]{20}$/
const checksum = /^[0-9a-f]{64}$/
const plain = value => value && typeof value === 'object' && !Array.isArray(value)

export function sealedSkuBucket(sku, count) {
  if (typeof sku !== 'string' || !/^[1-9]\d{0,15}$/.test(sku) || !Number.isSafeInteger(count)
    || count < 1 || count > 1024 || (count & (count - 1)) !== 0) return null
  // Work on decimal digits, without treating a long product ID as a float.
  let bucket = 0
  for (const digit of sku) bucket = (bucket * 10 + Number(digit)) % count
  return bucket
}

function cached(cache, key, load, max = 1) {
  const previous = cache.get(key)
  if (previous?.expires > Date.now()) {
    cache.delete(key)
    cache.set(key, previous)
    return previous.promise
  }
  cache.delete(key)
  const entry = { expires: Date.now() + TTL }
  entry.promise = load().catch(() => {
    // Avoid a burst of identical failed asset requests in a large shelf.
    entry.expires = Date.now() + RETRY
    return null
  })
  cache.set(key, entry)
  if (cache.size > max) cache.delete(cache.keys().next().value)
  return entry.promise
}

async function decodeResponse(resp, digest) {
  if (!resp.ok || Number(resp.headers.get('content-length')) > MAX_BYTES) throw new Error('sealed_shard_unavailable')
  const bytes = new Uint8Array(await resp.arrayBuffer())
  if (bytes.length > MAX_BYTES) throw new Error('sealed_shard_size')
  if (digest) {
    const actual = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes))
    const hex = Array.from(actual, b => b.toString(16).padStart(2, '0')).join('')
    if (hex !== digest) throw new Error('sealed_shard_integrity')
  }
  const json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  if (!digest) return { json, bytes }
  // Only verified bytes reach the decompressor. A bounded reader rejects
  // inflated/partial artifacts before parsing any observation row.
  if (json?.encoding !== 'gzip+base64' || typeof json.payload !== 'string' ||
    !Number.isSafeInteger(json.bytes) || json.bytes < 1 || json.bytes > MAX_DECODED) {
    throw new Error('sealed_shard_encoding')
  }
  const compressed = Uint8Array.from(atob(json.payload), ch => ch.charCodeAt(0))
  const reader = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const text = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.length
      if (total > json.bytes) throw new Error('sealed_shard_decoded_size')
      text.push(decoder.decode(value, { stream: true }))
    }
    if (total !== json.bytes) throw new Error('sealed_shard_decoded_length')
    text.push(decoder.decode())
    return { json: JSON.parse(text.join('')), bytes }
  } finally {
    reader.cancel().catch(() => {})
  }
}

function isManifest(doc) {
  return doc?.schema === 1 && releaseId.test(doc.revision) && plain(doc.namespaces)
}

// Serialize pruning, rather than asking CacheStorage for all keys on every
// concurrent archive request in a large wallet or across multiple games.
let writes = Promise.resolve()
function persistPublicFile(storage, path, bytes, isShard) {
  writes = writes.catch(() => {}).then(async () => {
    await storage.put(path, new Response(bytes, {
      headers: { 'content-type': 'application/json' },
    }))
    if (!isShard) return
    const keys = (await storage.keys()).filter(key =>
      new URL(key.url).pathname.startsWith(BASE + '/')
      && !new URL(key.url).pathname.endsWith('/manifest.json'))
    for (const key of keys.slice(0, Math.max(0, keys.length - MAX_PERSISTED_SHARDS))) {
      await storage.delete(key)
    }
  }).catch(() => {})
  return writes
}

async function readJson(path, digest) {
  let storage
  try {
    storage = await globalThis.caches?.open(RUNTIME_CACHE)
  } catch { /* Some browsers disable persisted site data. */ }
  async function remembered() {
    if (!storage) return null
    try {
      const response = await storage.match(path)
      if (!response) return null
      const { json } = await decodeResponse(response, digest)
      if (digest || isManifest(json)) return json
    } catch {
      try { await storage.delete(path) } catch { /* Ignore unavailable cache. */ }
    }
    return null
  }
  // Shards are immutable, available under a release ID, and verified by
  // digest on every read so an invalid remembered asset cannot become data.
  // Manifests are network-first so a new compatible release is discoverable.
  if (digest || globalThis.navigator?.onLine === false) {
    const hit = await remembered()
    if (hit) return hit
  }
  try {
    const response = await fetch(path, { signal: AbortSignal.timeout(8000) })
    const { json, bytes } = await decodeResponse(response, digest)
    if (!digest && !isManifest(json)) throw new Error('sealed_manifest_invalid')
    if (storage) await persistPublicFile(storage, path, bytes, Boolean(digest))
    return json
  } catch (err) {
    if (!digest) {
      const hit = await remembered()
      if (hit) return hit
    }
    throw err
  }
}

function validDays(days) {
  return Array.isArray(days) && days.every((d, i) => Number.isSafeInteger(d) &&
    d >= 0 && d <= 100000 && (i === 0 || d > days[i - 1]))
}

function readColumn(dayList, row) {
  if (!Array.isArray(row) || row.length % 2 !== 0) return null
  const points = new Map()
  const slots = new Set()
  let previous = -1
  for (let i = 0; i < row.length; i += 2) {
    const slot = row[i], cents = row[i + 1]
    if (!Number.isSafeInteger(slot) || slot <= previous || slot >= dayList.length
      || !Number.isSafeInteger(cents) || cents < 1) return null
    previous = slot
    points.set(dayList[slot], cents)
    slots.add(slot)
  }
  return { points, slots }
}

// Null means an unavailable/invalid release (use the independent older
// fallback); [] means this valid shard has no observation for this exact SKU.
export function readSealedHistoryShard(doc, ref, revision, bucket, now = Date.now()) {
  if (!ref || doc?.schema !== 1 || !releaseId.test(revision) || doc.revision !== revision
    || doc.namespace !== ref?.file || doc.game !== ref.game || doc.lang !== ref.lang || doc.bucket !== bucket
    || doc.currency !== 'USD' || !validDays(doc.olderDays) || !validDays(doc.recoveredDays) || !plain(doc.series)) return null
  if (!Object.hasOwn(doc.series, ref.sku)) return []
  const row = doc.series[ref.sku]
  if (!Array.isArray(row) || row.length < 2 || row.length > 3) return null
  const older = readColumn(doc.olderDays, row[0])
  const recovered = readColumn(doc.recoveredDays, row[1])
  if (!older || !recovered) return null
  if (row.length === 3 && (!Array.isArray(row[2]) || !row[2].every((slot, i) =>
    recovered.slots.has(slot) && (i === 0 || slot > row[2][i - 1])))) return null

  // Previously published observations remain immutable even if a recovered
  // guide later disagrees on the same UTC date. No missing date is generated.
  const merged = new Map(recovered.points)
  for (const [day, cents] of older.points) merged.set(day, cents)
  const today = Math.floor(now / DAY)
  return [...merged].filter(([day]) => day <= today).sort(([a], [b]) => a - b)
    .map(([day, cents]) => ({ x: day * DAY, y: cents / 100 }))
}

export async function fetchShardedSealedHistory(ref) {
  try {
    const manifest = await cached(releaseCache, 'manifest',
      () => readJson(BASE + '/manifest.json'))
    if (manifest?.schema !== 1 || !releaseId.test(manifest.revision) || !plain(manifest.namespaces)
      || !Object.hasOwn(manifest.namespaces, ref.file)) return null
    const entry = manifest.namespaces[ref.file]
    if (entry?.game !== ref.game || entry.lang !== ref.lang || !Array.isArray(entry.shards)) return null
    const bucket = sealedSkuBucket(ref.sku, entry.shards.length)
    const expected = entry.shards[bucket]
    if (bucket == null || !checksum.test(expected)) return null
    const url = `${BASE}/${manifest.revision}/${ref.file}/${bucket}.json`
    const doc = await cached(shardCache, url + ':' + expected, () => readJson(url, expected), MAX_CACHED_SHARDS)
    return readSealedHistoryShard(doc, ref, manifest.revision, bucket)
  } catch {
    return null
  }
}
