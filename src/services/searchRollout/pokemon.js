// A projection of the app's published Pokémon catalogs, not a second card
// registry. Engine records contain identity/search terms only. The result
// sidecar keeps the native app IDs and reuses the existing quote readers.
import { enPriceKey, normEnNumber } from '../tcg/enPriceKey.js'
import { reviewedJpPromoAt } from '../tcg/jpReviewedPromos.js'

const DATA = 'https://raw.githubusercontent.com/novaoc/rarebox-data/main/catalog'
const OPTIONAL_METADATA_MS = 700
const aliasesBySet = {
  'en:sv3pt5': ['SV3.5', '151'], 'ja:sv2a': ['151'],
  'en:sv1': ['SV01'], 'en:sv2': ['SV02'], 'en:sv3': ['SV03'],
  'en:sv4': ['SV04'], 'en:sv5': ['SV05'], 'en:sv6': ['SV06'],
  'en:sv7': ['SV07'], 'en:sv8': ['SV08'], 'en:sv9': ['SV09'],
  'en:me1': ['ME01'], 'en:me2': ['ME02'], 'en:me3': ['ME03'],
  'en:me4': ['ME04'], 'en:me5': ['ME05'], 'en:me6': ['ME06'],
}
const extraSetNames = {
  'ja:sv8a': ['Terastal Fest', 'Terastal Fest ex', 'Terastal Festival'],
}
const knownEnLabels = { swsh7: 'Evolving Skies', sv3pt5: '151', me1: 'Mega Evolution' }
const positiveSku = value => /^[1-9]\d{0,15}$/.test(String(value ?? '')) ? String(value) : null
const text = value => String(value ?? '').trim()
const titleKey = value => text(value).normalize('NFKC').toLowerCase().replace(/\s*\(jp\)$/i, '').replace(/\s+/g, ' ')
const setNumberKey = (sid, n) => enPriceKey(sid, n)
const keyFor = (lang, sid) => lang + ':' + text(sid).toLowerCase()
const nonSingles = /\b(?:set of \d+|lot of \d+|booster (?:box|pack))\b/i
const FALLBACK_PRINTING = {
  reverseHolofoil: 'Reverse Holofoil', holofoil: 'Holofoil', normal: 'Normal',
  '1stEditionNormal': 'First Edition Normal', '1stEditionHolofoil': 'First Edition Holofoil',
  unlimitedNormal: 'Unlimited Normal', unlimitedHolofoil: 'Unlimited Holofoil',
  shadowlessNormal: 'Shadowless Normal', shadowlessHolofoil: 'Shadowless Holofoil',
  masterball: 'Master Ball', pokeball: 'Poke Ball', mirror: 'Mirror Foil',
}
const EXACT_FINISH = {
  normal: 'normal', holo: 'holofoil', 'reverse-holo': 'reverseHolofoil',
  'master-ball': 'masterball', 'poke-ball': 'pokeball', mirror: 'mirror',
}

/** Route a finish query without loading every current quote at startup.
 * The engine matches the remainder, then the app quote owner must verify
 * this exact finish on each native printing. Call only for precise card
 * lookups; caller must retain legacy fallback if any hydration fails.
 */
export function splitPokemonFinishQuery(value) {
  const input = text(value).normalize('NFKC')
  if (/\b(?:1st|first)\s+edition\b|\b(?:unlimited|shadowless)\b/i.test(input)) return null
  const rx = /(?<![\p{L}\p{N}])(?:reverse[\s-]+holo(?:foil)?|master[\s-]*ball|pok[eé][\s-]*ball|mirror[\s-]+(?:holo(?:foil)?|foil)|non[\s-]*(?:holo(?:foil)?|foil)|holo(?:foil)?)(?![\p{L}\p{N}])/giu
  const hits = [...input.matchAll(rx)]
  if (hits.length !== 1) return null
  const [match] = hits
  const query = (input.slice(0, match.index) + ' ' + input.slice(match.index + match[0].length)).trim().replace(/\s+/g, ' ')
  if (!query) return null
  const term = match[0].toLowerCase()
  const printing = term.startsWith('reverse') ? 'reverse-holo'
    : term.startsWith('master') ? 'master-ball'
      : term.startsWith('pok') ? 'poke-ball'
        : term.startsWith('mirror') ? 'mirror' : term.startsWith('non') ? 'normal' : 'holo'
  // These are source schemas, not language guesses: the English quote
  // map calls it reverseHolofoil, while JP supplies distinct mirror and
  // stamped finishes. An explicit conflicting language still fails closed.
  const lang = ['reverse-holo', 'holo'].includes(printing) ? 'en'
    : ['master-ball', 'poke-ball', 'mirror'].includes(printing) ? 'ja' : undefined
  return { query, printing, ...(lang ? { lang } : {}) }
}

function setMap(source) {
  return new Map((Array.isArray(source) ? source : []).filter(row => text(row?.id))
    .map(row => [text(row.id).toLowerCase(), row]))
}

function unpackRows(snapshot) {
  return Array.isArray(snapshot?.cards) ? snapshot.cards : []
}

function pushRow(out, source, setId, number, name, appId, sku = null) {
  setId = text(setId)
  number = text(number)
  name = text(name)
  if (!setId || !number || !name || !appId) return
  out.push({ source, setId, number, name, appId, sku, lang: source === 'jp' ? 'ja' : 'en' })
}

function printingFields(row, key, enVariants, jpVariants) {
  const map = row.source === 'en' ? enVariants : row.source === 'jp' ? jpVariants : null
  const variants = Object.keys(map?.[key] || {}).filter(k => Object.hasOwn(FALLBACK_PRINTING, k))
  return { variantKeys: variants, printingAliases: variants.map(k => FALLBACK_PRINTING[k]) }
}

/** Input is actual published Rarebox source schemas. Passing price assets
 * is optional; if provided only their verified finish keys are projected,
 * not their values. Supply labels/denominators from the public set catalogs. */
export function adaptPokemonCatalog({
  namesSnapshot, extrasSnapshot, jpSnapshot, enSets, jpSets, enPriceAsset, jpPriceAsset,
} = {}) {
  const seeds = []
  const enMeta = setMap(enSets)
  const jpMeta = setMap(jpSets)
  for (const row of unpackRows(namesSnapshot)) {
    if (!Array.isArray(row) || row[0] !== 'pokemon') continue
    const [, sid, number, name, id] = row
    // Preserve exceptional native IDs such as cel25c-4_A. Never build a
    // replacement from the printed number if the source omitted its ID.
    if (typeof sid !== 'string' || typeof id !== 'string' || !id.startsWith(sid + '-')) continue
    pushRow(seeds, 'en', sid, number, name, id)
  }
  for (const row of unpackRows(extrasSnapshot)) {
    if (!Array.isArray(row)) continue
    const [sid, number, name, , pid] = row
    const sku = positiveSku(pid)
    if (!/^x-[a-z0-9]+$/i.test(text(sid)) || !sku) continue
    pushRow(seeds, 'extra', sid, number, name, sid + '-' + normEnNumber(number), sku)
  }
  for (const row of unpackRows(jpSnapshot)) {
    if (!Array.isArray(row)) continue
    const [sid, number, name, , pid] = row
    const sku = positiveSku(pid)
    if (!sku) continue
    const promo = reviewedJpPromoAt(sid, number)
    if (promo && (sku !== promo.sku || name !== promo.name)) continue
    pushRow(seeds, 'jp', sid, number, name, sid + '-' + number, sku)
  }

  // Count precisely the same normalized key the app's existing price and
  // detail lookups use. Multiple catalog SKUs at that key are never safe to
  // resolve using a first/last match. Dedup only repeated identical rows.
  const uniqueSeeds = new Map()
  for (const row of seeds) uniqueSeeds.set(JSON.stringify([row.source, row.setId, row.number, row.appId, row.sku, row.name]), row)
  const groups = new Map()
  for (const row of uniqueSeeds.values()) {
    const group = row.lang + ':' + setNumberKey(row.setId, row.number)
    groups.set(group, (groups.get(group) || 0) + 1)
  }

  const records = []
  const byId = new Map()
  const counts = { en: 0, ja: 0, extras: 0, blocked: 0 }
  for (const row of uniqueSeeds.values()) {
    const { source, setId, number, name, appId, sku, lang } = row
    const sid = setId.toLowerCase(), key = keyFor(lang, sid)
    const metadata = source === 'extra' ? extrasSnapshot?.sets?.[setId]
      : lang === 'ja' ? jpMeta.get(sid) : enMeta.get(sid)
    const label = text(metadata?.name || (lang === 'ja' ? jpSnapshot?.sets?.[sid]?.en : knownEnLabels[sid]) || setId)
    const sameNumber = groups.get(lang + ':' + setNumberKey(setId, number))
    const identityBlocked = sameNumber > 1 || nonSingles.test(name)
    // Engine IDs can disambiguate SKU results without changing the legacy
    // app id that stable original-printing records need for persistence.
    const id = identityBlocked && sku ? 'pkm:' + lang + ':sku:' + sku : appId
    if (byId.has(id)) continue
    const printedTotal = Number(metadata?.printedTotal) || Number(/\/(\d+)$/.exec(number)?.[1]) || null
    const setCodes = [metadata?.ptcgoCode, metadata?.abbrev, ...(aliasesBySet[key] || [])].filter(Boolean)
    // Set-name aliases belong to set metadata. In particular MEW is also
    // a real card name, so never consume it unconditionally as a set code.
    const setAliases = [metadata?.nameJa, ...(extraSetNames[key] || [])].filter(Boolean)
    const unverifiedQuote = lang === 'ja' && reviewedJpPromoAt(setId, number)
    const { variantKeys, printingAliases } = identityBlocked || unverifiedQuote ? { variantKeys: [], printingAliases: [] }
      : printingFields(row, setNumberKey(setId, number), enPriceAsset?.variants, jpPriceAsset?.variants)
    records.push({
      id, game: 'pokemon', type: 'card', lang, name, setId, set: label, number,
      ...(sku ? { sku } : {}), ...(printedTotal ? { printedTotal } : {}),
      ...(setCodes.length ? { setCodes } : {}), ...(setAliases.length ? { setAliases } : {}),
      ...(printingAliases.length ? { printingAliases } : {}),
      // Engine grade-destination synthesis must never run for blocked rows.
      ...(identityBlocked ? { identityBlocked: true } : {}),
    })
    byId.set(id, {
      id, appId, game: 'pokemon', name, number, setId, set: label,
      _lang: lang, ...(lang === 'ja' ? { jp: true } : {}),
      tcgplayerId: sku, source, variantKeys, identityBlocked, hydrationRequired: true,
    })
    counts[source === 'extra' ? 'extras' : lang]++
    if (identityBlocked) counts.blocked++
  }
  return { records, byId, coverage: { ...counts, enMetadata: enMeta.size, jpMetadata: jpMeta.size } }
}

function optionalMetadata(promise) {
  let timer
  const deadline = new Promise(resolve => { timer = setTimeout(resolve, OPTIONAL_METADATA_MS, null) })
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer))
}

async function fetchPublicJson(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(4500), credentials: 'omit' })
  if (!r.ok) throw new Error('pokemon_search_snapshot_' + r.status)
  return r.json()
}

/** Consumers can inject already fetched shared snapshots. A missing source
 * never silently claims complete coverage; route it to the existing path. */
export async function loadPokemonSearchCatalog({
  fetchJson = fetchPublicJson, namesSnapshot, extrasSnapshot, jpSnapshot, enSets, jpSets,
  enPriceAsset, jpPriceAsset,
} = {}) {
  const load = (value, url) => value !== undefined ? value : Promise.resolve().then(() => fetchJson(url)).catch(() => null)
  const [names, extras, jp, englishSets, japaneseSets] = await Promise.all([
    load(namesSnapshot, '/name-index.json'), load(extrasSnapshot, '/en-extras.json'),
    load(jpSnapshot, '/jp-index.json'),
    optionalMetadata(load(enSets, DATA + '/pokemon/sets.json')),
    optionalMetadata(load(jpSets, DATA + '/pokemon-ja/sets.json')),
  ])
  return adaptPokemonCatalog({
    namesSnapshot: names, extrasSnapshot: extras, jpSnapshot: jp, enSets: englishSets,
    jpSets: japaneseSets, enPriceAsset, jpPriceAsset,
  })
}

/** Hydrate only displayed or selected search hits through the app quote
 * owners. Unverified/ambiguous listing stays browse-only, never graded or
 * saved as an unrelated printing. `readers` injection is for tests. */
export async function hydratePokemonSearchHit(source, { printing, readers, signal } = {}) {
  if (signal?.aborted) return null
  if (!source || source.identityBlocked || !source.appId) return null
  const variant = printing ? EXACT_FINISH[printing] || null : null
  if (printing && !variant) return null
  const read = readers?.[source.source] || ({
    en: async id => (await import('../englishPokemonCatalog.js')).englishCardById(id),
    jp: async id => (await import('../pokemonApi.js')).getJapaneseCatalogCard(id),
    extra: async id => (await import('../enExtras.js')).extraCardById(id),
  })[source.source]
  if (!read) return null
  const raw = await Promise.resolve().then(() => read(source.appId)).catch(() => null)
  if (signal?.aborted || !raw || raw.id !== source.appId || keyFor(source._lang, raw.set?.id) !== keyFor(source._lang, source.setId)
  || titleKey(raw.name) !== titleKey(source.name) || text(raw.number) !== text(source.number)
  || (source.source === 'jp' && (raw._lang !== 'ja' || positiveSku(raw.tcgplayerId) !== source.tcgplayerId))
  || (source._lang === 'en' && raw._lang === 'ja')) return null
  if (variant && !Object.hasOwn(raw.tcgplayer?.prices || {}, variant)) return null
  const getMarket = readers?.getMarketPrice || (await import('../pokemonApi.js')).getMarketPrice
  const quote = getMarket(raw, variant)
  const price = variant ? quote : quote?.price
  return {
    ...source, id: source.appId, number: text(raw.number), set: raw.set.name || source.set,
    image: raw.images?.small || '', rarity: raw.rarity || '', price: price ?? null,
    priceVariant: variant || quote?.variant || null, priceStamp: price != null ? raw._priceStamp || null : null,
    hydrationRequired: false, _raw: { ...raw, tcgplayerId: source.tcgplayerId || raw.tcgplayerId },
  }
}

// This catalog family uses its complete printed number in the native ID.
// Read that one card, then verify the name, language, set, number and any
// requested finish. A missing or mismatching printing ends the search.
export async function findSwshPromo(query, number, { signal, readers } = {}) {
  if (signal?.aborted) return null
  const finish = splitPokemonFinishQuery(query)
  if (finish?.lang === 'ja') return null
  const title = (finish?.query ?? query).split(/\s+/)
    .filter(token => token.replace(/^#/, '').toUpperCase() !== number).join(' ')
    .replace(/\b(?:SWSH Black Star Promos|swshp|en|eng|english)\b/gi, ' ')
    .replace(/^\s*(?:pok[eé]mon|pkmn|pkm)\s+/i, '')
  const id = 'swshp-' + number
  const read = readers?.en || (async key => (await import('../englishPokemonCatalog.js')).englishCardById(key))
  const raw = await read(id).catch(() => null)
  if (!raw?.name || (raw._lang && raw._lang !== 'en') || signal?.aborted) return null
  const words = value => value.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []
  const nameWords = words(raw.name)
  if (!words(title).every(word => nameWords.includes(word))) return null
  const source = { game: 'pokemon', source: 'en', _lang: 'en', appId: id, name: raw.name, number,
    setId: 'swshp', set: 'SWSH Black Star Promos' }
  return hydratePokemonSearchHit(source, {
    printing: finish?.printing, signal, readers: { ...readers, en: async () => raw },
  })
}
