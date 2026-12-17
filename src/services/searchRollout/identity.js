// Live catalog lookup for scoped searches. The worker sees public identity
// fields only; its results never become portfolio rows or quotes directly.
import { createCatalogSearchClient } from '../../lib/search-engine/client.js'
import { unifiedSearchEnabled } from './rank.js'
import { loadPokemonSearchCatalog, hydratePokemonSearchHit, splitPokemonFinishQuery } from './pokemon.js'
import { loadPrintedSet } from './printed.js'

const hints = [
  ['riftbound', 'OGN', /\b(?:ogn|origins)\b/i],
  ['riftbound', 'SFD', /\b(?:sfd|spirit\s*forged)\b/i],
  ['lorcana', '1', /\b(?:tfc|(?:the\s+)?first\s+chapter)\b/i],
  ['lorcana', '2', /\b(?:rise of the floodborn|floodborn)\b/i],
]
const pokemonHint = /\b(?:moon\s*breon|pokemon|pokémon|pkmn|sv\d+(?:(?:pt|\.)\d+)?[a-z]?|swsh\d+[a-z]?|me\d+|s\d{1,2}[a-z]|m\d{1,2}[a-z]?)\b/i
const precise = /[#\d]|moon\s*breon|\b(?:signature|showcase|overnumbered)\b/i
const cacheMs = 5 * 60_000
let pokemonPromise, pokemonTime = 0, worker

export function scopedCatalog(query, providers) {
  if (!precise.test(query)) return null
  const eligible = game => !providers?.length || providers.includes(game)
  for (const [game, code, pattern] of hints) {
    if (!eligible(game) || !pattern.test(query)) continue
    // "Origins" is also a Magic release. With no chosen game, only
    // Riftbound-style collectors/finishes or identified cards resolve OGN.
    if (game === 'riftbound' && code === 'OGN' && !(
      providers?.length === 1 && providers[0] === 'riftbound' ||
      /\b(?:rift\s*bound|ogn|showcase|signature|overnumbered)\b|\d+[★*]/i.test(query)
    )) continue
    return {game, code}
  }
  if (eligible('pokemon') && (pokemonHint.test(query) || providers?.length === 1 && providers[0] === 'pokemon')) {
    return {game: 'pokemon'}
  }
  return null
}

function getPokemon() {
  if (pokemonPromise && Date.now() - pokemonTime < cacheMs) return pokemonPromise
  pokemonTime = Date.now()
  const current = loadPokemonSearchCatalog()
  pokemonPromise = current
  current.then(result => {
    if (pokemonPromise === current && !result.records?.length) pokemonPromise = null
  }).catch(() => { if (pokemonPromise === current) pokemonPromise = null })
  return current
}

// Abort waiting for source hydration without canceling a shared public
// snapshot load another search is waiting on. No UI state is written here.
function bounded(promise, signal, ms) {
  if (signal?.aborted) return Promise.resolve(null)
  return new Promise(resolve => {
    const finish = value => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancel)
      resolve(value)
    }
    const cancel = () => finish(null)
    const timer = setTimeout(cancel, ms)
    signal?.addEventListener('abort', cancel, {once: true})
    Promise.resolve(promise).then(finish, cancel)
  })
}

export async function searchExactPublicCards(query, { providers, pageSize = 30, signal } = {}) {
  if (!unifiedSearchEnabled || typeof Worker !== 'function') return null
  const scope = scopedCatalog(query, providers)
  if (!scope) return null
  const result = await bounded((async () => {
    const {game, code} = scope
    const payload = game === 'pokemon' ? await getPokemon() : await loadPrintedSet(game, code)
    const good = payload?.records
    if (signal?.aborted || !good?.length) return null
    const records = game === 'pokemon' ? good.filter(row => !row.identityBlocked) : good
    const key = [game, code].filter(Boolean).join(':')
    const api = (worker ||= createCatalogSearchClient({maxCatalogs: 4, initTimeoutMs: 3300, searchTimeoutMs: 1400}))
    // Pokemon projections are stable within one snapshot window. Printed
    // adapter caches each set result; avoid assuming a stale revision.
    await api.initialize(records, {key, revision: game === 'pokemon' ? pokemonTime : undefined})
    const finish = game === 'pokemon' ? splitPokemonFinishQuery(query) : null
    const out = await api.search(finish?.query ?? query, {type: 'card', game, lang: finish?.lang, limit: pageSize}, {key, signal})
    const intent = out.intent
    if (!intent || intent.issue || !out.results?.length || out.total > pageSize) return null
    // Preserve existing broad search coverage, source ranking and pagination.
    const exact = !!(intent.numbers?.length || intent.codes?.length || intent.fractions?.length || /\bmoon\s*breon\b/i.test(query))
    if (!exact) return null
    const cards = (await Promise.all(out.results.map(async row => {
      const source = (payload.byId ?? payload.payloads)?.get(row.id)
      if (!source) return null
      if (game === 'pokemon') return hydratePokemonSearchHit(source, {printing: finish?.printing ?? intent.printing})
      // Foil / normal must go to the existing provider if the data did not
      // certify that exact option. A variant name is not a market finish.
      if (['normal', 'foil', 'etched'].includes(intent.printing) && source.priceVariant !== intent.printing) return null
      return source
    }))).filter(Boolean)
    if (!cards.length || cards.length !== out.results.length || signal?.aborted) return null
    return {cards, sealed: [], understood: [], total: cards.length, unified: true}
  // A cold mobile download of the verified set catalog can need a
  // little extra time; the existing provider fallback starts in parallel.
  })(), signal, scope.game === 'pokemon' ? 2400 : 5100)
  return result
}
