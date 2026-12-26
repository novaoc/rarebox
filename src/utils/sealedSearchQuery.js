import { tokenMatch } from './search.js'

const gamePrefixes = [
  ['riftbound', /\briftbound\b/i],
  ['pokemon', /\bpok[eé]mon\b/i],
  ['mtg', /\b(?:mtg|magic(?:\s*:?\s+the\s+gathering)?)\b/i],
  ['yugioh', /\b(?:ygo|yu[ -]?gi[ -]?oh)\b!?/i],
  ['lorcana', /\b(?:disney\s+)?lorcana\b/i],
  ['one-piece', /\bone[ -]piece\b/i],
]
const plural = { boxes: 'box', cases: 'case', displays: 'display', packs: 'pack', bundles: 'bundle', decks: 'deck' }
const words = q => String(q || '').trim().toLowerCase().split(/\s+/).filter(token => /[\p{L}\p{N}]/u.test(token))
const productIntent = /\b(?:sealed|etbs?|booster\s+(?:box(?:es)?|displays?|packs?|cases?|bundles?)|elite\s+trainer\s+box(?:es)?|starter\s+decks?|(?:collector|starter|champion\s+deck|structure\s+deck)\s+displays?|collector\s+booster|prerelease\s+packs?)\b/i
const riftboundWorldsBundle = /\b(?:t1\s+(?:signature|worlds)|worlds?\s+(?:signed|champion\s+signature)\b)/i
export function explicitlySealedSearch(query) {
  const text = String(query || '').trim()
  const barcodeText = text.replace(/^(?:upc|ean|gtin|barcode)\s*:?\s+/i, '')
  const barcode = /^[\d\s-]+$/.test(barcodeText) && /^(?:\d{8}|\d{12,14})$/.test(barcodeText.replace(/[\s-]/g, ''))
  const starterDisplay = /\bst-?\d{1,2}\b/i.test(text) && /\bdisplays?\b/i.test(text)
  return barcode || starterDisplay || productIntent.test(text) || riftboundWorldsBundle.test(text)
}
const riftboundSetCode = /\bogn\b/i
const ja = /\b(?:japanese|jpn|jp)\b/i
const en = /\b(?:english|eng|en)\b/i

export function prepareSealedQuery(q, games) {
  let text = String(q || '').trim()
  const game = gamePrefixes.find(([, re]) => re.test(text))
  if (game) text = text.replace(game[1], ' ')
  const language = ja.test(text) ? 'ja' : en.test(text) ? 'en' : null
  text = text.replace(ja, ' ').replace(en, ' ')
    .replace(/\bterastal\s+festival\b/gi, 'terastal fest')
    .replace(/\betbs?\b/gi, 'elite trainer box')
    .replace(/\bspider[ -]man\b/gi, 'spider man')
    .replace(/\b(booster\s+(?:box(?:es)?|displays?))\s+in[ -]hand[s]?\b/gi, '$1')
  const lanedGame = game?.[0] || (riftboundSetCode.test(text) || riftboundWorldsBundle.test(text) ? 'riftbound' : null)
  if (lanedGame === 'riftbound') {
    text = text.replace(riftboundSetCode, 'origins')
      .replace(/\bworld\s+champion\b/gi, 'worlds champion')
      .replace(/\bworlds?\s+signed\b/gi, 'worlds signature')
  }
  const mixed = /\belite trainer box\b/i.test(text) && /\btins?\b/i.test(text)
  if (mixed) text = text.replace(/\b(?:and|bundle)\b/gi, ' ')
  const tokens = words(text).filter(w => w !== 'sealed' && w !== 'of' && w !== 'from' && w !== 'for').map(w => plural[w] || w)
  const query = tokens.join(' ')
  return { query, browse: !query && !!game, language, mixed, games: lanedGame ? games.filter(g => g === lanedGame) : games,
    mentionsCase: tokens.includes('case'), mentionsBox: tokens.includes('box') || tokens.includes('display') }
}

// Product-ID and GTIN queries must not fall back to card/set parsing after
// an exact catalogue miss. A grouped identifier is a single token.
export function sealedIdentifier(q, games) {
  const intent = prepareSealedQuery(q, games || [])
  const text = intent.query.replace(/^(?:upc|ean|gtin|barcode|sku)\s*:?\s*/i, '')
  return /^[\d -]{4,30}$/.test(text) ? text.replace(/[ -]/g, '') : null
}

const isCase = title => /\bcase\b/i.test(title)
const exactQualifiers = new Set(['mini', 'enhanced', 'sleeved', 'collector', 'prerelease', 'signature', 'player', 'master'])
const boosterBox = title => /\bbooster\s+(?:box|display)\b/i.test(title)

export function matchesSealedProduct(intent, name, group, japanese) {
  if (intent.language && (intent.language === 'ja') !== japanese) return false
  if (intent.browse) return true
  if (!intent.query || (intent.mentionsCase && !isCase(name))) return false
  if (intent.mixed && !(/\belite trainer box\b/i.test(name) && /\btins?\b/i.test(name))) return false
  const labels = new Set(String(name).toLowerCase().split(/[^a-z0-9]+/))
  if (intent.query.split(' ').some(token => exactQualifiers.has(token) && !labels.has(token))) return false
  // Booster Display is the catalogue name in several games. This alias is
  // search-only: the exact SKU, case/box quantity and price never change.
  // A publisher's zero-padded deck code and its unhyphenated spelling
  // identify the same set, not a collector-number fragment.
  const setCode = /^(?:\[([a-z]{1,6}-?\d{1,3}[a-z]?)\]|([a-z]{1,6}-?\d{1,3}[a-z]?)\s*:)/i.exec(group || '')
  const codeAlias = setCode ? (setCode[1] || setCode[2]).replace('-', '') : ''
  return tokenMatch(intent.query, name, group, codeAlias, japanese ? 'Japanese JP' : '',
    boosterBox(name) ? 'booster box display' : '', name.replace(/\bspider-man\b/gi, 'spider man'))
}

export function sealedGroupRank(intent, group) {
  const expected = intent.query.match(/^(origins)(?:$|\s)/)?.[1]
  return expected && String(group).toLowerCase() !== expected ? 1 : 0
}

export function sealedFormatRank(intent, name) {
  if (intent.browse || /^(?:origins|terastal fest(?: ex)?)$/.test(intent.query)) {
    if (isCase(name)) return 2
    return boosterBox(name) ? 0 : 1
  }
  if (!intent.mentionsBox || intent.mentionsCase) return 0
  if (isCase(name)) return 2
  return boosterBox(name) ? 0 : 1
}
