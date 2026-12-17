// Search-only routing. A typed game is a scope, not part of the card name.
// Bare "Magic" is intentionally not a prefix (e.g. Magic Cylinder).
const scopes = [
  ['mtg', /^(?:mtg|magic\s*:?\s+the\s+gathering)\s+/i],
  ['yugioh', /^(?:ygo|yu[ -]?gi[ -]?oh!?)\s+/i],
  ['riftbound', /^riftbound\s+/i],
  ['lorcana', /^(?:disney\s+)?lorcana\s+/i],
]

export function scopeCardQuery(query) {
  const q = query.trim()
  for (const [game, pattern] of scopes) {
    if (pattern.test(q)) return { game, text: q.replace(pattern, '') }
  }
  return { game: null, text: q }
}

// A collector number with a hyphen is not an unknown set code. Only
// split it if its exact prefix belongs to the relevant catalogue.
export function splitPrintingCode(index, token) {
  const match = /^([A-Z0-9]{2,6})-([A-Z]{0,3}\d{1,4})$/i.exec(token)
  if (!match || index?.has(token.toUpperCase().replace('-', ''))) return null
  const [, prefix, collector] = match
  const numeric = /^\d+$/.test(collector)
  const sets = (index?.get(prefix.toUpperCase()) || []).filter(s =>
    s.game === 'yugioh' || (numeric && (s.game === 'mtg' || s.game === 'riftbound')))
  if (!sets.length) return null
  return { sets, number: collector.replace(/^\D+/, ''), code: token.toUpperCase() }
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
