import { resolveLegacySealedIdentity } from './sealedIdentity.js'
import { exactSealedGuide } from './sealedIndex.js'
import { fetchShardedSealedHistory } from './sealedHistoryShards.js'

const DAY = 86400000
const CACHE_MS = 5 * 60 * 1000
const cache = new Map()
const files = Object.freeze({
  pokemon: { en: 'pokemon', ja: 'pokemon-jp' },
  mtg: { en: 'mtg' },
  yugioh: { en: 'yugioh' },
  lorcana: { en: 'lorcana' },
  'one-piece': { en: 'one-piece', ja: 'one-piece-jp' },
  riftbound: { en: 'riftbound' },
})

export function sealedHistoryRef(item) {
  if (item?.type !== 'sealed') return null
  const game = item.game === 'magic' ? 'mtg' : item.game || 'pokemon'
  const sku = String(item.tcgplayerId ?? '')
  if (!/^[1-9]\d{0,15}$/.test(sku)) return null
  const direct = item._lang
  const attached = item.cardData?._lang
  if (direct && attached && direct !== attached) return null
  const lang = direct || attached || 'en'
  const file = Object.hasOwn(files, game) && Object.hasOwn(files[game], lang) && files[game][lang]
  return file ? { game, file, lang, sku } : null
}

export function readSealedSeries(doc, ref, now = Date.now()) {
  if (!ref || doc?.schema !== 1 || doc.game !== ref.game || doc.lang !== ref.lang || doc.currency !== 'USD'
    || !Array.isArray(doc.days) || !doc.series || !Object.hasOwn(doc.series, ref.sku)) return []
  const row = doc.series[ref.sku]
  if (!Array.isArray(row) || row.length % 2 !== 0) return []
  const series = []
  let previous = -1
  for (let i = 0; i < row.length; i += 2) {
    const [slot, cents] = [row[i], row[i + 1]]
    const day = doc.days[slot]
    if (!Number.isSafeInteger(slot) || slot < 0 || !Number.isSafeInteger(day) || day <= previous
      || !Number.isSafeInteger(cents) || cents < 1) return []
    previous = day
    if (day <= Math.floor(now / DAY)) series.push({ x: day * DAY, y: cents / 100 })
  }
  return series
}

// Only accept a provider timestamp with an explicit time zone. Date.parse
// alone accepts malformed calendar dates (such as February 30).
const stampPattern = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:0\d|1[0-3]):?[0-5]\d|[+-]14:?00)$/

export function appendLatestSealedGuide(series, quote, now = Date.now()) {
  const stamp = quote?.priceStamp
  const day = typeof stamp === 'string' ? stampPattern.exec(stamp)?.[1] : null
  if (!day) return series
  const calendarDay = Date.parse(day + 'T00:00:00Z')
  const at = Date.parse(stamp)
  if (!Number.isFinite(at) || at > now || !Number.isFinite(calendarDay)
    || new Date(calendarDay).toISOString().slice(0, 10) !== day) return series
  const price = quote.price
  if (typeof price !== 'number') return series
  const cents = Math.round(price * 100)
  if (!Number.isSafeInteger(cents) || cents < 1
    || Math.abs(price * 100 - cents) > 1e-7) return series
  const x = Math.floor(at / DAY) * DAY
  // An equal or older UTC date is not a new observation. Keep published
  // historical observations immutable even when the same day's guide differs.
  if (x <= (series.at(-1)?.x ?? -Infinity)) return series
  return [...series, { x, y: cents / 100 }]
}

async function olderSealedHistory(ref) {
  let hit = cache.get(ref.file)
  if (!(hit?.expires > Date.now())) {
    // The URL contains only a supported game/language. SKU and shelf data stay local.
    const promise = fetch(`/sealed-history/${ref.file}.json`, { signal: AbortSignal.timeout(10000) })
      .then(response => response.ok ? response.json() : Promise.reject(new Error('sealed_history_unavailable')))
      .then(doc => {
        if (doc?.schema !== 1 || doc.game !== ref.game || doc.lang !== ref.lang || doc.currency !== 'USD'
          || !Array.isArray(doc.days) || !doc.series || typeof doc.series !== 'object') throw new Error('sealed_history_invalid')
        return doc
      })
      .catch(() => {
        if (cache.get(ref.file)?.promise === promise) cache.delete(ref.file)
        return null
      })
    hit = { promise, expires: Date.now() + CACHE_MS }
    cache.set(ref.file, hit)
  }
  return readSealedSeries(await hit.promise, ref)
}

export async function fetchSealedHistory(item) {
  let ref = sealedHistoryRef(item)
  if (!ref) {
    const recovered = await resolveLegacySealedIdentity(item)
    if (!recovered) return []
    // An ephemeral reference for this chart, never written back to the lot.
    const { game, lang, sku: tcgplayerId } = recovered
    ref = sealedHistoryRef({ type: 'sealed', game, _lang: lang, tcgplayerId })
  }
  if (!ref) return []
  const [observations, latest] = await Promise.all([
    fetchShardedSealedHistory(ref).then(shard => shard ?? olderSealedHistory(ref)),
    exactSealedGuide(ref).catch(() => null),
  ])
  return appendLatestSealedGuide(observations, latest)
}
