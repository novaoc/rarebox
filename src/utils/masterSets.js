/**
 * Master-set helpers — fetch a set's FULL card list (not just what the
 * user owns) normalized to the shelf item shape. Used by the Add Master
 * Set modal and the Hunt-mode gallery. Set lists ride the same cached
 * layers as Browse, so a set you've opened once works offline too.
 */
import { getCardsBySet, getJapaneseCardsBySet, getRefreshMarketPrice } from '../services/pokemonApi'
import { getProvider, browseMarketPrice } from '../services/tcg/providers'

export async function fetchSetCards({ game, setId, setName, lang }) {
  if (game === 'pokemon') {
    let list
    if (lang === 'ja') {
      list = (await getJapaneseCardsBySet(setId, 1, 999)).data || []
    } else {
      // pokemontcg.io caps pageSize at 250 and a few sets exceed it
      // (Surging Sparks is 252) — page until the set runs dry
      list = []
      for (let page = 1; ; page++) {
        const batch = (await getCardsBySet(setId, page, 250)).data || []
        list.push(...batch)
        if (batch.length < 250) break
      }
    }
    return list.map(c => ({
      id: c.id,
      name: c.name,
      number: c.number,
      images: c.images,
      rarity: c.rarity,
      supertype: c.supertype,
      set: { id: c.set?.id || setId, name: c.set?.name || setName },
      price: getRefreshMarketPrice(c),
      priceStamp: c._exactEnPrices ? c._priceStamp : undefined,
      _lang: lang === 'ja' ? 'ja' : null,
      game: 'pokemon',
    }))
  }
  // Forward lang: JP One Piece set ids overlap the EN catalog (PRB-01,
  // EB-04…), so dropping it silently loads the English card list — and
  // _lang:'ja' must survive normalization (see AGENTS.md).
  const raw = await getProvider(game)?.getSetCards(setId, { lang }) || []
  return raw.map(c => ({
    id: c.id,
    name: c.name,
    number: c.number,
    images: { small: c.image },
    rarity: c.rarity,
    set: { id: setId, name: setName },
    price: browseMarketPrice(c),
    priceSource: c.priceSource,
    priceStamp: c.priceStamp,
    tcgplayerId: c.tcgplayerId,
    _lang: c._lang === 'ja' || lang === 'ja' ? 'ja' : null,
    game,
  }))
}

// A checklist never writes a holding. Only explicit purchases/finds and
// confirmed full-set imports pass through here. A guide is not a market.
export function masterShelfItem(card, purchaseDate = '') {
  return {
    type: 'card', quantity: 1, purchasePrice: 0, purchaseDate, notes: '',
    cardId: card.id, tcgplayerId: card.tcgplayerId,
    game: card.game === 'pokemon' ? undefined : card.game,
    _lang: card._lang || null,
    cardData: {
      name: card.name, number: card.number, images: card.images,
      set: card.set, rarity: card.rarity, supertype: card.supertype, _lang: card._lang,
    },
    priceVariant: '', currentMarketPrice: browseMarketPrice(card), lastPriceUpdate: card.priceStamp,
  }
}

/** Sort by collector number (numeric where possible, TG15/SV049 tolerated) */
export function sortByNumber(cards) {
  return [...cards].sort((a, b) => {
    const na = parseInt(String(a.number).replace(/\D/g, ''), 10)
    const nb = parseInt(String(b.number).replace(/\D/g, ''), 10)
    if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb
    return String(a.number).localeCompare(String(b.number))
  })
}
