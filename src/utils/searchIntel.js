/**
 * Search intelligence for the booth pickers — understands the shorthand
 * collectors actually type instead of treating the box as dumb text:
 *
 *   "mega charizard ex JP"   → Japanese Pokémon only
 *   "charizard M2"           → JP sets starting M2 (Inferno X …)
 *   "luffy OP-05"            → One Piece, Awakening of the New Era
 *   "pikachu SV8 ENG"        → English Pokémon, Surging Sparks
 *   "blue-eyes MRD"          → Yu-Gi-Oh!, Metal Raiders
 *
 * Two parts:
 *   parseQuery(q)  — splits language tokens (JP/ENG…) and set codes out of
 *                    the text, resolving codes against the real set lists
 *                    (cached browse data; offline-tolerant)
 *   smartSearch(q) — runs the right sources with the cleaned text and
 *                    filters to the resolved sets; returns
 *                    { cards, sealed, understood } where `understood` is a
 *                    human-readable badge list for the UI
 */

import { multiSearch } from '../services/tcg/multiSearch'
import { searchSealed } from '../services/sealedIndex'
import { explicitlySealedSearch, sealedIdentifier } from './sealedSearchQuery.js'
import { titleKey, buildCardTitles } from '../services/cardTitles.js'
import { searchJapanese, indexedJapaneseSets, loadJapaneseIndex, searchJapanesePrinting } from '../services/jpSearch'
import { printedKey, printedSets } from '../services/tcg/printedCatalog.js'
import { searchEnExtras } from '../services/enExtras'
import { getSets as getPokemonSets, getJapaneseSets, JP_EN_NAMES, getMarketPrice } from '../services/pokemonApi'
import { searchEnglishCatalog, indexedEnglishSets, hasIndexedEnglishPrinting } from '../services/englishPokemonCatalog.js'
import { getProvider } from '../services/tcg/providers'
import { findNamedOpPrintings, opIntent, searchOpPrintings } from '../services/tcg/onePieceSearch.js'
import { findMagicPrinting, findYgoSetPrintings, findYgoPasscode } from '../services/tcg/providers.js'
import { scopeCardQuery, swshPromoNumber, splitPrintingCode, isMagicCollectorNumber, exactYgoRaritySuffix } from '../services/tcg/printingSearch.js'
import { tokenMatch } from './search.js'
import { rankProviderCards } from '../services/searchRollout/rank.js'
import { resolveNickname as resolveNicknameEarly } from './nicknames.js'

const LANG_JA = /^(jp|jpn|jap|japanese)$/i
const LANG_EN = /^(en|eng|english)$/i

// ── Set-code index (lazy, cached, offline-tolerant) ─────────────────────

let _codeIndex = null
let _building = null
let _partialIndex = null

function addCode(index, code, entry) {
  if (!code) return
  const key = String(code).toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (key.length < 2) return
  if (!index.has(key)) index.set(key, [])
  index.get(key).push(entry)
}

function addName(names, name, entry) {
  const key = String(name || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (key.length < 3) return
  if (!names.has(key)) names.set(key, [])
  names.get(key).push(entry)
}

async function buildCodeIndex() {
  const index = new Map()
  _partialIndex = index
  const names = new Map()
  index.NAMES = names // piggyback — both built together, cached together
  // A blocked live set API must not turn an exact code into a fuzzy name.
  for (const [game, labels] of Object.entries(printedSets)) {
    for (const [setId, name] of Object.entries(labels)) {
      const set = { game, setId, name, lang: null, total: 0 }
      addCode(index, setId, set)
      addName(names, name, set)
    }
  }
  // Build from the same local identities used by search, not exclusively
  // from remote lists that may arrive after the first query (or never).
  const pokemonSets = new Map()
  const indexPokemon = (lang, sets) => {
    for (const s of sets || []) {
      const key = lang + ':' + s.id
      let e = pokemonSets.get(key)
      if (!e) {
        e = { game: 'pokemon', lang, setId: s.id, name: s.id, total: 0 }
        pokemonSets.set(key, e)
        addCode(index, s.id, e)
      }
      if (s.ptcgoCode) addCode(index, s.ptcgoCode, e)
      if (lang === 'en' && s.id === 'swsh7') addCode(index, 'EVS', e)
      e.total = Math.max(e.total, s.total || s.printedTotal || 0)
      const label = (lang === 'ja' && JP_EN_NAMES[s.id]) || s.name
      if (!label || label === s.id || label === e.name) continue
      e.name = label
      addName(names, label, e)
      if (lang === 'ja' && s.id.toLowerCase() === 'sv8a') {
        for (const alias of ['Terastal Festival', 'Terastal Fest', 'Terastal Fest ex']) addName(names, alias, e)
      }
    }
  }
  const jobs = [
    getPokemonSets().then(sets => indexPokemon('en', sets)),
    getJapaneseSets().then(sets => indexPokemon('ja', sets)),
    indexedEnglishSets().then(sets => indexPokemon('en', sets)),
    indexedJapaneseSets().then(sets => indexPokemon('ja', sets)),
    ...['mtg', 'yugioh', 'lorcana', 'one-piece', 'riftbound'].map(g =>
      getProvider(g)?.getSets().then((sets) => {
        for (const s of sets || []) {
          const e = { game: g, lang: null, setId: s.id, name: s.name, total: s.total || 0 }
          addCode(index, s.code, e)
          addCode(index, s.id, e)
          addName(names, s.name, e)
        }
      })),
  ]
  await Promise.allSettled(jobs)
  return index
}

async function codeIndex() {
  if (_codeIndex) return _codeIndex
  if (!_building) _building = buildCodeIndex().then(i => { _codeIndex = i; return i })
  return _building
}

/** Kick the set-list fetches off early (call when a search UI opens) so the
 *  first real search finds the index already built. */
export function warmSearchIntel() {
  codeIndex().catch(() => {})
  loadTitleIndex().catch(() => {})
}

/** Awaitable readiness (tests, optional UI states). */
export function searchIntelReady() {
  return codeIndex()
}

// A cold code index fans out to 7 APIs (YGO alone lists 1,018 sets) — that
// must NEVER gate a search. Race a short window; on miss the search runs
// without set-code resolution and the build finishes for the next one.
const INDEX_WAIT_MS = 600
async function codeIndexFast() {
  if (_codeIndex) return _codeIndex
  return Promise.race([
    codeIndex().catch(() => null),
    // Slow or offline providers must not hide already-cached set codes.
    new Promise(res => setTimeout(() => res(_partialIndex), INDEX_WAIT_MS)),
  ])
}

// A separated regional collector suffix signals an exact printing: "DR3 EN013".
// Do not infer a code from generic letters followed by digits: "Dragon LV3"
// is an ordinary title. A legacy hyphenated
// printing (e.g. LOB-001) is eligible when its native set is already verified.
const YGO_REGION_COLLECTOR = /^(?:EN[A-Z]?|AE|DE|ES|FR|IT|JP|KR|PT|SC|SP|TC)\d{2,4}$/
const YGO_LEGACY_COLLECTOR = /^(?:[AEFGIS])?\d{1,4}$/
const YGO_SET_PREFIX = /^[A-Z0-9]{2,8}$/

function scopedYgoCode(tokens, index) {
  const canon = tokens.map(token => token.replace(/[\u2010-\u2015\u2212]/g, '-').toUpperCase())
  // An explicit compound always outranks inferred whitespace.
  for (const regional of [true, false]) {
    for (let at = 0; at < canon.length; at++) {
      const [prefix, collector, extra] = canon[at].split('-')
      if (extra !== undefined || !collector || !YGO_SET_PREFIX.test(prefix)) continue
      if (regional ? YGO_REGION_COLLECTOR.test(collector) :
          YGO_LEGACY_COLLECTOR.test(collector) && index?.get(prefix)?.some(set => set.game === 'yugioh')) {
        return { code: canon[at], at, consumeNext: false }
      }
    }
  }
  for (let at = 0; at + 1 < canon.length; at++) {
    const [prefix, collector] = canon.slice(at, at + 2)
    if (YGO_SET_PREFIX.test(prefix) && YGO_REGION_COLLECTOR.test(collector)) {
      return { code: prefix + '-' + collector, at, consumeNext: true }
    }
  }
  return null
}

// Do not wait for every game's cold registry on an explicit YGO printing.
// Public name rows can identify a native set title, never supply a card/
// rarity/quote: the existing exact provider path must still verify all three.
async function ygoExactCodeIndex(index, code) {
  const prefix = code.split('-')[0]
  if (index?.get(prefix)?.some(set => set.game === 'yugioh')) return index
  const onceAvailable = promise => promise.then(rows => {
    if (!rows?.length) throw new Error('No matching Yu-Gi-Oh set')
    return rows
  })
  const native = onceAvailable(getProvider('yugioh').getSets().then(rows =>
    rows.filter(row => String(row.code).toUpperCase() === prefix)))
  const shipped = onceAvailable(import('../services/nameSearch.js').then(async ({ loadIndex }) => {
    const titles = new Set()
    const literal = new Set()
    for (const [game, title, printed] of await loadIndex()) {
      if (game !== 'yugioh' || typeof title !== 'string' || !title || title.length > 160 ||
          typeof printed !== 'string' || !printed.toUpperCase().startsWith(prefix + '-')) continue
      titles.add(title)
      if (printed.toUpperCase() === code) literal.add(title)
    }
    const candidates = literal.size ? literal : titles
    return candidates.size <= 3 ? [...candidates].map(name => ({ id: name, name, total: 0 })) : []
  }))
  let timer
  try {
    const rows = await Promise.race([
      Promise.any([native, shipped]).catch(() => null),
      new Promise(resolve => { timer = setTimeout(() => resolve(null), 1700) }),
    ])
    if (!rows?.length) return index
    // Scope provisional hints to this query. Do not poison the authoritative
    // registry, or replace other games sharing the same set abbreviation.
    const partial = new Map(index || [])
    partial.NAMES = index?.NAMES
    partial.set(prefix, [...(index?.get(prefix) || []),
      ...rows.map(row => ({ game: 'yugioh', setId: row.id, name: row.name, lang: null, total: row.total || 0 }))])
    return partial
  } finally { clearTimeout(timer) }
}

/** Token looks like a deliberate set code, not a word. */
function codeLike(rawToken) {
  // digit-bearing: EB2, OP-05, SV8a, sv3pt5, 2x2 — letters/digits mixed tails
  if (/\d/.test(rawToken)) return /^[A-Za-z]{0,5}-?\d{1,4}[A-Za-z]{0,3}\d{0,2}$/.test(rawToken)
  // pure letters: ALL-CAPS always; lowercase only via the exact-resolve +
  // stoplist path in parseQuery (sellers type "yasuo ogn" without shifting)
  return /^[A-Za-z]{3,5}$/.test(rawToken)
}

// English words that double as set codes/abbreviations — never auto-eat
// these from a lowercase query ("ice charizard" must search the words)
const CODE_STOPWORDS = new Set([
  'the', 'and', 'art', 'box', 'ice', 'war', 'one', 'two', 'six', 'ten',
  'all', 'mega', 'dark', 'fire', 'star', 'time', 'ace', 'don', 'king',
  'gold', 'evil', 'hero', 'fury', 'aqua', 'wild', 'jack', 'card', 'rare', 'mew',
])

function resolveCode(index, rawToken, { exactOnly = false } = {}) {
  const key = rawToken.toUpperCase().replace(/[^A-Z0-9]/g, '')
  // Sets publish zero-padded codes ("EB-02", "OP-05") but people type the
  // short form ("eb2", "op5") — try the digit-padded variant too.
  const keys = [key]
  const m = /^([A-Z]+)(\d)([A-Z]*)$/.exec(key)
  if (m) keys.push(`${m[1]}0${m[2]}${m[3]}`)
  for (const k of keys) {
    const exact = index.get(k)
    if (exact?.length) return exact
  }
  // Public English Pokémon products use ME01, SV01, SV02, etc. The
  // catalog stores me1, sv1, sv2. Never shadow an exact cross-game code,
  // coerce a JP code, or turn an unrecognised "SB" into a priced "SV".
  const padded = /^(ME|SV)0([1-9])$/.exec(key)
  if (padded) {
    const hits = index.get(padded[1] + padded[2])?.filter(s => s.game === 'pokemon' && s.lang === 'en')
    if (hits?.length) return hits
  }
  if (exactOnly) return null
  // prefix family for digit-bearing tokens: "M2" → M2a/M2b, "SV8" → sv8/sv8a
  if (/\d/.test(key)) {
    for (const k of keys) {
      const hits = []
      for (const [ik, entries] of index) {
        if (ik.startsWith(k)) hits.push(...entries)
      }
      if (hits.length && hits.length <= 12) return hits
    }
  }
  return null
}

// ── Query parsing ────────────────────────────────────────────────────────

// "110", "110/80", "#110" — a collector number (unless it names a set
// like "151", or sits next to sealed-product words: "151 booster box")
const NUMBER_TOKEN = /^#?(\d{1,3})(?:\/\d{1,3})?$/
const SEALED_WORDS = new Set(['booster', 'box', 'etb', 'bundle', 'tin', 'pack', 'collection', 'display', 'case', 'blister', 'deck'])
const TEXT_EXPAND = { etb: 'elite trainer box' }

// Rarity shorthand collectors type. Two-letter codes must be typed in CAPS
// (lowercase "ar"/"sp" are too word-like); 3+ letters accepted any case.
const RARITY_WORDS = new Set([
  'sar', 'ar', 'sr', 'ssr', 'ur', 'sec', 'chr', 'sp', 'spr', 'manga', 'aa', 'alt', 'promo', 'sir', 'ir',
])
const RARITY_CAPS_ONLY = new Set(['ar', 'sr', 'ur', 'sp', 'aa', 'ir'])
// first word of two-word rarity phrases ("alt art", "full art", "alternate art")
const RARITY_PHRASE_HEAD = new Set(['alt', 'full', 'alternate', 'alternative'])

function rarityLabel(r) {
  return r.length <= 3
    ? r.toUpperCase()
    : r.replace(/\b[a-z]/g, ch => ch.toUpperCase()) // "alt art" → "Alt Art"
}

// These edition nicknames are unambiguous after Black Lotus, but aren't
// global set aliases: words such as Alpha can belong to other card names.
const BLACK_LOTUS_EDITIONS = {
  alpha: ['lea', 'Limited Edition Alpha'],
  beta: ['leb', 'Limited Edition Beta'],
  unlimited: ['2ed', 'Unlimited Edition'],
}

function blackLotusEdition(q, game) {
  if (game && game !== 'mtg') return null
  const match = /^(black\s+lotus)\s+(alpha|beta|unlimited)(?:\s+edition)?((?:\s+(?:#?\d{1,3}|en|eng|english|non[ -]?foil|normal|foil|etched))*)$/i.exec(String(q || '').trim())
  if (!match) return null
  const [setId, name] = BLACK_LOTUS_EDITIONS[match[2].toLowerCase()]
  return { clean: match[1] + match[3], set: { game: 'mtg', setId, name, lang: null } }
}

// Use shipped card identities to distinguish names from coincidental set
// codes. These lookups only protect input tokens; they do not select a
// printing or supply a quote. Search still verifies identity and filters.

// Normalize the complete public catalogs off-thread. A one-shot worker
// leaves a synchronous lookup for warm queries and releases the raw rows.
async function titleDirectory() {
  if (typeof Worker !== 'undefined') {
    let worker, timer
    try {
      return await new Promise((resolve, reject) => {
        worker = new Worker(new URL('../services/cardTitles.worker.js', import.meta.url), { type: 'module' })
        worker.onmessage = event => event.data ? resolve(event.data) : reject()
        worker.onerror = worker.onmessageerror = reject
        timer = setTimeout(reject, 11000)
      })
    } catch {
      // Worker creation may be blocked. Reuse the existing index readers.
    } finally {
      clearTimeout(timer)
      worker?.terminate()
    }
  }
  const [en, ja] = await Promise.all([
    import('../services/nameSearch.js').then(({ loadIndex }) => loadIndex()).catch(() => []),
    loadJapaneseIndex().catch(() => []),
  ])
  return { names: buildCardTitles(en, ja), complete: Boolean(en.length && ja.length) }
}

let titleIndex
let titleIndexPending
function loadTitleIndex() {
  if (titleIndex) return Promise.resolve(titleIndex)
  return titleIndexPending ||= titleDirectory().then(({ names, complete }) => {
    if (complete) titleIndex = names
    return names
  }).finally(() => { titleIndexPending = null })
}

function cardTitleTokens(tokens, names, game) {
  const protectedTokens = new Set()
  const ja = tokens.some(t => LANG_JA.test(t))
  const en = tokens.some(t => LANG_EN.test(t))
  const qualifies = key => [...(names.get(key) || [])].some(source => {
    const [g, lang] = source.split(':')
    return (!game || g === game) && (!ja || lang === 'ja') && (!en || lang === 'en')
  })
  // Longest exact whole or edge title wins. Keep qualifiers available to
  // parse normally. A standalone uppercase code (MEW) is still a set browse.
  const start = tokens.findIndex(t => !LANG_JA.test(t) && !LANG_EN.test(t))
  let end = tokens.length
  while (end > start && (LANG_JA.test(tokens[end - 1]) || LANG_EN.test(tokens[end - 1]))) end--
  if (start < 0) return protectedTokens
  for (let size = end - start; size >= 1; size--) {
    for (const offset of [...new Set([start, end - size])]) {
      const span = tokens.slice(offset, offset + size)
      if (size === 1 && (size !== end - start || !/[a-z]/.test(span[0]))) continue
      if (!qualifies(titleKey(span.join(' ')))) continue
      for (let i = offset; i < offset + size; i++) protectedTokens.add(i)
      return protectedTokens
    }
  }
  return protectedTokens
}

// Use the same two- or three-word match as the parser below. Only bypass
// provider readiness for a full label and number with one known JP set.
function indexedJapaneseSetNumber(tokens) {
  if (tokens.length < 3 || tokens.length > 4 || !/^#\d+$/.test(tokens.at(-1))) return false
  const key = tokens.slice(0, -1).join('').toUpperCase().replace(/[^A-Z0-9]/g, '')
  const hits = _partialIndex.NAMES.get(key)
  return hits?.[0]?.lang === 'ja' && hits.every(hit => hit === hits[0])
}

export async function parseQuery(q, { game, cardTitles = true } = {}) {
  const edition = blackLotusEdition(q, game)
  const tokens = (edition?.clean ?? String(q || '').trim()).split(/\s+/)
  let lang = null
  let number = null
  let printingCode = null
  let rarity = null
  const sets = edition ? [edition.set] : []
  const soft = [] // code-shaped tokens that resolved to nothing — dropped from clean text
  const understood = []
  const rest = []
  const ready = _partialIndex && (!game || game === 'pokemon') &&
    (hasIndexedEnglishPrinting(String(q || '')) || indexedJapaneseSetNumber(tokens))
  let index = ready ? _partialIndex : await codeIndexFast()
  const ygoCode = game === 'yugioh' ? scopedYgoCode(tokens, index) : null
  if (ygoCode) index = await ygoExactCodeIndex(index, ygoCode.code)
  const names = index?.NAMES || null
  const magicScope = game === 'mtg' || !!edition || (!game && tokens.some(t =>
    index?.get(t.toUpperCase())?.some(set => set.game === 'mtg')))
  const sealedish = tokens.some(t => SEALED_WORDS.has(t.toLowerCase()))

  // multiword set NAMES first: "surging sparks", "metal raiders" — consume
  // consecutive tokens that exactly form a known set name
  let protectedTitle = new Set()
  const mayConsumeTitle = index && tokens.some((token, i) => {
    if (LANG_JA.test(token) || LANG_EN.test(token)) return false
    return NUMBER_TOKEN.test(token) || codeLike(token) || RARITY_WORDS.has(token.toLowerCase())
      || [2, 3].some(size => i + size <= tokens.length && names?.has(
        tokens.slice(i, i + size).join('').toUpperCase().replace(/[^A-Z0-9]/g, '')))
  })
  if (cardTitles && !edition && mayConsumeTitle && tokens.length <= 24) {
    let timer
    try {
      const titles = titleIndex || await Promise.race([
        loadTitleIndex(), new Promise(resolve => { timer = setTimeout(() => resolve(new Map()), 1000) }),
      ])
      protectedTitle = cardTitleTokens(tokens, titles, game)
    } finally { clearTimeout(timer) }
  }
  const consumed = new Set()
  if (names) {
    for (let n = 3; n >= 2; n--) {
      for (let i = 0; i + n <= tokens.length; i++) {
        if ([...Array(n).keys()].some(k => consumed.has(i + k) || protectedTitle.has(i + k) ||
            (ygoCode && (i + k === ygoCode.at || (ygoCode.consumeNext && i + k === ygoCode.at + 1))))) continue
        const key = tokens.slice(i, i + n).join('').toUpperCase().replace(/[^A-Z0-9]/g, '')
        const hits = names.get(key)
        if (hits?.length) {
          sets.push(...hits)
          for (let k = 0; k < n; k++) consumed.add(i + k)
        }
      }
    }
  }

  // A real compound printing code outranks digits in a name, e.g.
  // M-Warrior #1 LOB-EN076. Resolve before considering bare/# numbers.
  const explicitCodes = new Map()
  if (ygoCode) {
    const hit = splitPrintingCode(index, ygoCode.code)
    const ygoSets = hit?.sets.filter(set => set.game === 'yugioh')
    if (ygoSets?.length) explicitCodes.set(ygoCode.at, { ...hit, sets: ygoSets, consumeNext: ygoCode.consumeNext })
  } else if (game !== 'yugioh') {
    for (let i = 0; i < tokens.length; i++) {
      if (consumed.has(i) || protectedTitle.has(i)) continue
      const hit = splitPrintingCode(index, tokens[i], consumed.has(i + 1) || protectedTitle.has(i + 1) ? null : tokens[i + 1])
      if (hit && (!game || hit.sets.some(set => set.game === game))) {
        explicitCodes.set(i, hit)
        if (hit.consumeNext) i++
      }
    }
  }
  for (let i = 0; i < tokens.length; i++) {
    if (consumed.has(i)) continue
    const t = tokens[i]
    if (protectedTitle.has(i)) { rest.push(t); continue }
    const compound = !printingCode && explicitCodes.get(i)
    if (compound) {
      sets.push(...compound.sets)
      number = compound.number
      printingCode = compound.code
      if (compound.consumeNext) i++
      continue
    }
    if (LANG_JA.test(t)) { lang = 'ja'; continue }
    if (LANG_EN.test(t)) { lang = 'en'; continue }
    const tl = t.toLowerCase()
    // two-word rarity phrase: "alt art", "full art", "alternate art"
    if (!rarity && RARITY_PHRASE_HEAD.has(tl) && /^art$/i.test(tokens[i + 1] || '')) {
      rarity = `${tl} art`
      i++
      continue
    }
    if (!number && !explicitCodes.size) {
      const explicit = t.startsWith('#') && t.slice(1)
      if (magicScope && explicit && isMagicCollectorNumber(explicit)) {
        number = explicit
        continue
      }
      const m = NUMBER_TOKEN.exec(t)
      if (m) {
        // bare numbers can BE a set ("151") or part of a product name
        // ("151 booster box") — set/product wins over collector number
        const asSet = !t.includes('/') && !t.startsWith('#') && names?.get(t)
        if (asSet?.length) { sets.push(...asSet); continue }
        if (!t.includes('/') && !t.startsWith('#') && sealedish) { rest.push(t); continue }
        number = m[1]
        continue
      }
    }
    if (!rarity && RARITY_WORDS.has(tl) && (!RARITY_CAPS_ONLY.has(tl) || t === t.toUpperCase())) {
      rarity = tl
      continue
    }
    // MEW is also Scarlet & Violet—151's set code. In a familiar
    // Mew title it is the Pokémon name even when typed in all caps.
    const mewTitle = tl === 'mew' && /^(?:ex|v|vmax|gx|prime)$/i.test(tokens[i + 1] || '')
      && tokens.slice(0, i).every(token => LANG_EN.test(token) || LANG_JA.test(token))
    if (index && !mewTitle && codeLike(t)) {
      // lowercase letter-only tokens resolve EXACTLY or not at all, and
      // never when they're common words ("ice charizard")
      const lower = !/\d/.test(t) && t !== t.toUpperCase()
      if (!(lower && CODE_STOPWORDS.has(tl))) {
        const hits = game === 'yugioh'
          ? index.get(t.toUpperCase().replace(/[^A-Z0-9]/g, ''))?.filter(set => set.game === 'yugioh')
          : resolveCode(index, t, { exactOnly: lower })
        if (hits?.length) { sets.push(...hits); continue }
      }
      // Preserve verified card-name syntax such as "Armed Dragon LV3" in
      // the YGO name lane; an unknown word is not an exact set or printing.
      if (game === 'yugioh') { rest.push(t); continue }
      // A digit-bearing code-shaped token that resolved to NOTHING ("eb9",
      // a typo'd set) must not stay in the text — name matching would then
      // demand the literal token in the card name and zero the results.
      // Pure-letter tokens stay: they may be a real word ("MEGA").
      if (/\d/.test(t)) { soft.push(t); continue }
    }
    rest.push(TEXT_EXPAND[tl] || t)
  }

  // ambiguous codes resolve to multiple sets across games ("OP05" is both
  // One Piece's main set and YGO's OTS Tournament Pack 5) — the biggest
  // set is almost always the intent, and downstream order matters (badges,
  // sealed query, browse lane)
  sets.sort((a, b) => (b.total || 0) - (a.total || 0))
  // a JP-only set code implies Japanese even without the JP token
  if (!lang && sets.length && sets.every(s => s.lang === 'ja')) lang = 'ja'
  // language narrows ambiguous codes (e.g. a code matching both EN and JP)
  const setsFinal = lang ? sets.filter(s => !s.lang || s.lang === lang) : sets

  if (lang === 'ja') understood.push('Japanese only')
  if (lang === 'en') understood.push('English only')
  for (const s of dedupeSets(setsFinal)) {
    understood.push(`Set: ${s.name}${String(s.setId).toUpperCase() !== s.name.toUpperCase() ? ` (${s.setId})` : ''}`)
  }
  if (number) understood.push(`No. ${number}`)
  if (rarity) understood.push(`Rarity: ${rarityLabel(rarity)}`)

  // Offer, never apply, a possible transcription correction. An exact
  // native code in any game would already have resolved above.
  const uncertain = soft.find(t => /^sb-?0[12]$/i.test(t))
  const suggestion = uncertain && lang !== 'ja'
    ? tokens.map(t => t === uncertain ? 'SV0' + t.slice(-1) : t).join(' ')
    : null
  const conflictingLanguage = sets.length > 0 && !setsFinal.length
  return { unresolvedYgoCode: printingCode ? null : (ygoCode?.code || null), clean: rest.join(' '), lang, conflictingLanguage, printingCode, sets: dedupeSets(setsFinal), number, rarity, soft, understood, suggestion }
}

function dedupeSets(sets) {
  const seen = new Set()
  return sets.filter((s) => {
    const k = `${s.game}:${s.lang || ''}:${String(s.setId).toLowerCase()}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

// ── Result filtering ─────────────────────────────────────────────────────

function norm(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '')
}

function stripZeros(s) {
  return s.replace(/^0+(?=\d)/, '')
}

/** Collector-number match with zero-padding tolerance: "110" hits "110",
 *  "110/80"-style queries arrive pre-split, "012" hits "12", "110a" hits 110. */
function matchesNumber(card, number) {
  const want = stripZeros(String(number).toLowerCase())
  const n = stripZeros(String(card.number || '').toLowerCase())
  if (!n) return false
  if (n === want) return true
  const lead = /^\d+/.exec(n)?.[0]
  if (lead && stripZeros(lead) === want) return true
  // full-code numbers (OP05-060, MRD-060): the collector part is the TAIL
  const tail = /(\d+)\D*$/.exec(n)?.[1]
  return tail ? stripZeros(tail) === want : false
}

// Rarity shorthand → the strings APIs/names actually carry. Matched
// word-bounded against card.rarity AND card.name (covers "(SPR)", "(Manga)",
// "Luffy (Alternate Art)" suffixes).
const ALT_TERMS = ['alt art', 'alternate art', 'alternative art', 'alt']
const RARITY_EXPAND = {
  sar: ['sar', 'special art rare', 'special illustration rare'],
  sir: ['sir', 'special illustration rare'],
  ir: ['ir', 'illustration rare'],
  ar: ['ar', 'art rare', 'illustration rare'],
  sr: ['sr', 'super rare'],
  ssr: ['ssr'],
  ur: ['ur', 'ultra rare'],
  sec: ['sec', 'secret rare'],
  chr: ['chr', 'character rare'],
  sp: ['sp'],
  spr: ['spr'],
  manga: ['manga'],
  aa: ['aa', ...ALT_TERMS],
  alt: ALT_TERMS,
  'alt art': ALT_TERMS,
  'alternate art': ALT_TERMS,
  'alternative art': ALT_TERMS,
  'full art': ['full art'],
  promo: ['promo', 'promotional'],
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function matchesRarity(card, rarity) {
  const hay = `${card.rarity || ''} | ${card.name || ''}`
  const terms = RARITY_EXPAND[rarity.toLowerCase()] || [rarity.toLowerCase()]
  return terms.some(t => new RegExp(`(^|[^a-z])${escapeRe(t)}([^a-z]|$)`, 'i').test(hay))
}

// Understanding must never produce WORSE results than ignorance: a filter
// that would zero the list falls back to the unfiltered list instead.
function softFilter(items, pred) {
  const kept = items.filter(pred)
  return kept.length ? kept : items
}

function matchesSets(result, sets) {
  if (!sets.length) return true
  if (result.setId && (result.game === 'lorcana' || result.game === 'riftbound')) {
    return sets.some(s => s.game === result.game && norm(s.setId) === norm(result.setId))
  }
  if (!result.sealed && (result.game === 'yugioh' || result.game === 'mtg')) {
    // A set label must never be applied to another printing's price.
    return sets.some(s => s.game === result.game && (result.game === 'mtg' && result.setId
      ? norm(result.setId) === norm(s.setId)
      : !!result.set && norm(result.set) === norm(s.name)))
  }
  const rs = norm(result.set)
  const rid = norm(String(result.id || '').split('-')[0])
  return sets.some((s) => {
    if (result.game && s.game !== result.game && !(s.game === 'pokemon' && result.jp)) return false
    const sid = norm(s.setId)
    const sname = norm(s.name)
    return (rs && (rs === sname || rs.includes(sname) || sname.includes(rs)))
      || (rid && rid === sid)
      || (rs && rs.includes(sid) && sid.length >= 3)
  })
}

async function searchPokemonInSets(text, setIds, pageSize, number = null, signal) {
  const safe = (text || '').replace(/[:"()*\[\]{}!^~\\]/g, ' ').trim()
  if (!safe && !setIds?.length && !number) return []
  const raw = (await searchEnglishCatalog(safe, { setIds, pageSize, number, signal })).data
  return raw.map(c => ({
    id: c.id,
    name: c.name,
    number: c.number || '',
    set: c.set?.name || '',
    image: c.images?.small || '',
    price: getMarketPrice(c)?.price ?? null,
    setId: c.set?.id || null,
    _raw: c, // keep exact variant quotes, provenance and the card used by AddItemModal
    rarity: c.rarity || '',
    game: 'pokemon',
  }))
}

// ── The smart search ─────────────────────────────────────────────────────

// Short-lived result memo: re-running the same query (chip flips, modal
// reopens, double-submits) returns instantly instead of re-fanning out
const _memo = new Map()
const MEMO_TTL = 5 * 60_000
const MEMO_MAX = 40

// An uppercase ES plus a collector number and Pokémon name is a shorthand
// request for Evolving Skies. The language term Spanish/ESP stays distinct;
// do not add ES to the cross-game code index or turn an explicit JP request
// into English. Native setId and collector number constrain the lookup.
async function evolvingSkiesShortQuery(query, providers, signal) {
  const scope = scopeCardQuery(query)
  if (scope.game && scope.game !== 'pokemon' || providers?.length && !providers.includes('pokemon')) return null
  const tokens = scope.text.split(/\s+/)
  if (!tokens.includes('ES') || tokens.filter(t => t === 'ES').length !== 1 ||
      tokens.some(t => /^(?:jp|ja|jpn|japanese|spanish|esp|ko|korean|zh|chinese|fr|french|de|german|it|italian)$/i.test(t))) return null
  const numbered = tokens.filter(t => /^#?\d{1,3}$/.test(t))
  if (numbered.length !== 1) return null
  const name = tokens.filter(t => t !== 'ES' && t !== numbered[0] && !/^(?:pokemon|pokémon|pkmn|en|eng|english)$/i.test(t)).join(' ')
  if (!name || /\d/.test(name)) return null
  const number = numbered[0].replace(/^#/, '')
  const raw = await searchPokemonInSets(name, ['swsh7'], 24, number, signal).catch(() => [])
  const terms = String(name).toLowerCase().match(/[\p{L}\p{N}]+/gu) || []
  const cards = raw.filter(card => card.setId === 'swsh7' && stripZeros(String(card.number || '')) === stripZeros(number) &&
    terms.every(word => String(card.name).toLowerCase().match(/[\p{L}\p{N}]+/gu)?.includes(word)))
  // Do not scope an arbitrary non-Pokémon title by guessing what ES means.
  if (!cards.length) return null
  return { cards, sealed: [], total: cards.length, unified: true, understood: ['Set: Evolving Skies (swsh7)', 'No. ' + number] }
}

async function exactPublishedSku(query, { providers, pageSize, signal }) {
  const scope = scopeCardQuery(query)
  const ygoScope = scope.game === 'yugioh' || (!scope.game && providers?.length === 1 && providers[0] === 'yugioh')
  const passcode = /^\d{5,8}$/.exec(scope.text.trim())
  if (ygoScope && passcode && (!providers?.length || providers.includes('yugioh'))) {
    const matches = await findYgoPasscode(passcode[0], { signal })
    return { cards: matches.slice(0, pageSize), sealed: [], total: matches.length, unified: true,
      understood: ['Yu-Gi-Oh! passcode: ' + passcode[0]] }
  }
  const match = /^(?:(JP|EN)\s+)?(?:tcgplayer\s*(?:id|sku)?[:#\s]+|sku[:#\s]+)?([1-9]\d{4,6})(?:\s+(JP|EN))?$/i.exec(scope.text.trim())
  if (!match) return null
  const sku = match[2], lang = (match[1] || match[3])?.toLowerCase()
  if ((match[1] && match[3] && match[1].toLowerCase() !== match[3].toLowerCase()) ||
      scope.game && providers?.length && !providers.includes(scope.game)) return { cards: [], sealed: [], total: 0, unified: true, understood: [] }
  const allowed = game => (!scope.game || scope.game === game) && (!providers?.length || providers.includes(game))
  const jobs = []
  if (allowed('pokemon')) {
    if (lang !== 'en') jobs.push(searchJapanese('', { sku, limit: pageSize }))
    if (lang !== 'jp') jobs.push(searchEnExtras('', { sku, limit: pageSize }))
  }
  if (allowed('riftbound') && lang !== 'jp') jobs.push(import('../services/searchRollout/printed.js').then(({ loadRiftSku }) => loadRiftSku(sku)))
  const related = searchSealed([sku, lang].filter(Boolean).join(' '), { signal, games: scope.game ? [scope.game] : providers || undefined }).catch(() => [])
  const [cards, sealed] = await Promise.all([Promise.allSettled(jobs).then(rows => rows.flatMap(job => job.status === 'fulfilled' ? job.value : [])
    .filter(card => String(card.tcgplayerId) === sku)), related])
  signal?.throwIfAborted()
  return { cards: cards.slice(0, pageSize), sealed, total: cards.length, unified: true, understood: ['Product ID: ' + sku] }
}

export async function smartSearch(q, options = {}) {
  const { pageSize = 24, providers = null, sealedOnly = null, signal } = options
  if (sealedOnly ?? explicitlySealedSearch(q)) return legacySearch(q, options)
  const sku = await exactPublishedSku(q, { providers, pageSize, signal })
  if (sku) return sku
  if (!providers?.length || providers.includes('pokemon')) {
    // Literal Japanese set/number lookup must not depend on all-game
    // registry readiness (sGG is absent from the live tcgdex set list).
    const scope = scopeCardQuery(q)
    if (!scope.game || scope.game === 'pokemon') {
      const direct = await searchJapanesePrinting(scope.text, { limit: pageSize, signal })
      if (direct) return direct
      if (!resolveNicknameEarly(scope.text)) {
        const es = await evolvingSkiesShortQuery(q, providers, signal)
        if (es) return es
      }
    }
  }
  const promo = swshPromoNumber(q)
  if (promo) {
    const { findSwshPromo } = await import('../services/searchRollout/pokemon.js')
    const card = !providers?.length || providers.includes('pokemon')
      ? await findSwshPromo(q, promo, { signal }) : null
    const cards = card ? [card] : []
    return { cards, sealed: [], total: cards.length, unified: true, understood: ['No. ' + promo] }
  }
  const engine = await import('../services/searchRollout/identity.js').catch(() => null)
  const scope = engine?.scopedCatalog(q, providers)
  const noRiftVariant = () => ({ cards: [], sealed: [], total: 0, unified: true, understood: [] })
  if (!scope) return legacySearch(q, options)
  if (typeof Worker !== 'function' && !scope.jpPromo) return scope.shortRiftVariant ? noRiftVariant() : legacySearch(q, options)
  // Give a warm local lookup first chance; on cold connections start the
  // existing source path in parallel rather than adding two serial waits.
  let fallback
  const speculative = new AbortController()
  const fallbackSignal = signal ? AbortSignal.any([signal, speculative.signal]) : speculative.signal
  const start = () => fallback ||= legacySearch(q, { ...options, signal: fallbackSignal })
  // For a known Riftbound set, fetching the single local identity index is
  // cheaper than letting an all-set network search compete with the same
  // cold download. Only use that live fallback if the local lookup misses.
  const timer = scope.game === 'riftbound' || scope.jpPromo ? null
    : setTimeout(() => { if (!signal?.aborted) start().catch(() => {}) }, 350)
  let exact
  try {
    exact = await engine.searchExactPublicCards(q, {pageSize, providers, signal})
  } catch { /* partial catalog or unavailable worker: keep the old path */ }
  finally { clearTimeout(timer) }
  if (signal?.aborted) return {cards: [], sealed: [], total: 0, understood: []}
  if (exact) {
    speculative.abort()
    return exact
  }
  if (scope.shortRiftVariant) {
    speculative.abort()
    return noRiftVariant()
  }
  const previous = await start()
  if (!scope.strictPokemonId) return previous
  // A literal card identifier must never display unrelated fuzzy cards
  // if the more precise catalogue path timed out or was unavailable.
  const cards = previous.cards.filter(card => card.game === 'pokemon' && !card.jp && card._lang !== 'ja'
    && String(card.id).toLowerCase() === scope.strictPokemonId)
  // Japanese set/number combinations can belong to different marketplace
  // SKUs. Only the indexed identity path above may certify those rows.
  return { ...previous, cards, sealed: [], total: cards.length, unified: true }
}

async function legacySearch(q, { pageSize = 24, sealedLimit = 12, providers = null, confirmCodes = false, sealedOnly = null, signal } = {}) {
  let provSet = providers?.length ? new Set(providers) : null
  const sealedIntent = sealedOnly ?? explicitlySealedSearch(q)
  // Case is significant for filters such as IR vs ir.
  const memoKey = `v4|${sealedIntent}|${confirmCodes}|${q.trim()}|${pageSize}|${sealedLimit}|${providers ? [...providers].sort().join(',') : ''}`
  const hit = _memo.get(memoKey)
  if (hit && Date.now() - hit.ts < MEMO_TTL) return hit.result
  // Product search uses the live catalogue index as written. Card parsing can
  // swallow product words or pick a different game for ambiguous set names.
  const sealedOptions = { signal, games: providers?.length ? providers : undefined, limit: sealedLimit }
  if (sealedIntent) {
    const direct = await searchSealed(q, { ...sealedOptions, throwIfUnavailable: true, signal })
    if (direct.length || sealedIdentifier(q, sealedOptions.games)) return { cards: [], sealed: direct, total: direct.length, understood: [] }
  }
  // Numbered card searches can start their related-product lookup while
  // the code index waits for slow set metadata. Keep the same scope and
  // limit as the filtered leg, and discard this result if parsing differs.
  const filteredLimit = Math.min(sealedLimit * 3, 36)
  const related = !sealedIntent && /(?:#\d|\d\/\d)/.test(q)
    ? searchSealed(q, { ...sealedOptions, limit: filteredLimit }).catch(() => [])
    : null
  // community slang: "moonbreon" → the canonical query, resolved by the
  // normal brain (set codes + numbers give an exact top hit)
  const scope = scopeCardQuery(q)
  // RiftCodex identifies signatures with a star (e.g. OGN-303*-298).
  // Don't interpret stars in unrelated games or arbitrary card names.
  if ((!scope.game || scope.game === 'riftbound') &&
      (scope.game || scope.text.split(/[\s-]+/).some(t => Object.hasOwn(printedSets.riftbound, t.toUpperCase())))) {
    const starred = scope.text.replace(/(^|[\s-])(#?\d{1,3})[★*](?:[/-]\d{1,3})?(?=\s|$)/i, '$1$2 Signature')
    if (starred !== scope.text) Object.assign(scope, { game: 'riftbound', text: starred })
  }
  let nick = null
  try {
    const { resolveNickname } = await import('./nicknames.js')
    nick = resolveNickname(scope.text)
  } catch { /* optional */ }
  const requestedGame = scope.game || nick?.game || (!sealedIntent && blackLotusEdition(scope.text)?.set.game) || null
  if (requestedGame && ((provSet && !provSet.has(requestedGame)) || (nick?.game && nick.game !== requestedGame))) {
    return { cards: [], sealed: [], total: 0, understood: [] }
  }
  if (requestedGame) provSet = new Set([requestedGame])
  // Lorcana sets are numeric. Only consume a leading set number when
  // the game is explicit and a separate collector number follows it.
  const lorcanaSet = requestedGame === 'lorcana' && /^(?:set\s*)?(\d{1,2})[\s-]+#?(\d{1,3})(?:\s|$)/i.exec(scope.text)
  const parseText = lorcanaSet ? scope.text.replace(lorcanaSet[0], '#' + lorcanaSet[2] + ' ') : scope.text
  const ygoScoped = provSet?.size === 1 && provSet.has('yugioh')
  const parsed = await parseQuery(nick ? nick.q : parseText, { game: requestedGame || (ygoScoped ? 'yugioh' : null), cardTitles: !sealedIntent && !nick })
  signal?.throwIfAborted()
  if (parsed.unresolvedYgoCode) {
    return { cards: [], sealed: [], total: 0, understood: ['Printing: ' + parsed.unresolvedYgoCode] }
  }
  if (lorcanaSet) {
    const setId = String(Number(lorcanaSet[1]))
    const name = printedSets.lorcana[setId]
    if (!name) return { cards: [], sealed: [], total: 0, understood: [] }
    parsed.sets = [{ game: 'lorcana', setId, name, lang: null }]
    parsed.understood.push(name)
  }
  if (scope.game) parsed.understood.unshift('Game: ' + scope.game)
  if (requestedGame && parsed.sets.length) {
    parsed.sets = parsed.sets.filter(s => s.game === requestedGame)
    if (!parsed.sets.length) return { cards: [], sealed: [], total: 0, understood: parsed.understood }
  }
  if (parsed.conflictingLanguage) {
    return { cards: [], sealed: [], total: 0, understood: parsed.understood }
  }
  if (confirmCodes && parsed.suggestion) {
    return { cards: [], sealed: [], total: 0, understood: [], suggestion: parsed.suggestion }
  }
  // A code-only query can arrive before the metadata lists or with a
  // typo. Don't accidentally turn it into an empty Japanese card query.
  if (!parsed.clean && !parsed.sets.length && parsed.soft.some(token => /^(?:me|sv|swsh|sb)-?\d/i.test(token))) {
    return { cards: [], sealed: [], total: 0, understood: parsed.understood }
  }
  if (nick?.printingId && !parsed.sets.length) {
    // Keep exact nicknames useful on cold starts before the set list loads.
    parsed.sets.push({ game: 'pokemon', lang: 'en', setId: nick.printingId.split('-')[0], name: '' })
  }
  if (nick) parsed.understood.unshift(`“${q.trim()}” → ${nick.label}`)
  // When parsing consumed the whole query into filters ("M2 110/80 SAR"),
  // an empty clean text is CORRECT — only fall back to the raw query when
  // nothing was understood at all.
  const text = parsed.clean || (parsed.understood.length ? '' : q.trim())
  const jaSets = parsed.sets.filter(s => s.lang === 'ja').map(s => s.setId)
  const wantJa = parsed.lang === 'ja' || (jaSets.length > 0 && parsed.sets.every(s => s.lang === 'ja'))
  const sealedQuery = [text, parsed.sets[0]?.name].filter(Boolean).join(' ') || ''
  if (sealedIntent) {
    const fallbackQuery = [parsed.lang === 'ja' ? 'JP' : parsed.lang === 'en' ? 'EN' : '', sealedQuery].filter(Boolean).join(' ')
    const sealed = !parsed.number && !parsed.printingCode && parsed.sets.length && fallbackQuery !== q.trim()
      ? await searchSealed(fallbackQuery, sealedOptions) : []
    return { cards: [], sealed, total: sealed.length, understood: parsed.understood }
  }

  // A trailing rarity on a complete Lorcana title is a printing constraint.
  // Keep literal titles (e.g. Enchanted Teapot) and other games on their normal path.
  const enchanted = (!provSet || provSet.has('lorcana')) && /^(.+?)\s+\(?enchanted\)?(?:\s+(foil|normal|nonfoil|non-foil))?$/i.exec(parsed.clean)
  if (enchanted && !parsed.soft.length) {
    const { searchLorcanaEnchanted } = await import('../services/searchRollout/printed.js')
    const finish = enchanted[2] ? (/^foil$/i.test(enchanted[2]) ? 'foil' : 'normal') : null
    let cards = await searchLorcanaEnchanted(enchanted[1], { ...parsed, finish, signal })
    if (cards && parsed.rarity) cards = cards.filter(card => matchesRarity(card, parsed.rarity))
    if (cards) return { cards: cards.slice(0, pageSize), sealed: [], total: cards.length,
      understood: [...parsed.understood, 'Rarity: Enchanted'], unified: true }
  }

  // A YGO rarity suffix with a natural card title is a printing filter,
  // not a literal part of the provider's fname parameter. The exact set and
  // number path below already verifies the rarity against set printings.
  if (ygoScoped && !parsed.sets.length && !parsed.number && !parsed.printingCode) {
    const rarity = /^(.+?)\s+(common|rare|super rare|ultra rare|secret rare|ultimate rare|ghost rare|starlight rare|quarter century secret rare|platinum secret rare|collector['’]s rare)$/i.exec(scope.text)
    if (rarity) {
      const [, title, label] = rarity
      const rows = await multiSearch(title, { page: 1, pageSize: 500, providers: ['yugioh'], signal })
      // Keep a title that genuinely ends in a rarity word intact. Otherwise
      // the exact provider rarity is never softened to a different finish.
      const literal = rows.cards.filter(card => norm(card.name) === norm(scope.text))
      const matches = literal.length ? literal : rows.cards.filter(card => norm(card.rarity) === norm(label) && tokenMatch(title, card.name))
      return { cards: matches.slice(0, pageSize), sealed: [], total: matches.length, unified: true,
        understood: literal.length ? parsed.understood : [...parsed.understood, 'Rarity: ' + label] }
    }
  }

  // One Piece set and variant filters need the full catalogue, before
  // cross-game paging and the fallback to similarly named printings.
  if (!provSet || provSet.has('one-piece')) {
    const intent = opIntent(nick?.q || q, provSet?.size === 1)
    if (intent) {
      const cards = await searchOpPrintings(intent, pageSize)
      return { cards, sealed: [], total: cards.length,
        understood: [...new Set([...(nick ? [parsed.understood[0]] : []), 'One Piece',
          intent.jp ? 'Japanese only' : 'English', intent.set, intent.variant].filter(Boolean))] }
    }
  }

  // Filters narrow AFTER fetching — fetch wider so truncation can't starve
  // the filter ("luffy eb02 manga": the Manga row must reach the filter)
  const hasFilters = parsed.sets.length || parsed.number || parsed.rarity
  const fetchSize = hasFilters ? Math.min(pageSize * 4, 96) : pageSize
  const sealedFetch = hasFilters ? filteredLimit : sealedLimit

  // One slow source must not hold the whole search hostage (provider
  // 8s timeout was the p90) — every leg races a 4s deadline. But if the
  // fast pass nets ZERO cards, the slow legs get a second window: fast
  // when possible, correct when not.
  const LEG_MS = 4000
  const LEG_EXTRA_MS = 5000
  const rawJobs = []
  const leg = (p, empty) => {
    rawJobs.push(p.catch(() => empty))
    return Promise.race([p, new Promise(res => setTimeout(() => res(empty), LEG_MS))])
  }

  signal?.throwIfAborted()
  const jobs = []

  // Don't make one provider's outage contagious: an unrelated fuzzy
  // name match should not prevent the local index from supplying hits.
  const indexedGame = g => g === 'riftbound' || g === 'lorcana'
  if (!wantJa && !nick && (!provSet || [...provSet].some(indexedGame)) &&
      (!parsed.sets.length || parsed.sets.some(s => indexedGame(s.game)))) {
    jobs.push(leg(import('../services/nameSearch.js').then(async ({ findIndexedPrintings }) => ({
      kind: 'indexed',
      cards: await findIndexedPrintings(parsed.clean, {
        providers: provSet, sets: parsed.sets, number: parsed.number, limit: fetchSize, signal,
      }, getProvider),
    })).catch(() => ({ kind: 'indexed', cards: [] })), { kind: 'indexed', cards: [] }))
  }

  // Exact One Piece names stay discoverable even if a faster game returns
  // a fuzzy match and the external One Piece service is unavailable.
  if (!wantJa && !nick && (!provSet || provSet.has('one-piece')) && !hasFilters && parsed.clean) {
    jobs.push(leg(findNamedOpPrintings(parsed.clean, fetchSize)
      .then(cards => ({ kind: 'op-names', cards })).catch(() => ({ kind: 'op-names', cards: [] })),
    { kind: 'op-names', cards: [] }))
  }

  const enPkmSets = parsed.sets.filter(s => s.game === 'pokemon' && s.lang === 'en')
  const pokemonOk = !provSet || provSet.has('pokemon')
  const pkmText = parsed.clean && parsed.clean.length >= 2

  // EN Pokémon set codes (or a bare collector number) get a TARGETED API
  // query — post-filtering a paged newest-first search would miss old sets.
  if (!wantJa && pokemonOk && (enPkmSets.length || (parsed.number && !parsed.sets.length))) {
    jobs.push(leg(searchPokemonInSets(parsed.clean, enPkmSets.map(s => s.setId), fetchSize, parsed.number, signal)
      .then(cards => ({ kind: 'cards', cards })).catch(() => ({ kind: 'cards', cards: [] })), { kind: 'cards', cards: [] }))
  } else if (!wantJa && pokemonOk && pkmText && !parsed.sets.length) {
    // A plain Pokémon name needs a FAST English leg to keep pace with the
    // always-on local JP leg — otherwise EN arrived only via the slow
    // all-six-providers generic leg, lost the 4s race, and the JP leg
    // crowded English off the page (the regression this fixes). Route it
    // through a Pokémon-only multiSearch, which serves the preloaded local
    // card cache first: instant, and immune to the live API's rate limits.
    jobs.push(leg(multiSearch(parsed.clean, { page: 1, pageSize: fetchSize, signal, providers: ['pokemon'] })
      .then(r => ({ kind: 'cards', cards: r.cards || [] })).catch(() => ({ kind: 'cards', cards: [] })), { kind: 'cards', cards: [] }))
  }

  // Japanese leg — its own index, a LOCAL file (zero API cost), so it rides
  // along on every Pokémon-eligible query instead of hiding behind explicit
  // "JP" intent: half the hobby collects Japanese printings and they simply
  // never appeared. Plain queries cap the leg and rank it under the EN
  // exact hits; the JP token or a JP set code makes it primary as before.
  if (pokemonOk && parsed.lang !== 'en' && (wantJa || jaSets.length || text)) {
    const jpLimit = (wantJa || jaSets.length) ? fetchSize : Math.min(10, fetchSize)
    jobs.push(leg(searchJapanese(parsed.clean, { limit: jpLimit, setIds: jaSets.length ? jaSets : null, number: parsed.number })
      .then(cards => ({ kind: 'cards', cards })).catch(() => ({ kind: 'cards', cards: [] })), { kind: 'cards', cards: [] }))
  }

  // EN extras leg — TCGplayer-only cards pokemontcg.io lacks entirely
  // (ME promos, McDonald's sets, …). Local static file, zero API cost,
  // capped and ranked under exact EN hits like the JP leg.
  if (pokemonOk && !wantJa && text) {
    jobs.push(leg(searchEnExtras(parsed.clean, { limit: Math.min(10, fetchSize), number: parsed.number })
      .then(cards => ({ kind: 'cards', cards })).catch(() => ({ kind: 'cards', cards: [] })), { kind: 'cards', cards: [] }))
  }

  // Bare set browse ("OP05" with no card name): pull the set's own cards
  const browseSets = parsed.sets.filter(s => s.game !== 'pokemon' && (!provSet || provSet.has(s.game)))
  const exactSets = browseSets.filter(s => s.game === 'mtg' || s.game === 'yugioh')
  const printOnly = exactSets.length > 0 && parsed.sets.every(s => s.game === 'mtg' || s.game === 'yugioh')
  if (!wantJa && (!text || exactSets.length)) {
    for (const s of (text ? exactSets : browseSets).slice(0, 3)) {
      jobs.push(leg((async () => {
        const { getProvider } = await import('../services/tcg/providers.js')
        const finishToken = s.game === 'mtg' && parsed.number && /\b(non[ -]?foil|normal|foil|etched)\b/i.exec(text)
        const finish = finishToken ? finishToken[1].toLowerCase().replace(/non[ -]?foil/, 'normal') : null
        const all = s.game === 'mtg' && parsed.number ? await findMagicPrinting(s.setId, parsed.number, finish)
          : s.game === 'yugioh' ? await findYgoSetPrintings(s.name)
            : await getProvider(s.game)?.getSetCards(s.setId) || []
        const ygoExact = s.game === 'yugioh' && parsed.number ? exactYgoRaritySuffix(text, all.filter(c =>
          matchesNumber(c, parsed.number) &&
          (!parsed.printingCode || c.number.toUpperCase() === parsed.printingCode))) : null
        // Rarity belongs to the printing, not the card name. Match the full
        // label exactly: ordinary Secret Rare is not Quarter Century Secret Rare.
        const ygoLabel = s.game === 'yugioh' && /\b(?:(?:quarter century|prismatic|platinum|gold) secret|starlight|secret|ultra|super|ghost|ultimate|collector['’]s|gold|parallel|starfoil|mosaic) rare\b/i.exec(text)
        // A collector may drop “Rare” after an exact number. Don't strip
        // words from titles such as Starlight Road on an ordinary name search.
        const shortLabel = s.game === 'yugioh' && !ygoLabel && parsed.number &&
          /\d\s+(starlight|secret|ultra|super|ghost|ultimate|collector['’]s)\s*$/i.exec(scope.text)
        const rarityName = ygoExact ? ygoExact.rarity : ygoLabel ? ygoLabel[0] : shortLabel ? shortLabel[1] + ' rare' : null
        const label = finishToken || ygoLabel
        const title = ygoExact?.name ?? (shortLabel ? text.slice(0, -shortLabel[1].length).trim() :
          label ? text.replace(label[0], '').trim() : text)
        // Once exact set/number/rarity tokens have been removed, a name
        // like BEWD can stand alone. Apply only aliases for this same game.
        const alias = title && (await import('./nicknames.js')).resolveNickname(title)
        const name = alias?.game === s.game ? alias.q : title
        // Filter before pagination, including exact numbers on later pages.
        const matches = all.filter(c => (!name || tokenMatch(name, c.name)) &&
          (!rarityName || norm(c.rarity) === norm(rarityName)) &&
          (!parsed.number || matchesNumber(c, parsed.number)) &&
          (!parsed.printingCode || s.game !== 'yugioh' || c.number.toUpperCase() === parsed.printingCode) &&
          (!parsed.rarity || matchesRarity(c, parsed.rarity)))
        return { kind: 'cards', cards: matches.slice(0, fetchSize).map(c => ({ ...c, set: s.name, setId: s.setId, game: s.game })) }
      })().catch(() => ({ kind: 'cards', cards: [] })), { kind: 'cards', cards: [] }))
    }
  }

  // Everything else — skipped entirely when the seller said "JP"
  if (!wantJa && !printOnly && (text || !jobs.length)) {
    let games = [...new Set(parsed.sets.filter(s => s.lang !== 'ja').map(s => s.game))]
    if (provSet) games = games.length ? games.filter(g => provSet.has(g)) : [...provSet]
    if (provSet && !games.length) games = [...provSet]
    jobs.push(leg(multiSearch(text, { page: 1, pageSize: fetchSize, signal, providers: games.length ? games : undefined })
      .then(r => ({ kind: 'cards', cards: r.cards || [], total: r.totalCount || 0 })).catch(() => ({ kind: 'cards', cards: [] })), { kind: 'cards', cards: [] }))
  }

  // Sealed rides along, filtered by the same understanding. The set name
  // joins the query: a bare "OP05" searches its set's boxes, and
  // "surging sparks etb" can't get drowned by newer sets' ETBs in the
  // recency-sorted index.
  const products = related && hasFilters ? related : searchSealed(q, { ...sealedOptions, limit: sealedFetch })
  jobs.push(leg(products
    .then(items => items.length || !parsed.sets.length ? items
      : searchSealed(sealedQuery, { ...sealedOptions, limit: sealedFetch }))
    .then(items => ({ kind: 'sealed', items: items || [] })).catch(() => ({ kind: 'sealed', items: [] })), { kind: 'sealed', items: [] }))

  let results = await Promise.all(jobs)
  signal?.throwIfAborted()
  let cards = results.filter(r => r.kind === 'cards').flatMap(r => r.cards)
  let sealed = results.find(r => r.kind === 'sealed')?.items || []
  // The JP leg reads a local file and always answers instantly, so on a
  // plain (non-JP) query it can mask a slow EN leg: cards.length > 0 from JP
  // alone would skip the slow-leg wait and drop the English results the user
  // actually came for. Gate the retry on the leg that's actually pending.
  const indexed = () => results.find(r => r.kind === 'indexed')?.cards || []
  const opNames = () => results.find(r => r.kind === 'op-names')?.cards || []
  const fastPassEmpty = wantJa ? !cards.length : cards.filter(c => !c.jp).length === 0
  if (fastPassEmpty && !indexed().length && !opNames().length && rawJobs.length) {
    // empty fast pass — wait out the slow legs before giving up
    results = await Promise.race([
      Promise.all(rawJobs),
      new Promise(res => setTimeout(() => res(results), LEG_EXTRA_MS)),
    ])
    cards = results.filter(r => r.kind === 'cards').flatMap(r => r.cards)
    sealed = results.find(r => r.kind === 'sealed')?.items || sealed
  }
  if (indexed().length) {
    const rich = new Set(cards.filter(c => indexedGame(c.game)).map(printedKey))
    cards.push(...indexed().filter(c => !rich.has(printedKey(c))))
  }
  if (opNames().length) {
    const opKey = card => card.game === 'one-piece' ? [card.game, card.setId, card.id].join(':') : ''
    const rich = new Map(cards.filter(c => c.game === 'one-piece').map(c => [opKey(c), c]))
    const localKeys = new Set(opNames().map(opKey))
    cards = [...cards.filter(c => !localKeys.has(opKey(c))), ...opNames().map(c => {
      const live = rich.get(opKey(c))
      return live ? { ...live, price: c.price, priceStamp: c.priceStamp, priceSource: c.priceSource } : c
    })]
  }
  if (!cards.length && text && !wantJa && !printOnly) {
    // LAST RESORT — typo rescue: fuzzy over the names-only index (live
    // APIs can't fuzz) + Scryfall's server-side fuzzy for MTG
    try {
      const { rescueByName, hydratePokemonRescues, rescueMtg } = await import('../services/nameSearch.js')
      const [byName, mtg] = await Promise.all([
        rescueByName(text, { limit: 12 }),
        (!provSet || provSet.has('mtg')) ? rescueMtg(text, signal) : Promise.resolve([]),
      ])
      let rescued = [...mtg, ...byName]
      if (provSet) rescued = rescued.filter(c => provSet.has(c.game))
      cards = await hydratePokemonRescues(rescued, signal)
    } catch { /* rescue is best-effort */ }
  }

  if (parsed.sets.length) {
    // SOFT set filter: an empty set∩name intersection falls back to the
    // name matches instead of stranding the user with nothing
    cards = parsed.clean && !printOnly ? softFilter(cards, c => matchesSets(c, parsed.sets)) : cards.filter(c => matchesSets(c, parsed.sets))
    sealed = softFilter(sealed, c => matchesSets(c, parsed.sets))
  }
  // Broad search can be fuzzy. A selected set and number are strict.
  const localSets = parsed.sets.filter(s => indexedGame(s.game))
  if (parsed.number) cards = cards.filter(c => !indexedGame(c.game) || matchesNumber(c, parsed.number))
  if (localSets.length) {
    cards = cards.filter(c => {
      if (!indexedGame(c.game)) return parsed.sets.some(s => s.game === c.game)
      const setId = c.setId || c._raw?.set?.set_id || c._raw?.set?.code
      return localSets.some(s => s.game === c.game && (setId ? setId === s.setId : c.set === s.name))
    })
  }
  // targeted + generic legs can both return the same card
  const seen = new Set()
  cards = cards.filter((c) => {
    const k = c.game === 'yugioh' ? [c.game, c.id, c.set, c.number, c.rarity].join(':')
      : c.game === 'one-piece' ? [c.game, c.setId, c.id].join(':') : `${c.game}:${c.id}`
    const exact = c.game === 'pokemon' && (c.jp || c._lang === 'ja') && c.tcgplayerId
      ? k + ':jp:' + c.tcgplayerId : k
    if (seen.has(exact)) return false
    seen.add(exact)
    return true
  })
  // Number/rarity understanding narrows SOFTLY — a filter that strands the
  // user with zero results yields to the unfiltered list.
  if (parsed.number) cards = printOnly || parsed.printingCode
    ? cards.filter(c => matchesNumber(c, parsed.number) &&
      (!parsed.printingCode || c.game !== 'yugioh' || c.number.toUpperCase() === parsed.printingCode))
    : softFilter(cards, c => matchesNumber(c, parsed.number))
  if (parsed.rarity) cards = softFilter(cards, c => matchesRarity(c, parsed.rarity))
  if (parsed.lang) sealed = sealed.filter(s => (s.catalogLanguage || s._lang || 'en') === parsed.lang)

  // exact name hits above fuzzy-assisted ones; JP printings politely after
  // their EN twins on plain queries (still above EN fuzzy noise) — unless
  // the user ASKED for Japanese, which makes them first-class
  if (parsed.clean) {
    const tokens = value => String(value || '').normalize('NFKD').toLowerCase()
      .replace(/[\u0300-\u036f'’]/g, '').match(/[\p{L}\p{N}]+/gu) || []
    const toks = tokens(parsed.clean)
    const exact = c => {
      if (!toks.length) return 0
      const words = tokens(c.name)
      if (toks.every(t => words.includes(t))) return 0
      return toks.every(t => words.some(word => word.includes(t))) ? 1 : 2
    }
    const jpAfter = (c) => (c.jp && !wantJa ? 1 : 0)
    cards = cards.map((c, i) => [exact(c), jpAfter(c), i, c]).sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]).map(x => x[3])
  }
  // Soft filters can rescue free text, but an explicit Pokémon set and
  // collector number are identity constraints, not suggestions. Never
  // price a neighbouring printing under a different set or JP/EN label.
  const pokemonSets = parsed.sets.filter(s => s.game === 'pokemon')
  if (pokemonSets.length || parsed.number) {
    cards = cards.filter(c => {
      if (c.game !== 'pokemon') return !pokemonSets.length || parsed.sets.some(s => s.game === c.game)
      const lang = c.jp || c._lang === 'ja' || c._raw?._lang === 'ja' ? 'ja' : 'en'
      const sid = c.setId || c._raw?.set?.id || String(c.id || '').split('-')[0]
      return (!pokemonSets.length || pokemonSets.some(s => lang === s.lang && norm(s.setId) === norm(sid)))
        && (!parsed.number || stripZeros(String(c.number || '')) === stripZeros(parsed.number))
    })
  }
  // Never display a neighbouring printing or an unrelated box under the
  // exact nickname when a provider failed or returned incomplete matches.
  if (nick?.printingId) {
    cards = cards.filter(c => c.game === 'pokemon' && !c.jp && c.id === nick.printingId)
    sealed = []
  }
  // The new engine selects/ranks within already-verified provider identities.
  // Keep untouched hydrated payloads (including correct source/date/finish).
  cards = (await rankProviderCards(q, cards, { providers, signal })).slice(0, Math.max(pageSize, 30))
  signal?.throwIfAborted()
  // An unavailable exact card must not redirect to a similarly named box.
  sealed = parsed.number || parsed.printingCode ? [] : sealed.slice(0, sealedLimit)

  const total = Math.max(cards.length, ...results.filter(r => r.kind === 'cards').map(r => r.total || 0))
  const result = { cards, sealed, understood: parsed.understood, total, suggestion: parsed.suggestion }
  // never memoize emptiness: a flaky API or case-variant retry must get a
  // real second chance, not 5 minutes of cached nothing
  if (_codeIndex && (cards.length || sealed.length)) {
    _memo.set(memoKey, { ts: Date.now(), result })
    if (_memo.size > MEMO_MAX) _memo.delete(_memo.keys().next().value)
  }
  return result
}
