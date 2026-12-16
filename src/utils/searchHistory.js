// Search returns both flat cached rows and live provider rows. A localized
// display label is not a set ID, and a collector number alone is not a set.
export function searchHistoryRef(card) {
  if (!card) return null
  const raw = card._raw
  const game = card.game || 'pokemon'
  const providerSet = game === 'mtg' || game === 'magic' ? raw?.set
    : game === 'lorcana' ? raw?.set?.code
      : game === 'riftbound' ? raw?.set?.set_id
        : game === 'one-piece' ? raw?.set_id
          : raw?.set?.id
  return {
    game,
    setId: card.setId || card.set?.id || providerSet || null,
    setName: card.set?.name || card.setName || (typeof card.set === 'string' ? card.set : null),
    number: card.number ?? raw?.number ?? null,
    cardId: card.id || null,
    lang: card._lang || raw?._lang || null,
    tcgplayerId: card.tcgplayerId || raw?.tcgplayer_id || null,
  }
}
