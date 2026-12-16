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
import { searchJapanese } from '../services/jpSearch'
import { searchEnExtras } from '../services/enExtras'
import { getSets as getPokemonSets, getJapaneseSets, JP_EN_NAMES, getMarketPrice } from '../services/pokemonApi'
import { searchEnglishCatalog } from '../services/englishPokemonCatalog.js'
import { getEnPriceMap, enrichPokemonCard, hasLivePrices } from '../services/tcg/enPrices'
import { getProvider } from '../services/tcg/providers'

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
  const jobs = [
    getPokemonSets().then((sets) => {
      for (const s of sets || []) {
        const e = { game: 'pokemon', lang: 'en', setId: s.id, name: s.name, total: s.total || s.printedTotal || 0 }
        addCode(index, s.id, e)
        addCode(index, s.ptcgoCode, e)
        addName(names, s.name, e)
      }
    }),
    getJapaneseSets().then((sets) => {
      for (const s of sets || []) {
        const e = { game: 'pokemon', lang: 'ja', setId: s.id, name: JP_EN_NAMES[s.id] || s.name || s.id, total: s.total || 0 }
        addCode(index, s.id, e)
        addName(names, JP_EN_NAMES[s.id] || '', e)
      }
    }),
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
  'gold', 'evil', 'hero', 'fury', 'aqua', 'wild', 'jack', 'card', 'rare',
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

export async function parseQuery(q) {
  const tokens = String(q || '').trim().split(/\s+/)
  let lang = null
  let number = null
  let rarity = null
  const sets = []
  const soft = [] // code-shaped tokens that resolved to nothing — dropped from clean text
  const understood = []
  const rest = []
  const index = await codeIndexFast()
  const names = index?.NAMES || null
  const sealedish = tokens.some(t => SEALED_WORDS.has(t.toLowerCase()))

  // multiword set NAMES first: "surging sparks", "metal raiders" — consume
  // consecutive tokens that exactly form a known set name
  const consumed = new Set()
  if (names) {
    for (let n = 3; n >= 2; n--) {
      for (let i = 0; i + n <= tokens.length; i++) {
        if ([...Array(n).keys()].some(k => consumed.has(i + k))) continue
        const key = tokens.slice(i, i + n).join('').toUpperCase().replace(/[^A-Z0-9]/g, '')
        const hits = names.get(key)
        if (hits?.length) {
          sets.push(...hits)
          for (let k = 0; k < n; k++) consumed.add(i + k)
        }
      }
    }
  }

  for (let i = 0; i < tokens.length; i++) {
    if (consumed.has(i)) continue
    const t = tokens[i]
    if (LANG_JA.test(t)) { lang = 'ja'; continue }
    if (LANG_EN.test(t)) { lang = 'en'; continue }
    const tl = t.toLowerCase()
    // two-word rarity phrase: "alt art", "full art", "alternate art"
    if (!rarity && RARITY_PHRASE_HEAD.has(tl) && /^art$/i.test(tokens[i + 1] || '')) {
      rarity = `${tl} art`
      i++
      continue
    }
    if (!number) {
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
    if (index && codeLike(t)) {
      // lowercase letter-only tokens resolve EXACTLY or not at all, and
      // never when they're common words ("ice charizard")
      const lower = !/\d/.test(t) && t !== t.toUpperCase()
      if (!(lower && CODE_STOPWORDS.has(tl))) {
        const hits = resolveCode(index, t, { exactOnly: lower })
        if (hits) { sets.push(...hits); continue }
      }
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
  return { clean: rest.join(' '), lang, sets: dedupeSets(setsFinal), number, rarity, soft, understood, suggestion }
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
  // YGO search rows carry only the FIRST printing; a card printed in the
  // requested set later must still match — and display THAT printing
  if (result.game === 'yugioh' && result._raw?.card_sets?.length) {
    for (const s of sets) {
      if (s.game !== 'yugioh') continue
      const sid = norm(s.setId)
      const sname = norm(s.name)
      const hit = result._raw.card_sets.find((cs) => {
        const csn = norm(cs.set_name)
        const code = norm(String(cs.set_code || '').split('-')[0])
        return csn === sname || csn.includes(sname) || sname.includes(csn) || (code && sid.startsWith(code))
      })
      if (hit) {
        result.set = hit.set_name || result.set
        result.number = hit.set_code || result.number
        result.rarity = hit.set_rarity || result.rarity
        return true
      }
    }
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

async function searchPokemonInSets(text, setIds, pageSize, number = null) {
  const clauses = []
  const safe = (text || '').replace(/[:"()*\[\]{}!^~\\]/g, ' ').trim()
  if (safe) clauses.push(`name:${safe.replace(/\s+/g, '*')}*`)
  if (setIds?.length) clauses.push('(' + setIds.map(id => `set.id:${id}`).join(' OR ') + ')')
  if (number) clauses.push(`number:${String(number).replace(/[^0-9a-zA-Z]/g, '')}`)
  if (!clauses.length) return []
  let raw
  try {
    raw = (await searchEnglishCatalog(safe, { setIds, pageSize, number })).data
  } catch {
    const url = `https://api.pokemontcg.io/v2/cards?q=${encodeURIComponent(clauses.join(' '))}&page=1&pageSize=${pageSize}&orderBy=id&select=id,name,number,set,rarity,tcgplayer,images`
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) })
    if (!res.ok) throw new Error(`http_${res.status}`)
    const d = await res.json()
    raw = d.data || []
    // Shared EN fallback (services/tcg/enPrices.js): exact new-set/code/number
    // searches hit me2pt5+ cards that arrive URL-only — fill from the static
    // asset (a strict no-op for live-priced cards), then read the price
    // through getMarketPrice's canonical priority. No fuzzy price matching.
    if (raw.length && !raw.every(c => hasLivePrices(c?.tcgplayer))) {
      const priceMap = await getEnPriceMap()
      for (const c of raw) enrichPokemonCard(c, priceMap)
    }
  }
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

export async function smartSearch(q, { pageSize = 24, sealedLimit = 12, providers = null, confirmCodes = false } = {}) {
  const provSet = providers?.length ? new Set(providers) : null
  // Case is significant for filters such as IR vs ir.
  const memoKey = `v3|${confirmCodes}|${q.trim()}|${pageSize}|${sealedLimit}|${providers ? [...providers].sort().join(',') : ''}`
  const hit = _memo.get(memoKey)
  if (hit && Date.now() - hit.ts < MEMO_TTL) return hit.result
  // community slang: "moonbreon" → the canonical query, resolved by the
  // normal brain (set codes + numbers give an exact top hit)
  let nick = null
  try {
    const { resolveNickname } = await import('./nicknames.js')
    nick = resolveNickname(q)
  } catch { /* optional */ }
  const parsed = await parseQuery(nick ? nick.q : q)
  if (confirmCodes && parsed.suggestion) {
    return { cards: [], sealed: [], total: 0, understood: [], suggestion: parsed.suggestion }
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

  // Filters narrow AFTER fetching — fetch wider so truncation can't starve
  // the filter ("luffy eb02 manga": the Manga row must reach the filter)
  const hasFilters = parsed.sets.length || parsed.number || parsed.rarity
  const fetchSize = hasFilters ? Math.min(pageSize * 4, 96) : pageSize
  const sealedFetch = hasFilters ? Math.min(sealedLimit * 3, 36) : sealedLimit

  // One slow API must not hold the whole search hostage (pokemontcg.io's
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

  const jobs = []

  const enPkmSets = parsed.sets.filter(s => s.game === 'pokemon' && s.lang === 'en')
  const pokemonOk = !provSet || provSet.has('pokemon')
  const pkmText = parsed.clean && parsed.clean.length >= 2

  // EN Pokémon set codes (or a bare collector number) get a TARGETED API
  // query — post-filtering a paged newest-first search would miss old sets.
  if (!wantJa && pokemonOk && (enPkmSets.length || (parsed.number && !parsed.sets.length))) {
    jobs.push(leg(searchPokemonInSets(parsed.clean, enPkmSets.map(s => s.setId), fetchSize, parsed.number)
      .then(cards => ({ kind: 'cards', cards })).catch(() => ({ kind: 'cards', cards: [] })), { kind: 'cards', cards: [] }))
  } else if (!wantJa && pokemonOk && pkmText && !parsed.sets.length) {
    // A plain Pokémon name needs a FAST English leg to keep pace with the
    // always-on local JP leg — otherwise EN arrived only via the slow
    // all-six-providers generic leg, lost the 4s race, and the JP leg
    // crowded English off the page (the regression this fixes). Route it
    // through a Pokémon-only multiSearch, which serves the preloaded local
    // card cache first: instant, and immune to the live API's rate limits.
    jobs.push(leg(multiSearch(parsed.clean, { page: 1, pageSize: fetchSize, providers: ['pokemon'] })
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
  if (!text && !wantJa && browseSets.length) {
    for (const s of browseSets.slice(0, 2)) {
      jobs.push(leg((async () => {
        const { getProvider } = await import('../services/tcg/providers.js')
        const all = await getProvider(s.game)?.getSetCards(s.setId) || []
        return { kind: 'cards', cards: all.slice(0, fetchSize).map(c => ({ ...c, set: s.name, setId: s.setId, game: s.game })) }
      })().catch(() => ({ kind: 'cards', cards: [] })), { kind: 'cards', cards: [] }))
    }
  }

  // Everything else — skipped entirely when the seller said "JP"
  if (!wantJa && (text || !jobs.length)) {
    let games = [...new Set(parsed.sets.filter(s => s.lang !== 'ja').map(s => s.game))]
    if (provSet) games = games.length ? games.filter(g => provSet.has(g)) : [...provSet]
    if (provSet && !games.length) games = [...provSet]
    jobs.push(leg(multiSearch(text, { page: 1, pageSize: fetchSize, providers: games.length ? games : undefined })
      .then(r => ({ kind: 'cards', cards: r.cards || [], total: r.totalCount || 0 })).catch(() => ({ kind: 'cards', cards: [] })), { kind: 'cards', cards: [] }))
  }

  // Sealed rides along, filtered by the same understanding. The set name
  // joins the query: a bare "OP05" searches its set's boxes, and
  // "surging sparks etb" can't get drowned by newer sets' ETBs in the
  // recency-sorted index.
  const sealedQuery = [text, parsed.sets[0]?.name].filter(Boolean).join(' ') || ''
  jobs.push(leg(searchSealed(sealedQuery, { limit: sealedFetch })
    .then(items => ({ kind: 'sealed', items: items || [] })).catch(() => ({ kind: 'sealed', items: [] })), { kind: 'sealed', items: [] }))

  let results = await Promise.all(jobs)
  let cards = results.filter(r => r.kind === 'cards').flatMap(r => r.cards)
  let sealed = results.find(r => r.kind === 'sealed')?.items || []
  // The JP leg reads a local file and always answers instantly, so on a
  // plain (non-JP) query it can mask a slow EN leg: cards.length > 0 from JP
  // alone would skip the slow-leg wait and drop the English results the user
  // actually came for. Gate the retry on the leg that's actually pending.
  const fastPassEmpty = wantJa ? !cards.length : cards.filter(c => !c.jp).length === 0
  if (fastPassEmpty && rawJobs.length) {
    // empty fast pass — wait out the slow legs before giving up
    results = await Promise.race([
      Promise.all(rawJobs),
      new Promise(res => setTimeout(() => res(results), LEG_EXTRA_MS)),
    ])
    cards = results.filter(r => r.kind === 'cards').flatMap(r => r.cards)
    sealed = results.find(r => r.kind === 'sealed')?.items || sealed
  }
  if (!cards.length && text && !wantJa) {
    // LAST RESORT — typo rescue: fuzzy over the names-only index (live
    // APIs can't fuzz) + Scryfall's server-side fuzzy for MTG
    try {
      const { rescueByName, hydratePokemonRescues, rescueMtg } = await import('../services/nameSearch.js')
      const [byName, mtg] = await Promise.all([
        rescueByName(text, { limit: 12 }),
        (!provSet || provSet.has('mtg')) ? rescueMtg(text) : Promise.resolve([]),
      ])
      let rescued = [...mtg, ...byName]
      if (provSet) rescued = rescued.filter(c => provSet.has(c.game))
      cards = await hydratePokemonRescues(rescued)
    } catch { /* rescue is best-effort */ }
  }

  if (parsed.sets.length) {
    // SOFT set filter: an empty set∩name intersection falls back to the
    // name matches instead of stranding the user with nothing
    cards = parsed.clean ? softFilter(cards, c => matchesSets(c, parsed.sets)) : cards.filter(c => matchesSets(c, parsed.sets))
    sealed = softFilter(sealed, c => matchesSets(c, parsed.sets))
  }
  // targeted + generic legs can both return the same card
  const seen = new Set()
  cards = cards.filter((c) => {
    const k = `${c.game}:${c.id}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
  // Number/rarity understanding narrows SOFTLY — a filter that strands the
  // user with zero results yields to the unfiltered list.
  if (parsed.number) cards = softFilter(cards, c => matchesNumber(c, parsed.number))
  if (parsed.rarity) cards = softFilter(cards, c => matchesRarity(c, parsed.rarity))
  if (parsed.lang === 'ja') sealed = sealed.filter(s => /japan|jp\b/i.test(`${s.set} ${s.name}`))

  // exact name hits above fuzzy-assisted ones; JP printings politely after
  // their EN twins on plain queries (still above EN fuzzy noise) — unless
  // the user ASKED for Japanese, which makes them first-class
  if (parsed.clean) {
    const toks = parsed.clean.toLowerCase().split(/\s+/).filter(Boolean)
    const exact = (c) => { const n = (c.name || '').toLowerCase(); return toks.every(t => n.includes(t)) ? 0 : 1 }
    const jpAfter = (c) => (c.jp && !wantJa ? 1 : 0)
    cards = cards.map((c, i) => [exact(c), jpAfter(c), i, c]).sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]).map(x => x[3])
  }
  // Never display a neighbouring printing or an unrelated box under the
  // exact nickname when a provider failed or returned incomplete matches.
  if (nick?.printingId) {
    cards = cards.filter(c => c.game === 'pokemon' && !c.jp && c.id === nick.printingId)
    sealed = []
  }
  cards = cards.slice(0, Math.max(pageSize, 30))
  sealed = sealed.slice(0, sealedLimit)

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
