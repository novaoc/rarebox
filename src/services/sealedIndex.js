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
import { matchesSealedProduct, prepareSealedQuery, sealedFormatRank, sealedGroupRank, sealedIdentifier } from '../utils/sealedSearchQuery.js'
import { sealedGroupAgrees, sealedGuideTime, sealedItemLanguage, sealedPackageAgrees } from '../utils/sealedValuation.js'

import { createCatalogSearchClient } from '../lib/search-engine/client.js'
import { projectSealedSearchRecord, sealedIdentityKey } from './sealedSearchCatalog.js'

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
const projections = new WeakMap()
const retrieval = createCatalogSearchClient({ initTimeoutMs: 2500, searchTimeoutMs: 1800 })
const MAX_WORKER_RESULTS = 200
const useUnifiedSealedSearch = import.meta.env?.VITE_RAREBOX_SEARCH_ENGINE !== 'legacy'
let snapshotVersion = 0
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
        return { rows: d.rows, available: true, revision: ++snapshotVersion, stamp: typeof d.stamp === 'string' ? d.stamp : null }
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

function normalizedSnapshot(part) {
  const { game, file, snapshot } = part
  let records = projections.get(snapshot)
  if (!records) {
    records = snapshot.rows.flatMap(raw => {
      const archiveLang = sealedCatalogLanguage(file, raw?.[1])
      const record = projectSealedSearchRecord({ game, file, raw, archiveLang })
      return record ? [{
        record, raw, archiveLang, file, stamp: snapshot.stamp,
        literal: literalTitleKey(record.name),
        alternateLiteral: file === 'pokemon-jp' ? literalTitleKey(record.name + ' (JP)') : '',
      }] : []
    })
    projections.set(snapshot, records)
  }
  return records
}

function hydrateSealed({ record, raw, archiveLang, file, stamp }) {
  const { game, id, name, set, upc, lang } = record
  // The market always comes from the exact matched source SKU, never
  // from Worker data, a similar name, or a price from another partition.
  const dated = sealedGuideTime(stamp) != null
  return {
    game, id, name: file === 'pokemon-jp' ? `${name} (JP)` : name, set, number: '',
    price: validMarket(raw[4]) && dated ? raw[4] : null,
    priceStamp: dated ? stamp : null,
    // Keep the archive contract until differently localized products are
    // partitioned in sealed-history. The title already shows the locale.
    _lang: archiveLang === 'ja' ? 'ja' : undefined,
    catalogLanguage: lang,
    image: sealedImageUrl(id), sealed: true, upc,
  }
}

function legacySealedRank(intent, candidates) {
  return candidates.filter(({ record }) => (!intent.language || record.lang === intent.language)
    && matchesSealedProduct(intent, record.name, record.set, record.lang === 'ja'))
    .sort((a, b) => sealedGroupRank(intent, a.record.set) - sealedGroupRank(intent, b.record.set)
      || sealedFormatRank(intent, a.record.name) - sealedFormatRank(intent, b.record.name)
      || (b.raw[4] > 0) - (a.raw[4] > 0) || Number(b.record.id) - Number(a.record.id))
}

const scopeConflicts = q => /\b(?:jp|ja|jpn|japanese)\b/i.test(q) && /\b(?:en|eng|english)\b/i.test(q)
const singlePackage = q => /\b(?:one|single|individual|loose)\s+(?:booster\s+)?(?:box|display)\b/i.test(q)
const showCaseSibling = (text, intent) => !singlePackage(text) &&
  (/\b(?:boxes|displays)\b/i.test(text) || /^origins booster (?:box|display)$/.test(intent.query))

// A canonical printed title is stronger evidence than a format guessed
// from its words. Only compare the whole literal label (including packs,
// cases, languages and edition suffixes), not a loose title substring.
const literalTitleKey = value => String(value).normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ')
const leadingScope = [
  ['pokemon', /^(?:pok[eé]mon|pkmn|pkm)\s+/i], ['mtg', /^(?:mtg|magic\s*:?\s+the\s+gathering)\s+/i],
  ['yugioh', /^(?:ygo|yu[ -]?gi[ -]?oh!?)\s+/i], ['one-piece', /^(?:one[ -]?piece|optcg)\s+/i],
  ['lorcana', /^(?:disney\s+)?lorcana\s+/i], ['riftbound', /^rift\s*bound\s+/i],
]
const weakMagicLabel = /\bmagic\b(?!\s*:?\s+the\s+gathering)/i

// A UPC and its zero-padded GTIN spelling are equivalent only when they
// have a valid check digit. Retain exact raw identifiers for older records.
function canonicalGtin(value) {
  const digits = String(value || '').replace(/[ -]/g, '')
  if (!/^(?:\d{8}|\d{12,14})$/.test(digits)) return null
  let sum = 0
  for (let i = digits.length - 2, weight = 3; i >= 0; i--, weight = 4 - weight) sum += Number(digits[i]) * weight
  return (10 - sum % 10) % 10 === Number(digits.at(-1)) ? digits.padStart(14, '0') : null
}

// Discovery only: this is the ordinary Evolving Skies ETB, not the Costco
// tin bundle or Pokémon Center edition. Steel City lists the printed UPC
// under a random artwork design, while Gamesmen lists the Vaporeon box.
// Both are eight-pack ETBs; do not resolve the art/from one SKU by barcode.
// https://www.steelcitycollectibles.com/index.php/i/pokemon-sword-%26-shield-evolving-skies-elite-trainer-box
// https://www.gamesmen.com.au/pokemon-tcg-sword-shield-evolving-skies-elite-trainer-box-vaporeon
const esBarcode = canonicalGtin('820650808944')
function barcodeCandidate(record, requested) {
  const gtin = canonicalGtin(requested)
  if (record.upc.replace(/[ -]/g, '') === requested || gtin && canonicalGtin(record.upc) === gtin) return true
  return gtin === esBarcode && record.game === 'pokemon' && record.lang === 'en' &&
    record.set === 'SWSH07: Evolving Skies' && ['242434', '242443'].includes(record.id) &&
    /^Evolving Skies Elite Trainer Box \[/.test(record.name)
}

function uniqueCandidates(parts) {
  const all = parts.flatMap(normalizedSnapshot)
  const counts = new Map()
  for (const { record } of all) counts.set(record.id, (counts.get(record.id) || 0) + 1)
  // A TCGplayer SKU is globally one product. A conflicting duplicate is
  // not safe to hydrate; distinct SKUs sharing a trade barcode are valid.
  return all.filter(({ record }) => counts.get(record.id) === 1)
}

function workerQuery(query, candidates) {
  // These display names already route to the same game in the legacy
  // picker. Supply the canonical alias to the more general worker grammar.
  // An exact starter-set code plus a generic display means a deck
  // display, not a booster box. Only apply when that set is published
  // under One Piece and no other package was explicitly requested.
  const starter = /\bst-?(\d{1,2})\b/i.exec(query)
  if (starter && /\bdisplays?\b/i.test(query) && !/\b(?:starter|deck|booster|collector|mini|half|box|pack|tin|bundle)\b/i.test(query) &&
      candidates.some(({ record }) => record.game === 'one-piece' && record.setCodes.some(code => code.replace('-', '').toLowerCase() === 'st' + starter[1].padStart(2, '0')))) {
    query = query.replace(/\bdisplays?\b/i, 'starter display')
  }
  return query.replace(/\b(?:one|single|individual|loose)\s+((?:booster\s+)?(?:box|display))\b/gi, '$1')
    .replace(/\bmagic\b(?!\s*:?\s+the\s+gathering)/i, 'MTG')
    .replace(/\bworlds? signed\b/i, 'worlds signature')
    .replace(/\bworld champion\b/i, 'worlds champion')
}

function mayUseLegacyAfterMiss(intent) {
  // Don't route a failed exact identifier, known set, language, edition or
  // package request to fuzzy rows. Sources may lack a legacy alias, but a
  // different product is never a successful fallback for a strict request.
  return !(intent?.issue || intent?.codes?.length || intent?.fractions?.length ||
    intent?.setCodes?.length || intent?.lang || intent?.printing || intent?.edition || intent?.format)
}

/**
 * Search the actual same-origin catalog. Browser ranking uses the unified
 * retrieval Worker; its result ids are checked against the matching source
 * snapshot before this service attaches buying/collecting metadata.
 */
export async function searchSealed(query, { games = SEALED_GAMES, limit = 24, throwIfUnavailable = false, signal } = {}) {
  signal?.throwIfAborted()
  const text = String(query || '').trim()
  if (scopeConflicts(text)) return []
  const allowedGames = [...new Set(games.map(normalizedGame))]
  const intent = prepareSealedQuery(text, allowedGames)
  if (!intent.browse && intent.query.length < 2) return []
  const take = Number.isFinite(limit) ? Math.max(0, Math.trunc(limit)) : Infinity
  if (!take) return []
  const gameFiles = ids => ids.flatMap(game => (GAME_FILES[game] || [])
    .filter(file => intent.language !== 'en' || file !== 'pokemon-jp')
    .map(file => ({ game, file })))
  const loadParts = files => Promise.all(files.map(async part => ({ ...part, snapshot: await loadSnapshot(part.file) })))
  const files = gameFiles(intent.games)
  const parts = await loadParts(files)
  signal?.throwIfAborted()
  const candidates = uniqueCandidates(parts)
  // Exact barcode/ID lookup remains independent of title/format parsing.
  // Keep all distinct SKUs sharing a UPC unless language is explicit.
  const exactIdentifier = sealedIdentifier(text, allowedGames)
  if (exactIdentifier) {
    if (throwIfUnavailable && parts.length && parts.every(p => !p.snapshot.available)) throw new Error('sealed_catalog_unavailable')
    return candidates.filter(({ record }) => (!intent.language || record.lang === intent.language)
      && (record.id === exactIdentifier || barcodeCandidate(record, exactIdentifier)))
      .slice(0, take).map(hydrateSealed)
  }
  const explicitScope = leadingScope.find(([, pattern]) => pattern.test(text))
  const labels = new Set([literalTitleKey(text)])
  if (explicitScope) labels.add(literalTitleKey(text.replace(explicitScope[1], '')))
  // EN/JP inside the full publisher label is part of that exact identity
  // (e.g. a World Championship player's region), not an added filter.
  // Unlike the fuzzy/identifier paths, this path never strips language
  // tokens, so an external locale qualifier still can't match the label.
  const byLiteral = rows => rows.filter(({ record, literal, alternateLiteral }) =>
    (!explicitScope || record.game === explicitScope[0])
    && (labels.has(literal) || (alternateLiteral && labels.has(alternateLiteral))))
  const literalResults = (matches, available) => {
    // A plain booster-box name also conventionally browses an Enhanced
    // sibling, but not a case or a different set. The base SKU stays first.
    const selected = new Set(matches.map(({ record }) => record.id))
    const siblings = available.filter(({record}) => !selected.has(record.id) && matches.some(({ record: base }) =>
      base.game === record.game && base.set === record.set && base.lang === record.lang
      && /\benhanced booster (?:box|display)\b/i.test(record.name)
      && literalTitleKey(record.name.replace(/\benhanced\s+/i, '')) === literalTitleKey(base.name)))
    return [...matches, ...siblings].slice(0, take).map(hydrateSealed)
  }
  const found = byLiteral(candidates)
  if (found.length) return literalResults(found, candidates)
  // "Magic" can also be a literal product-line word (e.g. a Yu-Gi-Oh!
  // set), unlike MTG or Magic: The Gathering. A selected game may correct
  // that interpretation only for a complete literal match, never fuzzily.
  const literalGames = explicitScope
    ? allowedGames.filter(game => game === explicitScope[0])
    : weakMagicLabel.test(text) ? allowedGames : intent.games
  const literalFiles = gameFiles(literalGames)
  if (literalFiles.some(({ file }) => !files.some(part => part.file === file))) {
    const further = uniqueCandidates(await loadParts(literalFiles))
    signal?.throwIfAborted()
    const equivalent = byLiteral(further)
    if (equivalent.length) return literalResults(equivalent, further)
  }
  if (throwIfUnavailable && parts.length && parts.every(p => !p.snapshot.available)) throw new Error('sealed_catalog_unavailable')
  if (!candidates.length) return []
  const legacy = () => legacySealedRank(intent, candidates)
    .filter(({ record }) => !singlePackage(text) || !/\bcase\b/i.test(record.name))
  const finish = rows => rows.slice(0, take).map(hydrateSealed)
  const legacyFallback = () => finish(legacy())
  const key = `sealed:${files.map(p => p.file).sort().join(',')}`
  const revision = parts.map(p => p.snapshot.revision || 0).join(',')
  // Game-only browse has to return the full partition, not a top-K
  // shortlist. No fuzzy inference is needed for a catalogue partition.
  if (intent.browse || !useUnifiedSealedSearch) return legacyFallback()
  try {
    await retrieval.initialize(candidates.map(c => c.record), { key, revision })
    signal?.throwIfAborted()
    const found = await retrieval.search(workerQuery(text, candidates),
      { type: 'sealed', limit: Math.min(MAX_WORKER_RESULTS, take) }, { key, signal })
    if (found.status === 'invalid' || found.intent?.issue) return []
    const positions = new Map()
    for (const candidate of candidates) {
      const identity = sealedIdentityKey(candidate.record)
      positions.set(identity, positions.has(identity) ? null : candidate)
    }
    const emitted = new Set()
    const ranked = []
    for (const hit of found.results || []) {
      if (hit.type !== 'sealed') continue
      const identity = sealedIdentityKey(hit)
      const candidate = positions.get(identity)
      if (!candidate || emitted.has(identity)) continue
      emitted.add(identity)
      ranked.push(candidate)
    }
    if (!ranked.length)
      return !mayUseLegacyAfterMiss(found.intent) ? [] : legacyFallback()
    // Preserve unbounded legacy catalog navigation if the bounded engine
    // returned less than its own total; never equate the top K with all rows.
    if (ranked.length < found.total && take > ranked.length && mayUseLegacyAfterMiss(found.intent)) {
      for (const candidate of legacy()) {
        const identity = sealedIdentityKey(candidate.record)
        if (!emitted.has(identity) && positions.get(identity)) {
          ranked.push(candidate)
          emitted.add(identity)
        }
      }
    }
    // A broad, ordinary booster-box query previously showed its matching
    // case after the single display. Preserve the visibly named sibling
    // without allowing cases to win the display rank or relaxing language.
    if (['display', 'box'].includes(found.intent?.format) && intent.mentionsBox && !intent.mentionsCase
      && !found.intent.edition && !found.intent.lang && !found.intent.codes?.length && showCaseSibling(text, intent)) {
      const displayKeys = new Set(ranked.map(c => `${c.record.game}:${c.record.lang}:${c.record.name.toLowerCase()}`))
      for (const candidate of legacy()) {
        const { record } = candidate
        const identity = sealedIdentityKey(record)
        const name = record.name.toLowerCase()
        if (!emitted.has(identity) && positions.get(identity) && / case$/.test(name)
          && displayKeys.has(`${record.game}:${record.lang}:${name.slice(0, -5)}`)) {
          ranked.push(candidate)
          emitted.add(identity)
        }
      }
    }
    const browseSet = !found.intent?.format && !found.intent?.codes?.length
      && /^(?:origins|terastal fest(?: ex)?)$/.test(intent.query)
    // The literal set outranks its supplements. Within the same group,
    // preserve Worker order except for the pre-existing set browse layout.
    ranked.sort((a, b) => sealedGroupRank(intent, a.record.set) - sealedGroupRank(intent, b.record.set)
      || (browseSet ? sealedFormatRank(intent, a.record.name) - sealedFormatRank(intent, b.record.name) : 0))
    return finish(ranked)
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    signal?.throwIfAborted()
    // Older browsers, worker timeout and CSP failure keep the known search.
    return legacyFallback()
  }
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
