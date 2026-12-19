import { DECK_IDS, FORMATS } from './constants.js'
import { requireCard, validateCardIds } from './cards.js'

function expand(entries) {
  const cards = []
  for (const [cardId, count] of entries) {
    requireCard(cardId)
    for (let i = 0; i < count; i++) cards.push(cardId)
  }
  return cards
}

export const REDUCED_DECKS = Object.freeze({
  [DECK_IDS.FESTIVAL_LEAD]: Object.freeze({
    id: DECK_IDS.FESTIVAL_LEAD,
    name: 'Festival Lead reduced',
    format: FORMATS.REDUCED_GRASS,
    cards: Object.freeze(expand([
      ['applin', 4],
      ['dipplin', 3],
      ['grookey', 4],
      ['thwackey', 3],
      ['teal-mask-ogerpon-ex', 2],
      ['basic-grass-energy', 12],
      ['garden-aid', 4],
      ['leafy-camper', 4],
      ['festival-grounds', 2],
      ['greenhouse', 2],
    ])),
  }),
  [DECK_IDS.MEGA_VENUSAUR]: Object.freeze({
    id: DECK_IDS.MEGA_VENUSAUR,
    name: 'Mega Venusaur reduced',
    format: FORMATS.REDUCED_GRASS,
    cards: Object.freeze(expand([
      ['bulbasaur', 4],
      ['ivysaur', 3],
      ['mega-venusaur-ex', 3],
      ['teal-mask-ogerpon-ex', 2],
      ['basic-grass-energy', 14],
      ['garden-aid', 4],
      ['leafy-camper', 4],
      ['festival-grounds', 3],
      ['greenhouse', 3],
    ])),
  }),
})

export function listDecks() {
  return Object.values(REDUCED_DECKS).map(deck => ({
    id: deck.id,
    name: deck.name,
    format: deck.format,
    size: deck.cards.length,
  }))
}

export function validateFormat(format) {
  const value = String(format || FORMATS.REDUCED_GRASS)
  if (value === FORMATS.REDUCED_GRASS) return { ok: true, format: value }
  if (value === FORMATS.FULL_STANDARD || value === 'standard' || value === 'full Standard') {
    return {
      ok: false,
      error: 'Unsupported format "full Standard". Battle Lab preview only runs the closed reduced Grass format (Festival Lead reduced / Mega Venusaur reduced). It will not approximate Standard.',
    }
  }
  return {
    ok: false,
    error: `Unsupported format "${value}". Battle Lab preview only supports "${FORMATS.REDUCED_GRASS}".`,
  }
}

export function resolveDeck(deckId, format = FORMATS.REDUCED_GRASS) {
  const formatCheck = validateFormat(format)
  if (!formatCheck.ok) {
    const err = new Error(formatCheck.error)
    err.code = 'UNSUPPORTED_FORMAT'
    throw err
  }
  const deck = REDUCED_DECKS[deckId]
  if (!deck) {
    const err = new Error(
      `Unsupported deck "${deckId}". Choose Festival Lead reduced or Mega Venusaur reduced. Battle Lab will not substitute a similar list.`,
    )
    err.code = 'UNSUPPORTED_DECK'
    throw err
  }
  const cardCheck = validateCardIds(deck.cards)
  if (!cardCheck.ok) {
    const err = new Error(cardCheck.error)
    err.code = 'UNSUPPORTED_CARD'
    throw err
  }
  return deck
}
