// Live catalog lookup for scoped searches. The worker sees public identity
// fields only; its results never become portfolio rows or quotes directly.
import { createCatalogSearchClient } from '../../lib/search-engine/client.js'
import { unifiedSearchEnabled } from './rank.js'
import { hydratePokemonSearchHit, splitPokemonFinishQuery } from './pokemon.js'
import { loadPrintedSet } from './printed.js'
import { printedSets } from '../tcg/printedCatalog.js'
import { scopeCardQuery } from '../tcg/printingSearch.js'
import { searchJapanese } from '../jpSearch.js'
import { resolveNickname } from '../../utils/nicknames.js'

// Scope only to published set keys, not provider requests constructed from
// arbitrary text. Codes and labels refer to the same native set, not a
// different language/version. Some collector-number suffixes are literal.
const aliases = {
  riftbound: { SFD: ['Spirit Forged'] },
  lorcana: { 1: ['First Chapter', 'TFC'], 2: ['Floodborn'] },
}
const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const normalize = value => value.normalize('NFKC').replace(/[’‘ʻ]/g, "'").replace(/[–—−‑]/g, '-').replace(/[★⋆]/g, '*')
const wordPieces = value => normalize(value).match(/[\p{L}\p{N}’']+/gu) || []
const patternFor = value => new RegExp(
  '(?<![\\p{L}\\p{N}])' + wordPieces(value).map(escape).join('[\\s:–—-]+') +
  '(?![\\p{L}\\p{N}])', 'iu')
const setPhrases = Object.fromEntries(Object.entries(printedSets).map(([game, sets]) => [
  game,
  Object.entries(sets).flatMap(([code, name]) => [...new Set([
    name, name.replace(new RegExp('^' + game + ' ', 'i'), ''), ...(aliases[game]?.[code] || []),
  ])].filter(label => label && label !== code).map(label => ({ code, label, pattern: patternFor(label) })))
    .sort((a,b) => b.label.length - a.label.length),
]))
const riftCodes = Object.keys(printedSets.riftbound).join('|')
const lorCodes = Object.keys(printedSets.lorcana).join('|')
const exactRiftCode = new RegExp('(?:^|[\\s(])(' + riftCodes +
  ')-(?:[a-z]{0,3}\\d{1,4}[a-z]{0,2}\\*?)(?:[-/]\\d{1,4})?(?=\\s|$|[,;)])', 'gi')
const riftNamedCode = new RegExp('(?:^|[\\s(])(' + riftCodes + ')(?=\\s|$|[,;)])', 'gi')
const lorNamedCode = new RegExp('(?:^|[\\s(])(' + lorCodes + ')(?=\\s|$|[,;)])', 'gi')
const numbered = /(?:^|[\s(])#\d+[a-z]*\*?(?=\s|\/|$|[,;)])/i
const riftSpecial = /\b(?:showcase|signature|overnumbered)\b|\d+\*/i
const anotherGame = /\b(?:mtg|magic|lorcana|pok[eé]mon|one piece|yu[ -]?gi[ -]?oh|ygo)\b/i
const exactCode = (game, token) => Object.keys(printedSets[game]).find(code => code.toLowerCase() === token.toLowerCase())
const oneCode = tokens => [...new Set(tokens)].length === 1 ? tokens[0] : null

function findSetPhrase(game, input, predicate = () => true) {
  const marker = numbered.exec(input)
  const choices = []
  for (const target of setPhrases[game]) {
    if (!predicate(target.code)) continue
    const match = target.pattern.exec(input)
    if (match) choices.push({ target, match, end: match.index + match[0].length })
  }
  // With a collector marker, prefer the verified set phrase immediately
  // before it, rather than words in the card title (Kayn, Unleashed).
  const before = marker && choices.filter(found => found.end <= marker.index)
  const choice = before?.length ? before.sort((a,b) => b.end - a.end || a.match.index - b.match.index)[0] : choices[0]
  return choice ? { code: choice.target.code, workerQuery: input.slice(0, choice.match.index) +
    ' ' + choice.target.code + ' ' + input.slice(choice.end) } : null
}

function exactLorcanaLiteral(scope, query, records) {
  const workerText = scope.workerQuery ?? scopeCardQuery(normalize(query)).text
  const numbers = [...workerText.matchAll(/(?:^|\s)#(\d+[a-z]*)(?=\s|$)/gi)]
  if (numbers.length !== 1) return null
  const match = numbers[0]
  const numberKey = value => String(value).toLowerCase().replace(/^0+(?=\d)/, '')
  const withoutNumber = workerText.slice(0, match.index) + ' ' + workerText.slice(match.index + match[0].length)
  const rawName = withoutNumber.replace(new RegExp('(?:^|\\s)' + escape(scope.code) + '(?=\\s|$)', 'i'), ' ')
  const title = value => wordPieces(value).join(' ').toLowerCase()
  const name = title(rawName)
  if (!name) return null
  // Exact public set + collector number + unique literal title. Do not
  // interpret numbers and control words in published card titles as filters
  // (Experiment 626, Vision Slab, So Be It!). No fuzzy identity or quote.
  const exact = records.filter(record => record.setId === scope.code &&
    numberKey(record.number) === numberKey(match[1]) &&
    [record.name, ...record.aliases || []].some(candidate => title(candidate) === name))
  return exact.length === 1 ? exact[0] : null
}

const pokemonHint = /\b(?:moon\s*breon|pokemon|pokémon|pkmn|sv\d+(?:(?:pt|\.)\d+)?[a-z]?|swsh\d+[a-z]?|me\d+|s\d{1,2}[a-z]|m\d{1,2}[a-z]?)\b/i
const precise = /[#\d]|moon\s*breon|\b(?:signature|showcase|overnumbered)\b/i
// Recognizable Pokémon native ID families, including verified printed
// promo/deck IDs without numbers and punctuation on older printings.
const pokemonLiteral = /(?:^|\s)(?:(?:ex|dp|bw|xy|sm|sv|swsh|cel|me)\d[a-z0-9]{0,10}-(?:[a-z0-9_]+|[!?])|sv-p-sv-p|sc-\d{1,4}|(?:mf|svk)-(?:dar|fir|gra|lig|psy|wat|met|fgt|fai))(?=\s|$)/i
const cacheMs = 5 * 60_000
let pokemonTime = 0, worker
const pokemon = createCatalogSearchClient({
  workerFactory: () => new Worker(new URL('./pokemon.worker.js', import.meta.url), { type: 'module' }),
  initTimeoutMs: 6500, searchTimeoutMs: 1400,
})

// A literal promo code scopes the printing even when a collector supplies
// a name. The name is a strict secondary check, never a fuzzy fallback.
const promoWords = value => wordPieces(normalize(value).replace(/'/g, '')).map(word => word.toLowerCase())
function japanesePromoCode(query) {
  const scope = scopeCardQuery(normalize(query))
  if (scope.game && scope.game !== 'pokemon') return null
  const tokens = scope.text.split(/\s+/)
  const forbidden = tokens.some(t => /^(?:en|eng|english|ko|kor|korean|zh|chinese|fr|ger|it|es)$/i.test(t))
  const text = tokens.filter(t =>
    !/^(?:pok[eé]mon|pkmn|pkm|ja|jp|jpn|japanese|en|eng|english|ko|kor|korean|zh|chinese|fr|ger|it|es)$/i.test(t)
  ).join(' ')
  const matches = [...text.matchAll(/(?<![\p{L}\p{N}-])(m-p|sv-p)(?:-|\s+#?)(\d{1,3})(?=$|[\s,;)])/giu)]
  if (!matches.length) return null
  const [match] = matches
  const name = promoWords(text.slice(0, match.index) + ' ' + text.slice(match.index + match[0].length))
  return { setId: match[1].toUpperCase(), number: String(Number(match[2])), name,
    forbidden: forbidden || matches.length !== 1 }
}

export function scopedCatalog(query, providers) {
  const promo = japanesePromoCode(query)
  if (promo) return { game: 'pokemon', jpPromo: { ...promo,
    forbidden: promo.forbidden || Boolean(providers?.length && !providers.includes('pokemon')) } }
  const nickname = resolveNickname(normalize(query))
  if (nickname?.game === 'pokemon' && nickname.printingId &&
      (!providers?.length || providers.includes('pokemon'))) {
    return { game: 'pokemon', lang: 'en', strictPokemonId: nickname.printingId, workerQuery: nickname.printingId }
  }
  if (!precise.test(query) && !pokemonLiteral.test(query)) return null
  const q = normalize(query)
  const eligible = game => !providers?.length || providers.includes(game)
  const scope = scopeCardQuery(q)
  const focused = providers?.length === 1 ? providers[0] : scope.game
  if (scope.game && focused && focused !== scope.game) return null
  const can = game => eligible(game) && (!focused || focused === game)
  // A published print identifier may be used without a game filter. Pass
  // it to the worker unchanged; an absent printing must still fall through.
  if (can('riftbound') && (focused || !anotherGame.test(scope.text))) {
    const compounds = [...scope.text.matchAll(exactRiftCode)].map(hit => exactCode('riftbound', hit[1]))
    const code = oneCode(compounds)
    if (code) {
      // A starred / lettered short printing code is a strict identity,
      // even when the denomination suffix is omitted.
      const shortRiftVariant = new RegExp('(?:^|[\\s(])' + escape(code) +
        '-\\d{1,4}(?:[a-z]{1,2}\\*?|\\*)(?=\\s|$|[,;)])', 'i').test(scope.text)
      return { game: 'riftbound', code, shortRiftVariant }
    }
    if (compounds.length) return null
    const strong = focused === 'riftbound' || !focused && riftSpecial.test(scope.text)
    const phrase = findSetPhrase('riftbound', scope.text, code => strong || code === 'SFD' || (code === 'OGN' && numbered.test(scope.text)))
    if (phrase) return { game: 'riftbound', ...phrase, speculativeName: !strong && phrase.code === 'OGN' }
    const candidates = [...scope.text.matchAll(riftNamedCode)]
      .map(hit => exactCode('riftbound', hit[1]))
      .filter(code => strong || code === 'OGN' || code === 'SFD')
    const setCode = oneCode(candidates)
    if (setCode) return { game: 'riftbound', code: setCode }
    if (candidates.length) return null
  }
  if (can('lorcana')) {
    // "Fabled", "Origins" and small numeric codes can mean unrelated
    // things. Use natural set labels for explicit Lorcana, or preserve the
    // preexisting unambiguous First Chapter and Floodborn shortcuts.
    const phrase = findSetPhrase('lorcana', scope.text, code => focused === 'lorcana' || code === '1' || code === '2')
    if (phrase) return { game: 'lorcana', ...phrase }
    if (focused === 'lorcana') {
      const candidates = [...scope.text.matchAll(lorNamedCode)]
        .filter(hit => !/^\d+$/.test(hit[1]) || numbered.test(scope.text))
        .map(hit => exactCode('lorcana', hit[1]))
      const code = oneCode(candidates)
      if (code) return { game: 'lorcana', code }
      if (candidates.length) return null
    }
  }
  if (can('pokemon') && (pokemonHint.test(query) || pokemonLiteral.test(query) || focused === 'pokemon')) {
    const literal = q.replace(/^(?:pok[eé]mon|pkmn|pkm)\s+/i, '')
      .replace(/\b(?:jp|jpn|japanese|en|eng|english)\b/gi, ' ').trim()
    return {game: 'pokemon', ...(pokemonLiteral.test(literal) && !/\s/.test(literal)
      ? {strictPokemonId: literal.toLowerCase()} : {})}
  }
  return null
}

function unresolvedPokemonIdentity(count) {
  return {cards: [], sealed: [], total: 0, unified: true, understood: [
    count > 1
      ? 'More than one catalog printing uses that set and number. No exact printing or price was selected.'
      : 'That identifier does not identify a verified single-card printing.',
  ]}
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
    const timer = ms ? setTimeout(cancel, ms) : null
    signal?.addEventListener('abort', cancel, {once: true})
    Promise.resolve(promise).then(finish, cancel)
  })
}

export async function searchExactPublicCards(query, { providers, pageSize = 30, signal } = {}) {
  const scope = scopedCatalog(query, providers)
  if (!scope) return null
  if (scope.jpPromo) {
    const { setId, number, name, forbidden } = scope.jpPromo
    const matches = forbidden || signal?.aborted ? [] : await bounded(
      searchJapanese('', { setIds: [setId], number, limit: 20 }), signal, 2400)
    const hits = (matches || []).filter(card => card.game === 'pokemon' && card._lang === 'ja' &&
      card.setId?.toUpperCase() === setId && /^\d{1,3}$/.test(String(card.number)) &&
      Number(card.number) === Number(number) && card.tcgplayerId &&
      (!name.length || name.every(word => promoWords(card.name).includes(word))))
    const cards = hits.length === 1 && !signal?.aborted ? hits : []
    return { cards, sealed: [], total: cards.length, unified: true, understood: [] }
  }
  if (!unifiedSearchEnabled || typeof Worker !== 'function') return null
  const deadline = AbortSignal.timeout(scope.game === 'pokemon' ? 2400 : scope.game === 'riftbound' ? 8900 : 5100)
  signal = signal ? AbortSignal.any([signal, deadline]) : deadline
  const result = await bounded((async () => {
    const {game, code} = scope
    const key = [game, code].filter(Boolean).join(':')
    let api, payload
    if (game === 'pokemon') {
      api = pokemon
      if (Date.now() - pokemonTime >= cacheMs) pokemonTime = Date.now()
      // This worker loads its own snapshots. An unchanged revision reuses
      // the ready engine even when a previous caller stopped waiting.
      await api.initialize([], { key, revision: pokemonTime })
    } else {
      payload = await loadPrintedSet(game, code)
      const records = payload?.records
      if (signal?.aborted || !records?.length) return null
      if (game === 'lorcana') {
        const literal = exactLorcanaLiteral(scope, query, records)
        const native = literal && payload.payloads?.get(literal.id)
        if (native) return {cards: [native], sealed: [], understood: [], total: 1, unified: true}
      }
      api = worker ||= createCatalogSearchClient({maxCatalogs: 4, initTimeoutMs: 3300, searchTimeoutMs: 1400})
      await api.initialize(records, { key })
    }
    if (signal?.aborted) return null
    const finish = game === 'pokemon' ? splitPokemonFinishQuery(query) : null
    const out = await api.search(finish?.query ?? scope.workerQuery ?? query, {
      type: 'card', game, lang: finish?.lang ?? scope.lang, limit: pageSize, literal: scope.strictPokemonId,
    }, { key, signal })
    if (out.blocked) return unresolvedPokemonIdentity(out.blocked)
    const intent = out.intent
    if (!intent || intent.issue || !out.results?.length || out.total > pageSize) return null
    // Origins can also appear in names of other games. A speculative
    // natural title + number requires literal name words, not typo rescue.
    if (scope.speculativeName && (out.corrected?.length || !intent.terms?.length || out.results.some(row => {
      const names = wordPieces(row.name).map(token => token.toLowerCase())
      return !intent.terms.every(term => names.includes(term))
    }))) return null
    // Preserve existing broad search coverage, source ranking and pagination.
    const exact = !!(intent.numbers?.length || intent.codes?.length || intent.fractions?.length || /\bmoon\s*breon\b/i.test(query))
    if (!exact) return null
    async function hydrate(row, index) {
      if (signal?.aborted) return null
      const source = game === 'pokemon' ? out.sources[index] : (payload.byId ?? payload.payloads)?.get(row.id)
      if (!source || (game === 'pokemon' && source.id !== row.id)) return null
      if (game === 'pokemon') return hydratePokemonSearchHit(source, {printing: finish?.printing ?? intent.printing, signal})
      // Foil / normal must go to the existing provider if the data did not
      // certify that exact option. A variant name is not a market finish.
      if (['normal', 'foil', 'etched'].includes(intent.printing) && source.priceVariant !== intent.printing) return null
      return source
    }
    const cards = []
    for (let i = 0; i < out.results.length; i += 4) {
      if (signal?.aborted) return null
      const group = await Promise.all(out.results.slice(i, i + 4).map((row, n) => hydrate(row, i + n)))
      if (group.some(card => !card)) return null
      cards.push(...group)
    }
    if (!cards.length || cards.length !== out.results.length || signal?.aborted) return null
    return {cards, sealed: [], understood: [], total: cards.length, unified: true}
  })(), signal)
  return result
}
