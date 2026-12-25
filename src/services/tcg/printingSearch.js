// Search-only routing. A typed game is a scope, not part of the card name.
// Bare "Magic" is intentionally not a prefix (e.g. Magic Cylinder).
const scopes = [
  ['mtg', /(?:mtg|magic\s*:?\s+the\s+gathering)/],
  ['yugioh', /(?:ygo|yu[ -]?gi[ -]?oh!?)/],
  ['riftbound', /rift[ -]?bound/],
  ['lorcana', /(?:disney\s+)?lorcana/],
].map(([game, label]) => [
  game,
  new RegExp('^' + label.source + '\\s+', 'i'),
  new RegExp('\\s+' + label.source + '$', 'i'),
])

export function scopeCardQuery(query) {
  const q = query.trim()
  // An explicit language tag scopes "Pokémon JP …". An unqualified
  // Pokémon prefix can instead be the actual card name (Pokémon Catcher).
  const pokemonLocale = /^(?:pok[eé]mon|pkmn|pkm)\s+(?=(?:jp|ja|jpn|japanese|en|eng|english)\b)/i
  if (pokemonLocale.test(q)) return { game: 'pokemon', text: q.replace(pokemonLocale, '') }
  for (const [game, prefix, suffix] of scopes) {
    if (prefix.test(q)) return { game, text: q.replace(prefix, '').replace(suffix, '') }
  }
  for (const [game, , suffix] of scopes) {
    if (suffix.test(q)) return { game, text: q.replace(suffix, '') }
  }
  return { game: null, text: q }
}

// SWSH1–SWSH12 are expansion codes. Three printed digits, including
// zero padding, identify a Sword & Shield Black Star Promo instead. Keep
// unknown longer numbers and suffixes literal so they cannot select a neighbor.
export function swshPromoNumber(query) {
  return /(?:^|\s)#?(SWSH\d{3,4}[a-z]?)(?=\s|$)/i.exec(query)?.[1].toUpperCase() || null
}

// Check URL-safe collector characters found in Scryfall's paper prints.
// Keep the full spelling; stars, daggers, leading zeros and internal
// series separators can distinguish different printings.
export function isMagicCollectorNumber(value) {
  return /^[a-z0-9][a-z0-9_★†Φ-]{0,31}$/iu.test(String(value ?? ''))
}

function qualifierWords(text) {
  return [...String(text || '').matchAll(/[\p{L}\p{N}]+/gu)]
}

export function exactYgoRaritySuffix(text, exactPrintings) {
  const tokens = qualifierWords(text)
  const vocabulary = Array.from(new Set(exactPrintings.map(row => row.rarity).filter(Boolean)))
    .map(rarity => ({ rarity, words: qualifierWords(rarity).map(m => m[0].toLowerCase()) }))
    .filter(entry => entry.words.length)
    .sort((a, b) => b.words.length - a.words.length)
  // A rarity word can be part of a real card name. Keep exact names as
  // entered (e.g. a card ending in "Rare"), and use only labels from the
  // already-identified set and collector number.
  const normalizeName = value => qualifierWords(value).map(m => m[0].toLowerCase()).join(' ')
  if (exactPrintings.some(row => normalizeName(row.name) === normalizeName(text))) return { name: text, rarity: null }
  for (const { rarity, words } of vocabulary) {
    const start = tokens.length - words.length
    if (start < 0 || !words.every((word, i) => word === tokens[start + i]?.[0].toLowerCase())) continue
    return { rarity, name: text.slice(0, tokens[start].index).trim() }
  }
  return null
}

// A collector number with a hyphen is not an unknown set code. Only
// split it if its exact prefix belongs to the relevant catalogue.
// Permit "BLMM EN008" as a space-separated exact Yu-Gi-Oh! printing, but
// not "OP05 119" (standalone set + collector) or unrelated language text.
export function splitPrintingCode(index, token, nextToken) {
  const head = token.replace(/[\u2010-\u2015\u2212]/g, '-')
  const consumeNext = /^[A-Z0-9]{2,6}$/i.test(head) && /^[A-Z]{1,3}\d{1,4}$/i.test(nextToken || '')
  const code = (consumeNext ? head + '-' + nextToken : head).toUpperCase()
  const match = /^([A-Z0-9]{2,8})-(.+)$/u.exec(code)
  if (!match || index?.has(code.replaceAll('-', ''))) return null
  const [, prefix, collector] = match
  const numeric = /^\d{1,4}$/.test(collector)
  const prefixSets = index?.get(prefix) || []
  const ygo = /^[A-Z]{0,3}\d{1,4}$/.test(collector)
    ? prefixSets.filter(s => s.game === 'yugioh') : []
  const sets = [...ygo, ...(!consumeNext && (!ygo.length || numeric) ? prefixSets.filter(s =>
    (s.game === 'mtg' && /\d/.test(collector) && isMagicCollectorNumber(collector))
    || (numeric && s.game === 'riftbound')) : [])]
  if (!sets.length) return null
  const number = ygo.length ? collector.replace(/^\D+/, '') : collector
  return { sets, number, code, consumeNext }
}

const amount = x => (typeof x === 'string' || typeof x === 'number') &&
  /^\d+(?:\.\d+)?$/.test(x) && Number.isFinite(Number(x)) ? Number(x) : null

export function magicQuote(card, requested) {
  for (const [finish, variant, key] of [
    ['nonfoil', 'normal', 'usd'], ['foil', 'foil', 'usd_foil'], ['etched', 'etched', 'usd_etched'],
  ]) {
    if (requested && requested !== variant) continue
    if (card.finishes && !card.finishes.includes(finish)) continue
    const price = amount(card.prices?.[key])
    if (price !== null) return { price, priceVariant: variant }
  }
  return { price: null, priceVariant: requested || null }
}

export function magicPrinting(card, requested) {
  const imgs = card.image_uris || card.card_faces?.[0]?.image_uris || {}
  return {
    game: 'mtg', id: card.id, name: card.name, number: card.collector_number || '',
    set: card.set_name || '', setId: card.set, _lang: card.lang,
    rarity: card.rarity || '', image: imgs.small || imgs.normal || '',
    ...magicQuote(card, requested), _raw: card,
  }
}

// One YGOPRODeck card can cover dozens of sets or several rarities under
// one number. Never relabel its first price to match a later printing.
export function yugiohPrintings(cards, setName) {
  const rows = []
  for (const card of cards) {
    const sets = card.card_sets?.length ? card.card_sets : [{}]
    for (const printed of sets) {
      if (setName && printed.set_name !== setName) continue
      rows.push({
        game: 'yugioh', id: 'ygo-' + card.id, name: card.name,
        number: printed.set_code || '', set: printed.set_name || '', setId: printed.set_name,
        rarity: printed.set_rarity || '', image: card.card_images?.[0]?.image_url_small || '',
        price: null,
      })
    }
  }
  return rows
}
