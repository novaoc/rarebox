/**
 * Sealed-product search over the static per-game indexes the data pipeline
 * builds daily (scripts/build_sealed_index.py → public/sealed-index/*.json).
 *
 * Sealed product has no industry-standard identifier — the same booster box
 * goes by many names — so both sides of a booth deal pick from this one
 * canonical list and matching becomes exact TCGplayer-product-id equality,
 * the same join the Riftbound price feed uses. Rows: [pid, name, group,
 * upc, marketPrice]; product images derive from the pid, so the index
 * carries none.
 */
import { matchesSealedProduct, prepareSealedQuery, sealedFormatRank, sealedGroupRank } from '../utils/sealedSearchQuery.js'
import { sealedGroupAgrees, sealedGuideTime, sealedItemLanguage, sealedPackageAgrees } from '../utils/sealedValuation.js'

// pokemon-jp (tcgcsv category 85) is its own file so EN-only sessions never
// pay for it — but it joins the Pokémon lane at search time.
const GAME_FILES = {
  pokemon: ['pokemon', 'pokemon-jp'],
  mtg: ['mtg'],
  yugioh: ['yugioh'],
  lorcana: ['lorcana'],
  'one-piece': ['one-piece'],
  riftbound: ['riftbound'],
}

export const SEALED_GAMES = Object.keys(GAME_FILES)

const cache = new Map() // file → { expires, promise }
const SEALED_CACHE_MS = 5 * 60 * 1000
const normalizedGame = game => game === 'magic' ? 'mtg' : game
const validMarket = price => typeof price === 'number' && Number.isFinite(price) && price > 0
  && Number.isSafeInteger(Math.round(price * 100)) && Math.abs(price * 100 - Math.round(price * 100)) < 1e-7

function loadSnapshot(file) {
  if ((cache.get(file)?.expires || 0) <= Date.now()) {
    const p = fetch(`/sealed-index/${file}.json`, { signal: AbortSignal.timeout(10000) })
      .then(r => {
        if (!r.ok) throw new Error('sealed_index_unavailable')
        return r.json()
      })
      .then(d => {
        if (!Array.isArray(d?.rows)) throw new Error('sealed_index_invalid')
        // Rows and stamp move together, so a malformed new file cannot
        // accidentally borrow the previous file's valid observation date.
        return { rows: d.rows, available: true, stamp: typeof d.stamp === 'string' ? d.stamp : null }
      })
      .catch(() => {
        // Transient failure — retry on next chart or search.
        if (cache.get(file)?.promise === p) cache.delete(file)
        return { rows: [], available: false, stamp: null }
      })
    cache.set(file, { expires: Date.now() + SEALED_CACHE_MS, promise: p })
  }
  return cache.get(file).promise
}

const loadFile = file => loadSnapshot(file).then(snapshot => snapshot.rows)

function sealedCatalogLanguage(file, name) {
  return file === 'pokemon-jp' || (file === 'one-piece' && /\bJapanese\b|\(JP\)/i.test(name)) ? 'ja' : 'en'
}

// Reuse the same local catalogue cache as the picker. A failed language
// partition cannot prove an identity unique, so recover nothing on failure.
export async function loadSealedIdentityCatalog(game) {
  if (!Object.hasOwn(GAME_FILES, game)) return null
  const files = GAME_FILES[game]
  const groups = await Promise.all(files.map(loadFile))
  if (groups.some(rows => !rows.length)) return null
  return groups.flatMap((rows, i) => rows.map(([id, name, set, upc]) => ({
    id: String(id), name, set, upc, game,
    lang: sealedCatalogLanguage(files[i], name),
  })))
}

export function sealedImageUrl(productId) {
  return `https://tcgplayer-cdn.tcgplayer.com/product/${productId}_200w.jpg`
}

/**
 * Search sealed products across games. Returns booth/search-shaped entries:
 * { game, id, name, set, number:'', price, image, sealed:true, upc }.
 */
export async function searchSealed(query, { games = SEALED_GAMES, limit = 24, throwIfUnavailable = false } = {}) {
  const intent = prepareSealedQuery(query, [...new Set(games.map(normalizedGame))])
  if (!intent.browse && intent.query.length < 2) return []
  const out = []
  const files = intent.games.flatMap(game => (GAME_FILES[game] || [])
    .filter(file => intent.language !== 'en' || file !== 'pokemon-jp')
    .map(file => ({ game, file })))
  const ready = await Promise.all(files.map(async ({ game, file }) => {
    const { rows, stamp, available } = await loadSnapshot(file)
    for (const [pid, name, group, upc, price] of rows) {
      const japanese = sealedCatalogLanguage(file, name) === 'ja'
      if (!matchesSealedProduct(intent, name, group, japanese)) continue
      out.push({
        game,
        id: String(pid),
        name: file === 'pokemon-jp' ? `${name} (JP)` : name,
        set: group,
        number: '',
        // The generated index uses 0 as an explicit missing-price sentinel.
        price: validMarket(price) && sealedGuideTime(stamp) != null ? price : null,
        priceStamp: sealedGuideTime(stamp) != null ? stamp : null,
        _lang: japanese ? 'ja' : undefined,
        image: sealedImageUrl(pid),
        sealed: true,
        upc: upc || '',
      })
    }
    return available
  }))
  if (throwIfUnavailable && ready.length && ready.every(available => !available)) throw new Error('sealed_catalog_unavailable')
  // Rank before truncation so a later catalogue can't hide an exact SKU.
  out.sort((a, b) => sealedGroupRank(intent, a.set) - sealedGroupRank(intent, b.set)
    || sealedFormatRank(intent, a.name) - sealedFormatRank(intent, b.name)
    || (b.price > 0) - (a.price > 0) || Number(b.id) - Number(a.id))
  return out.slice(0, limit)
}

// Both current valuation and latest-history overlay use one verified row.
async function exactSealedRow({ game, lang, sku } = {}) {
  if (!Object.hasOwn(GAME_FILES, game) || !/^[1-9]\d{0,15}$/.test(String(sku))
    || (lang !== 'en' && !(lang === 'ja' && (game === 'pokemon' || game === 'one-piece')))) return null
  const file = game === 'pokemon' && lang === 'ja' ? 'pokemon-jp' : game
  const { rows, stamp } = await loadSnapshot(file)
  const matches = rows.filter(row => Array.isArray(row) && String(row[0]) === String(sku))
  const row = matches[0]
  if (matches.length !== 1 || typeof row[1] !== 'string' || !row[1].trim()
    || sealedCatalogLanguage(file, row[1]) !== lang || !validMarket(row[4]) || sealedGuideTime(stamp) == null) return null
  return { row, stamp }
}

// Never refresh a selected box, case or pack by a similar product name.
export async function sealedQuote(item) {
  const game = normalizedGame(item.game || 'pokemon')
  const lang = sealedItemLanguage(item)
  const sku = String(item.tcgplayerId ?? '')
  const result = await exactSealedRow({ game, lang, sku })
  if (!result) return null
  const { row, stamp } = result
  if (!sealedPackageAgrees(item.name || item.cardData?.name, row[1])
    || !sealedGroupAgrees(game, item.setName || item.cardData?.set?.name, row[2])) return null
  return { price: row[4], priceStamp: stamp, product_name: row[1], image: sealedImageUrl(row[0]), source: 'tcgplayer', lang, sku }
}

// The historical overlay accepts only this exact SKU, with a real source date.
export async function exactSealedGuide(ref) {
  const result = await exactSealedRow(ref)
  return result ? { price: result.row[4], priceStamp: result.stamp } : null
}
