// Preserve a printed number, its actual release set, and its variant as
// separate fields. OP05-119, for example, was reprinted in several sets.
import { tokenMatch } from '../../utils/search.js'
import { fetchAllOptCards, fetchOpJpIndex, opNormalizeJapaneseCard, opVariantSlug, quoteOpMarkets } from './providers.js'

const game = 'one-piece'
const gameName = /\bone[ -]?piece(?:\s+card\s+game)?\b/i
const product = /\b(?:sealed|booster|box(?:es)?|packs?|decks?|cases?|displays?|blisters?|bundles?|tins?)\b/i
const jpToken = /\b(?:jp|jpn|japanese)\b/i
const lang = /\b(?:jp|jpn|japanese|en|eng|english)\b/gi
const code = /\b(OP|EB|PRB|ST)[ -]?(\d{1,2})(?:-(\d{1,3}))?\b/i
const variants = [
  [/\bred\s+(?:manga|super (?:alt|alternate) art)\b/i, 'red-super-alternate-art'],
  [/\bmanga(?:\s+(?:rare|art))?\b/i, 'manga'],
  [/\bsuper (?:alt|alternate) art\b/i, 'super-alternate-art'],
  [/\b(?:alt(?:ernate|ernative)?\s*art|AA)\b/i, 'alternate-art'],
  [/\b(?:normal|standard|base)\b/i, 'standard'],
  [/\b(?:sp|spr)\b/i, 'sp'],
]
export function opIntent(raw, onlyGame = false) {
  let text = String(raw || '').normalize('NFKC').trim()
  if (!text || product.test(text)) return null
  const match = code.exec(text)
  const variant = variants.find(([pattern]) => pattern.test(text))
  const marked = gameName.test(text)
  // A bare OP05 also denotes a Yu-Gi-Oh! set. Don't monopolise common
  // names, codes, or rarity words when no One Piece intent is apparent.
  const named = /\b(?:luffy|zoro|sanji|nami|shanks|newgate)\b|(?:^|[ ・])ルフィ(?:$| )/i.test(text)
  const jp = jpToken.test(text) || /[\u3040-\u30ff]/.test(text)
  if (!marked && !onlyGame && /\b(?:yugioh|yu-gi-oh|ygo|ots|pokemon|mtg|lorcana|riftbound)\b/i.test(text)) return null
  const targeted = match && (match[3] || jp || variant || named || /(?:^|\s)#?\d{1,3}(?:\s|$)/.test(text))
  if (!marked && !targeted && !((onlyGame || named) && (variant || jp || match))) return null
  text = text.replace(gameName, ' ').replace(lang, ' ').replace(code, ' ')
  const set = match ? match[1].toUpperCase() + '-' + match[2].padStart(2, '0') : null
  // Contiguous OP05-119 is a printed number (also on reprints).
  // Spaced OP05 119 explicitly asks for number 119 in the OP05 release.
  const standalone = /(?:^|\s)#?(\d{1,3})(?=\s|$)/.exec(text)
  if (standalone) text = text.replace(standalone[0], ' ')
  if (variant) text = text.replace(variant[0], ' ')
  const number = match?.[3] || standalone?.[1]
  const query = text.trim().replace(/\s+/g, ' ')
  if (!set && !query && !number) return null
  return { query, jp, set, printed: !!match?.[3], number: number?.padStart(3, '0'), variant: variant?.[1] }
}

function variantMatches(want, slug) {
  if (!want) return true
  if (want === 'manga') return ['manga', 'super-alternate-art', 'red-super-alternate-art'].includes(slug)
  if (want === 'standard') return !slug
  return slug === want
}
const compact = s => String(s || '').toUpperCase().replace(/-/g, '')
function matches(c, intent) {
  if (intent.number && c.number.split('-').at(-1) !== intent.number) return false
  const key = compact(intent.set)
  if (intent.printed) return c.number.split('-')[0] === key
  return !key || compact(c.setId) === key || compact(c.setId).match(/(?:OP|PRB|EB|ST)\d{2}/g)?.includes(key)
}

let fallback
async function nameRows() {
  if (fallback?.length) return fallback
  const { loadIndex } = await import('../nameSearch.js')
  fallback = (await loadIndex()).filter(row => row[0] === game)
    .map(([, set_id, card_set_id, card_name]) => ({ card_name, card_set_id, set_id }))
  return fallback
}

async function japanese(intent) {
  // Use English names as search aliases keyed by number only, never as
  // evidence of a Japanese variant or price. The JP index has no Manga tags.
  if (intent.variant) return []
  const needAliases = /[a-z]/i.test(intent.query)
  const [idx, names] = await Promise.all([
    fetchOpJpIndex(AbortSignal.timeout(5000)), needAliases ? nameRows().catch(() => []) : [],
  ])
  const numbers = new Set(names.filter(row => tokenMatch(intent.query, row.card_name.split(' (')[0])).map(row => row.card_set_id))
  const rows = []
  for (const [setId, cards] of Object.entries(idx.cards || {})) {
    for (const c of cards) {
      if (!matches({ number: c.number, setId }, intent)) continue
      if (intent.query && !numbers.has(c.number) && !tokenMatch(intent.query, c.name.normalize('NFKC'))) continue
      const version = /_([pr])(\d+)$/.exec(c.id)
      const printingLabel = version ? (version[1] === 'p' ? 'Parallel ' : 'Reprint ') + version[2] : ''
      rows.push({ ...opNormalizeJapaneseCard({ ...c, price: null }, { id: setId }), game,
        setId, set: c.setName || setId, jp: true, printingLabel })
    }
  }
  const rank = c => (c.printingLabel ? 1 : 0) + (compact(c.setId) === c.number.split('-')[0] ? 0 : 2)
  // Prefer a complete Japanese name segment over an incidental substring:
  // 「ルフィ」 is Luffy, but those syllables also occur inside Doublefinger.
  const full = intent.query && !needAliases
    ? rows.filter(c => c.name.normalize('NFKC').split(/[・\s()]+/).includes(intent.query)) : []
  return (full.length ? full : rows).sort((a, b) => rank(a) - rank(b))
}

const nameTokens = value => String(value || '').normalize('NFKD').toLowerCase()
  .replace(/[\u0300-\u036f'’]/g, '').match(/[a-z0-9]+/g) || []

export async function findNamedOpPrintings(query, limit = 30) {
  const exactTokens = nameTokens(query)
  if (!exactTokens.length || exactTokens.join('').length < 3) return []
  // Independent offline lane: real names outrank incidental substring
  // collisions like Luffy vs Fluffy Berry in another game.
  return searchOpPrintings({ query, exactTokens, localOnly: true }, limit)
}

export async function searchOpPrintings(intent, limit = 30) {
  if (intent.jp) return (await japanese(intent)).slice(0, limit)
  const live = intent.localOnly ? [] : await Promise.race([
    fetchAllOptCards(AbortSignal.timeout(8000)).catch(() => []), new Promise(resolve => setTimeout(() => resolve([]), 1500)),
  ])
  const source = live?.length ? live : await nameRows()
  const hits = []
  const idCount = new Map()
  for (const c of source) {
    const name = c.card_name, number = c.card_set_id, setId = c.set_id
    if (!name || !number || !setId) continue
    const slug = opVariantSlug(name)
    const id = slug ? number + '#' + slug : number
    idCount.set(id, (idCount.get(id) || 0) + 1)
    if (!matches({ number, setId }, intent) || !variantMatches(intent.variant, slug)) continue
    const words = intent.exactTokens ? nameTokens(name) : null
    if (words
      ? !intent.exactTokens.every(token => words.includes(token))
      : intent.query && !tokenMatch(intent.query, name, c.rarity, c.set_name)) continue
    hits.push({ id, game, name, number, setId, set: c.set_name || setId, rarity: c.rarity || '',
      image: c.card_image || '', price: null })
  }
  // Show the first printing before reprints and standard before variants.
  const rank = c => (c.id === c.number ? 0 : 1) + (compact(c.setId) === c.number.split('-')[0] ? 0 : 2)
  hits.sort((a, b) => rank(a) - rank(b))
  const page = hits.slice(0, limit)
  if (!page.length) return []
  const quoted = await quoteOpMarkets(page)
  // A shared number + variant doesn't identify a unique release for pricing.
  return quoted.map((card, index) => idCount.get(card.id) === 1 ? card : page[index])
}
